import test, { after } from 'node:test';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,chmod,readFile,rm} from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
import entry,{CALLBACK_PATH,StateStore,clearGogManualOauthStates,validate} from '../dist/index.js';
import { registerChatExtraTools } from '../dist/chat-extra-tools.js';
import { registerCoreExtraTools } from '../dist/core-extra-tools.js';
import { registerSpecialistExtraTools } from '../dist/specialist-extra-tools.js';
const HERE=path.dirname(fileURLToPath(import.meta.url));
const ROOT=path.resolve(HERE,'..');
const A='owner@example.com';
const catalog = 'gmail calendar chat classroom drive driveactivity drivelabels docs slides contacts tasks sheets people forms sites meet appscript analytics searchconsole youtube photos adsense ads photospicker groups keep admin'.split(' ');
const unavailable = new Set(['ads', 'groups', 'keep', 'admin']);
// Compared remote step 1 consent scopes with and without --readonly on gog v0.48.2.
const writable = new Set('gmail calendar chat classroom drive docs slides contacts tasks sheets forms sites meet appscript searchconsole'.split(' '));
const readable = catalog.filter(service => !unavailable.has(service));
const allRead = Object.fromEntries(readable.map(service => [service, 'read']));
const oauthTools = ['google_workspace_oauth_start', 'google_workspace_auth_status'];
const setupTool = 'google_workspace_setup_status';
const tmp = [];
after(async () => Promise.all(tmp.map(dir => rm(dir, { recursive: true, force: true }))));
const overrideNames = [
  'GOG_ACCESS_TOKEN', 'GOG_ACCOUNT', 'GOG_CLIENT', 'GOG_AUTH_MODE', 'GOOGLE_APPLICATION_CREDENTIALS',
  'GOG_CONFIG_DIR', 'GOG_DATA_DIR', 'GOG_STATE_DIR', 'GOG_CACHE_DIR',
  'GOG_KEYRING_BACKEND', 'GOG_KEYRING_SERVICE_NAME', 'GOG_KEYRING_NEW_PASSWORD',
];
async function fx(serviceAccess = { ...allRead, gmail: 'write' }, options = {}){
  const oauthClient = Object.hasOwn(options, 'client') ? options.client : 'client-name';
  const d=await mkdtemp(path.join(os.tmpdir(),'gw-'));
  tmp.push(d);
  const l=path.join(d,'argv.log'),s=path.join(d,'gog-stub.cjs');
  const script=`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path'),argv=process.argv.slice(2), a=argv.slice(2);
const forbidden = new Set(${JSON.stringify([...overrideNames, 'GOG_HOME', 'GOG_KEYRING_PASSWORD'])});
if (Object.keys(process.env).some(name => forbidden.has(name.toUpperCase()) &&
    name !== 'GOG_HOME' && name !== 'GOG_KEYRING_PASSWORD') ||
    !process.env.PATH || !process.env.GOG_KEYRING_PASSWORD) process.exit(3);
fs.appendFileSync(path.join(process.env.GOG_HOME,'argv.log'),JSON.stringify(argv)+'\\n');
if(a[0]==='auth'&&a[1]==='add'&&a.includes('--step')&&a[a.indexOf('--step')+1]==='1') {
  const countFile=path.join(process.env.GOG_HOME,'oauth-count'), count=fs.existsSync(countFile)?Number(fs.readFileSync(countFile,'utf8')):0;
  fs.writeFileSync(countFile,String(count+1));
  const state=String.fromCharCode(83+count).repeat(32);
  fs.writeSync(1,JSON.stringify({auth_url:'https://accounts.google.com/o/oauth2/auth?state='+state+'&client_id=x',state_reused:fs.existsSync(path.join(process.env.GOG_HOME,'REUSE'))}));
}
else if(fs.existsSync(path.join(process.env.GOG_HOME,'FAIL'))) {
  fs.writeSync(2,'private gog error with authorization code');
  process.exit(2);
}
else fs.writeSync(1,JSON.stringify({ok:true,args:a}));
`;
  await writeFile(s,script);await chmod(s,0o755);
  const ts=[],api={pluginConfig:{gogBinary:s,publicOrigin:'https://example.test',keyringPassword:randomBytes(16).toString('hex'),allowedAccounts:[A],serviceAccess,downloadRoot:d,gmailAttachmentDownloadRoot:d},registerTool:x=>ts.push(x),registerHttpRoute:x=>api.route=x};
  if (Object.hasOwn(options, 'publicOrigin')) {
    if (options.publicOrigin === undefined) delete api.pluginConfig.publicOrigin;
    else api.pluginConfig.publicOrigin = options.publicOrigin;
  }
  if (oauthClient !== undefined) api.pluginConfig.oauthClient = oauthClient;
  if (options.allowAttachments) api.pluginConfig.attachmentRoots = [d];
  if (!options.useEnvHome) api.pluginConfig.gogHome = d;
  const previous = process.env.GOG_HOME;
  try {
    if (options.useEnvHome) process.env.GOG_HOME = d;
    entry.register(api);
  } finally {
    if (previous === undefined) delete process.env.GOG_HOME;
    else process.env.GOG_HOME = previous;
  }
  return {d,l,ts,r:api.route,config:api.pluginConfig};
}
async function av(f){try{return (await readFile(f.l,'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse)}catch(e){if(e?.code==='ENOENT')return [];throw e}}
async function rq(r,u,m='GET'){let o={};const z={writeHead:(s,h)=>Object.assign(o,{status:s,headers:h}),end:b=>o.body=b};return {ret:await r.handler({method:m,url:u},z),...o}}
const names=['google_workspace_oauth_start','google_workspace_auth_status','google_workspace_gmail_search','google_workspace_gmail_send','google_workspace_gmail_draft_create','google_workspace_gmail_attachment_download','google_workspace_calendar_events','google_workspace_drive_search','google_workspace_drive_download','google_workspace_sheets_get','google_workspace_docs_get','google_workspace_contacts_search','google_workspace_people_search','google_workspace_tasks_list','google_workspace_meet_get','google_workspace_drive_activity_query','google_workspace_chat_list_spaces','google_workspace_chat_list_messages','google_workspace_chat_list_thread_messages'];
const additionalPairs = {
  forms: { read: ['forms_get'], write: ['forms_create', 'forms_update'] },
  slides: { read: ['slides_get'], write: ['slides_create', 'slides_add_blank_slide'] },
  classroom: { read: ['classroom_course_get'], write: ['classroom_course_create'] },
  appscript: { read: ['appscript_project_get'], write: ['appscript_project_create'] },
  searchconsole: { read: ['searchconsole_sites_list', 'searchconsole_sitemaps_list'], write: ['searchconsole_sitemap_submit'] },
  sites: { read: ['sites_get'], write: [] },
};
const qualified = shortNames => shortNames.map(name => `google_workspace_${name}`);
const extraRegistrars = [registerChatExtraTools, registerCoreExtraTools, registerSpecialistExtraTools];
const extraTools = access => {
  const names = [];
  for (const register of extraRegistrars) register(access, () => { throw new Error('registration must not read an account'); },
    async () => { throw new Error('registration must not run a command'); }, name => names.push(name));
  return names;
};
names.push(...qualified(Object.values(additionalPairs).flatMap(pair => pair.read)));
test('entry loads',()=>{assert.equal(entry.id,'google-workspace');assert.equal(typeof entry.register,'function')});
test('all supported tools register when their services are enabled',async()=>assert.deepEqual((await fx()).ts.map(x=>x.name).sort(),[...names, ...extraTools(allRead), setupTool].sort()));
test('manifest plugin ID matches the entry',async()=>{const m=JSON.parse(await readFile(path.join(ROOT,'openclaw.plugin.json')));assert.equal(m.id,entry.id)});
test('route exact auth match',async()=>{const f=await fx();assert.deepEqual([f.r.path,f.r.auth,f.r.match],[CALLBACK_PATH,'plugin','exact'])});
test('network provenance',async()=>assert.ok((await fx()).ts.filter(x=>x.name!==setupTool).every(x=>x.resultContentSource==='network')));
test('oauth URL state',async()=>{const f=await fx(),x=await f.ts[0].execute('x',{account:A}),j=JSON.parse(x.content[0].text);assert.match(j.url,/accounts.google.com/);assert.match(new URL(j.url).searchParams.get('state'),/^[A-Za-z0-9_-]{32}$/)});
test('OAuth start uses only the configured Gateway origin and refuses a missing origin', async () => {
  const unconfigured = await fx({ gmail: 'read' }, { publicOrigin: undefined });
  await assert.rejects(unconfigured.ts[0].execute('x', { account: A }), /Set publicOrigin/);
  assert.deepEqual(await av(unconfigured), []);
  for (const publicOrigin of ['https://workspace-one.example', 'https://workspace-two.example:8443']) {
    const f = await fx({ gmail: 'read' }, { publicOrigin });
    await f.ts[0].execute('x', { account: A });
    const [argv] = await av(f);
    assert.equal(argv[argv.indexOf('--redirect-uri') + 1], publicOrigin + CALLBACK_PATH);
  }
});
test('every OAuth start returns a fresh state',async()=>{
  const f=await fx(), first=JSON.parse((await f.ts[0].execute('x',{account:A})).content[0].text), second=JSON.parse((await f.ts[0].execute('x',{account:A})).content[0].text);
  assert.notEqual(new URL(first.url).searchParams.get('state'),new URL(second.url).searchParams.get('state'));
});
test('OAuth start rejects gog state reuse',async()=>{const f=await fx();await writeFile(path.join(f.d,'REUSE'),'1');await assert.rejects(f.ts[0].execute('x',{account:A}),/reused an existing state/)});
test('manual OAuth cleanup removes only matching state files',async()=>{
  const d=await mkdtemp(path.join(os.tmpdir(),'gw-clean-'));tmp.push(d);const config=path.join(d,'config');
  await import('node:fs/promises').then(x=>x.mkdir(config,{recursive:true}));
  const state=path.join(config,'oauth-manual-state-'+'A'.repeat(32)+'.json'),keep=path.join(config,'config.json');await writeFile(state,'{}');await writeFile(keep,'{}');
  await clearGogManualOauthStates(d);await assert.rejects(readFile(state),{code:'ENOENT'});assert.equal(await readFile(keep,'utf8'),'{}');
});
test('callback returns a generic response for an invalid path, state or URL', async () => {
  const f = await fx();
  for (const url of [CALLBACK_PATH + '?state=bad', '/wrong?state=' + STATE, 'https://[?code=fake-code']) {
    const r = await rq(f.r, url);
    assert.equal(r.status, 400);
    assert.equal(r.body, '<h1>Neveljavna povezava / Invalid link</h1>');
  }
  assert.deepEqual(await av(f), []);
});
test('account denial before subprocess',async()=>{const f=await fx();await assert.rejects(f.ts[0].execute('x',{account:'bad@example.com'}));assert.equal((await av(f)).length,0)});
test('write tools preserve exact account isolation',async()=>{const f=await fx({calendar:'write'});const create=f.ts.find(tool=>tool.name==='google_workspace_calendar_event_create');await assert.rejects(create.execute('x',{account:'other@example.com',calendarId:'primary',summary:'x',from:'a',to:'b'}),/not allowed/);assert.equal((await av(f)).length,0);});
test('auth status argv/result',async()=>{const f=await fx(),x=await f.ts[1].execute('x',{account:A});assert.match(x.content[0].text,/ok/);assert.deepEqual((await av(f))[0],['--client','client-name','auth','status','--account',A,'--readonly','--json','--no-input'])});
test('gmail argv/result',async()=>{const f=await fx(),x=await f.ts[2].execute('x',{account:A,query:'q'});assert.match(x.content[0].text,/ok/);assert.deepEqual((await av(f))[0],['--client','client-name','gmail','search','q','--account',A,'--max','50','--wrap-untrusted','--readonly','--json','--no-input'])});
test('gmail send argv/result',async()=>{const f=await fx(),x=await f.ts[3].execute('x',{account:A,to:'to@example.com',subject:'Subject',body:'Body',cc:'cc@example.com',bcc:'bcc@example.com'});assert.match(x.content[0].text,/ok/);assert.deepEqual((await av(f))[0],['--client','client-name','gmail','send','--to=to@example.com','--subject=Subject','--body=Body','--cc=cc@example.com','--bcc=bcc@example.com',`--account=${A}`,'--json','--no-input'])});
test('gmail draft argv/result and no send',async()=>{const f=await fx(),x=await f.ts[4].execute('x',{account:A,to:'to@example.com',subject:'Subject',body:'Body',cc:'cc@example.com',bcc:'bcc@example.com'});assert.match(x.content[0].text,/ok/);const argv=(await av(f))[0];assert.deepEqual(argv,['--client','client-name','gmail','drafts','create','--to=to@example.com','--subject=Subject','--body=Body','--cc=cc@example.com','--bcc=bcc@example.com',`--account=${A}`,'--json','--no-input']);assert.equal(argv.includes('send'),false)});
test('Chat attachment-only sends require configured roots and pass the exact file to gog', async () => {
  const denied = await fx({ chat: 'write' });
  const send = f => f.ts.find(tool => tool.name === 'google_workspace_chat_send_message');
  const params = { account: A, space: 'spaces/demo' };
  await assert.rejects(send(denied).execute('x', { ...params, attachments: [path.join(denied.d, 'sample.mp4')] }), /disabled/);
  assert.deepEqual(await av(denied), []);
  const allowed = await fx({ chat: 'write' }, { allowAttachments: true });
  const file = path.join(allowed.d, 'sample.pdf');
  await writeFile(file, '%PDF-1.7\n');
  await send(allowed).execute('x', { ...params, attachments: [file] });
  assert.deepEqual(await av(allowed), [[ '--client', 'client-name', 'chat', 'messages', 'send', params.space,
    `--attach=${file}`, `--account=${A}`, '--json', '--no-input' ]]);
});
test('calendar argv/result',async()=>{const f=await fx(),x=await f.ts[5].execute('x',{account:A,calendarId:'primary',from:'a',to:'b'});assert.match(x.content[0].text,/ok/);assert.deepEqual((await av(f))[0],['--client','client-name','calendar','events','primary','--from','a','--to','b','--max','100','--wrap-untrusted','--account',A,'--readonly','--json','--no-input'])});
test('drive argv/result',async()=>{const f=await fx(),x=await f.ts[6].execute('x',{account:A,query:'q'});assert.match(x.content[0].text,/ok/);assert.deepEqual((await av(f))[0],['--client','client-name','drive','search','q','--account',A,'--max','50','--wrap-untrusted','--readonly','--json','--no-input'])});
test('wrong method true no consume',async()=>{const f=await fx();await f.ts[0].execute('x',{account:A});assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32),'POST')).ret,true);assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&code=c')).status,200)});
test('error consumes once',async()=>{const f=await fx();await f.ts[0].execute('x',{account:A});assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&error=x')).status,400);assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&code=c')).status,400)});
test('missing code consumes',async()=>{const f=await fx();await f.ts[0].execute('x',{account:A});assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32))).status,400);assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&code=c')).status,400)});
test('step2 failure',async()=>{const f=await fx();await writeFile(path.join(f.d,'FAIL'),'1');try{await f.ts[0].execute('x',{account:A});const r=await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&code=c');assert.equal(r.status,502);assert.equal(r.body,'<h1>Prijava ni uspela / Sign-in failed</h1>')}finally{await rm(path.join(f.d,'FAIL'),{force:true})}});
test('replay rejection',async()=>{const f=await fx();await f.ts[0].execute('x',{account:A});await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&code=c');assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&code=c')).status,400)});

test('metadata',async()=>{const p=JSON.parse(await readFile(path.join(ROOT,'package.json')));assert.equal(p.name,'@komelt/google-workspace');assert.equal(p.openclaw.extensions[0],'./dist/index.js')});
test('schemas strict',async()=>{const f=await fx();assert.equal(f.ts[0].parameters.additionalProperties,false);assert.equal(f.ts[1].parameters.additionalProperties,false)});
test('security headers',async()=>{const f=await fx(),x=await rq(f.r,CALLBACK_PATH);assert.equal(x.headers['x-content-type-options'],'nosniff');assert.equal(x.headers['content-security-policy'],"default-src 'none'; frame-ancestors 'none'")});
test('callback returns true invalid',async()=>{const f=await fx();assert.equal((await rq(f.r,CALLBACK_PATH+'?state=bad')).ret,true)});
test('callback headers content type',async()=>{const f=await fx(),x=await rq(f.r,CALLBACK_PATH);assert.match(x.headers['content-type'],/text\/html/)});
test('callback no-store',async()=>{const f=await fx(),x=await rq(f.r,CALLBACK_PATH);assert.equal(x.headers['cache-control'],'no-store')});
test('fixed callback constant',()=>assert.equal(CALLBACK_PATH,'/plugins/google-workspace/oauth/callback'));
test('tool descriptions present',async()=>assert.ok((await fx()).ts.every(x=>x.description)));
test('manifest ships the agent skill for setup and later access changes', async () => {
  const manifest = JSON.parse(await readFile(path.join(ROOT, 'openclaw.plugin.json')));
  assert.deepEqual(manifest.skills, ['./skills']);
  const skill = await readFile(path.join(ROOT, manifest.skills[0], 'google-workspace', 'SKILL.md'), 'utf8');
  assert.match(skill, /First use and later changes/);
  assert.match(skill, /plugins\.entries\.google-workspace\.config\.serviceAccess/);
  assert.match(skill, /explicit confirmation/);
  assert.match(skill, /google_workspace_oauth_start/);
});
test('Gmail send description carries routing, preview, confirmation and receipt safeguards',async()=>{
  const send=(await fx()).ts.find(tool=>tool.name==='google_workspace_gmail_send');
  assert.match(send.description,/explicit email request/);
  assert.match(send.description,/exact allowed and authenticated account/);
  assert.match(send.description,/account\/from, to, cc\/bcc, subject, and full body/);
  assert.match(send.description,/confirmation for that exact preview/);
  assert.match(send.description,/provider receipt\/message ID/);
  assert.match(send.description,/wrong send/);
});
test('Gmail draft description states plain-text draft-only no-send behavior',async()=>{const draft=(await fx()).ts.find(tool=>tool.name==='google_workspace_gmail_draft_create');assert.match(draft.description,/plain-text Gmail draft/);assert.match(draft.description,/creates a draft only and does not send/)});
test('Gmail draft validates bounded message fields before subprocess',async()=>{const f=await fx(),draft=f.ts.find(tool=>tool.name==='google_workspace_gmail_draft_create');for(const params of [{account:A,to:' ',subject:'Subject',body:'Body'},{account:A,to:'to@example.com',subject:'Subject',body:'x'.repeat(10001)},{account:'bad@example.com',to:'to@example.com',subject:'Subject',body:'Body'}]) await assert.rejects(draft.execute('x',params),/bounded nonempty string|not allowed/);assert.deepEqual(await av(f),[])});
test('origin validation',()=>assert.throws(()=>validate({publicOrigin:'http://x',keyringPassword:'test-pass',allowedAccounts:[A],serviceAccess:{gmail:'read'}})));

test('OAuth start only accepts account, even without client-side schema enforcement', async () => {
  const f = await fx({ gmail: 'read' });
  assert.deepEqual(f.ts[0].parameters, {
    type: 'object', additionalProperties: false, properties: { account: { type: 'string' } }, required: ['account'],
  });
  for (const extra of [{services: ['gmail']}, {scopes: []}, {mode: 'write'}, {serviceAccess: {gmail: 'write'}}]) {
    await assert.rejects(f.ts[0].execute('x', { account: A, ...extra }), /accepts only account/);
  }
  assert.deepEqual(await av(f), []);
});

const STATE = 'S'.repeat(32);
const REDIRECT = 'https://example.test' + CALLBACK_PATH;
const CALLBACK = CALLBACK_PATH + '?state=' + STATE + '&code=fake-code';
async function assertOAuth(f, scopeArgs, enabled, getCallbackRoute = () => f.r) {
  const r = await f.ts[0].execute('x', { account: A });
  assert.deepEqual(JSON.parse(r.content[0].text).services, enabled);
  const completed = await rq(getCallbackRoute(), CALLBACK);
  assert.equal(completed.status, 200);
  assert.equal(completed.headers['cache-control'], 'no-store');
  const shared = ['--client','client-name','auth','add',A,'--remote',...scopeArgs,'--redirect-uri',REDIRECT,
    '--no-input','--json'];
  assert.deepEqual(await av(f), [
    [...shared, '--step', '1'],
    [...shared, '--step', '2', '--auth-url', REDIRECT + '?code=fake-code&state=' + STATE],
  ]);
}

test('all-read OAuth derives services from settings in catalog order, including services without tools', async () => {
  const f = await fx({ groups: 'off', photospicker: 'read', drive: 'read', gmail: 'read', keep: 'off', admin: 'off' });
  await assertOAuth(f, ['--services','gmail,drive,photospicker','--readonly'], ['gmail','drive','photospicker']);
});

test('Gmail write uses read-send and no wider Gmail scope', async () => {
  await assertOAuth(await fx({ gmail: 'write' }), ['--services','gmail','--gmail-scope','read-send',...extraScopes('gmail.compose')], ['gmail']);
});

test('mixed OAuth persists the exact start policy through callback under different settings', async () => {
  const f = await fx({ calendar: 'read', docs: 'read', gmail: 'write', drive: 'read', photos: 'read' });
  // Mutate the caller's configuration object after registration, then register
  // a fresh callback with a different policy and binary in the same state store.
  f.config.serviceAccess.gmail = 'read';
  const getCallbackRoute = () => {
    let route;
    entry.register({
      pluginConfig: { ...f.config, serviceAccess: { tasks: 'read' }, oauthClient: 'changed',
        publicOrigin: 'https://changed.example', gogBinary: '/some/other/gog' },
      registerTool() {}, registerHttpRoute(r) { route = r; },
    });
    return route;
  };
  await assertOAuth(f, [
    '--services','gmail,drive,photos','--gmail-scope','read-send','--drive-scope','readonly',
    '--photos-scope','readonly','--extra-scopes',
    'https://www.googleapis.com/auth/calendar.readonly,https://www.googleapis.com/auth/documents.readonly,https://www.googleapis.com/auth/gmail.compose',
  ], ['gmail','calendar','drive','docs','photos'], getCallbackRoute);
});

const extraScopes = (...scopes) => ['--extra-scopes', scopes.map(scope => 'https://www.googleapis.com/auth/' + scope).join(',')];

test('OAuth keeps per-service permissions across mixed reads and writes', async () => {
  for (const [access, argv, enabled] of [
    [{ calendar: 'write', drive: 'read' }, ['--services','calendar,drive','--drive-scope','readonly'], ['calendar','drive']],
    [{ gmail: 'read', tasks: 'write' }, ['--services','gmail,tasks','--gmail-scope','readonly'], ['gmail','tasks']],
    [{ docs: 'write', sheets: 'write' }, ['--services','docs,sheets'], ['docs','sheets']],
    [{ slides: 'read', tasks: 'write' }, ['--services','tasks',...extraScopes('presentations.readonly','drive.readonly')], ['slides','tasks']],
    [{ drive: 'write', sites: 'write' }, ['--services','drive,sites'], ['drive','sites']],
  ]) {
    await assertOAuth(await fx(access), argv, enabled);
  }
});

test('mixed OAuth substitutes each probed readonly scope for write-capable presets', () => {
  const { scopeArgv } = validate({ allowedAccounts: [A], serviceAccess: { ...allRead, gmail: 'write' } });
  assert.deepEqual(scopeArgv, [
    '--services', 'gmail,drive,driveactivity,drivelabels,people,sites,analytics,youtube,photos,adsense,photospicker',
    '--gmail-scope', 'read-send', '--drive-scope', 'readonly', '--photos-scope', 'readonly',
    ...extraScopes(
      'calendar.readonly', 'chat.memberships.readonly', 'chat.messages.readonly', 'chat.spaces.readonly', 'chat.users.readstate.readonly',
      'classroom.announcements.readonly', 'classroom.courses.readonly', 'classroom.coursework.me.readonly',
      'classroom.coursework.students.readonly', 'classroom.courseworkmaterials.readonly',
      'classroom.guardianlinks.students.readonly', 'classroom.profile.emails', 'classroom.profile.photos',
      'classroom.rosters.readonly', 'classroom.topics.readonly', 'documents.readonly', 'presentations.readonly',
      'contacts.other.readonly', 'contacts.readonly', 'directory.readonly', 'tasks.readonly', 'spreadsheets.readonly',
      'forms.body.readonly', 'forms.responses.readonly', 'meetings.space.readonly', 'script.deployments.readonly',
      'script.projects.readonly', 'webmasters.readonly', 'gmail.compose',
    ),
  ]);
});

test('People search obtains read-only directory access with the profile scope', () => {
  const extra = (...scopes) => ['--extra-scopes', scopes.map(scope => 'https://www.googleapis.com/auth/' + scope).join(',')];
  assert.deepEqual(validate({ allowedAccounts: [A], serviceAccess: { people: 'read' } }).scopeArgv,
    ['--services','people','--readonly',...extra('directory.readonly')]);
  assert.deepEqual(validate({ allowedAccounts: [A], serviceAccess: { people: 'read', gmail: 'write' } }).scopeArgv,
    ['--services','gmail,people','--gmail-scope','read-send',...extra('directory.readonly','gmail.compose')]);
  assert.deepEqual(validate({ allowedAccounts: [A], serviceAccess: { people: 'read', contacts: 'write' } }).scopeArgv,
    ['--services','contacts,people']);
});

test('a pre-upgrade pending request must start again', async () => {
  const f = await fx({ calendar: 'read' });
  const old = { state: STATE, created: Date.now(), redirectUri: REDIRECT };
  for (const settings of [
    { ...old, account: A, services: ['gmail'] },
    { ...old, bin: f.config.gogBinary, argv: ['auth','add',A,'--services','drive,sites'] },
  ]) {
    await new StateStore(f.d).put(settings);
    assert.equal((await rq(f.r, CALLBACK)).status, 400);
  }
  assert.deepEqual(await av(f), []);
});

test('tool registration respects off, read and write', async () => {
  const registered = async access => (await fx(access)).ts.map(tool => tool.name);
  assert.deepEqual(await registered({ gmail: 'off', calendar: 'off', youtube: 'read' }), [...oauthTools, ...extraTools({ youtube: 'read' }), setupTool]);
   assert.deepEqual(await registered({ gmail: 'read' }), [...oauthTools, 'google_workspace_gmail_search', ...extraTools({ gmail: 'read' }), 'google_workspace_gmail_attachment_download', setupTool]);
  assert.deepEqual(await registered({ gmail: 'write' }),
     [...oauthTools, 'google_workspace_gmail_search', 'google_workspace_gmail_send', 'google_workspace_gmail_draft_create', ...extraTools({ gmail: 'write' }), 'google_workspace_gmail_attachment_download', setupTool]);
  assert.deepEqual(await registered({ chat: 'read', driveactivity: 'read' }),
    [...oauthTools, 'google_workspace_drive_activity_query', 'google_workspace_chat_list_spaces',
      'google_workspace_chat_list_messages', 'google_workspace_chat_list_thread_messages', ...extraTools({ chat: 'read', driveactivity: 'read' }), setupTool]);
  const allWrites = Object.fromEntries([...writable].map(service => [service, 'write']));
  const manifest = JSON.parse(await readFile(path.join(ROOT, 'openclaw.plugin.json')));
  assert.deepEqual((await registered({ ...allRead, ...allWrites })).sort(), [...manifest.contracts.tools].sort());
  const writeByService = {
    gmail: ['gmail_send', 'gmail_draft_create'], calendar: ['calendar_event_create', 'calendar_event_update'],
    chat: ['chat_send_message'], drive: ['drive_folder_create', 'drive_copy'], docs: ['docs_create', 'docs_update'],
    sheets: ['sheets_update'], contacts: ['contacts_create'], tasks: ['tasks_create'], meet: ['meet_create'],
    ...Object.fromEntries(Object.entries(additionalPairs).map(([service, pair]) => [service, pair.write])),
  };
  const gmailWrites = qualified(writeByService.gmail);
  const nonGmailWrites = qualified(Object.entries(writeByService).filter(([service]) => service !== 'gmail').flatMap(([, tools]) => tools));
  assert.deepEqual((await registered({ ...allRead, ...allWrites, gmail: 'read' })).sort(), [...names.filter(name => !gmailWrites.includes(name)), ...nonGmailWrites, ...extraTools({ ...allRead, ...allWrites, gmail: 'read' }), setupTool].sort());
  for (const service of writable) {
    const readTools = await registered({ [service]: 'read' });
    const extraWrites = extraTools({ [service]: 'write' }).filter(name => !readTools.includes(name));
    assert.deepEqual((await registered({ [service]: 'write' })).sort(), [...readTools, ...qualified(writeByService[service] ?? []), ...extraWrites].sort(), service);
  }
});

test('new adapters gate tools in off/read/write and dispatch the expected gog commands', async () => {
  const samples = {
    forms: [
      ['forms_get', { formId: 'form123' }, ['forms', 'get', 'form123'], true],
      ['forms_create', { title: 'Review Form' }, ['forms', 'create', '--title=Review Form'], false],
      ['forms_update', { formId: 'form123', quiz: false }, ['forms', 'update', 'form123', '--quiz=false'], false],
    ],
    slides: [
      ['slides_get', { presentationId: 'deck123' }, ['slides', 'info', 'deck123'], true],
      ['slides_create', { title: 'Review Deck' }, ['slides', 'create', 'Review Deck'], false],
      ['slides_add_blank_slide', { presentationId: 'deck123' }, ['slides', 'new-slide', 'deck123'], false],
    ],
    classroom: [
      ['classroom_course_get', { courseId: 'course123' }, ['classroom', 'courses', 'get', 'course123'], true],
      ['classroom_course_create', { name: 'Course review' }, ['classroom', 'courses', 'create', '--name=Course review', '--state=PROVISIONED'], false],
    ],
    appscript: [
      ['appscript_project_get', { projectId: 'script123' }, ['appscript', 'get', 'script123'], true],
      ['appscript_project_create', { title: 'Review Project' }, ['appscript', 'create', '--title=Review Project'], false],
    ],
    searchconsole: [
      ['searchconsole_sites_list', {}, ['searchconsole', 'sites', 'list'], true],
      ['searchconsole_sitemaps_list', { property: 'sc-domain:example.com' }, ['searchconsole', 'sitemaps', 'list', 'sc-domain:example.com'], true],
      ['searchconsole_sitemap_submit', { property: 'sc-domain:example.com', sitemap: 'https://example.com/sitemap.xml' }, ['searchconsole', 'sitemaps', 'submit', 'sc-domain:example.com', 'https://example.com/sitemap.xml'], false],
    ],
    sites: [
      ['sites_get', { siteId: 'site123' }, ['sites', 'get', 'site123'], true],
    ],
  };
  for (const [service, cases] of Object.entries(samples)) {
    const disabled = await fx({ [service]: 'off', gmail: 'read' });
    const readonly = await fx({ [service]: 'read' });
    const writable = await fx({ [service]: 'write' });
    for (const [shortName, params, command, read] of cases) {
      const [name] = qualified([shortName]);
      assert.ok(!disabled.ts.some(tool => tool.name === name), name);
      assert.equal(readonly.ts.some(tool => tool.name === name), read, name);
      const tool = writable.ts.find(tool => tool.name === name);
      assert.ok(tool, name);
      const before = (await av(writable)).length;
      await assert.rejects(tool.execute('x', { ...params, account: 'different@example.com' }), /account is not allowed/);
      assert.equal((await av(writable)).length, before);
      await tool.execute('x', { ...params, account: A });
      assert.deepEqual((await av(writable)).at(-1), ['--client', 'client-name', ...command, `--account=${A}`, ...(read ? ['--wrap-untrusted', '--readonly'] : []), '--json', '--no-input']);
    }
  }
});

test('manifest covers the complete gog catalog with truthful modes and explicit off defaults', async () => {
  const manifest = JSON.parse(await readFile(path.join(ROOT, 'openclaw.plugin.json')));
  const example = JSON.parse(await readFile(path.join(ROOT, 'config.example.json')));
  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json')));
  const lock = JSON.parse(await readFile(path.join(ROOT, 'package-lock.json')));
  assert.equal(manifest.version, pkg.version);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.equal(Object.hasOwn(manifest.configSchema.properties, 'allowedServices'), false);
  const controls = manifest.configSchema.properties.serviceAccess.properties;
  assert.deepEqual(Object.keys(controls), catalog);
  assert.deepEqual(Object.keys(example.serviceAccess), catalog);
  for (const [service, control] of Object.entries(controls)) {
    assert.ok(control.title && control.description);
    assert.deepEqual(control.enum, unavailable.has(service) ? ['off'] : writable.has(service) ? ['off','read','write'] : ['off','read']);
    assert.equal(control.default, 'off');
    if (['groups', 'keep', 'admin'].includes(service)) {
      assert.equal(control.readOnly, true);
      assert.match(control.description, /service-account.*domain-wide delegation/);
    }
  }
  const enabled = validate({ allowedAccounts: [A], serviceAccess: Object.fromEntries(Object.entries(allRead).reverse()) });
  assert.deepEqual(enabled.oauthServices, readable);
  assert.deepEqual(enabled.scopeArgv, ['--services', readable.join(','), '--readonly']);
});

test('schema and runtime reject unknown, unavailable and misleading service modes', async () => {
  const manifest = JSON.parse(await readFile(path.join(ROOT, 'openclaw.plugin.json')));
  const example = JSON.parse(await readFile(path.join(ROOT, 'config.example.json')));
  const Ajv = createRequire(import.meta.resolve('openclaw/plugin-sdk/plugin-entry'))('ajv');
  const checkSchema = new Ajv().compile(manifest.configSchema);
  assert.ok(checkSchema(example));
  const config = { allowedAccounts: [A] };
  const enabled = { ...config, serviceAccess: { gmail: 'read' } };
  assert.ok(checkSchema(enabled));
  assert.ok(checkSchema({})); // diagnostics only before onboarding
  for (const bad of [
    config, { ...config, serviceAccess: {} }, { ...config, serviceAccess: { gmail: 'off' } },
    { ...enabled, allowedServices: ['gmail'] }, { ...config, allowedServices: ['gmail'] },
    { ...enabled, unknown: true }, { ...config, serviceAccess: ['gmail'] },
    ...[{ unknown: 'read' }, { gmail: 'full' }, { gmail: null },
      ...catalog.filter(service => !writable.has(service)).map(service => ({ [service]: 'write' })),
      ...[...unavailable].map(service => ({ [service]: 'read' })),
    ].map(access => ({ ...config, serviceAccess: { gmail: 'read', ...access } })),
  ]) {
    assert.equal(checkSchema(bad), false, JSON.stringify(bad));
    assert.throws(() => validate(bad));
  }
  for (const service of writable) {
    const configWithWrite = { ...config, serviceAccess: { [service]: 'write' } };
    assert.ok(checkSchema(configWithWrite), service);
    const { scopeArgv } = validate(configWithWrite);
    assert.deepEqual(scopeArgv, ['--services', service, ...(service === 'gmail' ? ['--gmail-scope', 'read-send', '--extra-scopes', 'https://www.googleapis.com/auth/gmail.compose'] : [])]);
  }
  for (const service of ['groups', 'keep', 'admin']) {
    assert.throws(() => validate({ ...config, serviceAccess: { [service]: 'read' } }), /requires service-account auth with domain-wide delegation/);
  }
  assert.throws(() => validate({ ...config, serviceAccess: { ads: 'read' } }), /no read-only OAuth scope/);
});

test('Drive-family services reject every mixed read/write pair and accept uniform modes', async () => {
  const manifest = JSON.parse(await readFile(path.join(ROOT, 'openclaw.plugin.json')));
  const Ajv = createRequire(import.meta.resolve('openclaw/plugin-sdk/plugin-entry'))('ajv');
  const checkSchema = new Ajv().compile(manifest.configSchema);
  const config = { allowedAccounts: [A] };
  const family = ['drive', 'docs', 'slides', 'sheets', 'sites'];

  for (const [readService, writeService] of family.flatMap(read =>
    family.filter(write => write !== read).map(write => [read, write]))) {
    const mixed = { ...config, serviceAccess: { [readService]: 'read', [writeService]: 'write' } };
    assert.equal(checkSchema(mixed), false, `${readService}=read with ${writeService}=write`);
    assert.throws(() => validate(mixed), /share a Drive OAuth scope/);
  }

  for (const mode of ['read', 'write']) {
    const allSameMode = { ...config, serviceAccess: Object.fromEntries(family.map(service => [service, mode])) };
    assert.ok(checkSchema(allSameMode), `schema rejects all-${mode}`);
    assert.doesNotThrow(() => validate(allSameMode), `runtime rejects all-${mode}`);
  }
  for (const service of family) {
    for (const mode of ['read', 'write']) {
      const singleMode = { ...config, serviceAccess: { [service]: mode } };
      assert.ok(checkSchema(singleMode), `schema rejects ${service}=${mode}`);
      assert.doesNotThrow(() => validate(singleMode), `runtime rejects ${service}=${mode}`);
    }
  }
});

test('README covers migration, access changes and messaging safeguards', async () => {
  const readme = await readFile(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /Migration from 0\.1/);
  assert.match(readme, /"allowedServices": \["gmail", "calendar", "drive"\]/);
  assert.match(readme, /"serviceAccess": \{ "gmail": "read", "calendar": "read", "drive": "read" \}/);
  assert.match(readme, /Messaging safeguards/);
  assert.match(readme, /complete preview: account\/from, to, cc\/bcc, subject, and full body/);
  assert.match(readme, /First-time setup and changing access later/);
  assert.match(readme, /openclaw config patch --file workspace-access\.patch\.json --dry-run/);
});
