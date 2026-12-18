/**
 * This is deliberately narrower than gog auth status.  The current gog
 * adapter reports the selected account configuration, not the subject and
 * granted scopes of the credential that made a Drive request.  A future
 * in-process caller must populate this from an authoritative Google response
 * (for example Drive about.get), rather than copying request parameters.
 */
export type VerifiedDriveCredential = {
    readonly identity: string;
    readonly scopes: readonly string[];
};
export type DriveInventoryRead = (argv: readonly string[], signal?: AbortSignal) => Promise<unknown>;
export type DriveInventoryOptions = {
    readonly read: DriveInventoryRead;
    readonly credential?: VerifiedDriveCredential;
    readonly allowedAccounts: readonly string[];
    readonly account: string;
    readonly configuredParentId?: string;
    readonly parentId?: string;
    readonly maxFiles?: number;
    readonly pageToken?: string;
    readonly signal?: AbortSignal;
};
type DriveFile = Record<string, unknown> & {
    id: string;
    parents: string[];
};
/**
 * Internal same-plugin Drive inventory adapter.  It intentionally is not
 * registered as a Gateway method or tool.  Any downstream consumer must remain
 * fail-closed until a caller can provide VerifiedDriveCredential.
 */
export declare function readDriveInventory(options: DriveInventoryOptions): Promise<{
    account: string;
    parentId: string | null;
    query: string;
    files: DriveFile[];
    nextPageToken: string | null;
    incompleteSearch: boolean;
    complete: boolean;
}>;
export {};
