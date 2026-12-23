import test from 'node:test';
import assert from 'node:assert/strict';
import { registerSpecialistExtraTools } from '../dist/specialist-extra-tools.js';

const setup = (access) => {
  const registered = new Map();
  const calls = [];
  const account = value => {
    if (value !== 'allowed@example.com') throw new Error('account callback rejected');
    return value;
  };
  const call = async argv => {
    calls.push(argv);
    return { ok: true };
  };
  const tool = (name, parameters, execute, description) =>
    registered.set(name, { parameters, execute, description });
  registerSpecialistExtraTools(access, account, call, tool);
  return { registered, calls };
};

test('registers only enabled bounded read tools', () => {
  const { registered } = setup({
    drive: 'read', classroom: 'read', appscript: 'read', sites: 'read',
    searchconsole: 'read', analytics: 'read', youtube: 'read',
    drivelabels: 'read', photos: 'read', adsense: 'read', photospicker: 'read',
  });
  assert.ok(registered.has('google_workspace_drive_files_list'));
  assert.ok(registered.has('google_workspace_analytics_report'));
  assert.ok(registered.has('google_workspace_photos_picker_media_list'));
  assert.equal(registered.has('google_workspace_appscript_run'), false);
  assert.equal(registered.has('google_workspace_drive_upload'), false);
});

test('Drive list uses exact account and read-only safety flags', async () => {
  const { registered, calls } = setup({ drive: 'read' });
  await registered.get('google_workspace_drive_files_list').execute({
    account: 'allowed@example.com', parentId: 'folder123', max: 25,
  });
  assert.deepEqual(calls[0], [
    'drive', 'ls', '--parent=folder123', '--max=25', '--account=allowed@example.com',
    '--wrap-untrusted', '--readonly', '--json', '--no-input',
  ]);
});

test('Search Console query has no arbitrary request or file input', async () => {
  const { registered, calls } = setup({ searchconsole: 'read' });
  await registered.get('google_workspace_searchconsole_query').execute({
    account: 'allowed@example.com', property: 'https://example.com/', max: 10,
  });
  assert.equal(calls[0].some(value => value.startsWith('--request=') || value.startsWith('@')), false);
});

test('Apps Script metadata tools never expose execution', async () => {
  const { registered, calls } = setup({ appscript: 'read' });
  assert.equal(registered.has('google_workspace_appscript_run'), false);
  await registered.get('google_workspace_appscript_versions_list').execute({
    account: 'allowed@example.com', scriptId: 'script123', max: 2,
  });
  assert.deepEqual(calls[0], [
    'appscript', 'versions', 'list', 'script123', '--max=2',
    '--account=allowed@example.com', '--wrap-untrusted', '--readonly', '--json', '--no-input',
  ]);
});

test('rejects dash-prefixed identifiers and preserves account callback', async () => {
  const { registered } = setup({ youtube: 'read' });
  await assert.rejects(async () => registered.get('google_workspace_youtube_videos_list').execute({
      account: 'allowed@example.com', ids: '-all',
    }),
    /must not start with a dash/,
  );
  await assert.rejects(async () => registered.get('google_workspace_youtube_search').execute({
      account: 'other@example.com', query: 'cats',
    }),
    /account callback rejected/,
  );
});
