import test from 'node:test';
import assert from 'node:assert/strict';
import { registerChatExtraTools } from '../dist/chat-extra-tools.js';

const setup = (mode = 'read') => {
  const tools = new Map();
  const calls = [];
  registerChatExtraTools({ chat: mode }, x => String(x), async argv => (calls.push(argv), { ok: true }), (name, _schema, execute, description) => tools.set(name, { execute, description }));
  return { tools, calls };
};
const run = async (mode, name, params) => {
  const x = setup(mode);
  await x.tools.get(name).execute(params);
  return x.calls[0];
};

test('read tools are gated and use readonly wrapped argv', async () => {
  const x = setup('off');
  assert.equal(x.tools.size, 0);
  assert.deepEqual(await run('read', 'google_workspace_chat_list_threads', { account: 'a@example.com', space: 'spaces/abc' }), [
    'chat', 'threads', 'list', 'spaces/abc', '--account=a@example.com', '--max=50', '--wrap-untrusted', '--readonly', '--json', '--no-input',
  ]);
});
test('search always restricts the exact space', async () => {
  const argv = await run('read', 'google_workspace_chat_search_messages', { account: 'a@example.com', space: 'spaces/abc', query: 'text = hello' });
  assert.equal(argv[3], 'space.name = "spaces/abc" AND "text = hello"');
  assert.throws(() => setup('read').tools.get('google_workspace_chat_search_messages').execute({ account: 'a', space: 'spaces/abc', query: 'x" OR y' }));
});
test('writes are absent in read mode and present only in write mode', () => {
  assert.equal(setup('read').tools.has('google_workspace_chat_add_reaction'), false);
  assert.equal(setup('write').tools.has('google_workspace_chat_add_reaction'), true);
});
test('reaction write validates resource ownership and emits conservative args', async () => {
  const argv = await run('write', 'google_workspace_chat_add_reaction', { account: 'a@example.com', space: 'spaces/abc', message: 'spaces/abc/messages/m1', emoji: '👍' });
  assert.deepEqual(argv, ['chat', 'messages', 'reactions', 'create', 'spaces/abc/messages/m1', '👍', '--account=a@example.com', '--space', 'spaces/abc', '--json', '--no-input']);
  assert.throws(() => setup('write').tools.get('google_workspace_chat_add_reaction').execute({ account: 'a', space: 'spaces/abc', message: 'spaces/other/messages/m1', emoji: '👍' }));
});

test('DM resolution can create a space and is explicitly write-gated without sending', async () => {
  const name = 'google_workspace_chat_find_or_create_dm';
  assert.equal(setup('read').tools.has(name), false);
  const argv = await run('write', name, { account: 'a@example.com', email: 'recipient@example.org' });
  assert.deepEqual(argv, ['chat', 'dm', 'space', 'recipient@example.org', '--account=a@example.com', '--json', '--no-input']);
  assert.throws(() => setup('write').tools.get(name).execute({ account: 'a', email: '--help@example.org' }), /exact recipient/);
});
