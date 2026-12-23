import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import entry from '../dist/index.js';

const SENTINEL = 'must-not-leak-raw-client-secret';
const A = 'example@example.com';

async function fixture(t, options = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'gw-readiness-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const executable = path.join(dir, 'gog');
  const calls = path.join(dir, 'calls');
  if (!options.missingBinary) {
    const script = `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args) + '\\n');
if (args.includes('--version')) process.stdout.write(${JSON.stringify(options.version ?? 'v0.48.2 (build)')});
else if (args.includes('credentials') && args.includes('list')) process.stdout.write(${JSON.stringify(JSON.stringify({ clients: options.clients ?? [{ client: 'workspace', path: `/private/${SENTINEL}`, client_secret: SENTINEL }] }))});
else process.exit(1);
`;
    await writeFile(executable, script);
    await chmod(executable, 0o700);
  }
  const tools = new Map(), services = [], logs = [];
  const { promise: firstLog, resolve: logEvent } = Promise.withResolvers();
  const log = (...args) => { logs.push(args.join(' ')); logEvent(logs.at(-1)); };
  entry.register({
    pluginConfig: {
      ...(options.unconfigured ? {} : { allowedAccounts: [A], serviceAccess: { gmail: 'read' } }),
      gogBinary: executable, gogHome: dir, oauthClient: 'workspace',
      publicOrigin: 'https://gateway.example', ...(options.config ?? {}),
    },
    registerTool: tool => tools.set(tool.name, tool),
    registerHttpRoute() {},
    registerService: service => services.push(service),
    logger: { debug: log, info: log, warn: log, error: log },
  });
  const argv = async () => {
    try { return (await readFile(calls, 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  };
  const setup = async (params = {}) => {
    const tool = tools.get('google_workspace_setup_status');
    assert.ok(tool, 'setup guidance tool is registered');
    const result = await tool.execute('test', params);
    return JSON.parse(result.content[0].text);
  };
  return { tools, services, logs, firstLog, setup, argv };
}

test('setup inspection is inert until explicitly invoked and does not expose credential metadata', async t => {
  const f = await fixture(t, { config: { keyringPassword: 'fake-keyring-value' } });
  assert.deepEqual(await f.argv(), []);
  const result = await f.setup();
  const argv = await f.argv();
  assert.ok(argv.some(args => args.includes('--version')));
  assert.ok(argv.some(args => args.includes('credentials') && args.includes('list')));
  assert.ok(argv.every(args => !args.includes('add') && !args.includes('send')));
  assert.doesNotMatch(JSON.stringify(result), new RegExp(SENTINEL));
  assert.doesNotMatch(f.logs.join('\n'), new RegExp(SENTINEL));
});

test('setup distinguishes missing gog, unsupported version, and missing OAuth client', async t => {
  const cases = [
    [{ missingBinary: true }, 'GOG_MISSING_EXECUTABLE', 'missing', 'unknown'],
    [{ version: 'v0.48.1' }, 'GOG_VERSION_UNSUPPORTED', 'unsupported', 'unknown'],
    [{ clients: [{ client: 'workspace', domains: ['example.com'] }] }, 'GOG_CLIENT_CREDENTIALS_MISSING', 'available', 'missing'],
  ];
  for (const [options, code, binary, credentials] of cases) {
    const f = await fixture(t, options);
    const result = await f.setup();
    assert.equal(result.executable.status, binary);
    assert.equal(result.localCredentials.status, credentials);
    assert.ok(result.nextStepCodes.includes(code));
    assert.equal(result.ready, false);
  }
});

test('fresh install without service settings exposes only local onboarding diagnostics', async t => {
  const f = await fixture(t, { unconfigured: true });
  assert.deepEqual([...f.tools.keys()], ['google_workspace_setup_status']);
  const result = await f.setup();
  assert.equal(result.localCredentials.status, 'present');
  assert.equal(result.providerAuth.status, 'not_checked');
  assert.ok(result.nextStepCodes.includes('WORKSPACE_SERVICE_ACCESS_REQUIRED'));
  assert.equal(result.ready, false);
  await assert.rejects(f.setup({ account: A }), /Configure allowedAccounts and serviceAccess first/);
});

test('Gateway startup hook schedules a non-blocking, sanitized setup notice', { timeout: 7000 }, async t => {
  const f = await fixture(t, { missingBinary: true });
  assert.deepEqual(f.logs, []);
  const service = f.services.find(service => service.id === 'google-workspace-gog-readiness');
  assert.ok(service);
  assert.equal(service.start(), undefined);
  assert.match(await f.firstLog, /GOG_MISSING_EXECUTABLE/);
  assert.doesNotMatch(f.logs.join('\n'), new RegExp(SENTINEL));
});
