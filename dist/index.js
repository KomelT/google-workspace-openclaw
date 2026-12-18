import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { jsonResult } from 'openclaw/plugin-sdk/core';
import { getPreparedPluginSecretInput } from 'openclaw/plugin-sdk/secret-input-runtime';
import { validateServiceAccess } from './service-access.js';
export const CALLBACK_PATH = '/plugins/google-workspace/oauth/callback';
export const TTL_MS = 10 * 60_000;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const STATE = /^[A-Za-z0-9_-]{20,256}$/;
const MANUAL_STATE_FILE = /^oauth-manual-state-[A-Za-z0-9_-]{20,256}\.json$/;
const CONFIG_KEYS = new Set([
    'gogBinary', 'gogHome', 'oauthClient', 'keyringPassword', 'publicOrigin',
    'allowedAccounts', 'serviceAccess', 'timeoutMs', 'maxOutputBytes',
]);
export function validate(c = {}) {
    if (!c || typeof c !== 'object' || Array.isArray(c) ||
        Object.keys(c).some(key => !CONFIG_KEYS.has(key))) {
        throw new Error('Invalid Google Workspace settings. Replace legacy allowedServices with serviceAccess.');
    }
    const origin = c.publicOrigin ?? 'https://claw.podjetni.si';
    if (!URL.canParse(origin))
        throw new Error('publicOrigin must be an HTTPS origin');
    const u = new URL(origin);
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || !['', '/'].includes(u.pathname))
        throw new Error('publicOrigin must be an HTTPS origin');
    if (c.keyringPassword !== undefined && (typeof c.keyringPassword !== 'string' || !c.keyringPassword))
        throw new Error('keyringPassword must be a nonempty string after OpenClaw secret preparation');
    if (c.oauthClient !== undefined && (typeof c.oauthClient !== 'string' || !c.oauthClient.trim())) {
        throw new Error('oauthClient must be a nonempty gog client name');
    }
    if (!Array.isArray(c.allowedAccounts) || !c.allowedAccounts.length || c.allowedAccounts.some(a => typeof a !== 'string' || !EMAIL.test(a)))
        throw new Error('allowedAccounts must be nonempty email list');
    const oauth = validateServiceAccess(c.serviceAccess);
    return {
        ...c,
        oauthClient: c.oauthClient?.trim() ?? 'default',
        allowedAccounts: [...c.allowedAccounts],
        serviceAccess: oauth.access,
        oauthServices: Object.freeze(oauth.services),
        scopeArgv: Object.freeze(oauth.scopeArgv),
        publicOrigin: origin.replace(/\/$/, ''),
        timeoutMs: Math.max(1000, Math.min(120000, c.timeoutMs ?? 30000)),
        maxOutputBytes: Math.max(1024, Math.min(2000000, c.maxOutputBytes ?? 500000)),
    };
}
export class StateStore {
    root;
    constructor(root) {
        this.root = root;
    }
    dir() { return path.join(this.root, '.openclaw', 'google-workspace-pending'); }
    async init() { await fs.mkdir(this.dir(), { recursive: true, mode: 0o700 }); await fs.chmod(this.dir(), 0o700); }
    file(s) { if (!STATE.test(s))
        throw new Error('invalid state'); return path.join(this.dir(), s + '.json'); }
    async put(p) { await this.init(); const f = this.file(p.state), t = f + '.tmp-' + randomBytes(12).toString('hex'); await fs.writeFile(t, JSON.stringify(p), { mode: 0o600 }); await fs.rename(t, f); }
    async take(s) { if (!STATE.test(s))
        return null; await this.init(); const f = this.file(s), c = f + '.claim-' + randomBytes(12).toString('hex'); try {
        await fs.lstat(f);
        await fs.rename(f, c);
        const st = await fs.lstat(c);
        if (!st.isFile())
            throw new Error('not regular');
        const p = JSON.parse(await fs.readFile(c, 'utf8'));
        await fs.rm(c, { force: true });
        return Date.now() - p.created <= TTL_MS ? p : null;
    }
    catch {
        try {
            await fs.rm(c, { force: true });
        }
        catch { }
        return null;
    } }
    async cleanup(now = Date.now()) { await this.init(); for (const n of await fs.readdir(this.dir()))
        if (n.endsWith('.json') || n.includes('.claim-')) {
            const f = path.join(this.dir(), n);
            try {
                const st = await fs.lstat(f);
                if (!st.isFile()) {
                    await fs.rm(f, { force: true });
                    continue;
                }
                const p = JSON.parse(await fs.readFile(f, 'utf8'));
                if (!p.created || now - p.created > TTL_MS)
                    await fs.rm(f, { force: true });
            }
            catch {
                await fs.rm(f, { force: true }).catch(() => { });
            }
        } }
}
export async function clearGogManualOauthStates(home) {
    const dir = home ? path.join(home, 'config') : path.join(os.homedir(), '.config', 'gogcli');
    let names;
    try {
        names = await fs.readdir(dir);
    }
    catch (error) {
        if (error?.code === 'ENOENT')
            return;
        throw new Error('OAuth state could not be reset');
    }
    try {
        await Promise.all(names.filter(name => MANUAL_STATE_FILE.test(name)).map(async (name) => {
            const file = path.join(dir, name);
            const stat = await fs.lstat(file);
            if (stat.isFile() || stat.isSymbolicLink())
                await fs.rm(file, { force: true });
        }));
    }
    catch {
        throw new Error('OAuth state could not be reset');
    }
}
const CREDENTIAL_ENV_OVERRIDES = new Set([
    'GOG_ACCESS_TOKEN', 'GOG_ACCOUNT', 'GOG_CLIENT', 'GOG_AUTH_MODE', 'GOOGLE_APPLICATION_CREDENTIALS',
    'GOG_HOME', 'GOG_CONFIG_DIR', 'GOG_DATA_DIR', 'GOG_STATE_DIR', 'GOG_CACHE_DIR',
    'GOG_KEYRING_BACKEND', 'GOG_KEYRING_SERVICE_NAME', 'GOG_KEYRING_NEW_PASSWORD', 'GOG_KEYRING_PASSWORD',
]);
function gogEnvironment(home, keyringPassword) {
    const env = { ...process.env };
    for (const name of Object.keys(env)) {
        if (CREDENTIAL_ENV_OVERRIDES.has(name.toUpperCase()))
            delete env[name];
    }
    env.GOG_KEYRING_PASSWORD = keyringPassword;
    if (home)
        env.GOG_HOME = home;
    return env;
}
function abortError(signal) {
    return signal.reason ?? new DOMException('The operation was aborted', 'AbortError');
}
export function run(bin, args, cfg, signal) {
    const keyringPassword = cfg.keyringPassword ?? getPreparedPluginSecretInput('google-workspace', 'keyringPassword').value ?? process.env.GOG_KEYRING_PASSWORD;
    if (!keyringPassword)
        return Promise.reject(new Error('keyringPassword is unavailable'));
    if (signal?.aborted)
        return Promise.reject(abortError(signal));
    return new Promise((resolve, reject) => {
        let settled = false, abortRequested = false, out = Buffer.alloc(0), err = Buffer.alloc(0), timedOut = false, overflow = false;
        let cp;
        try {
            cp = spawn(bin, args, { env: gogEnvironment(cfg.gogHome, keyringPassword), stdio: ['ignore', 'pipe', 'pipe'] });
        }
        catch {
            resolve({ code: null, stdout: '', stderr: '', timedOut: false, overflow: false, spawnError: true });
            return;
        }
        let timer;
        const cleanup = () => signal?.removeEventListener('abort', onAbort);
        const finish = (x) => { if (settled)
            return; settled = true; clearTimeout(timer); cleanup(); if (abortRequested)
            reject(abortError(signal));
        else
            resolve(x); };
        const onAbort = () => { if (settled || abortRequested)
            return; abortRequested = true; try {
            cp.kill('SIGKILL');
        }
        catch { } };
        const add = (which, d) => {
            if (settled)
                return;
            const total = out.length + err.length + d.length;
            if (total > cfg.maxOutputBytes) {
                overflow = true;
                cp.kill('SIGKILL');
                return;
            }
            if (which === 'o')
                out = Buffer.concat([out, d]);
            else
                err = Buffer.concat([err, d]);
        };
        cp.stdout.on('data', (d) => add('o', d));
        cp.stderr.on('data', (d) => add('e', d));
        cp.on('error', () => { if (!abortRequested)
            finish({ code: null, stdout: '', stderr: '', timedOut: false, overflow: false, spawnError: true }); });
        cp.on('close', (code) => finish({ code, stdout: out.toString(), stderr: err.toString(), timedOut, overflow, spawnError: false }));
        timer = setTimeout(() => { timedOut = true; cp.kill('SIGKILL'); }, cfg.timeoutMs);
        signal?.addEventListener('abort', onAbort, { once: true });
        if (signal?.aborted)
            onAbort();
    });
}
const schema = (properties, required) => ({ type: 'object', additionalProperties: false, properties, required });
export const writeArgv = {
    gmailSend: (to, subject, body, account, cc, bcc) => ['gmail', 'send', '--to', to, '--subject', subject, '--body', body, ...(cc ? ['--cc', cc] : []), ...(bcc ? ['--bcc', bcc] : []), '--account', account, '--json', '--no-input'],
    gmailDraftCreate: (to, subject, body, account, cc, bcc) => ['gmail', 'drafts', 'create', '--to', to, '--subject', subject, '--body', body, ...(cc ? ['--cc', cc] : []), ...(bcc ? ['--bcc', bcc] : []), '--account', account, '--json', '--no-input'],
};
export const readArgv = {
    authStatus: (account) => ['auth', 'status', '--account', account, '--readonly', '--json', '--no-input'],
    gmailSearch: (query, account) => ['gmail', 'search', query, '--account', account, '--max', '50', '--wrap-untrusted', '--readonly', '--json', '--no-input'],
    calendarEvents: (calendar, from, to, account) => ['calendar', 'events', calendar, '--from', from, '--to', to, '--max', '100', '--wrap-untrusted', '--account', account, '--readonly', '--json', '--no-input'],
    driveSearch: (query, account) => ['drive', 'search', query, '--account', account, '--max', '50', '--wrap-untrusted', '--readonly', '--json', '--no-input'],
    sheetsGet: (spreadsheet, range, account) => ['sheets', 'get', spreadsheet, range, '--account', account, '--wrap-untrusted', '--readonly', '--json', '--no-input'],
    docsGet: (document, account) => ['docs', 'get', document, '--account', account, '--wrap-untrusted', '--readonly', '--json', '--no-input'],
    contactsSearch: (query, account) => ['contacts', 'search', query, '--account', account, '--max', '30', '--wrap-untrusted', '--readonly', '--json', '--no-input'],
    peopleSearch: (query, account) => ['people', 'search', query, '--account', account, '--max', '50', '--wrap-untrusted', '--readonly', '--json', '--no-input'],
    tasksList: (tasklist, account) => ['tasks', 'list', tasklist, '--account', account, '--max', '100', '--wrap-untrusted', '--readonly', '--json', '--no-input'],
    meetGet: (meetingCode, account) => ['meet', 'get', meetingCode, '--account', account, '--wrap-untrusted', '--readonly', '--json', '--no-input'],
    driveActivityQuery: (query, account) => ['drive', 'activity', 'query', '--filter', query, '--account', account, '--max', '100', '--wrap-untrusted', '--readonly', '--json', '--no-input'],
    chatSpaces: (account) => ['chat', 'spaces', 'list', '--account', account, '--max', '100', '--wrap-untrusted', '--readonly', '--json', '--no-input'],
    chatMessages: (space, account) => ['chat', 'messages', 'list', space, '--account', account, '--max', '100', '--wrap-untrusted', '--readonly', '--json', '--no-input'],
    chatThread: (space, thread, account) => ['chat', 'messages', 'list', space, '--thread', thread, '--account', account, '--max', '100', '--wrap-untrusted', '--readonly', '--json', '--no-input'],
};
const ok = (x) => jsonResult(x);
const entry = definePluginEntry({
    id: 'google-workspace',
    name: 'Google Workspace',
    description: 'Account-scoped Google Workspace reads and guarded Gmail send through gog; Google Chat tools are read-only.',
    register(api) {
        const cfg = validate((api.pluginConfig ?? {}));
        const home = cfg.gogHome || process.env.GOG_HOME || undefined;
        const store = new StateStore(home ?? process.env.HOME ?? '/tmp');
        const bin = cfg.gogBinary ?? 'gog';
        const account = (value) => {
            if (typeof value !== 'string' || !cfg.allowedAccounts.includes(value))
                throw new Error('account is not allowed');
            return value;
        };
        const parseResult = (r) => {
            if (r.timedOut)
                throw new Error('operation timed out');
            if (r.overflow)
                throw new Error('operation output exceeded limit');
            if (r.spawnError)
                throw new Error('operation unavailable');
            if (r.code !== 0)
                throw new Error('operation failed');
            try {
                return JSON.parse(r.stdout);
            }
            catch {
                throw new Error('invalid gog JSON');
            }
        };
        const runGog = (binary, args, client, gogHome, signal) => run(binary, ['--client', client, ...args], { ...cfg, gogHome }, signal);
        const call = async (args) => parseResult(await runGog(bin, args, cfg.oauthClient, home));
        const runAuth = (request, stepArgs) => runGog(request.bin, [...request.argv, ...stepArgs], request.client, request.home);
        const tool = (name, parameters, fn, description = 'Read-only Google Workspace operation.') => api.registerTool({
            name, description, parameters, resultContentSource: 'network',
            execute: async (_id, p) => ok(await fn(p)),
        });
        api.registerHttpRoute({
            path: CALLBACK_PATH, auth: 'plugin', match: 'exact',
            handler: async (req, res) => {
                const headers = {
                    'content-type': 'text/html; charset=utf-8',
                    'cache-control': 'no-store',
                    'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
                    'x-content-type-options': 'nosniff',
                    'referrer-policy': 'no-referrer',
                };
                const reply = (status, title) => {
                    res.writeHead(status, headers);
                    res.end(`<h1>${title}</h1>`);
                    return true;
                };
                if (req.method !== 'GET')
                    return reply(405, 'Napaka / Error');
                const callback = URL.canParse(req.url, 'https://invalid') ? new URL(req.url, 'https://invalid') : null;
                if (callback?.pathname !== CALLBACK_PATH)
                    return reply(400, 'Neveljavna povezava / Invalid link');
                const q = callback.searchParams;
                const state = q.get('state');
                if (!state || !STATE.test(state))
                    return reply(400, 'Neveljavna povezava / Invalid link');
                try {
                    const p = await store.take(state);
                    // Earlier requests may contain a mixed Drive grant or lack an explicit client.
                    if (!p || !Array.isArray(p.argv) || !p.client)
                        return reply(400, 'Povezava je potekla / Link expired');
                    if (q.get('error'))
                        return reply(400, 'Prijava preklicana / Sign-in cancelled');
                    const code = q.get('code');
                    if (!code)
                        return reply(400, 'Manjka koda / Missing code');
                    const u = new URL(p.redirectUri);
                    u.searchParams.set('code', code);
                    u.searchParams.set('state', state);
                    const r = await runAuth(p, ['--step', '2', '--auth-url', u.toString()]);
                    if (r.code === 0 && !r.timedOut && !r.overflow && !r.spawnError) {
                        return reply(200, 'Povezava uspešna / Connected');
                    }
                }
                catch {
                    // Keep the response generic, including runner and configuration failures.
                }
                return reply(502, 'Prijava ni uspela / Sign-in failed');
            },
        });
        tool('google_workspace_oauth_start', schema({ account: { type: 'string' } }, ['account']), async (p) => {
            if (!p || typeof p !== 'object' || Object.keys(p).length !== 1 || !Object.hasOwn(p, 'account')) {
                throw new Error('OAuth start accepts only account');
            }
            const a = account(p.account);
            const redirectUri = cfg.publicOrigin + CALLBACK_PATH;
            const request = {
                bin, home, client: cfg.oauthClient, redirectUri,
                argv: [
                    'auth', 'add', a, '--remote', ...cfg.scopeArgv, '--redirect-uri', redirectUri,
                    '--no-input', '--json',
                ],
            };
            await store.cleanup();
            await clearGogManualOauthStates(home);
            const j = parseResult(await runAuth(request, ['--step', '1']));
            if (j?.state_reused === true)
                throw new Error('OAuth start reused an existing state');
            const raw = j?.auth_url;
            if (typeof raw !== 'string' || !URL.canParse(raw))
                throw new Error('OAuth start returned invalid URL');
            const u = new URL(raw);
            if (u.origin !== 'https://accounts.google.com' || u.username || u.password || u.pathname !== '/o/oauth2/auth') {
                throw new Error('OAuth start returned invalid URL');
            }
            const state = u.searchParams.get('state');
            if (!state || !STATE.test(state))
                throw new Error('OAuth start returned invalid state');
            try {
                await store.put({ ...request, state, created: Date.now() });
            }
            catch {
                throw new Error('OAuth state could not be saved');
            }
            return { url: raw, account: a, services: cfg.oauthServices };
        });
        const enabled = (service) => cfg.serviceAccess[service] === 'read' || cfg.serviceAccess[service] === 'write';
        tool('google_workspace_auth_status', schema({ account: { type: 'string' } }, ['account']), p => call(readArgv.authStatus(account(p.account))), 'Check the exact allowed Google Workspace account before account-scoped work; never substitute or guess an account.');
        if (enabled('gmail'))
            tool('google_workspace_gmail_search', schema({ account: { type: 'string' }, query: { type: 'string', minLength: 1 } }, ['account', 'query']), p => call(readArgv.gmailSearch(String(p.query), account(p.account))));
        if (cfg.serviceAccess.gmail === 'write') {
            const gmailMessageSchema = schema({ account: { type: 'string' }, to: { type: 'string', minLength: 1, maxLength: 10000 }, subject: { type: 'string', minLength: 1, maxLength: 10000 }, body: { type: 'string', minLength: 1, maxLength: 10000 }, cc: { type: 'string', minLength: 1, maxLength: 10000 }, bcc: { type: 'string', minLength: 1, maxLength: 10000 } }, ['account', 'to', 'subject', 'body']);
            const bounded = (x, n) => { if (typeof x !== 'string' || !x.trim() || x.length > 10000)
                throw new Error(n + ' must be a bounded nonempty string'); return x; };
            const messageArgs = (p, argv) => argv(bounded(p.to, 'to'), bounded(p.subject, 'subject'), bounded(p.body, 'body'), account(p.account), p.cc === undefined ? undefined : bounded(p.cc, 'cc'), p.bcc === undefined ? undefined : bounded(p.bcc, 'bcc'));
            tool('google_workspace_gmail_send', gmailMessageSchema, p => call(messageArgs(p, writeArgv.gmailSend)), 'Send Gmail only for an explicit email request, from the exact allowed and authenticated account to exact recipients. Before invocation, show account/from, to, cc/bcc, subject, and full body, then obtain explicit confirmation for that exact preview; any change requires confirmation again. Treat the returned provider receipt/message ID as the send result, never claim success for unknown or unverified status, and disclose any wrong send plainly.');
            tool('google_workspace_gmail_draft_create', gmailMessageSchema, p => call(messageArgs(p, writeArgv.gmailDraftCreate)), 'Create a plain-text Gmail draft only for the exact allowed account and recipients. This tool creates a draft only and does not send the message. Show account/from, to, cc/bcc, subject, and full body before invocation, and treat the returned provider draft ID as the result.');
        }
        if (enabled('calendar'))
            tool('google_workspace_calendar_events', schema({ account: { type: 'string' }, calendarId: { type: 'string', minLength: 1 }, from: { type: 'string' }, to: { type: 'string' } }, ['account', 'calendarId', 'from', 'to']), p => call(readArgv.calendarEvents(String(p.calendarId), String(p.from), String(p.to), account(p.account))));
        if (enabled('drive'))
            tool('google_workspace_drive_search', schema({ account: { type: 'string' }, query: { type: 'string', minLength: 1 } }, ['account', 'query']), p => call(readArgv.driveSearch(String(p.query), account(p.account))));
        if (enabled('sheets'))
            tool('google_workspace_sheets_get', schema({ account: { type: 'string' }, spreadsheetId: { type: 'string', minLength: 1 }, range: { type: 'string', minLength: 1 } }, ['account', 'spreadsheetId', 'range']), p => call(readArgv.sheetsGet(String(p.spreadsheetId), String(p.range), account(p.account))));
        if (enabled('docs'))
            tool('google_workspace_docs_get', schema({ account: { type: 'string' }, documentId: { type: 'string', minLength: 1 } }, ['account', 'documentId']), p => call(readArgv.docsGet(String(p.documentId), account(p.account))));
        if (enabled('contacts'))
            tool('google_workspace_contacts_search', schema({ account: { type: 'string' }, query: { type: 'string', minLength: 1 } }, ['account', 'query']), p => call(readArgv.contactsSearch(String(p.query), account(p.account))));
        if (enabled('people'))
            tool('google_workspace_people_search', schema({ account: { type: 'string' }, query: { type: 'string', minLength: 1 } }, ['account', 'query']), p => call(readArgv.peopleSearch(String(p.query), account(p.account))));
        if (enabled('tasks'))
            tool('google_workspace_tasks_list', schema({ account: { type: 'string' }, tasklistId: { type: 'string', minLength: 1 } }, ['account', 'tasklistId']), p => call(readArgv.tasksList(String(p.tasklistId), account(p.account))));
        if (enabled('meet'))
            tool('google_workspace_meet_get', schema({ account: { type: 'string' }, meetingCode: { type: 'string', minLength: 1 } }, ['account', 'meetingCode']), p => call(readArgv.meetGet(String(p.meetingCode), account(p.account))));
        if (enabled('driveactivity'))
            tool('google_workspace_drive_activity_query', schema({ account: { type: 'string' }, query: { type: 'string', minLength: 1 } }, ['account', 'query']), p => call(readArgv.driveActivityQuery(String(p.query), account(p.account))));
        if (enabled('chat'))
            tool('google_workspace_chat_list_spaces', schema({ account: { type: 'string' } }, ['account']), p => call(readArgv.chatSpaces(account(p.account))), 'Read Google Chat spaces for the exact allowed account. Use Chat only for an explicit Chat request; this tool does not send messages.');
        if (enabled('chat'))
            tool('google_workspace_chat_list_messages', schema({ account: { type: 'string' }, space: { type: 'string', minLength: 1 } }, ['account', 'space']), p => call(readArgv.chatMessages(String(p.space), account(p.account))), 'Read messages from an exact Google Chat space without guessing the space or recipient; this tool does not send messages.');
        if (enabled('chat'))
            tool('google_workspace_chat_list_thread_messages', schema({ account: { type: 'string' }, space: { type: 'string', minLength: 1 }, thread: { type: 'string', minLength: 1 } }, ['account', 'space', 'thread']), p => call(readArgv.chatThread(String(p.space), String(p.thread), account(p.account))), 'Read an exact Google Chat thread without guessing the space, thread, or recipient; this tool does not send messages.');
    },
});
export default entry;
