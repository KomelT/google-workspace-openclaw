export declare const MAX_DOWNLOAD_BYTES: number;
export declare const MAX_DOWNLOAD_ITEMS = 10000;
export declare const MAX_DOWNLOAD_DEPTH = 32;
export declare const MAX_DOWNLOAD_PAGES = 100;
export declare const DRIVE_NATIVE_EXPORTS: {
    readonly 'application/vnd.google-apps.document': {
        readonly format: "md";
        readonly mediaType: "text/markdown";
        readonly extension: ".md";
    };
    readonly 'application/vnd.google-apps.spreadsheet': {
        readonly format: "xlsx";
        readonly mediaType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        readonly extension: ".xlsx";
    };
    readonly 'application/vnd.google-apps.presentation': {
        readonly format: "pptx";
        readonly mediaType: "application/vnd.openxmlformats-officedocument.presentationml.presentation";
        readonly extension: ".pptx";
    };
};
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
    readonly downloadRoot: string;
    readonly readMetadata: (id: string, account: string, signal?: AbortSignal) => Promise<unknown>;
    readonly listChildren: (id: string, account: string, pageToken?: string, signal?: AbortSignal, driveId?: string) => Promise<unknown>;
    readonly download: (argv: readonly string[], signal?: AbortSignal, limitBytes?: number) => Promise<DriveDownloadRun>;
    readonly signal?: AbortSignal;
};
/**
 * Downloads only into the administrator-configured root. The CLI writes to a
 * staging directory; source sizes are rejected before transfer when available,
 * and the provider callback must enforce the remaining byte budget during
 * transfer. The resulting file is checked before the local artifact is
 * returned.
 */
export declare function downloadDriveSelection(options: DriveDownloadOptions): Promise<{
    fileId: string;
    name: string;
    kind: string;
    localPath: string;
    items: number;
    bytes: number;
}>;
