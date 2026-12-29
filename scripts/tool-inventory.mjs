import entry from '../dist/index.js';
import { readFile } from 'node:fs/promises';

// Register against an inert API: no Gateway, provider, or subprocess calls.
const manifest = JSON.parse(await readFile(new URL('../openclaw.plugin.json', import.meta.url), 'utf8'));
const services = manifest.configSchema.properties.serviceAccess.properties;
const registered = new Set();
function toolsFor(serviceAccess) {
  const names = [];
  entry.register({
    pluginConfig: {
      allowedAccounts: ['inventory@example.invalid'],
      serviceAccess,
      downloadRoot: '/var/tmp/google-workspace-tool-inventory',
      gmailAttachmentDownloadRoot: '/var/tmp/google-workspace-gmail-attachment-inventory',
    },
    registerTool: tool => names.push(tool.name),
    registerHttpRoute() {},
  });
  for (const name of names) registered.add(name);
  return names.filter(name => !['google_workspace_auth_status', 'google_workspace_oauth_start', 'google_workspace_setup_status'].includes(name));
}
const rows = Object.entries(services).map(([service, schema]) => {
  const modes = schema.enum ?? [];
  const read = modes.includes('read') ? toolsFor({ [service]: 'read' }) : [];
  const write = modes.includes('write') ? toolsFor({ [service]: 'write' }).filter(name => !read.includes(name)) : [];
  return { service, modes, read, write };
});
const advertised = new Set(manifest.contracts.tools);
const unadvertised = [...registered].filter(name => !advertised.has(name));
const unregistered = [...advertised].filter(name => !registered.has(name));
if (unadvertised.length || unregistered.length) {
  console.error(JSON.stringify({ unadvertised, unregistered }));
  process.exitCode = 1;
}
if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 2));
else {
  for (const { service, modes, read, write } of rows) {
    console.log(`${service}: ${read.length} read, ${write.length} write${modes.length === 1 ? ' (off only)' : ''}`);
    for (const name of read) console.log(`  read   ${name}`);
    for (const name of write) console.log(`  write  ${name}`);
  }
}
