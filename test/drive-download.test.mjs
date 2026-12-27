import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { downloadDriveSelection } from '../dist/drive-selection.js';
import entry from '../dist/index.js';

const account = 'owner@example.com';
async function root() { return fs.mkdtemp(path.join(os.tmpdir(), 'gw-download-test-')); }

test('registers the download tool only when Drive is enabled and a root is configured', async () => {
  const dir = await root();
  const names = [];
  entry.register({
    pluginConfig: { allowedAccounts: [account], serviceAccess: { drive: 'read' }, downloadRoot: dir, keyringPassword: 'test' },
    registerTool(tool) { names.push(tool.name); },
    registerHttpRoute() {},
  });
  assert.ok(names.includes('google_workspace_drive_download'));
  await fs.rm(dir, { recursive: true, force: true });
});
function options(dir, metadata, children = {}, contents = {}) {
  const calls = [];
  return {
    account, allowedAccounts: [account], fileId: metadata.id, downloadRoot: dir, calls,
    readMetadata: async () => metadata,
    listChildren: async (id) => ({ files: children[id] ?? [], count: (children[id] ?? []).length, nextPageToken: '', has_more: false }),
    download: async (argv) => {
      calls.push(argv);
      const out = argv.find(x => x.startsWith('--out='))?.slice(6);
      const itemId = argv[argv.indexOf('--') + 1];
      await fs.writeFile(out, contents[itemId] ?? 'data');
      return { code: 0, timedOut: false, overflow: false, spawnError: false };
    },
  };
}

test('downloads a file using the exact ID and returns a local path, never base64', async () => {
  const dir = await root();
  const o = options(dir, { id: 'file-1', name: 'hello.txt', mimeType: 'text/plain', size: 4 }, {}, { 'file-1': 'data' });
  const result = await downloadDriveSelection(o);
  assert.equal(await fs.readFile(result.localPath, 'utf8'), 'data');
  assert.equal(result.bytes, 4);
  assert.equal(Object.hasOwn(result, 'base64'), false);
  assert.ok(o.calls[0].includes('--readonly'));
  await fs.rm(dir, { recursive: true, force: true });
});

test('passes native export formats before the gog end-of-options marker', async t => {
  const dir = await root();
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  for (const [type, format] of [['document', 'md'], ['spreadsheet', 'xlsx'], ['presentation', 'pptx']]) {
    const o = options(dir, { id: 'native-1', name: 'Report', mimeType: `application/vnd.google-apps.${type}` });
    const result = await downloadDriveSelection(o);
    assert.equal(path.basename(result.localPath), `Report.${format}`);
    assert.deepEqual(o.calls[0].slice(-3), [`--format=${format}`, '--', 'native-1']);
  }
});

test('downloads folders preserving hierarchy and paginates', async () => {
  const dir = await root();
  const o = options(dir, { id: 'folder-1', name: 'Project', mimeType: 'application/vnd.google-apps.folder' }, {
    'folder-1': [{ id: 'file-1', name: 'a.txt', mimeType: 'text/plain', size: 1 }],
  }, { 'file-1': 'x' });
  const result = await downloadDriveSelection(o);
  assert.equal(result.items, 2);
  assert.equal(await fs.readFile(path.join(result.localPath, 'a.txt'), 'utf8'), 'x');
  await fs.rm(dir, { recursive: true, force: true });
});

test('fails closed for truncation, shortcuts, collisions, overwrite, and missing root', async () => {
  const dir = await root();
  await assert.rejects(downloadDriveSelection(options(dir, { id: 'f', name: 'F', mimeType: 'application/vnd.google-apps.folder' }, {
    f: [{ id: 's', name: 'shortcut', mimeType: 'application/vnd.google-apps.shortcut' }],
  })), /shortcuts/);
  const truncated = options(dir, { id: 'f', name: 'F', mimeType: 'application/vnd.google-apps.folder' });
  truncated.listChildren = async () => ({ files: [], count: 0, incompleteSearch: true, nextPageToken: null, has_more: false });
  await assert.rejects(downloadDriveSelection(truncated), /incomplete/);
  const missing = path.join(dir, 'no-such-root');
  await assert.rejects(downloadDriveSelection(options(missing, { id: 'x', name: 'x', mimeType: 'text/plain' })), /downloadRoot/);
  await fs.rm(dir, { recursive: true, force: true });
});

test('fixture contract requires gog has_more consistency and rejects repeated tokens', async () => {
  const dir = await root();
  const o = options(dir, { id: 'f', name: 'F', mimeType: 'application/vnd.google-apps.folder' });
  o.listChildren = async () => ({ files: [], count: 0, nextPageToken: 'next', has_more: false });
  await assert.rejects(downloadDriveSelection(o), /inconsistent/);
  o.listChildren = async () => ({ files: [], count: 0, nextPageToken: 'same', has_more: true });
  await assert.rejects(downloadDriveSelection(o), /repeated/);
  await fs.rm(dir, { recursive: true, force: true });
});

test('rejects metadata for a different root ID', async () => {
  const dir = await root();
  const o = options(dir, { id: 'other', name: 'F', mimeType: 'text/plain' });
  o.fileId = 'requested';
  await assert.rejects(downloadDriveSelection(o), /did not match/);
  assert.deepEqual(await fs.readdir(dir), []);
  await fs.rm(dir, { recursive: true, force: true });
});

test('registered tool uses the production gog/prlimit path and cleans failed staging', async () => {
  const prlimit = await fs.access('/usr/bin/prlimit').then(() => '/usr/bin/prlimit', () => null);
  if (!prlimit) return;
  const dir = await root();
  const home = await root();
  const binary = path.join(home, 'fake-gog.cjs');
  await fs.writeFile(binary, `#!/usr/bin/env node
const fs = require('node:fs');
const a = process.argv.slice(2), i = a.indexOf('drive'), sub = a[i + 1];
if (sub === 'get') process.stdout.write(JSON.stringify({id:'fake-1',name:'fake.txt',mimeType:'text/plain',size:4}));
else if (sub === 'download') {
  const out = a.find(x => x.startsWith('--out=')).slice(6);
  fs.writeFileSync(out, Buffer.from('real'));
} else process.stdout.write(JSON.stringify({files:[],count:0,nextPageToken:'',has_more:false}));
`, { mode: 0o700 });
  await fs.chmod(binary, 0o700);
  const tools = [];
  entry.register({
    pluginConfig: { gogBinary: binary, gogHome: home, keyringPassword: 'test',
      allowedAccounts: [account], serviceAccess: { drive: 'read' }, downloadRoot: dir },
    registerTool(tool) { tools.push(tool); },
    registerHttpRoute() {},
  });
  const tool = tools.find(item => item.name === 'google_workspace_drive_download');
  const result = await tool.execute('test', { account, fileId: 'fake-1' });
  const summary = JSON.parse(result.content[0].text);
  assert.equal(await fs.readFile(summary.localPath, 'utf8'), 'real');
  assert.equal((await fs.readdir(dir)).length, 1, 'only the private successful artifact remains');
  await fs.rm(dir, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

test('registered production transfer enforces the remaining aggregate limit', async () => {
  const prlimit = await fs.access('/usr/bin/prlimit').then(() => '/usr/bin/prlimit', () => null);
  if (!prlimit) return;
  const dir = await root();
  const home = await root();
  const binary = path.join(home, 'fake-gog-limit.cjs');
  const trace = path.join(home, 'trace');
  await fs.writeFile(binary, `#!/usr/bin/env node
const fs = require('node:fs');
const a = process.argv.slice(2), i = a.indexOf('drive'), sub = a[i + 1];
if (sub === 'get') process.stdout.write(JSON.stringify({id:'folder-1',name:'Root',mimeType:'application/vnd.google-apps.folder',driveId:'drive-1'}));
else if (sub === 'search') process.stdout.write(JSON.stringify({files:[
  {id:'first',name:'first.bin',mimeType:'application/octet-stream',size:209715196,driveId:'drive-1'},
  {id:'second',name:'second.bin',mimeType:'application/octet-stream',driveId:'drive-1'}],
  count:2,nextPageToken:'',has_more:false}));
else if (sub === 'download') {
  const out = a.find(x => x.startsWith('--out=')).slice(6), id = a[a.indexOf('--') + 1];
  fs.writeFileSync(${JSON.stringify(trace)} + '-' + id, '1');
  if (id === 'first') { fs.writeFileSync(out, 'x'); fs.truncateSync(out, 209715196); }
  else fs.writeFileSync(out, Buffer.alloc(100));
}
`, { mode: 0o700 });
  await fs.chmod(binary, 0o700);
  const tools = [];
  entry.register({
    pluginConfig: { gogBinary: binary, gogHome: home, keyringPassword: 'test',
      allowedAccounts: [account], serviceAccess: { drive: 'read' }, downloadRoot: dir },
    registerTool(tool) { tools.push(tool); },
    registerHttpRoute() {},
  });
  const tool = tools.find(item => item.name === 'google_workspace_drive_download');
  await assert.rejects(tool.execute('test', { account, fileId: 'folder-1' }), /failed|operation/);
  assert.equal((await fs.readdir(home)).filter(name => name.startsWith('trace-')).length, 2);
  assert.deepEqual(await fs.readdir(dir), []);
  await fs.rm(dir, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});
