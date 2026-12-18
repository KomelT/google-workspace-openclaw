import test from 'node:test';
import assert from 'node:assert/strict';
import { readDriveInventory } from '../dist/drive-inventory.js';

const ACCOUNT = 'owner@example.com';
const CREDENTIAL = {
  identity: ACCOUNT,
  scopes: ['https://www.googleapis.com/auth/drive.readonly'],
};

const options = (overrides = {}) => ({
  read: async () => ({
    files: [{ id: 'file-1', name: 'one', parents: ['folder-1'] }],
    nextPageToken: 'next-page',
    incompleteSearch: false,
  }),
  credential: CREDENTIAL,
  allowedAccounts: [ACCOUNT],
  account: ACCOUNT,
  configuredParentId: 'folder-1',
  parentId: 'folder-1',
  ...overrides,
});

test('internal inventory returns normalized provenance and forwards the same signal', async () => {
  const calls = [];
  const controller = new AbortController();
  const result = await readDriveInventory(options({
    signal: controller.signal,
    read: async (argv, signal) => {
      calls.push({ argv, signal });
      return {
        files: [{ id: 'file-1', name: 'one', parentIds: ['folder-1'] }],
        nextPageToken: 'next-page',
        incompleteSearch: false,
      };
    },
  }));
  assert.deepEqual(result, {
    account: ACCOUNT,
    parentId: 'folder-1',
    query: 'trashed = false',
    files: [{ id: 'file-1', name: 'one', parentIds: ['folder-1'], parents: ['folder-1'] }],
    nextPageToken: 'next-page',
    incompleteSearch: false,
    complete: false,
  });
  assert.deepEqual(calls[0].argv, [
    'drive', 'search', 'trashed = false', '--raw-query', '--max', '500',
    '--all-drives', '--account', ACCOUNT, '--wrap-untrusted', '--readonly', '--json', '--no-input',
    '--parent', 'folder-1',
  ]);
  assert.equal(calls[0].signal, controller.signal);
});

test('inventory remains incomplete when the provider marks the search incomplete', async () => {
  const result = await readDriveInventory(options({
    read: async () => ({ files: [], incompleteSearch: true }),
  }));
  assert.equal(result.incompleteSearch, true);
  assert.equal(result.complete, false);
  assert.equal(result.nextPageToken, null);
});

test('inventory preserves an explicit incomplete completion page without overclaiming', async () => {
  const result = await readDriveInventory(options({
    read: async () => ({ files: [], incompleteSearch: false, complete: false, nextPageToken: 'next' }),
  }));
  assert.equal(result.incompleteSearch, false);
  assert.equal(result.complete, false);
  assert.equal(result.nextPageToken, 'next');
});

test('inventory rejects missing authoritative identity, scope, completion, and parent membership', async () => {
  await assert.rejects(
    readDriveInventory(options({ credential: undefined })),
    /authoritative credential identity field/,
  );
  await assert.rejects(
    readDriveInventory(options({ credential: { ...CREDENTIAL, scopes: [] } })),
    /authoritative granted Drive scope metadata/,
  );
  await assert.rejects(
    readDriveInventory(options({ read: async () => ({ files: [] }) })),
    /authoritative incompleteSearch\/completion field/,
  );
  await assert.rejects(
    readDriveInventory(options({
      read: async () => ({
        files: [{ id: 'file-1', parents: ['other-folder'] }],
        incompleteSearch: false,
      }),
    })),
    /outside the configured parent scope/,
  );
});

test('inventory rejects credential, account, and parent scope mismatches', async () => {
  await assert.rejects(
    readDriveInventory(options({ credential: { ...CREDENTIAL, identity: 'other@example.com' } })),
    /credential identity does not match/,
  );
  await assert.rejects(
    readDriveInventory(options({ account: 'other@example.com' })),
    /account is not allowed/,
  );
  await assert.rejects(
    readDriveInventory(options({ parentId: 'other-folder' })),
    /parent scope does not match/,
  );
});
