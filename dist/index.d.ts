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
export declare function validate(c?: Config): {
    gogBinary?: string;
    gogHome?: string;
    keyringPassword?: string;
    oauthClient: string;
    allowedAccounts: string[];
    serviceAccess: Readonly<ServiceAccess>;
    oauthServices: readonly ("admin" | "ads" | "adsense" | "analytics" | "appscript" | "calendar" | "chat" | "classroom" | "contacts" | "docs" | "drive" | "driveactivity" | "drivelabels" | "forms" | "gmail" | "groups" | "keep" | "meet" | "people" | "photos" | "photospicker" | "searchconsole" | "sheets" | "sites" | "slides" | "tasks" | "youtube")[];
    scopeArgv: readonly string[];
    publicOrigin: string;
    timeoutMs: number;
    maxOutputBytes: number;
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
export declare function run(bin: string, args: string[], cfg: ReturnType<typeof validate>): Promise<Run>;
export declare const writeArgv: {
    gmailSend: (to: string, subject: string, body: string, account: string, cc?: string, bcc?: string) => string[];
    gmailDraftCreate: (to: string, subject: string, body: string, account: string, cc?: string, bcc?: string) => string[];
};
export declare const readArgv: {
    authStatus: (account: string) => string[];
    gmailSearch: (query: string, account: string) => string[];
    calendarEvents: (calendar: string, from: string, to: string, account: string) => string[];
    driveSearch: (query: string, account: string) => string[];
    sheetsGet: (spreadsheet: string, range: string, account: string) => string[];
    docsGet: (document: string, account: string) => string[];
    contactsSearch: (query: string, account: string) => string[];
    peopleSearch: (query: string, account: string) => string[];
    tasksList: (tasklist: string, account: string) => string[];
    meetGet: (meetingCode: string, account: string) => string[];
    driveActivityQuery: (query: string, account: string) => string[];
    chatSpaces: (account: string) => string[];
    chatMessages: (space: string, account: string) => string[];
    chatThread: (space: string, thread: string, account: string) => string[];
};
declare const entry: {
    id: string;
    name: string;
    description: string;
    register(api: OpenClawPluginApi): void;
};
export default entry;
