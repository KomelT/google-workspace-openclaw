import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,chmod,readFile,rm} from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
import entry,{CALLBACK_PATH,validate} from '../dist/index.js';
const HERE=path.dirname(fileURLToPath(import.meta.url));
const ROOT=path.resolve(HERE,'..');
const SKILL_ROOT=path.resolve(ROOT,'../../skill-repos/google-workspace-gog');
const A='owner@example.com';
async function fx(){
  const d=await mkdtemp(path.join(os.tmpdir(),'gw-'));
  const l=path.join(d,'argv.log'),s=path.join(d,'gog-stub.cjs');
  const script=`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path'),a=process.argv.slice(2);
fs.appendFileSync(path.join(process.env.GOG_HOME,'argv.log'),JSON.stringify(a)+'\\n');
if(a[0]==='auth'&&a[1]==='add'&&a.includes('--step')&&a[a.indexOf('--step')+1]==='1') console.log(JSON.stringify({auth_url:'https://accounts.google.com/o/oauth2/auth?state='+'S'.repeat(32)+'&client_id=x'}));
else if(fs.existsSync(path.join(process.env.GOG_HOME,'FAIL'))) process.exit(2);
else console.log(JSON.stringify({ok:true,args:a}));
`;
  await writeFile(s,script);await chmod(s,0o755);
  const ts=[],api={pluginConfig:{gogBinary:s,gogHome:d,publicOrigin:'https://example.test',keyringPassword:'test-pass',allowedAccounts:[A],allowedServices:['gmail','calendar','drive'],oauthClient:'client-name'},registerTool:x=>ts.push(x),registerHttpRoute:x=>api.route=x};
  entry.register(api);return {d,l,ts,r:api.route};
}
async function av(f){try{return (await readFile(f.l,'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse)}catch(e){if(e?.code==='ENOENT')return [];throw e}}
async function rq(r,u,m='GET'){let o={};const z={writeHead:(s,h)=>Object.assign(o,{status:s,headers:h}),end:b=>o.body=b};return {ret:await r.handler({method:m,url:u},z),...o}}
const names=['google_workspace_oauth_start','google_workspace_auth_status','google_workspace_gmail_search','google_workspace_calendar_events','google_workspace_drive_search','google_workspace_sheets_get','google_workspace_docs_get','google_workspace_contacts_search','google_workspace_people_search','google_workspace_tasks_list','google_workspace_meet_get','google_workspace_drive_activity_query','google_workspace_chat_list_spaces','google_workspace_chat_list_messages','google_workspace_chat_list_thread_messages'];
test('entry loads',()=>{assert.equal(entry.id,'google-workspace');assert.equal(typeof entry.register,'function')});
test('five tools',async()=>assert.deepEqual((await fx()).ts.map(x=>x.name),names));
test('manifest parity',async()=>{const f=await fx(),m=JSON.parse(await readFile(path.join(ROOT,'openclaw.plugin.json')));assert.equal(m.id,entry.id);assert.deepEqual(f.ts.map(x=>x.name),names)});
test('route exact auth match',async()=>{const f=await fx();assert.deepEqual([f.r.path,f.r.auth,f.r.match],[CALLBACK_PATH,'plugin','exact'])});
test('network provenance',async()=>assert.ok((await fx()).ts.every(x=>x.resultContentSource==='network')));
test('oauth URL state',async()=>{const f=await fx(),x=await f.ts[0].execute('x',{account:A,services:['gmail']});assert.match(x.content[0].text,/accounts.google.com/);assert.match(x.content[0].text,/S{32}/)});
test('oauth argv',async()=>{const f=await fx();await f.ts[0].execute('x',{account:A,services:['gmail']});assert.deepEqual((await av(f))[0],['auth','add',A,'--remote','--step','1','--services','gmail','--redirect-uri','https://example.test'+CALLBACK_PATH,'--client','client-name','--home',f.d,'--readonly','--no-input','--json'])});
test('host/path/state invalid response',async()=>{const f=await fx();let x=await rq(f.r,CALLBACK_PATH+'?state=bad');assert.equal(x.status,400);x=await rq(f.r,'/wrong?state=bad');assert.equal(x.status,400)});
test('account denial before subprocess',async()=>{const f=await fx();await assert.rejects(f.ts[0].execute('x',{account:'bad@example.com',services:['gmail']}));assert.equal((await av(f)).length,0)});
test('service denial before subprocess',async()=>{const f=await fx();await assert.rejects(f.ts[0].execute('x',{account:A,services:['chat']}));assert.equal((await av(f)).length,0)});
test('auth status argv/result',async()=>{const f=await fx(),x=await f.ts[1].execute('x',{account:A});assert.match(x.content[0].text,/ok/);assert.deepEqual((await av(f))[0],['auth','status','--account',A,'--readonly','--json','--no-input'])});
test('gmail argv/result',async()=>{const f=await fx(),x=await f.ts[2].execute('x',{account:A,query:'q'});assert.match(x.content[0].text,/ok/);assert.deepEqual((await av(f))[0],['gmail','search','q','--account',A,'--max','50','--wrap-untrusted','--readonly','--json','--no-input'])});
test('calendar argv/result',async()=>{const f=await fx(),x=await f.ts[3].execute('x',{account:A,calendarId:'primary',from:'a',to:'b'});assert.match(x.content[0].text,/ok/);assert.deepEqual((await av(f))[0],['calendar','events','primary','--from','a','--to','b','--max','100','--wrap-untrusted','--account',A,'--readonly','--json','--no-input'])});
test('drive argv/result',async()=>{const f=await fx(),x=await f.ts[4].execute('x',{account:A,query:'q'});assert.match(x.content[0].text,/ok/);assert.deepEqual((await av(f))[0],['drive','search','q','--account',A,'--max','50','--wrap-untrusted','--readonly','--json','--no-input'])});
test('wrong method true no consume',async()=>{const f=await fx();await f.ts[0].execute('x',{account:A,services:['gmail']});assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32),'POST')).ret,true);assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&code=c')).status,200)});
test('error consumes once',async()=>{const f=await fx();await f.ts[0].execute('x',{account:A,services:['gmail']});assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&error=x')).status,400);assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&code=c')).status,400)});
test('missing code consumes',async()=>{const f=await fx();await f.ts[0].execute('x',{account:A,services:['gmail']});assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32))).status,400);assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&code=c')).status,400)});
test('success headers step2 argv',async()=>{const f=await fx();await f.ts[0].execute('x',{account:A,services:['gmail']});const x=await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&code=c');assert.equal(x.ret,true);assert.equal(x.status,200);assert.equal(x.headers['cache-control'],'no-store');assert.deepEqual((await av(f))[1],['auth','add',A,'--remote','--step','2','--auth-url','https://example.test'+CALLBACK_PATH+'?code=c&state='+'S'.repeat(32),'--client','client-name','--home',f.d,'--services','gmail','--readonly','--no-input','--json'])});
test('step2 failure',async()=>{const f=await fx();await writeFile(path.join(f.d,'FAIL'),'1');try{await f.ts[0].execute('x',{account:A,services:['gmail']});assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&code=c')).status,502)}finally{await rm(path.join(f.d,'FAIL'),{force:true})}});
test('replay rejection',async()=>{const f=await fx();await f.ts[0].execute('x',{account:A,services:['gmail']});await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&code=c');assert.equal((await rq(f.r,CALLBACK_PATH+'?state='+'S'.repeat(32)+'&code=c')).status,400)});
test('config validation',async()=>{const c=JSON.parse(await readFile(path.join(ROOT,'config.example.json'),'utf8'));c.keyringPassword='test-pass';assert.doesNotThrow(()=>validate(c))});
test('metadata',async()=>{const p=JSON.parse(await readFile(path.join(ROOT,'package.json')));assert.equal(p.name,'@podjetni-si/google-workspace');assert.equal(p.openclaw.extensions[0],'./dist/index.js')});
test('skill byte identity/frontmatter',async()=>{const a=await readFile(path.join(SKILL_ROOT,'SKILL.md')),b=await readFile(path.join(ROOT,'skills/google-workspace-gog/SKILL.md'));assert.deepEqual(a,b);assert.match(a.toString(),/^---\nname: google-workspace-gog\n/)});
test('schemas strict',async()=>{const f=await fx();assert.equal(f.ts[0].parameters.additionalProperties,false);assert.equal(f.ts[1].parameters.additionalProperties,false)});
test('security headers',async()=>{const f=await fx(),x=await rq(f.r,CALLBACK_PATH);assert.equal(x.headers['x-content-type-options'],'nosniff');assert.equal(x.headers['content-security-policy'],"default-src 'none'; frame-ancestors 'none'")});
test('config allowlist shape',async()=>{const c=JSON.parse(await readFile(path.join(ROOT,'config.example.json')));assert.ok(c.allowedAccounts.length);assert.deepEqual(c.allowedServices,['gmail','calendar','chat','classroom','drive','driveactivity','drivelabels','docs','slides','contacts','tasks','sheets','people','forms','sites','meet','appscript','analytics','searchconsole','youtube','photos','adsense','ads','photospicker'])});
test('callback returns true invalid',async()=>{const f=await fx();assert.equal((await rq(f.r,CALLBACK_PATH+'?state=bad')).ret,true)});
test('callback headers content type',async()=>{const f=await fx(),x=await rq(f.r,CALLBACK_PATH);assert.match(x.headers['content-type'],/text\/html/)});
test('callback no-store',async()=>{const f=await fx(),x=await rq(f.r,CALLBACK_PATH);assert.equal(x.headers['cache-control'],'no-store')});
test('all three services accepted',async()=>{const f=await fx();const x=await f.ts[0].execute('x',{account:A,services:['gmail','calendar','drive']});assert.match(x.content[0].text,/accounts.google.com/)});
test('fixed callback constant',()=>assert.equal(CALLBACK_PATH,'/plugins/google-workspace/oauth/callback'));
test('tool descriptions present',async()=>assert.ok((await fx()).ts.every(x=>x.description)));
test('manifest skill path',async()=>assert.deepEqual(JSON.parse(await readFile(path.join(ROOT,'openclaw.plugin.json'))).skills,['./skills/google-workspace-gog']));
test('origin validation',()=>assert.throws(()=>validate({publicOrigin:'http://x',keyringPassword:'test-pass',allowedAccounts:[A],allowedServices:['gmail']})));
