import type { ServiceAccess } from './service-access.js';
import type { ExtendedAccount, ExtendedCall, ExtendedTool } from './extended-service-tools.js';

const schema = (properties: Record<string, unknown>, required: string[]) => ({
  type: 'object', additionalProperties: false, properties, required,
});
const flags = ['--wrap-untrusted', '--readonly', '--json', '--no-input'];
const opt = (name: string, value: string) => `${name}=${value}`;
const text = (value: unknown, name: string, max = 10_000): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0')) {
    throw new Error(`${name} must be a bounded nonempty string without NUL`);
  }
  if (value.startsWith('-')) throw new Error(`${name} must not start with a dash`);
  return value;
};
const accountArg = (account: ExtendedAccount, value: unknown) => opt('--account', account(value));
const max = (value: unknown, name: string, upper: number): string => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > upper) throw new Error(`${name} must be an integer from 1 to ${upper}`);
  return String(n);
};
const url = (value: unknown, name: string): string => {
  const result = text(value, name);
  let parsed: URL;
  try { parsed = new URL(result); } catch { throw new Error(`${name} must be an HTTP(S) URL`); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || !parsed.hostname) {
    throw new Error(`${name} must be an HTTP(S) URL without credentials`);
  }
  return result;
};
const property = (value: unknown): string => {
  const result = text(value, 'property');
  if (result.startsWith('sc-domain:')) return result;
  const parsed = new URL(url(result, 'property'));
  if (parsed.search || parsed.hash) throw new Error('property must be an exact Search Console property');
  return result;
};
const dateOrRelative = (value: unknown, name: string) => {
  const result = text(value, name, 64);
  if (!/^[A-Za-z0-9_-]+$/.test(result)) throw new Error(`${name} must be a date or documented relative date`);
  return result;
};

/** Additional bounded, read-only gog v0.48.2 surfaces. */
export function registerSpecialistExtraTools(
  serviceAccess: Readonly<ServiceAccess>,
  account: ExtendedAccount,
  call: ExtendedCall,
  tool: ExtendedTool,
): void {
  const enabled = (service: keyof ServiceAccess) =>
    serviceAccess[service] === 'read' || serviceAccess[service] === 'write';
  const read = (argv: string[]) => call([...argv, ...flags]);

  if (enabled('drive')) {
    tool('google_workspace_drive_files_list',
      schema({ account: { type: 'string' }, parentId: { type: 'string' }, max: { type: 'integer', minimum: 1, maximum: 100 } }, ['account']),
      p => read(['drive', 'ls', ...(p.parentId === undefined ? [] : [opt('--parent', text(p.parentId, 'parentId'))]),
        ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 100))]), accountArg(account, p.account)]),
      'List Drive file metadata only for the exact allowed account; no file content or local output.');
    tool('google_workspace_drive_file_get',
      schema({ account: { type: 'string' }, fileId: { type: 'string', minLength: 1 } }, ['account', 'fileId']),
      p => read(['drive', 'get', text(p.fileId, 'fileId'), accountArg(account, p.account)]),
      'Get metadata for one exact Drive file ID in the exact allowed account; read-only.');
    tool('google_workspace_drive_permissions_list',
      schema({ account: { type: 'string' }, fileId: { type: 'string', minLength: 1 } }, ['account', 'fileId']),
      p => read(['drive', 'permissions', text(p.fileId, 'fileId'), accountArg(account, p.account)]),
      'List permissions for one exact Drive file ID; does not share, unshare, or change access.');
    tool('google_workspace_drive_shared_drives_list',
      schema({ account: { type: 'string' }, max: { type: 'integer', minimum: 1, maximum: 100 } }, ['account']),
      p => read(['drive', 'drives', ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 100))]), accountArg(account, p.account)]),
      'List shared-drive metadata for the exact allowed account; read-only.');
    tool('google_workspace_drive_revisions_list',
      schema({ account: { type: 'string' }, fileId: { type: 'string', minLength: 1 }, max: { type: 'integer', minimum: 1, maximum: 200 } }, ['account', 'fileId']),
      p => read(['drive', 'revisions', 'list', text(p.fileId, 'fileId'),
        ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 200))]), accountArg(account, p.account)]),
      'List revision metadata for one exact Drive file; does not download or restore revisions.');
  }

  if (enabled('classroom')) {
    tool('google_workspace_classroom_courses_list',
      schema({ account: { type: 'string' }, state: { type: 'string' }, max: { type: 'integer', minimum: 1, maximum: 100 } }, ['account']),
      p => read(['classroom', 'courses', 'list',
        ...(p.state === undefined ? [] : [opt('--state', text(p.state, 'state', 128))]),
        ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 100))]), accountArg(account, p.account)]),
      'List Classroom course metadata for the exact allowed account; do not infer or enroll in a course.');
    tool('google_workspace_classroom_coursework_list',
      schema({ account: { type: 'string' }, courseId: { type: 'string', minLength: 1 }, state: { type: 'string' }, max: { type: 'integer', minimum: 1, maximum: 100 } }, ['account', 'courseId']),
      p => read(['classroom', 'coursework', 'list', text(p.courseId, 'courseId'),
        ...(p.state === undefined ? [] : [opt('--state', text(p.state, 'state', 64))]),
        ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 100))]), accountArg(account, p.account)]),
      'List coursework metadata for one exact Classroom course; read-only and no submissions mutation.');
  }

  if (enabled('appscript')) {
    tool('google_workspace_appscript_deployments_list',
      schema({ account: { type: 'string' }, scriptId: { type: 'string', minLength: 1 }, max: { type: 'integer', minimum: 1, maximum: 100 } }, ['account', 'scriptId']),
      p => read(['appscript', 'deployments', 'list', text(p.scriptId, 'scriptId'),
        ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 100))]), accountArg(account, p.account)]),
      'List Apps Script deployment metadata only. This tool cannot execute, pull, or read project code.');
    tool('google_workspace_appscript_versions_list',
      schema({ account: { type: 'string' }, scriptId: { type: 'string', minLength: 1 }, max: { type: 'integer', minimum: 1, maximum: 100 } }, ['account', 'scriptId']),
      p => read(['appscript', 'versions', 'list', text(p.scriptId, 'scriptId'),
        ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 100))]), accountArg(account, p.account)]),
      'List Apps Script version metadata only; execution and project-code access are not supported.');
  }

  if (enabled('sites')) {
    tool('google_workspace_sites_list',
      schema({ account: { type: 'string' }, max: { type: 'integer', minimum: 1, maximum: 100 } }, ['account']),
      p => read(['sites', 'list', ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 100))]), accountArg(account, p.account)]),
      'List Google Site metadata visible to the exact allowed account; read-only.');
    tool('google_workspace_sites_search',
      schema({ account: { type: 'string' }, query: { type: 'string', minLength: 1 } }, ['account', 'query']),
      p => read(['sites', 'search', text(p.query, 'query'), accountArg(account, p.account)]),
      'Search Google Site metadata by the supplied query; no site mutation or content export.');
  }

  if (enabled('searchconsole')) {
    tool('google_workspace_searchconsole_url_inspect',
      schema({ account: { type: 'string' }, property: { type: 'string', minLength: 1 }, url: { type: 'string', minLength: 1 } }, ['account', 'property', 'url']),
      p => read(['searchconsole', 'inspect', property(p.property), url(p.url, 'url'), accountArg(account, p.account)]),
      'Inspect one exact URL under one exact Search Console property; read-only.');
    tool('google_workspace_searchconsole_query',
      schema({ account: { type: 'string' }, property: { type: 'string', minLength: 1 }, from: { type: 'string' }, to: { type: 'string' }, dimensions: { type: 'string' }, type: { type: 'string' }, max: { type: 'integer', minimum: 1, maximum: 1000 } }, ['account', 'property']),
      p => read(['searchconsole', 'query', property(p.property),
        ...(p.from === undefined ? [] : [opt('--from', dateOrRelative(p.from, 'from'))]),
        ...(p.to === undefined ? [] : [opt('--to', dateOrRelative(p.to, 'to'))]),
        ...(p.dimensions === undefined ? [] : [opt('--dimensions', text(p.dimensions, 'dimensions', 256))]),
        ...(p.type === undefined ? [] : [opt('--type', text(p.type, 'type', 32))]),
        ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 1000))]), accountArg(account, p.account)]),
      'Run a bounded read-only Search Console analytics query; arbitrary request/file input is not accepted.');
  }

  if (enabled('analytics')) {
    tool('google_workspace_analytics_accounts_list',
      schema({ account: { type: 'string' }, max: { type: 'integer', minimum: 1, maximum: 200 } }, ['account']),
      p => read(['analytics', 'accounts', ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 200))]), accountArg(account, p.account)]),
      'List Google Analytics account summaries for the exact allowed account; read-only.');
    tool('google_workspace_analytics_report',
      schema({ account: { type: 'string' }, property: { type: 'string', minLength: 1 }, from: { type: 'string' }, to: { type: 'string' }, dimensions: { type: 'string' }, metrics: { type: 'string' }, max: { type: 'integer', minimum: 1, maximum: 1000 } }, ['account', 'property']),
      p => read(['analytics', 'report', text(p.property, 'property'),
        ...(p.from === undefined ? [] : [opt('--from', dateOrRelative(p.from, 'from'))]),
        ...(p.to === undefined ? [] : [opt('--to', dateOrRelative(p.to, 'to'))]),
        ...(p.dimensions === undefined ? [] : [opt('--dimensions', text(p.dimensions, 'dimensions', 512))]),
        ...(p.metrics === undefined ? [] : [opt('--metrics', text(p.metrics, 'metrics', 512))]),
        ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 1000))]), accountArg(account, p.account)]),
      'Run a bounded read-only GA4 report with explicit property and dimensions/metrics; no arbitrary API request.');
  }

  if (enabled('youtube')) {
    tool('google_workspace_youtube_search',
      schema({ account: { type: 'string' }, query: { type: 'string', minLength: 1 }, type: { type: 'string' }, max: { type: 'integer', minimum: 1, maximum: 50 } }, ['account', 'query']),
      p => read(['youtube', 'search', 'list', text(p.query, 'query'),
        ...(p.type === undefined ? [] : [opt('--type', text(p.type, 'type', 64))]),
        ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 50))]), accountArg(account, p.account)]),
      'Search YouTube metadata only; no comments, uploads, subscriptions, or other mutations.');
    tool('google_workspace_youtube_videos_list',
      schema({ account: { type: 'string' }, ids: { type: 'string', minLength: 1 }, max: { type: 'integer', minimum: 1, maximum: 50 } }, ['account', 'ids']),
      p => read(['youtube', 'videos', 'list', opt('--id', text(p.ids, 'ids', 512)),
        ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 50))]), accountArg(account, p.account)]),
      'Get metadata for explicitly supplied YouTube video IDs only; read-only.');
    tool('google_workspace_youtube_channels_list',
      schema({ account: { type: 'string' }, ids: { type: 'string' }, mine: { type: 'boolean' }, max: { type: 'integer', minimum: 1, maximum: 50 } }, ['account']),
      p => read(['youtube', 'channels', 'list',
        ...(p.ids === undefined ? [] : [opt('--id', text(p.ids, 'ids', 512))]),
        ...(p.mine === true ? ['--mine'] : []),
        ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 50))]), accountArg(account, p.account)]),
      'List YouTube channel metadata by explicit IDs or the authenticated account; read-only.');
  }

  if (enabled('drivelabels')) {
    tool('google_workspace_drive_labels_list',
      schema({ account: { type: 'string' }, max: { type: 'integer', minimum: 1, maximum: 100 } }, ['account']),
      p => read(['drive', 'labels', 'list', ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 100))]), accountArg(account, p.account)]),
      'List Drive label schemas for the exact allowed account; no label mutation.');
    tool('google_workspace_drive_label_get',
      schema({ account: { type: 'string' }, name: { type: 'string', minLength: 1 } }, ['account', 'name']),
      p => read(['drive', 'labels', 'get', text(p.name, 'name'), accountArg(account, p.account)]),
      'Get one exact Drive label schema; read-only and no labels are applied.');
  }

  if (enabled('photos')) {
    tool('google_workspace_photos_list',
      schema({ account: { type: 'string' }, max: { type: 'integer', minimum: 1, maximum: 100 } }, ['account']),
      p => read(['photos', 'list', ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 100))]), accountArg(account, p.account)]),
      'List app-created Google Photos media metadata; no download or upload is exposed.');
    tool('google_workspace_photos_get',
      schema({ account: { type: 'string' }, mediaItemId: { type: 'string', minLength: 1 } }, ['account', 'mediaItemId']),
      p => read(['photos', 'get', text(p.mediaItemId, 'mediaItemId'), accountArg(account, p.account)]),
      'Get one exact app-created Google Photos media item metadata; read-only.');
  }

  if (enabled('adsense')) {
    tool('google_workspace_adsense_accounts_list',
      schema({ account: { type: 'string' }, max: { type: 'integer', minimum: 1, maximum: 200 } }, ['account']),
      p => read(['adsense', 'accounts', 'list', ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 200))]), accountArg(account, p.account)]),
      'List accessible AdSense account metadata for the exact allowed account; read-only.');
    tool('google_workspace_adsense_account_get',
      schema({ account: { type: 'string' }, adsenseAccount: { type: 'string', minLength: 1 } }, ['account', 'adsenseAccount']),
      p => read(['adsense', 'accounts', 'get', text(p.adsenseAccount, 'adsenseAccount'), accountArg(account, p.account)]),
      'Get one exact AdSense account metadata resource; read-only.');
    tool('google_workspace_adsense_sites_list',
      schema({ account: { type: 'string' }, adsenseAccount: { type: 'string', minLength: 1 }, max: { type: 'integer', minimum: 1, maximum: 100 } }, ['account', 'adsenseAccount']),
      p => read(['adsense', 'sites', 'list', text(p.adsenseAccount, 'adsenseAccount'),
        ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 100))]), accountArg(account, p.account)]),
      'List AdSense sites for one exact AdSense account resource; read-only.');
  }

  if (enabled('photospicker')) {
    tool('google_workspace_photos_picker_session_get',
      schema({ account: { type: 'string' }, sessionId: { type: 'string', minLength: 1 } }, ['account', 'sessionId']),
      p => read(['photos', 'picker', 'get', text(p.sessionId, 'sessionId'), accountArg(account, p.account)]),
      'Get one exact Photos Picker session; does not create, wait on, delete, download, or alter a session.');
    tool('google_workspace_photos_picker_media_list',
      schema({ account: { type: 'string' }, sessionId: { type: 'string', minLength: 1 }, max: { type: 'integer', minimum: 1, maximum: 100 } }, ['account', 'sessionId']),
      p => read(['photos', 'picker', 'list', text(p.sessionId, 'sessionId'),
        ...(p.max === undefined ? [] : [opt('--max', max(p.max, 'max', 100))]), accountArg(account, p.account)]),
      'List media metadata already selected in one exact Photos Picker session; no bytes are downloaded.');
  }
}
