export type DriveDownloadRun = {
    readonly code: number | null;
    readonly timedOut: boolean;
    readonly overflow: boolean;
    readonly spawnError: boolean;
};
export type DriveDownloadOptions = {
    readonly account: string;
    readonly allowedAccounts: readonly string[];
    readonly fileId: unknown;
    readonly name?: unknown;
    readonly mimeType?: unknown;
    readonly readMetadata: (fileId: string, account: string, signal?: AbortSignal) => Promise<unknown>;
    readonly download: (argv: readonly string[], signal?: AbortSignal) => Promise<DriveDownloadRun>;
    readonly signal?: AbortSignal;
};
/**
 * Internal Drive download/export adapter. It is intentionally not registered
 * as a Gateway method or tool. Its provider callbacks are supplied by a
 * same-plugin caller that has already established the credential context.
 */
export declare function downloadDriveFile(options: DriveDownloadOptions): Promise<{
    base64: string;
    bytes: number;
    format: "md" | "xlsx" | "pptx";
    mediaType: "text/markdown" | "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" | "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    requestedMimeType?: string | undefined;
    fileId: string;
    name: string;
    mimeType: string;
} | {
    base64: string;
    bytes: number;
    mediaType: string;
    requestedMimeType?: string | undefined;
    fileId: string;
    name: string;
    mimeType: string;
}>;
