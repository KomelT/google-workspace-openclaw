import test from 'node:test'; import assert from 'node:assert/strict'; import {validate,StateStore,readArgv,writeArgv,run,resolveAttachmentPaths} from '../dist/index.js'; import {mkdtemp,writeFile,rm,truncate,symlink} from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path';
test('origin has no deployment default and requires HTTPS when set',()=>{const cfg={keyringPassword:'test-pass',allowedAccounts:['a@example.com'],serviceAccess:{gmail:'read'}};assert.equal(validate(cfg).publicOrigin,undefined);assert.throws(()=>validate({...cfg,publicOrigin:'http://gateway.example'}),/HTTPS origin/);assert.throws(()=>validate({...cfg,publicOrigin:'https://gateway.example/?'}),/HTTPS origin/)});
test('allowlists reject unknown account',()=>assert.throws(()=>validate({allowedAccounts:['bad'],serviceAccess:{gmail:'read'}})));
test('allowlists reject unknown service',()=>assert.throws(()=>validate({keyringPassword:'test-pass',allowedAccounts:['a@example.com'],serviceAccess:{admin:'read'}})));
test('origin strips trailing slash',()=>assert.equal(validate({keyringPassword:'test-pass',allowedAccounts:['a@example.com'],serviceAccess:{gmail:'read'},publicOrigin:'https://x.example/'}).publicOrigin,'https://x.example'));
test('origin rejects path',()=>assert.throws(()=>validate({keyringPassword:'test-pass',allowedAccounts:['a@example.com'],serviceAccess:{gmail:'read'},publicOrigin:'https://x.example/path'})));
test('fixed callback is not configurable',()=>{const c=validate({keyringPassword:'test-pass',allowedAccounts:['a@example.com'],serviceAccess:{gmail:'read'}});assert.equal(c.callbackPath,undefined)});
test('state rejects malformed',async()=>{const s=new StateStore(await mkdtemp(path.join(os.tmpdir(),'gw-'))); assert.equal(await s.take('../bad'),null)});
test('state concurrent take is single winner',async()=>{const d=await mkdtemp(path.join(os.tmpdir(),'gw-'));const s=new StateStore(d),p={state:'C'.repeat(32),bin:'gog',argv:['auth','add','a@example.com'],redirectUri:'https://x',created:Date.now()};await s.put(p);const r=await Promise.all([s.take(p.state),s.take(p.state)]);assert.equal(r.filter(Boolean).length,1);await rm(d,{recursive:true,force:true})});
test('auth argv uses status',()=>assert.deepEqual(readArgv.authStatus('a@example.com'),['auth','status','--account','a@example.com','--readonly','--json','--no-input']));
test('gmail argv bounded wrapped',()=>assert.ok(readArgv.gmailSearch('q','a@example.com').includes('--wrap-untrusted')));
test('gmail send argv has explicit write flags',()=>assert.deepEqual(writeArgv.gmailSend('to@example.com','Subject','Body','a@example.com','cc@example.com','bcc@example.com'),['gmail','send','--to=to@example.com','--subject=Subject','--body=Body','--cc=cc@example.com','--bcc=bcc@example.com','--account=a@example.com','--json','--no-input']));
test('gmail draft argv has explicit compose flags and no send',()=>{const argv=writeArgv.gmailDraftCreate('to@example.com','Subject','Body','a@example.com','cc@example.com','bcc@example.com');assert.deepEqual(argv,['gmail','drafts','create','--to=to@example.com','--subject=Subject','--body=Body','--cc=cc@example.com','--bcc=bcc@example.com','--account=a@example.com','--json','--no-input']);assert.equal(argv.includes('send'),false)});
test('write argv builders stay explicit and bounded',()=>{
  assert.deepEqual(writeArgv.calendarCreate('primary','Demo','2026-01-01T10:00:00Z','2026-01-01T11:00:00Z','a@example.com'),['calendar','create','primary','--summary=Demo','--from=2026-01-01T10:00:00Z','--to=2026-01-01T11:00:00Z','--account=a@example.com','--json','--no-input']);
  assert.deepEqual(writeArgv.chatSend('spaces/1','Hello','a@example.com'),['chat','messages','send','spaces/1','--text=Hello','--account=a@example.com','--json','--no-input']);
  assert.equal(writeArgv.chatSend('spaces/1','Hello','a@example.com').includes('--force'),false);
});
test('Chat attachments use repeatable attach flags and permit text omission',()=>{
  assert.deepEqual(writeArgv.chatSend('spaces/1',undefined,'a@example.com',undefined,['/safe/a.pdf','/safe/b.mp4']),[
    'chat','messages','send','spaces/1','--attach=/safe/a.pdf','--attach=/safe/b.mp4','--account=a@example.com','--json','--no-input'
  ]);
});
test('Chat attachment validation accepts regular files inside roots and rejects escapes/types/size',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'gw-attach-'));
  const outside=await mkdtemp(path.join(os.tmpdir(),'gw-outside-'));
  const pdf=path.join(root,'ok.pdf'); await writeFile(pdf,'pdf');
  assert.deepEqual(await resolveAttachmentPaths([pdf],[root]),[await import('node:fs/promises').then(fs=>fs.realpath(pdf))]);
  const empty=path.join(root,'empty.mp4'); await writeFile(empty,'');
  await assert.rejects(resolveAttachmentPaths([empty],[root]),/nonempty regular/);
  const txt=path.join(root,'bad.txt'); await writeFile(txt,'x');
  await assert.rejects(resolveAttachmentPaths([txt],[root]),/PDF or MP4/);
  const outsideFile=path.join(outside,'escape.mp4'); await writeFile(outsideFile,'x');
  const link=path.join(root,'escape.mp4'); await symlink(outsideFile,link);
  await assert.rejects(resolveAttachmentPaths([link],[root]),/outside/);
  await assert.rejects(resolveAttachmentPaths([root], [root]),/outside/);
  const comma=path.join(root,'comma,file.pdf'); await writeFile(comma,'x');
  await assert.rejects(resolveAttachmentPaths([comma],[root]),/commas/);
  const commaTarget=path.join(root,'comma,name.pdf'); await writeFile(commaTarget,'pdf');
  const alias=path.join(root,'alias.pdf'); await symlink(commaTarget,alias);
  await assert.rejects(resolveAttachmentPaths([alias],[root]),/canonical attachment paths must not contain commas/);
  const huge=path.join(root,'huge.mp4'); await writeFile(huge,'x'); await truncate(huge,200*1024*1024+1);
  await assert.rejects(resolveAttachmentPaths([huge],[root]),/200 MB/);
  await assert.rejects(resolveAttachmentPaths([pdf],[]),/disabled/);
  await rm(root,{recursive:true,force:true}); await rm(outside,{recursive:true,force:true});
});
test('calendar argv bounded wrapped',()=>assert.ok(readArgv.calendarEvents('primary','a','b','a@example.com').includes('--max')));
test('drive argv bounded wrapped',()=>assert.ok(readArgv.driveSearch('q','a@example.com').includes('--wrap-untrusted')));
test('chat message and thread argv use required space path',()=>{
  assert.deepEqual(readArgv.chatMessages('spaces/123','a@example.com'),['chat','messages','list','spaces/123','--account','a@example.com','--max','100','--wrap-untrusted','--readonly','--json','--no-input']);
  assert.deepEqual(readArgv.chatThread('spaces/123','threads/456','a@example.com'),['chat','messages','list','spaces/123','--thread','threads/456','--account','a@example.com','--max','100','--wrap-untrusted','--readonly','--json','--no-input']);
});
test('contacts search uses documented max',()=>assert.equal(readArgv.contactsSearch('q','a@example.com').at(readArgv.contactsSearch('q','a@example.com').indexOf('--max')+1),'30'));
test('runner success',async()=>{const r=await run(process.execPath,['-e','require("node:fs").writeSync(1,JSON.stringify({ok:true}))'],validate({keyringPassword:'test-pass',allowedAccounts:['a@example.com'],serviceAccess:{gmail:'read'}}));assert.equal(r.code,0);});
test('runner falls back to Gateway keyring environment',async()=>{const previous=process.env.GOG_KEYRING_PASSWORD;process.env.GOG_KEYRING_PASSWORD='env-pass';try{const r=await run(process.execPath,['-e','require("node:fs").writeSync(1,JSON.stringify({password:process.env.GOG_KEYRING_PASSWORD}))'],validate({allowedAccounts:['a@example.com'],serviceAccess:{gmail:'read'}}));assert.equal(JSON.parse(r.stdout).password,'env-pass')}finally{if(previous===undefined)delete process.env.GOG_KEYRING_PASSWORD;else process.env.GOG_KEYRING_PASSWORD=previous}});
test('runner spawn error',async()=>{const r=await run('/no/such/gog',[],validate({keyringPassword:'test-pass',allowedAccounts:['a@example.com'],serviceAccess:{gmail:'read'}}));assert.equal(r.spawnError,true)});
test('runner output cap',async()=>{const r=await run(process.execPath,['-e','require("node:fs").writeSync(1,"x".repeat(2000))'],validate({keyringPassword:'test-pass',allowedAccounts:['a@example.com'],serviceAccess:{gmail:'read'},maxOutputBytes:1024}));assert.equal(r.overflow,true)});
test('runner timeout',async()=>{const r=await run(process.execPath,['-e','setTimeout(()=>{},1000)'],validate({keyringPassword:'test-pass',allowedAccounts:['a@example.com'],serviceAccess:{gmail:'read'},timeoutMs:1000}));assert.equal(r.timedOut,true)});
test('state expiry and replay',async()=>{const d=await mkdtemp(path.join(os.tmpdir(),'gw-')); const s=new StateStore(d); const p={state:'A'.repeat(32),bin:'gog',argv:['auth','add','a@example.com'],redirectUri:'https://gateway.example/plugins/google-workspace/oauth/callback',created:Date.now()}; await s.put(p); assert.equal((await s.take(p.state)).argv[2],'a@example.com'); assert.equal(await s.take(p.state),null); const old={...p,state:'B'.repeat(32),created:Date.now()-700000}; await s.put(old); assert.equal(await s.take(old.state),null); await rm(d,{recursive:true,force:true})});
