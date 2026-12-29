import { type OpenClawPluginApi } from 'openclaw/plugin-sdk/plugin-entry';
import { type ServiceAccess } from './service-access.js';
export declare const CALLBACK_PATH = "/plugins/google-workspace/oauth/callback";
export declare const TTL_MS: number;
export type Config = {
    gogBinary?: string;
    gogHome?: string;
    oauthClient?: string;
    keyringPassword?: string;
    publicOrigin?: string;
    allowedAccounts?: string[];
    serviceAccess?: ServiceAccess;
    timeoutMs?: number;
    maxOutputBytes?: number;
    /** Absolute, administrator-configured directories from which Chat may attach files. */
    attachmentRoots?: string[];
    /** Absolute root for the opt-in Drive download tool. */
    downloadRoot?: string;
    /** Separate administrator opt-in root for Gmail attachment downloads. */
    gmailAttachmentDownloadRoot?: string;
};
type AuthRequest = {
    readonly bin: string;
    readonly argv: readonly string[];
    readonly client: string;
    readonly redirectUri: string;
    readonly home?: string;
};
export type Pending = AuthRequest & {
    readonly state: string;
    readonly created: number;
};
declare function validateSetupConfig(c: Config): {
    gmailAttachmentDownloadRoot?: string;
    downloadRoot?: string;
    oauthClient: string;
    publicOrigin: string | undefined;
    timeoutMs: number;
    maxOutputBytes: number;
    attachmentRoots: string[];
    gogBinary?: string;
    gogHome?: string;
    keyringPassword?: string;
    allowedAccounts?: string[];
    serviceAccess?: ServiceAccess;
};
export declare function validate(c?: Config): {
    allowedAccounts: string[];
    serviceAccess: Readonly<ServiceAccess>;
    oauthServices: readonly ("gmail" | "calendar" | "chat" | "classroom" | "drive" | "driveactivity" | "drivelabels" | "docs" | "slides" | "contacts" | "tasks" | "sheets" | "people" | "forms" | "sites" | "meet" | "appscript" | "analytics" | "searchconsole" | "youtube" | "photos" | "adsense" | "ads" | "photospicker" | "groups" | "keep" | "admin")[];
    scopeArgv: readonly string[];
    gmailAttachmentDownloadRoot?: string;
    downloadRoot?: string;
    oauthClient: string;
    publicOrigin: string | undefined;
    timeoutMs: number;
    maxOutputBytes: number;
    attachmentRoots: string[];
    gogBinary?: string;
    gogHome?: string;
    keyringPassword?: string;
};
export declare class StateStore {
    private readonly root;
    constructor(root: string);
    private dir;
    init(): Promise<void>;
    private file;
    put(p: Pending): Promise<void>;
    take(s: string): Promise<Pending | null>;
    cleanup(now?: number): Promise<void>;
}
export declare function clearGogManualOauthStates(home?: string): Promise<void>;
type Run = {
    code: number | null;
    stdout: string;
    stderr: string;
    timedOut: boolean;
    overflow: boolean;
    spawnError: boolean;
};
export declare function run(bin: string, args: string[], cfg: ReturnType<typeof validateSetupConfig>, signal?: AbortSignal, options?: {
    allowMissingKeyringPassword?: boolean;
}): Promise<Run>;
export declare const writeArgv: {
    gmailSend: (to: string, subject: string, body: string, account: string, cc?: string, bcc?: string) => string[];
    gmailDraftCreate: (to: string, subject: string, body: string, account: string, cc?: string, bcc?: string) => string[];
    calendarCreate: (calendar: string, summary: string, from: string, to: string, account: string, description?: string, location?: string, attendees?: string) => string[];
    calendarUpdate: (calendar: string, event: string, account: string, summary?: string, from?: string, to?: string, description?: string, location?: string) => string[];
    driveMkdir: (name: string, account: string, parent?: string) => string[];
    driveCopy: (fileId: string, name: string, account: string, parent?: string) => string[];
    sheetsUpdate: (spreadsheet: string, range: string, values: string, account: string) => string[];
    docsCreate: (title: string, account: string, parent?: string) => string[];
    docsUpdate: (document: string, text: string, account: string, index?: string, replaceRange?: string) => string[];
    contactsCreate: (given: string, account: string, family?: string, email?: string, phone?: string, org?: string, title?: string, note?: string) => string[];
    tasksAdd: (tasklist: string, title: string, account: string, notes?: string, due?: string, parent?: string) => string[];
    meetCreate: (account: string, access?: string) => string[];
    chatSend: (space: string, text: string | undefined, account: string, thread?: string, attachments?: string[]) => string[];
    slidesCreate: (title: string, account: string) => string[];
    slidesNewSlide: (presentation: string, account: string) => string[];
    formsCreate: (title: string, account: string, description?: string) => string[];
    formsUpdate: (formId: string, account: string, title?: string, description?: string, quiz?: string) => string[];
};
/**
 * Resolve and validate local files immediately before passing them to gog.
 * Both roots and candidates are canonicalized, so a symlink cannot escape an
 * administrator-configured root.  The canonical file path is what gog receives.
 */
export declare function resolveAttachmentPaths(values: unknown, configuredRoots: readonly string[]): Promise<string[]>;
export declare const readArgv: {
    authStatus: (account: string) => string[];
    gmailSearch: (query: string, account: string) => string[];
    calendarEvents: (calendar: string, from: string, to: string, account: string) => string[];
    driveSearch: (query: string, account: string) => string[];
    sheetsGet: (spreadsheet: string, range: string, account: string) => string[];
    docsGet: (document: string, account: string) => string[];
    formsGet: (formId: string, account: string) => string[];
    slidesInfo: (presentation: string, account: string) => string[];
    contactsSearch: (query: string, account: string) => string[];
    peopleSearch: (query: string, account: string) => string[];
    tasksList: (tasklist: string, account: string) => string[];
    meetGet: (meetingCode: string, account: string) => string[];
    driveActivityQuery: (query: string, account: string) => string[];
    chatSpaces: (account: string) => string[];
    chatMessages: (space: string, account: string) => string[];
    chatThread: (space: string, thread: string, account: string) => string[];
};
export type GoogleWorkspaceSetupStatus = {
    executable: {
        status: 'available' | 'missing' | 'unsupported' | 'unavailable';
        version?: string;
    };
    localCredentials: {
        status: 'present' | 'missing' | 'unknown';
        client: string;
    };
    providerAuth: {
        status: 'not_checked';
        account?: string;
        reason: string;
    };
    nextStepCodes: string[];
    ready: boolean;
};
export declare function inspectGoogleWorkspaceSetup(bin: string, client: string, cfg: ReturnType<typeof validateSetupConfig>, account?: string): Promise<GoogleWorkspaceSetupStatus>;
declare const entry: {
    id: string;
    name: string;
    description: string;
    register(api: OpenClawPluginApi): void;
};
export default entry;
