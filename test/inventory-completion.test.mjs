import test from 'node:test';
import assert from 'node:assert/strict';
import { readDriveInventory } from '../dist/drive-inventory.js';

const account = 'owner@example.com';
const inventory = fields => readDriveInventory({
  account, allowedAccounts: [account],
  credential: { identity: account, scopes: ['https://www.googleapis.com/auth/drive.readonly'] },
  read: async () => ({ files: [], ...fields }),
});

test('each single completion alias accepts only booleans', async () => {
  for (const key of ['complete', 'completed', 'incompleteSearch']) {
    for (const value of [true, false]) {
      const page = await inventory({ [key]: value });
      assert.equal(page.complete, key === 'incompleteSearch' ? !value : value);
      assert.equal(page.incompleteSearch, !page.complete);
    }
    await assert.rejects(inventory({ [key]: undefined }), /completion/);
  }
});

test('duplicate aliases and contradictory terminal completion fail closed', async () => {
  for (const fields of [
    { complete: true, completed: true }, { complete: true, completed: false },
    { complete: false, completed: true, incompleteSearch: true },
    { completed: true, incompleteSearch: true }, { complete: false, incompleteSearch: false },
    { completed: false, incompleteSearch: false },
  ]) await assert.rejects(inventory(fields), /completion/);
});
