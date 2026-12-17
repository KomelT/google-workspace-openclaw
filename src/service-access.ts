// Fixed order for the complete gog v0.48.2 auth services catalog.
const DRIVE_READ = 'drive.readonly';
const SCOPE_PREFIX = 'https://www.googleapis.com/auth/';
const DELEGATION_REQUIRED = 'requires service-account auth with domain-wide delegation, which this plugin does not implement';
type CatalogEntry = {
  mixedReadScopes?: readonly string[];
  write?: true;
  driveBacked?: true;
  unavailable?: string;
};
const CATALOG = {
  gmail: { write: true },
  calendar: { mixedReadScopes: ['calendar.readonly'] },
  chat: { mixedReadScopes: [
    'chat.memberships.readonly', 'chat.messages.readonly', 'chat.spaces.readonly', 'chat.users.readstate.readonly',
  ] },
  classroom: { mixedReadScopes: [
    'classroom.announcements.readonly', 'classroom.courses.readonly',
    'classroom.coursework.me.readonly', 'classroom.coursework.students.readonly',
    'classroom.courseworkmaterials.readonly', 'classroom.guardianlinks.students.readonly',
    'classroom.profile.emails', 'classroom.profile.photos', 'classroom.rosters.readonly', 'classroom.topics.readonly',
  ] },
  drive: { write: true, driveBacked: true },
  driveactivity: {},
  drivelabels: {},
  docs: { mixedReadScopes: ['documents.readonly', DRIVE_READ], driveBacked: true },
  slides: { mixedReadScopes: ['presentations.readonly', DRIVE_READ], driveBacked: true },
  contacts: { mixedReadScopes: ['contacts.other.readonly', 'contacts.readonly', 'directory.readonly'] },
  tasks: { mixedReadScopes: ['tasks.readonly'] },
  sheets: { mixedReadScopes: ['spreadsheets.readonly', DRIVE_READ], driveBacked: true },
  people: {},
  forms: { mixedReadScopes: ['forms.body.readonly', 'forms.responses.readonly'] },
  sites: { write: true, driveBacked: true },
  meet: { mixedReadScopes: ['meetings.space.readonly'] },
  appscript: { mixedReadScopes: ['script.deployments.readonly', 'script.projects.readonly'] },
  analytics: {},
  searchconsole: { mixedReadScopes: ['webmasters.readonly'] },
  youtube: {},
  photos: {},
  adsense: {},
  ads: { unavailable: 'Google Ads has no read-only OAuth scope' },
  photospicker: {},
  groups: { unavailable: DELEGATION_REQUIRED },
  keep: { unavailable: DELEGATION_REQUIRED },
  admin: { unavailable: DELEGATION_REQUIRED },
} satisfies Record<string, CatalogEntry>;

type Service = keyof typeof CATALOG;
type UnavailableService = { [S in Service]: 'unavailable' extends keyof typeof CATALOG[S] ? S : never }[Service];
type WriteService = { [S in Service]: keyof typeof CATALOG[S] & ('mixedReadScopes' | 'write') extends never ? never : S }[Service];
export type ServiceAccess = {
  [S in Service]?: 'off' | (S extends UnavailableService ? never : 'read') | (S extends WriteService ? 'write' : never);
};

export function validateServiceAccess(input: unknown) {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new Error('serviceAccess must be an object');
  }

  for (const [service, mode] of Object.entries(input)) {
    if (!Object.hasOwn(CATALOG, service)) throw new Error('serviceAccess contains an unknown service');
    const entry: CatalogEntry = CATALOG[service as Service];
    if (mode === 'off') continue;
    if (entry.unavailable) throw new Error(`serviceAccess.${service} unavailable: ${entry.unavailable}`);
    const writable = entry.write || entry.mixedReadScopes;
    if (mode !== 'read' && !(writable && mode === 'write')) {
      throw new Error(`serviceAccess.${service} must be ${writable ? 'off, read, or write' : 'off or read'}`);
    }
  }

  const access = Object.freeze({ ...input }) as Readonly<ServiceAccess>;
  const services = (Object.keys(CATALOG) as Service[]).filter(service =>
    Object.hasOwn(access, service) && access[service] !== 'off',
  );
  if (!services.length) throw new Error('serviceAccess must enable at least one ordinary OAuth service');

  const driveBacked = (service: Service) => 'driveBacked' in CATALOG[service];
  const driveRead = services.find(service => driveBacked(service) && access[service] === 'read');
  const driveWrite = services.find(service => driveBacked(service) && access[service] === 'write');
  if (driveRead && driveWrite) {
    throw new Error(
      `serviceAccess.${driveRead}=read conflicts with serviceAccess.${driveWrite}=write. Drive, Docs, Slides, Sheets, and Sites share a Drive OAuth scope and must use the same mode when enabled.`,
    );
  }

  // gog's People preset supplies profile. The search tool reads the directory.
  const extraScopes = new Set(access.people === 'read' && !services.includes('contacts') ? ['directory.readonly'] : []);
  const scopeArgv: string[] = [];
  if (!services.some(service => access[service] === 'write')) {
    scopeArgv.push('--services', services.join(','), '--readonly');
  } else {
    // Substitute the probed v0.48.2 read scopes when a preset would grant writes.
    const cliServices: Service[] = [];
    for (const service of services) {
      const entry = CATALOG[service];
      if (access[service] === 'read' && 'mixedReadScopes' in entry) {
        for (const scope of entry.mixedReadScopes) extraScopes.add(scope);
      } else {
        cliServices.push(service);
      }
    }
    scopeArgv.push('--services', cliServices.join(','));
    if (services.includes('gmail')) {
      scopeArgv.push('--gmail-scope', access.gmail === 'write' ? 'read-send' : 'readonly');
      if (access.gmail === 'write') extraScopes.add('gmail.compose');
    }
    if (cliServices.some(driveBacked)) {
      if (driveRead) scopeArgv.push('--drive-scope', 'readonly');
      extraScopes.delete(DRIVE_READ); // The emitted preset already supplies Drive access.
    }
    if (access.photos === 'read') scopeArgv.push('--photos-scope', 'readonly');
  }
  if (extraScopes.size) scopeArgv.push('--extra-scopes', [...extraScopes].map(scope => SCOPE_PREFIX + scope).join(','));
  return { access, services, scopeArgv };
}
