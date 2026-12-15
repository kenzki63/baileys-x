import { randomUUID } from 'node:crypto';
import { proto } from '../WAProto/index.js';
import { generateMessageIDV2, generateWAMessage, generateWAMessageFromContent } from './Utils/index.js';
import { downloadContentFromMessage } from './Utils/messages-media.js';
import { jidDecode } from './WABinary/index.js';
import { USyncQuery, USyncUser } from './WAUSync/index.js';

export const normalizeJid = jid => {
    if (typeof jid !== 'string' || !jid) return jid;
    const decoded = jidDecode(jid);
    return decoded?.user && decoded?.server ? `${decoded.user}@${decoded.server}` : jid;
};
export const jidNumber = jid => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');

export const getDevice = id => {
    if (typeof id !== 'string') return 'unknown';
    if (/^3A.{18}$/.test(id)) return 'ios';
    if (/^3E.{20}$/.test(id)) return 'web';
    if (/^(.{21}|.{32})$/.test(id)) return 'android';
    if (/^(3F|.{18}$)/.test(id)) return 'desktop';
    return 'unknown';
};

export const patchRichResponseMessage = message => {
    const wrap = value => {
        const rich = value?.botForwardedMessage?.message?.richResponseMessage || value?.richResponseMessage;
        if (!rich) return value;
        rich.contextInfo = { ...rich.contextInfo, isForwarded: true, forwardOrigin: 4 };
        return value?.botForwardedMessage ? value : { botForwardedMessage: { message: value } };
    };
    if (message?.deviceSentMessage?.message) {
        return { ...message, deviceSentMessage: { ...message.deviceSentMessage, message: wrap(message.deviceSentMessage.message) } };
    }
    return wrap(message);
};

export const patchConnectionConfig = (config = {}) => {
    const original = config.patchMessageBeforeSending;
    return {
        ...config,
        patchMessageBeforeSending: async (message, ...args) => {
            const patched = typeof original === 'function' ? await original(message, ...args) : message;
            return Array.isArray(patched)
                ? patched.map(entry => ({ ...entry, message: patchRichResponseMessage(entry.message) }))
                : patchRichResponseMessage(patched);
        }
    };
};

const RENDERING_METADATA = Object.freeze({
    bloksVersioningId: '0903aa5f7f47de66789d5f4c86d3bd6e05e4bc3ff85e454a9f907d5ed7fef97c',
    pixelDensity: 2.75
});

export const buildRichMenuMessage = (content = {}) => {
    const { header = {}, body = {}, footer = {} } = content;
    const sections = [];
    if (header.title) sections.push({
        __typename: 'GenAIUnifiedResponseSection',
        view_model: { __typename: 'GenAISingleLayoutViewModel', primitive: { __typename: 'FOATextPrimitive', text: `# ${header.title}` } }
    });
    if (header.image?.url) {
        const media = {
            __typename: 'GenAIMediaItem',
            mime_type: header.image.mime_type || 'image/png',
            url: header.image.url,
            url_fallback: header.image.url,
            width: header.image.width || 500,
            height: header.image.height || 500,
            expiration_timestamp_ms: Date.now() + 86400000
        };
        sections.push({
            __typename: 'GenAIUnifiedResponseSection',
            view_model: {
                __typename: 'GenAISingleLayoutViewModel',
                primitive: header.image.inline
                    ? {
                        __typename: 'GenAIMarkdownTextUXPrimitive',
                        text: '{{header}}.{{/header}}',
                        inline_entities: [{
                            __typename: 'GenAITextInlineEntity',
                            key: 'header',
                            metadata: {
                                __typename: 'GenAILatexItem',
                                latex_expression: '.',
                                font_height: 24,
                                padding: 4,
                                latex_image: media
                            }
                        }]
                    }
                    : { __typename: 'GenAIImagePrimitive', preview_image: media, full_image: media }
            }
        });
    }
    const makeButton = (button, index, cardIndex) => ({
        __typename: 'GenAI3PExtWidgetCTA',
        label: typeof button === 'object' ? button.label || button.id || '' : button,
        state: 'PENDING', kind: 'OTHER', tool_call_id: `${cardIndex}${index}`,
        toast: { __typename: 'GenAI3PExtWidgetToast', label: cardIndex === '' ? body.toast || '' : body.cards?.[Number(cardIndex)]?.toast || '' }
    });
    const makeCard = (card, cardIndex) => ({
        __typename: 'GenAI3PExtWidgetPrimitive',
        header: { __typename: 'GenAI3PExtWidgetStandardHeader', title: card.title || '' },
        body: { __typename: 'GenAI3PExtCalendarEventList', ctas: (card.buttons || []).map((button, index) => makeButton(button, index, cardIndex)), sections: [] }
    });
    if ((body.carousel || body.row) && body.cards?.length) sections.push({
        __typename: 'GenAIUnifiedResponseSection',
        view_model: { __typename: body.carousel ? 'GenAIHScrollLayoutViewModel' : 'GenAIActionRowLayoutViewModel', primitives: body.cards.map(makeCard) }
    });
    else if (body.buttons?.length) sections.push({
        __typename: 'GenAIUnifiedResponseSection',
        view_model: { __typename: 'GenAISingleLayoutViewModel', primitive: makeCard(body, '') }
    });
    if (footer.text || footer.url || footer.image?.url) sections.push({
        __typename: 'GenAIUnifiedResponseSection',
        view_model: {
            __typename: 'GenAIActionRowLayoutViewModel',
            primitives: [
                {
                    __typename: 'GenAIFooterActionPrimitive',
                    cta_text: footer.text || 'Open',
                    cta_type: 'OPEN_URL',
                    cta_url: footer.url || ''
                },
                ...(footer.image?.url ? [{
                    __typename: 'GenAIMarkdownTextUXPrimitive',
                    text: '{{header}}.{{/header}}',
                    inline_entities: [{
                        __typename: 'GenAITextInlineEntity',
                        key: 'header',
                        metadata: {
                            __typename: 'GenAILatexItem',
                            latex_expression: '.',
                            font_height: 24,
                            padding: -5,
                            latex_image: {
                                __typename: 'GenAIMediaItem',
                                mime_type: footer.image.mime_type || 'image/png',
                                url: footer.image.url,
                                url_fallback: footer.image.url,
                                width: footer.image.width || 100,
                                height: footer.image.height || 100,
                                expiration_timestamp_ms: Date.now() + 86400000
                            }
                        }
                    }]
                }] : [])
            ]
        }
    });
    const richResponseMessage = proto.AIRichResponseMessage.create({
        messageType: proto.AIRichResponseMessageType.AI_RICH_RESPONSE_TYPE_STANDARD,
        submessages: [],
        unifiedResponse: { data: Buffer.from(JSON.stringify({ response_id: randomUUID(), sections })) },
        contextInfo: { isForwarded: true, forwardingScore: 1, forwardOrigin: 4, ...(content.contextInfo || {}) }
    });
    return {
        messageContextInfo: { botMetadata: {
            pluginMetadata: {}, botRenderingConfigMetadata: RENDERING_METADATA,
            ...(header.disclaimer ? { messageDisclaimerText: header.disclaimerText || ' ' } : {})
        } },
        botForwardedMessage: { message: { richResponseMessage } }
    };
};

export const sendjson = async (sock, jid, message = {}, options = {}) => {
    const generated = generateWAMessageFromContent(jid, message, { userJid: sock.user?.id });
    await sock.relayMessage(jid, generated.message, { messageId: generated.key.id, ...options });
    return generated;
};
export const richMenu = async (sock, jid, content = {}, options = {}) => {
    const generated = generateWAMessageFromContent(jid, buildRichMenuMessage(content), { userJid: sock.user?.id });
    return sock.relayRichMessage(jid, generated, { persist: options.persist !== false, ...options });
};

const isRichMessage = message => Boolean(
    message?.botForwardedMessage?.message?.richResponseMessage
    || message?.interactiveMessage?.bloksWidget
);

const makeRichEdit = (jid, fullMsg, userJid) => {
    const editContent = proto.Message.fromObject({
        botForwardedMessage: { message: { protocolMessage: {
            key: { remoteJid: jid, fromMe: true, id: fullMsg.key.id },
            type: proto.Message.ProtocolMessage.Type.MESSAGE_EDIT,
            editedMessage: fullMsg.message
        } } }
    });
    return generateWAMessageFromContent(jid, editContent, { userJid });
};

const relayRichEdit = async (sock, jid, fullMsg, relayOptions, relay) => {
    const edit = makeRichEdit(jid, fullMsg, sock.user?.id);
    await relay(jid, edit.message, { ...relayOptions, messageId: edit.key.id });
    return edit;
};

export const repeatRichEdit = (sock, jid, fullMsg, options = {}) => {
    if (!fullMsg?.key?.id || !fullMsg?.message) throw new TypeError('Expected a generated message with key.id and message');
    const intervalMs = Math.max(1000, Number(options.intervalMs) || 5000);
    const maxRepeats = Math.max(1, Number(options.maxRepeats) || 12);
    const relay = options.relay || sock._dreadRawRelayMessage || sock.relayMessage.bind(sock);
    let count = 0;
    let stopped = false;
    let timer;
    const stop = () => {
        stopped = true;
        if (timer) clearInterval(timer);
        timer = undefined;
    };
    const tick = async () => {
        if (stopped || count >= maxRepeats) return stop();
        count += 1;
        try {
            await relayRichEdit(sock, jid, fullMsg, options.relayOptions || {}, relay);
        } catch (error) {
            stop();
            options.onError?.(error);
        }
        if (count >= maxRepeats) stop();
    };
    timer = setInterval(tick, intervalMs);
    timer.unref?.();
    return { stop, get count() { return count; }, intervalMs, maxRepeats };
};

export const relayRichMessage = async (sock, jid, fullMsg, options = {}) => {
    if (!fullMsg?.key?.id || !fullMsg?.message) throw new TypeError('Expected a generated message with key.id and message');
    const relay = sock._dreadRawRelayMessage || sock.relayMessage.bind(sock);
    const relayOptions = { messageId: fullMsg.key.id, ...(options.relayOptions || {}) };
    await relay(jid, fullMsg.message, relayOptions);
    if (isRichMessage(fullMsg.message) && options.renderRichResponse !== false)
        await relayRichEdit(sock, jid, fullMsg, relayOptions, relay);
    const repeat = options.repeatRichEdit
        ? repeatRichEdit(sock, jid, fullMsg, {
            ...options,
            relay,
            relayOptions
        })
        : undefined;
    return repeat ? { ...fullMsg, repeatRichEdit: repeat } : fullMsg;
};

const attachRichRelayOptions = sock => {
    if (sock.__dreadRichRelayInstalled || typeof sock.relayMessage !== 'function') return;
    const rawRelay = sock.relayMessage.bind(sock);
    sock._dreadRawRelayMessage = rawRelay;
    sock.relayMessage = async (jid, message, options = {}) => {
        const {
            renderRichResponse = false,
            forceRichEdit = false,
            repeatRichEdit: repeatOption = false,
            relayToGroupMembers = false,
            fanoutToGroupMembers = false,
            memberRelayDelayMs,
            ...relayOptions
        } = options || {};
        if (relayToGroupMembers || fanoutToGroupMembers) {
            return relayMessageMembers(sock, jid, message, {
                relay: rawRelay,
                delayMs: memberRelayDelayMs,
                relayOptions,
            });
        }
        const messageId = await rawRelay(jid, message, relayOptions);
        if ((renderRichResponse || forceRichEdit) && (isRichMessage(message) || forceRichEdit)) {
            const fullMsg = { key: { id: relayOptions.messageId || messageId }, message };
            await relayRichEdit(sock, jid, fullMsg, { ...relayOptions, messageId: fullMsg.key.id }, rawRelay);
            if (repeatOption) {
                repeatRichEdit(sock, jid, fullMsg, {
                    intervalMs: typeof repeatOption === 'object' ? repeatOption.intervalMs : undefined,
                    maxRepeats: typeof repeatOption === 'object' ? repeatOption.maxRepeats : undefined,
                    relayOptions,
                    relay: rawRelay
                });
            }
        }
        return messageId;
    };
    sock.repeatRichEdit ??= (jid, fullMsg, options) => repeatRichEdit(sock, jid, fullMsg, options);
    Object.defineProperty(sock, '__dreadRichRelayInstalled', { value: true, enumerable: false });
};

export const sendDreadText = (sock, jid, text, options = {}) => sendjson(sock, jid, {
    extendedTextMessage: { text: String(text ?? ''), ...(options.mentions?.length ? { contextInfo: { mentionedJid: options.mentions } } : {}) }
});
export const pollMenu = async (sock, jid, name = '', pollOptions = [], _context = {}, selectableCount = 1) => {
    const generated = await generateWAMessage(jid, { poll: { name, values: pollOptions.map(option => option.vote), selectableCount } }, { userJid: sock.user?.id });
    await sock.relayMessage(jid, generated.message, { messageId: generated.key.id });
    sock.tempPollStore ??= [];
    sock.tempPollStore.push({ id: generated.key.id, cmds: pollOptions });
    return generated;
};

const VIEW_ONCE_WRAPPERS = [
    'ephemeralMessage',
    'viewOnceMessage',
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
    'documentWithCaptionMessage',
    'editedMessage'
];

const VIEW_ONCE_MEDIA = [
    ['imageMessage', 'image'],
    ['videoMessage', 'video'],
    ['audioMessage', 'audio'],
    ['documentMessage', 'document'],
    ['stickerMessage', 'sticker']
];

const isViewOnceEnvelope = (value, seen = new Set()) => {
    if (!value || typeof value !== 'object' || seen.has(value)) return false;
    seen.add(value);
    if (value.viewOnce === true) return true;
    if (VIEW_ONCE_WRAPPERS.some(key => value?.[key]?.message)) return true;
    return Object.values(value).some(child => isViewOnceEnvelope(child, seen));
};

const findViewOnceMedia = (value, seen = new Set()) => {
    if (!value || typeof value !== 'object' || seen.has(value)) return undefined;
    seen.add(value);
    for (const [key, type] of VIEW_ONCE_MEDIA) {
        if (value[key]) return { key, type, media: value[key] };
    }
    for (const child of Object.values(value)) {
        const found = findViewOnceMedia(child, seen);
        if (found) return found;
    }
    return undefined;
};

const getQuotedViewOnceKey = message => {
    const context = message?.message?.extendedTextMessage?.contextInfo
        || message?.msg?.contextInfo
        || message?.quoted?.contextInfo
        || {};
    return {
        remoteJid: context.remoteJid || message?.quoted?.chat || message?.chat,
        id: context.stanzaId || message?.quoted?.id
    };
};

/**
 * Recover and resend a view-once media message that is already available to
 * the socket or its bound message store. The original envelope is never
 * mutated; nested WhatsApp wrappers are resolved before downloading.
 */
export const revealViewOnce = async (sock, target, quotedOrMessage, options = {}) => {
    const direct = quotedOrMessage?.quoted?.fakeObj?.message
        || quotedOrMessage?.quoted?.message
        || quotedOrMessage?.message?.extendedTextMessage?.contextInfo?.quotedMessage
        || quotedOrMessage?.message
        || quotedOrMessage;
    const key = getQuotedViewOnceKey(quotedOrMessage);
    let content = direct;

    if (sock?.store?.loadMessage && key.remoteJid && key.id) {
        try {
            const stored = await sock.store.loadMessage(key.remoteJid, key.id);
            if (stored?.message && isViewOnceEnvelope(stored.message)) content = stored.message;
        } catch (_) {
            // The direct quoted copy remains the fallback after a restart.
        }
    }

    if (!isViewOnceEnvelope(content)) throw new Error('No view-once message found');
    const found = findViewOnceMedia(content);
    if (!found?.media) throw new Error('No supported view-once media found');

    const stream = await downloadContentFromMessage(found.media, found.type);
    const chunks = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));

    const payload = {
        [found.type]: Buffer.concat(chunks),
        ...(found.media.mimetype ? { mimetype: found.media.mimetype } : {}),
        ...(found.media.caption ? { caption: found.media.caption } : {}),
        ...(found.media.fileName ? { fileName: found.media.fileName } : {})
    };
    const sendOptions = options.sendOptions || (options.quoted ? { quoted: options.quoted } : {});
    return sock.sendMessage(target, payload, sendOptions);
};

export const makeFakeCommand = async (sock, message, text, chatUpdate) => {
    const recipient = message?.key?.remoteJid;
    if (!recipient) throw new TypeError('Missing message chat JID');
    const generated = generateWAMessageFromContent(recipient, { extendedTextMessage: { text: String(text || '') } }, { userJid: sock.user?.id });
    generated.key = { ...generated.key, fromMe: true, id: 'INTERNAL-CMD', participant: chatUpdate?.[0]?.update?.pollUpdates?.[0]?.pollUpdateMessageKey?.participant || '' };
    generated.pushName = message.pushName;
    return sock.ev.emit('messages.upsert', { messages: [generated], type: 'append' });
};
export const getLidForJid = async (sock, jid) => {
    const normalized = normalizeJid(jid);
    if (!normalized || normalized.endsWith('@lid')) return normalized?.endsWith('@lid') ? normalized : '';
    if (typeof sock.executeUSyncQuery !== 'function') return '';
    const result = await sock.executeUSyncQuery(new USyncQuery().withContext('background').withLIDProtocol().withUser(new USyncUser().withId(normalized)));
    return normalizeJid(result?.list?.find(entry => entry?.lid || entry?.id === normalized)?.lid || '');
};
export const listKnownLids = async (sock, jid = sock.user?.id) => {
    const lids = new Set([normalizeJid(sock.user?.lid || '')].filter(Boolean));
    const normalized = normalizeJid(jid);
    if (normalized?.endsWith('@lid')) lids.add(normalized);
    if (normalized && typeof sock.executeUSyncQuery === 'function') {
        const user = normalized.endsWith('@lid') ? new USyncUser().withLid(normalized) : new USyncUser().withId(normalized);
        const result = await sock.executeUSyncQuery(new USyncQuery().withContext('background').withLIDProtocol().withUser(user));
        for (const entry of result?.list || []) if (entry?.lid) lids.add(normalizeJid(entry.lid));
    }
    return [...lids];
};

const bareJid = jid => {
    const value = normalizeJid(jid || '');
    return typeof value === 'string' ? value.split(':')[0].toLowerCase() : '';
};

const participantJids = participant => [
    participant?.jid,
    participant?.id,
    participant?.lid,
    participant?.phoneNumber ? `${participant.phoneNumber}@s.whatsapp.net` : undefined
].filter(Boolean).map(normalizeJid);

const wait = delayMs => delayMs > 0
    ? new Promise(resolve => setTimeout(resolve, delayMs))
    : Promise.resolve();

/**
 * Relay one raw protobuf-compatible message to each participant in a group.
 *
 * This deliberately does not call sendMessageMembers. It resolves group
 * metadata, filters every known PN/LID identity of the bot, deduplicates
 * participant aliases, and then invokes relayMessage once per recipient.
 */
export const relayMessageMembers = async (sock, groupJid, message, options = {}) => {
    if (!sock || typeof sock.groupMetadata !== 'function') {
        throw new TypeError('A socket with groupMetadata() is required');
    }
    if (typeof sock.relayMessage !== 'function') {
        throw new TypeError('A socket with relayMessage() is required');
    }
    if (!groupJid || !message || typeof message !== 'object') {
        throw new TypeError('groupJid and a raw message object are required');
    }

    const metadata = await sock.groupMetadata(groupJid);
    const botJids = [
        sock.user?.id,
        sock.user?.lid,
        sock.user?.jid,
        sock.user?.pn,
        sock.user?.phoneNumber ? `${sock.user.phoneNumber}@s.whatsapp.net` : undefined
    ].filter(Boolean).map(bareJid).filter(Boolean);
    const botSet = new Set(botJids);
    const seen = new Set();
    const recipients = [];

    for (const participant of metadata?.participants || []) {
        const identities = participantJids(participant);
        const recipient = identities.find(jid => String(jid).includes('@')) || identities[0];
        const aliases = new Set(identities.map(bareJid).filter(Boolean));
        if (!recipient || [...aliases].some(alias => botSet.has(alias))) continue;

        // Prefer one canonical participant entry when the same person appears
        // once as PN and once as LID in metadata.
        const dedupeKey = [...aliases].sort().join('|') || bareJid(recipient);
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        recipients.push({ jid: recipient, aliases });
    }

    const delayMs = Math.max(0, Number(options.delayMs ?? options.delay ?? 250) || 0);
    const relayOptions = { ...(options.relayOptions || {}) };
    const relay = options.relay || sock._dreadRawRelayMessage || sock.relayMessage.bind(sock);
    const results = [];

    for (let index = 0; index < recipients.length; index += 1) {
        const { jid } = recipients[index];
        const messageId = typeof options.messageIdFactory === 'function'
            ? options.messageIdFactory(jid, index)
            : generateMessageIDV2(sock.user?.id || jid);
        try {
            await relay(jid, message, {
                ...relayOptions,
                messageId: messageId || `DREAD-${Date.now()}-${index}`
            });
            results.push({ jid, ok: true });
        } catch (error) {
            results.push({ jid, ok: false, error });
            (options.logger || console).warn?.(
                `[relayMessageMembers] failed for ${jid}: ${error?.message || error}`
            );
        }
        if (index < recipients.length - 1) await wait(delayMs);
    }

    return {
        groupJid,
        total: recipients.length,
        sent: results.filter(result => result.ok).length,
        failed: results.filter(result => !result.ok).length,
        results
    };
};
export const runCheckDevice = async ({ sock, msg, from, reply }) => {
    const context = msg?.message?.extendedTextMessage?.contextInfo || msg?.msg?.contextInfo;
    if (!context?.stanzaId || !context?.participant) return reply?.('Reply to a recent message to check its device.');
    const ids = [
        context.stanzaId,
        msg?.key?.id,
        msg?.quoted?.id,
        msg?.message?.extendedTextMessage?.contextInfo?.stanzaId,
        msg?.msg?.key?.id
    ].filter(Boolean);
    const device = ids.map(getDevice).find(value => value !== 'unknown') || 'unknown';
    return sendDreadText(sock, from, `Device: ${device}\n@${jidNumber(context.participant)}`, { mentions: [context.participant] });
};

export const attachDreadFeatures = sock => {
    attachRichRelayOptions(sock);
    sock.tempPollStore ??= [];
    sock.decodeJid ??= normalizeJid;
    sock.generateWAMessage ??= generateWAMessage;
    sock.generateWAMessageFromContent ??= generateWAMessageFromContent;
    sock.sendjson ??= (jid, message, options) => sendjson(sock, jid, message, options);
    sock.relayRichMessage ??= (jid, generated, options) => relayRichMessage(sock, jid, generated, options);
    sock.richMenu ??= (jid, content, options) => richMenu(sock, jid, content, options);
    sock.pollMenu ??= (jid, name, options, context, count) => pollMenu(sock, jid, name, options, context, count);
    sock.makeFakeCommand ??= (message, text, update) => makeFakeCommand(sock, message, text, update);
    sock.getLidForJid ??= jid => getLidForJid(sock, jid);
    sock.listKnownLids ??= jid => listKnownLids(sock, jid);
    sock.sendDreadText ??= (jid, text, options) => sendDreadText(sock, jid, text, options);
    sock.runCheckDevice ??= payload => runCheckDevice({ sock, ...payload });
    sock.revealViewOnce ??= (target, quotedOrMessage, options) =>
        revealViewOnce(sock, target, quotedOrMessage, options);
    sock.relayMessageMembers ??= (groupJid, message, options) =>
        relayMessageMembers(sock, groupJid, message, options);
    return sock;
};
