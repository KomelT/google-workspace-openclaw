import type { ServiceAccess } from './service-access.js';
import type { ExtendedAccount, ExtendedCall, ExtendedTool } from './extended-service-tools.js';

const schema = (properties: Record<string, unknown>, required: string[]) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  required,
});

const readFlags = ['--wrap-untrusted', '--readonly', '--json', '--no-input'];
const writeFlags = ['--json', '--no-input'];
const bounded = (value: unknown, name: string, max = 10_000): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0')) {
    throw new Error(`${name} must be a bounded nonempty string without NUL`);
  }
  return value;
};
const positional = (value: unknown, name: string): string => {
  const result = bounded(value, name);
  if (result.startsWith('-')) throw new Error(`${name} must not start with a dash`);
  return result;
};
const option = (name: string, value: string) => `${name}=${value}`;
const accountArg = (account: ExtendedAccount, value: unknown) => option('--account', account(value));

// gog accepts both a full resource and an ID for some commands.  These tools
// deliberately accept only full resource names so a missing space cannot be
// guessed or accidentally selected by gog.
const resource = (value: unknown, name: string, pattern: RegExp): string => {
  const result = positional(value, name);
  if (!pattern.test(result)) throw new Error(`${name} must be an exact Google Chat resource`);
  return result;
};
const space = (value: unknown) => resource(value, 'space', /^spaces\/[A-Za-z0-9][A-Za-z0-9._~-]*$/);
const message = (value: unknown, expectedSpace?: string) => {
  const result = resource(value, 'message', /^spaces\/[A-Za-z0-9][A-Za-z0-9._~-]*\/messages\/[A-Za-z0-9][A-Za-z0-9._~-]*$/);
  if (expectedSpace && !result.startsWith(`${expectedSpace}/`)) throw new Error('message must belong to space');
  return result;
};
const reaction = (value: unknown, expectedMessage?: string) => {
  const result = resource(value, 'reaction', /^spaces\/[A-Za-z0-9][A-Za-z0-9._~-]*\/messages\/[A-Za-z0-9][A-Za-z0-9._~-]*\/reactions\/[A-Za-z0-9][A-Za-z0-9._~-]*$/);
  if (expectedMessage && !result.startsWith(`${expectedMessage}/`)) throw new Error('reaction must belong to message');
  return result;
};
const emoji = (value: unknown): string => {
  const result = bounded(value, 'emoji', 32);
  if ([...result].length !== 1 || /[\u0000-\u001f\u007f]/u.test(result)) {
    throw new Error('emoji must be exactly one Unicode character');
  }
  return result;
};

/**
 * Additional gog v0.48.2 Chat operations. `gog chat dm space` is only
 * exposed as a clearly labeled write because it may create a space.
 */
export function registerChatExtraTools(
  serviceAccess: Readonly<ServiceAccess>,
  account: ExtendedAccount,
  call: ExtendedCall,
  tool: ExtendedTool,
): void {
  const enabled = serviceAccess.chat === 'read' || serviceAccess.chat === 'write';
  if (!enabled) return;

  tool(
    'google_workspace_chat_find_space',
    schema({ account: { type: 'string' }, displayName: { type: 'string', minLength: 1, maxLength: 10_000 } }, ['account', 'displayName']),
    p => call(['chat', 'spaces', 'find', positional(p.displayName, 'displayName'), '--exact', accountArg(account, p.account), ...readFlags]),
    'Find a Google Chat space by exact, case-insensitive display name. Read-only; verify the returned space resource before using it.',
  );
  tool(
    'google_workspace_chat_list_threads',
    schema({ account: { type: 'string' }, space: { type: 'string', minLength: 1 } }, ['account', 'space']),
    p => { const s = space(p.space); return call(['chat', 'threads', 'list', s, accountArg(account, p.account), '--max=50', ...readFlags]); },
    'List threads in the exact Google Chat space. Read-only; do not guess the space resource.',
  );
  tool(
    'google_workspace_chat_search_messages',
    schema({ account: { type: 'string' }, space: { type: 'string', minLength: 1 }, query: { type: 'string', minLength: 1, maxLength: 700 } }, ['account', 'space', 'query']),
    p => {
      const s = space(p.space);
      const q = bounded(p.query, 'query', 700).trim();
      // Accept only a literal phrase, never provider filter syntax from the caller.
      if (/["\\\u0000-\u001f\u007f]/u.test(q)) throw new Error('query must be a plain search phrase');
      return call(['chat', 'messages', 'search', `space.name = "${s}" AND "${q}"`, accountArg(account, p.account), ...readFlags]);
    },
    'Search for a literal phrase in the exact Google Chat space. Read-only; the Google search API excludes some app, private, blocked, and muted messages.',
  );
  tool(
    'google_workspace_chat_list_reactions',
    schema({ account: { type: 'string' }, message: { type: 'string', minLength: 1 }, space: { type: 'string', minLength: 1 } }, ['account', 'message', 'space']),
    p => { const m = message(p.message, space(p.space)); return call(['chat', 'messages', 'reactions', 'list', m, accountArg(account, p.account), '--max=50', ...readFlags]); },
    'List reactions on the exact message in the exact space. Read-only.',
  );

  if (serviceAccess.chat !== 'write') return;
  tool(
    'google_workspace_chat_find_or_create_dm',
    schema({ account: { type: 'string' }, email: { type: 'string', minLength: 1, maxLength: 254 } }, ['account', 'email']),
    p => {
      const email = bounded(p.email, 'email', 254);
      if (!/^[A-Za-z0-9][A-Za-z0-9._+%-]*@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$/.test(email)) {
        throw new Error('email must be an exact recipient email address');
      }
      return call(['chat', 'dm', 'space', email, accountArg(account, p.account), ...writeFlags]);
    },
    'Resolve the exact recipient email to a Google Chat DM from the exact allowed sender. May create the private DM if absent; does not send anything. Show sender and recipient and obtain explicit confirmation before invocation.',
  );
  tool(
    'google_workspace_chat_create_space',
    schema({ account: { type: 'string' }, displayName: { type: 'string', minLength: 1, maxLength: 10_000 } }, ['account', 'displayName']),
    p => call(['chat', 'spaces', 'create', positional(p.displayName, 'displayName'), accountArg(account, p.account), ...writeFlags]),
    'Create an empty Google Chat space with the exact display name. Show the account and display name and obtain explicit confirmation before invocation.',
  );
  tool(
    'google_workspace_chat_add_reaction',
    schema({ account: { type: 'string' }, space: { type: 'string', minLength: 1 }, message: { type: 'string', minLength: 1 }, emoji: { type: 'string', minLength: 1 } }, ['account', 'space', 'message', 'emoji']),
    p => { const s = space(p.space); const m = message(p.message, s); return call(['chat', 'messages', 'reactions', 'create', m, emoji(p.emoji), accountArg(account, p.account), '--space', s, ...writeFlags]); },
    'Add exactly one emoji reaction to the exact message. Show account, space, message, and emoji and obtain explicit confirmation.',
  );
  tool(
    'google_workspace_chat_remove_reaction',
    schema({ account: { type: 'string' }, message: { type: 'string', minLength: 1 }, reaction: { type: 'string', minLength: 1 } }, ['account', 'message', 'reaction']),
    p => { const m = message(p.message); const r = reaction(p.reaction, m); return call(['chat', 'messages', 'reactions', 'delete', r, accountArg(account, p.account), ...writeFlags]); },
    'Delete exactly the supplied reaction resource. Show account, message, and reaction and obtain explicit confirmation.',
  );
}
