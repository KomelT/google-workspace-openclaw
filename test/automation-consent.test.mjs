import test from 'node:test';
import assert from 'node:assert/strict';
import entry from '../dist/index.js';
import {readFile} from 'node:fs/promises';
function tools(mode) {
 const list=[];
 entry.register({pluginConfig:{publicOrigin:'https://example.test',keyringPassword:'synthetic-test-only',allowedAccounts:['owner@example.com'],serviceAccess:{gmail:mode,chat:mode,calendar:mode,drive:mode,sheets:mode}},registerTool:t=>list.push(t),registerHttpRoute:()=>{}});
 return new Map(list.map(t=>[t.name,t]));
}
test('approved scheduled scope is distinct from interactive consent',()=>{
 const t=tools('write');
 for(const id of ['gmail_send','gmail_draft_create','calendar_event_create','drive_copy','sheets_update','chat_send_message']) {
 const tool=t.get('google_workspace_'+id);assert.ok(tool,id);
 assert.match(tool.description,/trusted scheduler run/);assert.match(tool.description,/Do not ask again/);assert.match(tool.description,/pause for confirmation/);assert.match(tool.description,/Interactive instructions/);
 assert.equal(tool.parameters.properties.automation,undefined);
 }
 assert.match(t.get('google_workspace_gmail_send').description,/confirmation for that exact preview/);
});
test('read-only mode and skill boundaries remain intact',async()=>{
 const t=tools('read');assert.equal(t.has('google_workspace_gmail_send'),false);
 assert.doesNotMatch(t.get('google_workspace_gmail_search').description,/Do not ask again/);
 const skill=await readFile(new URL('../skills/google-workspace/SKILL.md',import.meta.url),'utf8');assert.match(skill,/not configuration, OAuth or permission changes/);
});
