import { mkdir, readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { proto } from '../../WAProto/index.js';
import { initAuthCreds } from './auth-utils.js';

// Kept separate from the default auth backend so Node 20 can load the library.
export const useSqliteAuthState = async (pathOrFolder, options = {}) => {
    const dbPath = /\.(db|sqlite|sqlite3)$/i.test(pathOrFolder)
        ? pathOrFolder : join(pathOrFolder, options.fileName || 'auth.db');
    let DatabaseSync;
    try {
        ({ DatabaseSync } = await import('node:sqlite'));
    } catch {
        throw new Error('SQLite auth requires Node 22.5+; use useMultiFileAuthState on older Node versions.');
    }
    const replaceBuffer = (_, value) => {
        if (value?.type === 'Buffer' && Array.isArray(value.data))
            return { type: 'Buffer', data: Buffer.from(value.data).toString('base64') };
        return value;
    };
    const reviveBuffer = (_, value) => value?.type === 'Buffer' && typeof value.data === 'string'
        ? Buffer.from(value.data, 'base64') : value;
    const encode = value => Buffer.isBuffer(value) || value instanceof Uint8Array
        ? Buffer.concat([Buffer.from([1]), Buffer.from(value)])
        : Buffer.concat([Buffer.from([0]), Buffer.from(JSON.stringify(value, replaceBuffer))]);
    const decode = bytes => {
        if (!bytes?.length) return null;
        const data = Buffer.from(bytes);
        return data[0] === 1 ? data.subarray(1) : JSON.parse(data.subarray(1).toString(), reviveBuffer);
    };
    const keyOf = (category, id) => `${category}-${id}`.replace(/\//g, '__').replace(/:/g, '-');
    await mkdir(dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    db.exec('PRAGMA journal_mode = TRUNCATE');
    db.exec('PRAGMA synchronous = NORMAL');
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec('CREATE TABLE IF NOT EXISTS auth_state (k TEXT PRIMARY KEY, v BLOB NOT NULL) WITHOUT ROWID');
    const select = db.prepare('SELECT v FROM auth_state WHERE k = ?');
    const upsert = db.prepare('INSERT INTO auth_state(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
    const remove = db.prepare('DELETE FROM auth_state WHERE k = ?');
    const transaction = fn => {
        db.exec('BEGIN');
        try { const result = fn(); db.exec('COMMIT'); return result; }
        catch (error) { db.exec('ROLLBACK'); throw error; }
    };
    const read = key => {
        const row = select.get(key);
        if (!row) return null;
        try { return decode(row.v); }
        catch (error) {
            options.logger?.warn?.({ key, error: error.message }, 'sqlite auth: failed to decode value');
            return null;
        }
    };
    if (options.migrateFromFolder && !select.get('creds')) {
        let files = [];
        try { files = await readdir(options.migrateFromFolder); } catch { /* no legacy auth */ }
        const rows = [];
        for (const name of files) {
            if (!name.endsWith('.json')) continue;
            try {
                const value = JSON.parse(await readFile(join(options.migrateFromFolder, name), 'utf8'), reviveBuffer);
                if (value != null) rows.push([name.slice(0, -5), encode(value)]);
            } catch { /* ignore unreadable legacy files */ }
        }
        transaction(() => { for (const [key, value] of rows) upsert.run(key, value); });
    }
    const creds = read('creds') || initAuthCreds();
    if (!select.get('creds')) upsert.run('creds', encode(creds));
    const keys = {
        get: async (category, ids) => {
            const result = {};
            for (const id of ids) {
                let value = read(keyOf(category, id));
                if (category === 'app-state-sync-key' && value)
                    value = proto.Message.AppStateSyncKeyData.fromObject(value);
                if (value != null) result[id] = value;
            }
            return result;
        },
        set: async data => transaction(() => {
            for (const [category, records] of Object.entries(data))
                for (const [id, value] of Object.entries(records))
                    value == null ? remove.run(keyOf(category, id)) : upsert.run(keyOf(category, id), encode(value));
        }),
        clear: async () => db.prepare("DELETE FROM auth_state WHERE k <> 'creds'").run()
    };
    return { state: { creds, keys }, saveCreds: async () => upsert.run('creds', encode(creds)), db, close: () => db.close() };
};
