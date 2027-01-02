import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { downloadDriveFile } from '../dist/drive-download.js';

const account = 'user@example.test';
function options(size, bytes = 1, mimeType = 'text/plain') {
  return {
    account, allowedAccounts: [account], fileId: 'item',
    readMetadata: async () => ({ file: { mimeType, size } }),
    download: async argv => {
      await writeFile(argv[argv.indexOf('--out') + 1], Buffer.alloc(bytes));
      return { code: 0 };
    },
  };
}

test('oversize regular files never start a transfer', async () => {
  for (const size of [1400001, '1400001', '9223372036854775807']) {
    await assert.rejects(downloadDriveFile({ ...options(size), download: assert.fail }), /DRIVE_FILE_TOO_LARGE/);
  }
});

test('accepts the boundary and measures exports independently', async () => {
  assert.equal((await downloadDriveFile(options('1400000', 1400000))).bytes, 1400000);
  assert.equal((await downloadDriveFile(options('2000000', 1, 'application/vnd.google-apps.document'))).bytes, 1);
});

test('unknown and understated sizes still undergo post-transfer checks', async () => {
  for (const size of [undefined, '1']) {
    await assert.rejects(downloadDriveFile(options(size, 1400001)), /exceeds the configured output limit/);
  }
});
