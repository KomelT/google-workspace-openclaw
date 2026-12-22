import type { ServiceAccess } from './service-access.js';

/**
 * The small callback surface keeps these tools independent of the plugin
 * entrypoint.  `call` is the already configured, JSON-parsing gog runner.
 */
export type ExtendedAccount = (value: unknown) => string;
export type ExtendedCall = (argv: string[]) => Promise<unknown>;
export type ExtendedTool = (
  name: string,
  parameters: unknown,
  execute: (params: Record<string, unknown>) => Promise<unknown>,
  description?: string,
) => void;

const schema = (properties: Record<string, unknown>, required: string[]) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  required,
});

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
const jsonReadFlags = ['--wrap-untrusted', '--readonly', '--json', '--no-input'];
const jsonWriteFlags = ['--json', '--no-input'];

function httpsUrl(value: unknown, name: string): string {
  const text = positional(value, name);
  let url: URL;
  try { url = new URL(text); } catch { throw new Error(`${name} must be an HTTP(S) URL`); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${name} must be an HTTP(S) URL`);
  }
  if (url.username || url.password || !url.hostname) {
    throw new Error(`${name} must be an HTTP(S) URL without credentials`);
  }
  return text;
}

function searchProperty(value: unknown): string {
  const property = positional(value, 'property');
  if (property.startsWith('sc-domain:')) {
    const domain = property.slice('sc-domain:'.length);
    if (!/^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/.test(domain)) {
      throw new Error('property must be an exact Search Console property');
    }
    return property;
  }
  const url = httpsUrl(property, 'property');
  const parsed = new URL(url);
  if (parsed.search || parsed.hash) throw new Error('property must be an exact Search Console property');
  return url;
}

/**
 * Registers the intentionally narrow additions not shared with index.ts.
 *
 * The caller supplies the same account, call, and tool callbacks used by the
 * main entrypoint.  OAuth scopes are selected by service-access.ts: Classroom
 * includes classroom.courses.readonly, Apps Script includes
 * script.projects.readonly, and Search Console includes webmasters.readonly.
 */
export function registerExtendedServiceTools(
  serviceAccess: Readonly<ServiceAccess>,
  account: ExtendedAccount,
  call: ExtendedCall,
  tool: ExtendedTool,
): void {
  const enabled = (service: keyof ServiceAccess) =>
    serviceAccess[service] === 'read' || serviceAccess[service] === 'write';

  if (enabled('classroom')) {
    tool(
      'google_workspace_classroom_course_get',
      schema({ account: { type: 'string' }, courseId: { type: 'string', minLength: 1 } }, ['account', 'courseId']),
      p => call(['classroom', 'courses', 'get', positional(p.courseId, 'courseId'), accountArg(account, p.account), ...jsonReadFlags]),
      'Get one exact Google Classroom course. Read-only; do not guess the course ID.',
    );
    if (serviceAccess.classroom === 'write') {
      tool(
        'google_workspace_classroom_course_create',
        schema({ account: { type: 'string' }, name: { type: 'string', minLength: 1, maxLength: 10_000 } }, ['account', 'name']),
        p => call([
          'classroom', 'courses', 'create',
          option('--name', bounded(p.name, 'name')),
          // Deliberately never ACTIVE: creation is an explicitly restricted,
          // provisioned course and cannot enroll or expose a live class.
          '--state=PROVISIONED',
          accountArg(account, p.account), ...jsonWriteFlags,
        ]),
        'Create one explicitly PROVISIONED (restricted, not ACTIVE) Classroom course. Show the name and obtain confirmation first.',
      );
    }
  }

  if (enabled('appscript')) {
    tool(
      'google_workspace_appscript_project_get',
      schema({ account: { type: 'string' }, projectId: { type: 'string', minLength: 1 } }, ['account', 'projectId']),
      p => call(['appscript', 'get', positional(p.projectId, 'projectId'), accountArg(account, p.account), ...jsonReadFlags]),
      'Get Apps Script project metadata only. This tool cannot execute or read project code.',
    );
    if (serviceAccess.appscript === 'write') {
      tool(
        'google_workspace_appscript_project_create',
        schema({ account: { type: 'string' }, title: { type: 'string', minLength: 1, maxLength: 10_000 } }, ['account', 'title']),
        p => call(['appscript', 'create', option('--title', bounded(p.title, 'title')), accountArg(account, p.account), ...jsonWriteFlags]),
        'Create one empty Apps Script project. Show the title and obtain confirmation; execution is not supported.',
      );
    }
  }

  if (enabled('searchconsole')) {
    tool(
      'google_workspace_searchconsole_sites_list',
      schema({ account: { type: 'string' } }, ['account']),
      p => call(['searchconsole', 'sites', 'list', accountArg(account, p.account), ...jsonReadFlags]),
      'List Search Console sites for the exact allowed account, read-only.',
    );
    tool(
      'google_workspace_searchconsole_sitemaps_list',
      schema({ account: { type: 'string' }, property: { type: 'string', minLength: 1 } }, ['account', 'property']),
      p => call(['searchconsole', 'sitemaps', 'list', searchProperty(p.property), accountArg(account, p.account), ...jsonReadFlags]),
      'List sitemaps for the exact Search Console property, read-only.',
    );
    if (serviceAccess.searchconsole === 'write') {
      tool(
        'google_workspace_searchconsole_sitemap_submit',
        schema({
          account: { type: 'string' },
          property: { type: 'string', minLength: 1 },
          sitemap: { type: 'string', minLength: 1 },
        }, ['account', 'property', 'sitemap']),
        p => call([
          'searchconsole', 'sitemaps', 'submit',
          searchProperty(p.property), httpsUrl(p.sitemap, 'sitemap'),
          accountArg(account, p.account), ...jsonWriteFlags,
        ]),
        'Submit exactly the supplied HTTP(S) sitemap to exactly the supplied Search Console property. No delete operation is exposed; show both values and obtain confirmation.',
      );
    }
  }

  // Google Sites is Drive-backed in gog and its supported surface is read-only
  // here even if a legacy configuration says "write".  Never register a write.
  if (enabled('sites')) {
    tool(
      'google_workspace_sites_get',
      schema({ account: { type: 'string' }, siteId: { type: 'string', minLength: 1 } }, ['account', 'siteId']),
      p => call(['sites', 'get', positional(p.siteId, 'siteId'), accountArg(account, p.account), ...jsonReadFlags]),
      'Get one exact Google Site. Read-only; this extension provides no Sites write tool.',
    );
  }
}
