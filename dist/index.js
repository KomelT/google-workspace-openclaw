import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { jsonResult } from 'openclaw/plugin-sdk/core';
import { getPreparedPluginSecretInput } from 'openclaw/plugin-sdk/secret-input-runtime';
export const CALLBACK_PATH = '/plugins/google-workspace/oauth/callback';
export const TTL_MS = 10 * 60_000;
const SERVICES = ['gmail', 'calendar', 'chat', 'classroom', 'drive', 'driveactivity', 'drivelabels', 'docs', 'slides', 'contacts', 'tasks', 'sheets', 'people', 'forms', 'sites', 'meet', 'appscript', 'analytics', 'searchconsole', 'youtube', 'photos', 'adsense', 'ads', 'photospicker'];
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const STATE = /^[A-Za-z0-9_-]{20,256}$/;
export function validate(c = {}) {
    const origin = c.publicOrigin ?? 'https://claw.podjetni.si';
    const u = new URL(origin);
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || !['', '/'].includes(u.pathname))
        throw new Error('publicOrigin must be an HTTPS origin');
    if (c.keyringPassword !== undefined && (typeof c.keyringPassword !== 'string' || !c.keyringPassword))
        throw new Error('keyringPassword must be a nonempty string');
    if (!Array.isArray(c.allowedAccounts) || !c.allowedAccounts.length || c.allowedAccounts.some(a => !EMAIL.test(a)))
        throw new Error('allowedAccounts must be nonempty email list');
    if (!Array.isArray(c.allowedServices) || !c.allowedServices.length || c.allowedServices.some(s => !SERVICES.includes(s)))
        throw new Error('allowedServices must be nonempty');
    return { ...c, publicOrigin: origin.replace(/\/$/, ''), timeoutMs: Math.max(1000, Math.min(120000, c.timeoutMs ?? 30000)), maxOutputBytes: Math.max(1024, Math.min(2000000, c.maxOutputBytes ?? 500000)) };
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
export function run(bin, args, cfg) { const keyringPassword = cfg.keyringPassword ?? getPreparedPluginSecretInput('google-workspace', 'keyringPassword').value ?? process.env.GOG_KEYRING_PASSWORD; if (!keyringPassword)
    return Promise.reject(new Error('keyringPassword is unavailable')); return new Promise(resolve => { let settled = false, out = Buffer.alloc(0), err = Buffer.alloc(0), timedOut = false, overflow = false; let cp; try {
    cp = spawn(bin, args, { env: { ...process.env, GOG_KEYRING_PASSWORD: keyringPassword, ...cfg.gogHome ? { GOG_HOME: cfg.gogHome } : {} }, stdio: ['ignore', 'pipe', 'pipe'] });
}
catch {
    resolve({ code: null, stdout: '', stderr: '', timedOut: false, overflow: false, spawnError: true });
    return;
} const finish = (x) => { if (settled)
    return; settled = true; clearTimeout(timer); resolve(x); }; const add = (which, d) => { if (settled)
    return; const total = out.length + err.length + d.length; if (total > cfg.maxOutputBytes) {
    overflow = true;
    cp.kill('SIGKILL');
    return;
} if (which === 'o')
    out = Buffer.concat([out, d]);
else
    err = Buffer.concat([err, d]); }; cp.stdout.on('data', (d) => add('o', d)); cp.stderr.on('data', (d) => add('e', d)); const timer = setTimeout(() => { timedOut = true; cp.kill('SIGKILL'); }, cfg.timeoutMs); cp.on('error', () => finish({ code: null, stdout: '', stderr: '', timedOut: false, overflow: false, spawnError: true })); cp.on('close', (code) => finish({ code, stdout: out.toString(), stderr: err.toString(), timedOut, overflow, spawnError: false })); }); }
const schema = (properties, required) => ({ type: 'object', additionalProperties: false, properties, required });
export const writeArgv = { gmailSend: (to, subject, body, account, cc, bcc) => ['gmail', 'send', '--to', to, '--subject', subject, '--body', body, ...(cc ? ['--cc', cc] : []), ...(bcc ? ['--bcc', bcc] : []), '--account', account, '--json', '--no-input'], };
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
const entry = definePluginEntry({ id: 'google-workspace', name: 'Google Workspace', description: 'Account-scoped Google Workspace reads and explicit Gmail send through gog.', register(api) {
        const cfg = validate((api.pluginConfig ?? {}));
        const home = cfg.gogHome ?? process.env.HOME ?? '/tmp';
        const store = new StateStore(home);
        const bin = cfg.gogBinary ?? 'gog';
        const account = (x) => { if (typeof x !== 'string' || !cfg.allowedAccounts.includes(x))
            throw new Error('account is not allowed'); return x; };
        const services = (x) => { if (!Array.isArray(x) || !x.length || x.some(s => typeof s !== 'string' || !cfg.allowedServices.includes(s)))
            throw new Error('services are not allowed'); return x; };
        const call = async (args) => { const r = await run(bin, args, cfg); if (r.timedOut)
            throw new Error('operation timed out'); if (r.overflow)
            throw new Error('operation output exceeded limit'); if (r.spawnError)
            throw new Error('operation unavailable'); if (r.code !== 0)
            throw new Error('operation failed'); try {
            return JSON.parse(r.stdout);
        }
        catch {
            throw new Error('invalid gog JSON');
        } };
        const tool = (name, parameters, fn, description = 'Read-only Google Workspace operation.') => api.registerTool({ name, description, parameters, resultContentSource: 'network', execute: async (_id, p) => ok(await fn(p)) });
        api.registerHttpRoute({ path: CALLBACK_PATH, auth: 'plugin', match: 'exact', handler: async (req, res) => { const h = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }; if (req.method !== 'GET') {
                res.writeHead(405, h);
                res.end('<h1>Napaka / Error</h1>');
                return true;
            } const q = new URL(req.url, 'https://invalid').searchParams, s = q.get('state'); if (!s || !STATE.test(s)) {
                res.writeHead(400, h);
                res.end('<h1>Neveljavna povezava / Invalid link</h1>');
                return true;
            } const p = await store.take(s); if (!p) {
                res.writeHead(400, h);
                res.end('<h1>Povezava je potekla / Link expired</h1>');
                return true;
            } if (q.get('error')) {
                res.writeHead(400, h);
                res.end('<h1>Prijava preklicana / Sign-in cancelled</h1>');
                return true;
            } const code = q.get('code'); if (!code) {
                res.writeHead(400, h);
                res.end('<h1>Manjka koda / Missing code</h1>');
                return true;
            } const u = new URL(p.redirectUri); u.searchParams.set('code', code); u.searchParams.set('state', s); const r = await run(bin, ['auth', 'add', p.account, '--remote', '--step', '2', '--auth-url', u.toString(), ...(p.client ? ['--client', p.client] : []), ...(p.home ? ['--home', p.home] : []), '--services', p.services.join(','), '--no-input', '--json'], cfg); const fail = r.code !== 0 || r.timedOut || r.overflow; res.writeHead(fail ? 502 : 200, h); res.end(fail ? '<h1>Prijava ni uspela / Sign-in failed</h1>' : '<h1>Povezava uspešna / Connected</h1>'); return true; } });
        tool('google_workspace_oauth_start', schema({ account: { type: 'string' }, services: { type: 'array', items: { type: 'string', enum: [...SERVICES] }, minItems: 1 } }, ['account', 'services']), async (p) => { const a = account(p.account), ss = services(p.services), redirect = cfg.publicOrigin + CALLBACK_PATH; const j = await call(['auth', 'add', a, '--remote', '--step', '1', '--services', ss.join(','), '--redirect-uri', redirect, ...(cfg.oauthClient ? ['--client', cfg.oauthClient] : []), ...(cfg.gogHome ? ['--home', cfg.gogHome] : []), '--no-input', '--json']); const raw = j?.auth_url; if (typeof raw !== 'string')
            throw new Error('OAuth start returned no URL'); const u = new URL(raw); if (u.protocol !== 'https:' || u.hostname !== 'accounts.google.com' || u.pathname !== '/o/oauth2/auth')
            throw new Error('OAuth start returned invalid URL'); const s = u.searchParams.get('state'); if (!s || !STATE.test(s))
            throw new Error('OAuth start returned invalid state'); await store.put({ state: s, account: a, services: ss, redirectUri: redirect, created: Date.now(), client: cfg.oauthClient, home: cfg.gogHome }); return { url: raw, account: a, services: ss }; });
        tool('google_workspace_auth_status', schema({ account: { type: 'string' } }, ['account']), p => call(readArgv.authStatus(account(p.account))));
        tool('google_workspace_gmail_search', schema({ account: { type: 'string' }, query: { type: 'string', minLength: 1 } }, ['account', 'query']), p => call(readArgv.gmailSearch(String(p.query), account(p.account))));
        tool('google_workspace_gmail_send', schema({ account: { type: 'string' }, to: { type: 'string', minLength: 1, maxLength: 10000 }, subject: { type: 'string', minLength: 1, maxLength: 10000 }, body: { type: 'string', minLength: 1, maxLength: 10000 }, cc: { type: 'string', minLength: 1, maxLength: 10000 }, bcc: { type: 'string', minLength: 1, maxLength: 10000 } }, ['account', 'to', 'subject', 'body']), p => { const bounded = (x, n) => { if (typeof x !== 'string' || !x.trim() || x.length > 10000)
            throw new Error(n + ' must be a bounded nonempty string'); return x; }; return call(writeArgv.gmailSend(bounded(p.to, 'to'), bounded(p.subject, 'subject'), bounded(p.body, 'body'), account(p.account), p.cc === undefined ? undefined : bounded(p.cc, 'cc'), p.bcc === undefined ? undefined : bounded(p.bcc, 'bcc'))); }, 'Explicit Gmail send; invoke only after a complete preview and explicit user confirmation.');
        tool('google_workspace_calendar_events', schema({ account: { type: 'string' }, calendarId: { type: 'string', minLength: 1 }, from: { type: 'string' }, to: { type: 'string' } }, ['account', 'calendarId', 'from', 'to']), p => call(readArgv.calendarEvents(String(p.calendarId), String(p.from), String(p.to), account(p.account))));
        tool('google_workspace_drive_search', schema({ account: { type: 'string' }, query: { type: 'string', minLength: 1 } }, ['account', 'query']), p => call(readArgv.driveSearch(String(p.query), account(p.account))));
        tool('google_workspace_sheets_get', schema({ account: { type: 'string' }, spreadsheetId: { type: 'string', minLength: 1 }, range: { type: 'string', minLength: 1 } }, ['account', 'spreadsheetId', 'range']), p => call(readArgv.sheetsGet(String(p.spreadsheetId), String(p.range), account(p.account))));
        tool('google_workspace_docs_get', schema({ account: { type: 'string' }, documentId: { type: 'string', minLength: 1 } }, ['account', 'documentId']), p => call(readArgv.docsGet(String(p.documentId), account(p.account))));
        tool('google_workspace_contacts_search', schema({ account: { type: 'string' }, query: { type: 'string', minLength: 1 } }, ['account', 'query']), p => call(readArgv.contactsSearch(String(p.query), account(p.account))));
        tool('google_workspace_people_search', schema({ account: { type: 'string' }, query: { type: 'string', minLength: 1 } }, ['account', 'query']), p => call(readArgv.peopleSearch(String(p.query), account(p.account))));
        tool('google_workspace_tasks_list', schema({ account: { type: 'string' }, tasklistId: { type: 'string', minLength: 1 } }, ['account', 'tasklistId']), p => call(readArgv.tasksList(String(p.tasklistId), account(p.account))));
        tool('google_workspace_meet_get', schema({ account: { type: 'string' }, meetingCode: { type: 'string', minLength: 1 } }, ['account', 'meetingCode']), p => call(readArgv.meetGet(String(p.meetingCode), account(p.account))));
        tool('google_workspace_drive_activity_query', schema({ account: { type: 'string' }, query: { type: 'string', minLength: 1 } }, ['account', 'query']), p => call(readArgv.driveActivityQuery(String(p.query), account(p.account))));
        tool('google_workspace_chat_list_spaces', schema({ account: { type: 'string' } }, ['account']), p => call(readArgv.chatSpaces(account(p.account))));
        tool('google_workspace_chat_list_messages', schema({ account: { type: 'string' }, space: { type: 'string', minLength: 1 } }, ['account', 'space']), p => call(readArgv.chatMessages(String(p.space), account(p.account))));
        tool('google_workspace_chat_list_thread_messages', schema({ account: { type: 'string' }, space: { type: 'string', minLength: 1 }, thread: { type: 'string', minLength: 1 } }, ['account', 'space', 'thread']), p => call(readArgv.chatThread(String(p.space), String(p.thread), account(p.account))));
    } });
export default entry;
