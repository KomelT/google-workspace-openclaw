import test from 'node:test';
import assert from 'node:assert/strict';
import { registerCoreExtraTools } from '../dist/core-extra-tools.js';

const collect = access => {
  const tools = new Map();
  const account = value => {
    if (value !== 'a@example.com') throw new Error('account is not allowed');
    return value;
  };
  const calls = [];
  registerCoreExtraTools(access, account, async argv => {
    calls.push(argv);
    return { ok: true };
  }, (name, parameters, execute) => tools.set(name, { parameters, execute }));
  return { tools, calls };
};

test('extra exact reads build representative safe argv', async () => {
  const { tools, calls } = collect({ gmail: 'read', calendar: 'read', forms: 'read', people: 'read' });
  await tools.get('google_workspace_gmail_message_get').execute({ account: 'a@example.com', messageId: 'msg-1' });
  assert.deepEqual(calls[0], [
    'gmail', 'get', 'msg-1', '--account=a@example.com',
     '--wrap-untrusted', '--readonly', '--json', '--no-input', '--use-indexed-attachment-ids',
  ]);
  await tools.get('google_workspace_calendar_event_get').execute({
    account: 'a@example.com', calendarId: 'primary', eventId: 'event-1',
  });
  assert.ok(calls[1].includes('--readonly'));
  await tools.get('google_workspace_forms_responses_list').execute({ account: 'a@example.com', formId: 'form-1', page: 'next-1' });
  assert.deepEqual(calls[2], [
    'forms', 'responses', 'list', 'form-1', '--account=a@example.com', '--max=20', '--page=next-1',
    '--wrap-untrusted', '--readonly', '--json', '--no-input',
  ]);
});

test('extra tools are feature gated and preserve disabled services', () => {
  const { tools } = collect({ gmail: 'read' });
  assert.ok(tools.has('google_workspace_gmail_message_get'));
  assert.ok(tools.has('google_workspace_gmail_labels_list'));
  assert.equal(tools.has('google_workspace_calendar_event_get'), false);
  assert.equal(tools.has('google_workspace_contacts_get'), false);
  assert.equal(tools.has('google_workspace_meet_history_list'), false);
});

test('extra reads reject dash-prefixed IDs and non-allowlisted accounts', async () => {
  const { tools } = collect({ tasks: 'read' });
  assert.throws(() => tools.get('google_workspace_tasks_get').execute({
      account: 'a@example.com', tasklistId: '-bad', taskId: 'task-1',
    }),
    /must not start with a dash/,
  );
  assert.throws(() => tools.get('google_workspace_tasks_get').execute({
      account: 'other@example.com', tasklistId: 'list-1', taskId: 'task-1',
    }),
    /account is not allowed/,
  );
});

test('new writes are mode gated and restrict mutation to the exact target', async () => {
  const complete = 'google_workspace_tasks_complete';
  assert.equal(collect({ tasks: 'read' }).tools.has(complete), false);
  const { tools, calls } = collect({ tasks: 'write', contacts: 'write', slides: 'write' });
  const account = 'a@example.com';
  await tools.get(complete).execute({ account, tasklistId: 'list-1', taskId: 'task-1' });
  assert.deepEqual(calls[0], ['tasks', 'done', 'list-1', 'task-1', '--account=a@example.com', '--json', '--no-input']);
  const update = tools.get('google_workspace_contacts_update');
  assert.throws(() => update.execute({ account, resourceName: 'people/c123' }), /at least one contact field/);
  assert.throws(() => update.execute({ account, resourceName: '../other', given: 'Name' }), /exact People contact/);
  await update.execute({ account, resourceName: 'people/c123', given: 'Name' });
  assert.deepEqual(calls[1], ['contacts', 'update', 'people/c123', '--given=Name', '--account=a@example.com', '--json', '--no-input']);
  await tools.get('google_workspace_slides_update_notes').execute({ account, presentationId: 'deck', slideId: 'slide', notes: 'Speaker text' });
  assert.deepEqual(calls[2], ['slides', 'update-notes', 'deck', 'slide', '--notes=Speaker text', '--account=a@example.com', '--json', '--no-input']);
});
