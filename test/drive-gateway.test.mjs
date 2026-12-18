import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import entry from '../dist/index.js';
import { downloadDriveFile } from '../dist/drive-download.js';

const ACCOUNT = 'owner@example.com';
const UNVERIFIED_METHODS = [
  'google-workspace.drive.inventory',
  'google-workspace.drive.sharedDrives',
  'google-workspace.drive.version',
  'google-workspace.drive.download',
];

function healthyRun() {
  return { code: 0, timedOut: false, overflow: false, spawnError: false };
}

async function downloadFixture({ fileId = 'ok_1', driveMimeType = 'text/plain', mode = 'ok' } = {}) {
  let output;
  const result = downloadDriveFile({
    account: ACCOUNT,
    allowedAccounts: [ACCOUNT],
    fileId,
    name: 'source.gdoc',
    mimeType: 'caller/type',
    readMetadata: async () => ({ id: fileId, mimeType: driveMimeType }),
    download: async (argv, signal) => {
      output = argv[argv.indexOf('--out') + 1];
      if (mode === 'directory') {
        await rm(output, { recursive: true, force: true });
        await mkdir(output, { recursive: true });
      } else if (mode === 'oversize') {
        await writeFile(output, Buffer.alloc(1_400_001));
      } else if (mode === 'cancel') {
        await writeFile(output, Buffer.from('ready'));
        await new Promise((resolve, reject) => {
          const abort = () => reject(signal?.reason ?? new DOMException('The operation was aborted', 'AbortError'));
          if (signal?.aborted) abort();
          else signal?.addEventListener('abort', abort, { once: true });
        });
      } else {
        await writeFile(output, Buffer.from('ok'));
      }
      return healthyRun();
    },
  });
  return { result, get output() { return output; } };
}

test('Google Workspace no longer registers the unverified Drive bridge RPCs', () => {
  const methods = new Map();
  const tools = [];
  entry.register({
    pluginConfig: {
      gogHome: os.tmpdir(),
      keyringPassword: 'test-secret',
      allowedAccounts: [ACCOUNT],
      serviceAccess: { drive: 'read' },
    },
    registerTool(tool) { tools.push(tool.name); },
    registerHttpRoute() {},
    registerGatewayMethod(name, handler) { methods.set(name, handler); },
  });
  assert.deepEqual([...methods.keys()], []);
  assert.deepEqual(UNVERIFIED_METHODS.filter(name => methods.has(name)), []);
  assert.ok(tools.includes('google_workspace_drive_search'));
});

test('internal Drive download helper rejects an untrusted account before provider callbacks', async () => {
  let called = false;
  await assert.rejects(
    downloadDriveFile({
      account: 'other@example.com',
      allowedAccounts: [ACCOUNT],
      fileId: 'ok_1',
      readMetadata: async () => { called = true; return { mimeType: 'text/plain' }; },
      download: async () => healthyRun(),
    }),
    /account is not allowed/,
  );
  assert.equal(called, false);
});

test('internal Drive download helper rejects non-files and cleans up', async () => {
  const f = await downloadFixture({ fileId: 'folder_1', mode: 'directory' });
  await assert.rejects(f.result, /regular file/);
  await assert.rejects(readdir(path.dirname(f.output)), { code: 'ENOENT' });
});

test('internal Drive download helper rejects oversize files', async () => {
  const f = await downloadFixture({ fileId: 'large_1', mode: 'oversize' });
  await assert.rejects(f.result, /exceeds the configured output limit/);
});

test('internal Drive download helper returns bytes and uses authoritative native export metadata', async () => {
  const f = await downloadFixture({
    fileId: 'doc_1',
    driveMimeType: 'application/vnd.google-apps.document',
  });
  const result = await f.result;
  assert.equal(result.bytes, 2);
  assert.equal(result.base64, Buffer.from('ok').toString('base64'));
  assert.equal(result.mimeType, 'application/vnd.google-apps.document');
  assert.equal(result.format, 'md');
  assert.equal(result.mediaType, 'text/markdown');
});

test('internal Drive download helper propagates cancellation and cleans temporary output', async () => {
  const controller = new AbortController();
  let output;
  const pending = downloadDriveFile({
    account: ACCOUNT,
    allowedAccounts: [ACCOUNT],
    fileId: 'slow_1',
    readMetadata: async () => ({ mimeType: 'text/plain' }),
    download: async (argv, signal) => {
      output = argv[argv.indexOf('--out') + 1];
      await writeFile(output, Buffer.from('ready'));
      await new Promise((resolve, reject) => {
        const abort = () => reject(signal.reason ?? new DOMException('The operation was aborted', 'AbortError'));
        if (signal.aborted) abort();
        else signal.addEventListener('abort', abort, { once: true });
      });
      return healthyRun();
    },
    signal: controller.signal,
  });
  while (output === undefined) await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, error => error?.name === 'AbortError');
  await assert.rejects(readdir(path.dirname(output)), { code: 'ENOENT' });
});
