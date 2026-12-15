import { proto } from '../../WAProto/index.js';
import type { WAMessageContent, WAMessageKey } from '../Types/index.js';
import type { BinaryNode } from '../WABinary/index.js';
export type ReportingField = {
    f: number;
    m?: boolean;
    s?: ReportingField[];
};
export declare const shouldIncludeReportingToken: (message: proto.IMessage) => boolean;
export declare const getReportingTokenKey: (messageSecret: Uint8Array, messageId: string, sender: string, receiver: string) => Buffer | null;
/** Return the exact canonical protobuf subset covered by WhatsApp report tokens. */
export declare const getReportableMessageContent: (msgProtobuf: Uint8Array) => Buffer | null;
export declare const getMessageReportingToken: (msgProtobuf: Buffer, message: WAMessageContent, key: WAMessageKey) => Promise<BinaryNode | null>;
//# sourceMappingURL=reporting-utils.d.ts.map
