export declare const MAX_GMAIL_ATTACHMENT_BYTES: number;
export type GmailAttachmentOptions = {
    account: string;
    messageId: string;
    attachmentId?: string;
    attachmentIndex?: number;
    downloadRoot: string;
    readMessage: (messageId: string, account: string, signal?: AbortSignal, indexed?: boolean) => Promise<unknown>;
    download: (args: string[], signal: AbortSignal | undefined, limitBytes: number) => Promise<{
        code: number | null;
        timedOut: boolean;
        overflow: boolean;
        spawnError: boolean;
    }>;
};
/** Downloads exactly one attachment. gog v0.48.2 buffers its JSON/base64
 * response, so metadata is required and a conservative file limit is enforced. */
export declare function downloadGmailAttachment(o: GmailAttachmentOptions): Promise<{
    localPath: string;
    name: string;
    mimeType: any;
    bytes: number;
    messageId: string;
    attachmentId: string;
}>;
