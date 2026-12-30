import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { downloadGmailAttachment, MAX_GMAIL_ATTACHMENT_BYTES } from '../dist/gmail-attachment.js';
import entry from '../dist/index.js';

const account = 'owner@example.com';
const attachmentId = 'a'.repeat(300);
const message = { message: { id: 'm1', payload: {
  filename: 'root.bin', body: { attachmentId: 'root-id', size: 4 },
  parts: [{ filename: 'invoice/report.pdf', mimeType: 'application/pdf', body: { attachmentId, size: 4 } }],
} }, headers: {}, attachments: [] };
async function fixture() { return fs.mkdtemp(path.join(os.tmpdir(), 'gw-gmail-attachment-')); }
function options(root, overrides = {}) {
  const calls = [];
  return {
    account, messageId: 'm1', attachmentId, downloadRoot: root, calls,
    readMessage: async () => message,
    download: async (argv) => {
      calls.push(argv);
      await fs.writeFile(argv.find(x => x.startsWith('--out=')).slice(6), 'data');
      return { code: 0, timedOut: false, overflow: false, spawnError: false };
    },
    ...overrides,
  };
}
test('verifies metadata, sanitizes filename, uses readonly download and private permissions', async () => {
  const root = await fixture();
  const o = options(root);
  const result = await downloadGmailAttachment(o);
  assert.equal(await fs.readFile(result.localPath, 'utf8'), 'data');
  assert.equal(path.basename(result.localPath), 'report.pdf');
  assert.equal((await fs.stat(result.localPath)).mode & 0o777, 0o600);
  assert.equal((await fs.stat(path.dirname(result.localPath))).mode & 0o777, 0o700);
  assert.ok(o.calls[0].includes('--readonly'));
  assert.ok(o.calls[0].includes('--no-input'));
  assert.equal(Object.hasOwn(result, 'base64'), false);
  await fs.rm(root, { recursive: true, force: true });
});
test('fails closed for invalid IDs, metadata mismatch, unknown size and oversized files', async () => {
  const root = await fixture();
  await assert.rejects(downloadGmailAttachment(options(root, { messageId: 'm/1' })), /exact Gmail ID/);
  await assert.rejects(downloadGmailAttachment(options(root, { readMessage: async () => ({ message: { id: 'other', payload: message.message.payload } }) })), /did not match/);
  await assert.rejects(downloadGmailAttachment(options(root, { readMessage: async () => ({ message: { id: 'm1', payload: { parts: [{ body: { attachmentId: 'nope', size: 1 } }] } } }) })), /not an attachment/);
  await assert.rejects(downloadGmailAttachment(options(root, { readMessage: async () => ({ message: { id: 'm1', payload: { parts: [{ body: { attachmentId, size: MAX_GMAIL_ATTACHMENT_BYTES + 1 } }] } } }) })), /25 MB/);
  assert.deepEqual(await fs.readdir(root), []);
  await fs.rm(root, { recursive: true, force: true });
});
test('cleans failed staging and rejects a transfer whose bytes do not match metadata', async () => {
  const root = await fixture();
  const o = options(root, { download: async argv => {
    await fs.writeFile(argv.find(x => x.startsWith('--out=')).slice(6), 'short');
    return { code: 0, timedOut: false, overflow: false, spawnError: false };
  } });
  await assert.rejects(downloadGmailAttachment(o), /truncated/);
  assert.deepEqual(await fs.readdir(root), []);
  await fs.rm(root, { recursive: true, force: true });
});

test('uses gog indexed attachment references for realistic multi-PDF metadata', async () => {
  const root = await fixture();
  const indexedMessage = {
    message: { id: 'm1', payload: { parts: [
      // v0.48.2 strips opaque body.attachmentId values in indexed mode.
      { filename: 'first.pdf', mimeType: 'application/pdf', body: { size: 4 } },
      { filename: 'second.pdf', mimeType: 'application/pdf', body: { size: 4 } },
    ] } },
    attachments: [
      { attachmentIndex: 0, filename: 'first.pdf', mimeType: 'application/pdf', size: 4 },
      { attachmentIndex: 1, filename: 'second.pdf', mimeType: 'application/pdf', size: 4 },
    ],
  };
  const calls = [];
  const result = await downloadGmailAttachment({
    account, messageId: 'm1', attachmentIndex: 1, downloadRoot: root,
    readMessage: async () => indexedMessage,
    download: async argv => {
      calls.push(argv);
      await fs.writeFile(argv.find(x => x.startsWith('--out=')).slice(6), 'data');
      return { code: 0, timedOut: false, overflow: false, spawnError: false };
    },
  });
  assert.equal(result.name, 'second.pdf');
  assert.ok(calls[0].includes('--use-indexed-attachment-ids'));
  await fs.rm(root, { recursive: true, force: true });
});

test('keeps numeric legacy attachment IDs opaque', async () => {
  const root = await fixture();
  const legacy = { message: { id: 'm1', payload: { parts: [{ filename: 'legacy.bin', body: { attachmentId: '1', size: 4 } }] } },
    attachments: [{ attachmentIndex: 1, filename: 'indexed.bin', size: 4 }] };
  const calls = [];
  const result = await downloadGmailAttachment({ account, messageId: 'm1', attachmentId: '1', downloadRoot: root,
    readMessage: async () => legacy, download: async argv => {
      calls.push(argv); await fs.writeFile(argv.find(x => x.startsWith('--out=')).slice(6), 'data');
      return { code: 0, timedOut: false, overflow: false, spawnError: false };
    } });
  assert.equal(result.name, 'legacy.bin');
  assert.ok(!calls[0].includes('--use-indexed-attachment-ids'));
  await fs.rm(root, { recursive: true, force: true });
});

test('requires exactly one explicit attachment reference', async () => {
  const root = await fixture();
  const common = { account, messageId: 'm1', downloadRoot: root, readMessage: async () => message,
    download: async () => ({ code: 0, timedOut: false, overflow: false, spawnError: false }) };
  await assert.rejects(downloadGmailAttachment({ ...common }), /exactly one/);
  await assert.rejects(downloadGmailAttachment({ ...common, attachmentId: 'a1', attachmentIndex: 0 }), /exactly one/);
  await fs.rm(root, { recursive: true, force: true });
});

test('fails closed for non-canonical or duplicate indexed references', async () => {
  const root = await fixture();
  const base = {
    message: { id: 'm1', payload: { parts: [] } },
    attachments: [{ attachmentIndex: 1, filename: 'x.pdf', mimeType: 'application/pdf', size: 1 }],
  };
  const common = { account, messageId: 'm1', downloadRoot: root, readMessage: async () => base,
    download: async () => ({ code: 0, timedOut: false, overflow: false, spawnError: false }) };
  await assert.rejects(downloadGmailAttachment({ ...common, attachmentId: '01' }), /not an attachment/);
  await assert.rejects(downloadGmailAttachment({
    ...common, attachmentIndex: 1,
    readMessage: async () => ({ ...base, attachments: [...base.attachments, base.attachments[0]] }),
  }), /duplicate attachment indexes/);
  await fs.rm(root, { recursive: true, force: true });
});

test('registered production path uses prlimit and cleans failed output', async () => {
  const root = await fixture();
  const home = await fixture();
  const binary = path.join(home, 'fake-gog.cjs');
  const trace = path.join(home, 'limits');
  await fs.writeFile(binary, `#!/usr/bin/env node
const fs = require('node:fs');
const a = process.argv.slice(2);
if (a.includes('get')) {
  fs.writeFileSync(${JSON.stringify(trace)}, fs.readFileSync('/proc/self/limits'));
  process.stdout.write(JSON.stringify({message:{id:'m1',payload:{parts:[{filename:'x.bin',mimeType:'application/octet-stream',body:{attachmentId:'a1',size:4}}]}}}));
} else if (a.includes('attachment')) {
  fs.writeFileSync(a.find(x => x.startsWith('--out=')).slice(6), 'data');
}
`, { mode: 0o700 });
  await fs.chmod(binary, 0o700);
  const tools = [];
  entry.register({
    pluginConfig: { gogBinary: binary, gogHome: home, keyringPassword: 'test',
      allowedAccounts: [account], serviceAccess: { gmail: 'read' }, gmailAttachmentDownloadRoot: root },
    registerTool: tool => tools.push(tool), registerHttpRoute() {},
  });
  const tool = tools.find(x => x.name === 'google_workspace_gmail_attachment_download');
  const result = await tool.execute('test', { account, messageId: 'm1', attachmentId: 'a1' });
  const summary = JSON.parse(result.content[0].text);
  assert.equal(await fs.readFile(summary.localPath, 'utf8'), 'data');
  assert.match(await fs.readFile(trace, 'utf8'), /Max address space\s+1610612736/);
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

test('registered path gets indexed metadata and downloads the selected index', async () => {
  const root = await fixture();
  const home = await fixture();
  const binary = path.join(home, 'fake-gog-indexed.cjs');
  const trace = path.join(home, 'argv.jsonl');
  await fs.writeFile(binary, `#!/usr/bin/env node
const fs = require('node:fs');
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(trace)}, JSON.stringify(a) + '\\n');
if (a.includes('get')) {
  process.stdout.write(JSON.stringify({message:{id:'m1',payload:{parts:[
    {filename:'one.pdf',mimeType:'application/pdf',body:{size:4096}},
    {filename:'two.pdf',mimeType:'application/pdf',body:{size:4096}}
  ]}},attachments:[
    {attachmentIndex:0,filename:'one.pdf',mimeType:'application/pdf',size:4096},
    {attachmentIndex:1,filename:'two.pdf',mimeType:'application/pdf',size:4096}
  ]}));
} else if (a.includes('attachment')) {
  fs.writeFileSync(a.find(x => x.startsWith('--out=')).slice(6), 'data'.repeat(1024));
}
`, { mode: 0o700 });
  await fs.chmod(binary, 0o700);
  const tools = [];
  entry.register({
    pluginConfig: { gogBinary: binary, gogHome: home, keyringPassword: 'test',
      allowedAccounts: [account], serviceAccess: { gmail: 'read' }, gmailAttachmentDownloadRoot: root },
    registerTool: tool => tools.push(tool), registerHttpRoute() {},
  });
  const get = tools.find(x => x.name === 'google_workspace_gmail_message_get');
  const download = tools.find(x => x.name === 'google_workspace_gmail_attachment_download');
  const messageResult = await get.execute('test', { account, messageId: 'm1' });
  const message = JSON.parse(messageResult.content[0].text);
  assert.equal(message.attachments[1].attachmentIndex, 1);
  const result = await download.execute('test', { account, messageId: 'm1', attachmentIndex: 1 });
  const summary = JSON.parse(result.content[0].text);
  assert.equal(summary.name, 'two.pdf');
  const calls = (await fs.readFile(trace, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.ok(calls[0].includes('--use-indexed-attachment-ids'));
  assert.ok(calls[1].includes('--use-indexed-attachment-ids'));
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});
