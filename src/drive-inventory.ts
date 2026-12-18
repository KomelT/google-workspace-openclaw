const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DRIVE_ID = /^[A-Za-z0-9_-]{1,256}$/;
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
const DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const DEFAULT_QUERY = 'trashed = false';
const MAX_FILES = 5_000;

/**
 * This is deliberately narrower than gog auth status.  The current gog
 * adapter reports the selected account configuration, not the subject and
 * granted scopes of the credential that made a Drive request.  A future
 * in-process caller must populate this from an authoritative Google response
 * (for example Drive about.get), rather than copying request parameters.
 */
export type VerifiedDriveCredential = {
  readonly identity: string;
  readonly scopes: readonly string[];
};

export type DriveInventoryRead = (
  argv: readonly string[],
  signal?: AbortSignal,
) => Promise<unknown>;

export type DriveInventoryOptions = {
  readonly read: DriveInventoryRead;
  readonly credential?: VerifiedDriveCredential;
  readonly allowedAccounts: readonly string[];
  readonly account: string;
  readonly configuredParentId?: string;
  readonly parentId?: string;
  readonly maxFiles?: number;
  readonly pageToken?: string;
  readonly signal?: AbortSignal;
};

type DriveFile = Record<string, unknown> & { id: string; parents: string[] };

const boundedId = (value: unknown, name: string, allowEmpty = false) => {
  if (allowEmpty && value === '') return '';
  if (typeof value !== 'string' || !DRIVE_ID.test(value)) {
    throw new Error(name + ' must be a valid Drive ID');
  }
  return value;
};

const boundedPageToken = (value: unknown) => {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.length > 4096 || !value.trim()) {
    throw new Error('pageToken must be a bounded nonempty string');
  }
  return value;
};

function verifiedCredential(
  credential: VerifiedDriveCredential | undefined,
  account: string,
) {
  if (!credential) {
    throw new Error(
      'Drive inventory requires an authoritative credential identity field from Google Drive about.get(user.emailAddress)',
    );
  }
  if (typeof credential.identity !== 'string' || !EMAIL.test(credential.identity)) {
    throw new Error(
      'Drive inventory requires an authoritative credential identity field from Google Drive about.get(user.emailAddress)',
    );
  }
  if (credential.identity !== account) {
    throw new Error('Drive inventory credential identity does not match the requested account');
  }
  if (!Array.isArray(credential.scopes) ||
      !credential.scopes.includes(DRIVE_SCOPE) && !credential.scopes.includes(DRIVE_READONLY_SCOPE)) {
    throw new Error(
      'Drive inventory requires authoritative granted Drive scope metadata from the credential',
    );
  }
  return credential.identity;
}

function normalizeFiles(value: unknown, parentId: string): DriveFile[] {
  if (!Array.isArray(value)) {
    throw new Error('Drive inventory response did not contain a files array');
  }
  return value.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`Drive inventory row ${index} was invalid`);
    }
    const row = item as Record<string, unknown>;
    if (typeof row.id !== 'string' || !row.id.trim()) {
      throw new Error(`Drive inventory row ${index} did not contain an ID`);
    }
    const rawParents = row.parents ?? row.parentIds ?? row.parent_ids;
    if (!Array.isArray(rawParents) || rawParents.some(parent => typeof parent !== 'string')) {
      throw new Error(`Drive inventory row ${index} did not contain authoritative parent metadata`);
    }
    const parents = [...rawParents] as string[];
    if (parentId && !parents.includes(parentId)) {
      throw new Error('Drive inventory returned a file outside the configured parent scope');
    }
    return { ...row, id: row.id, parents };
  });
}

function inventoryEnvelope(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Drive inventory response was invalid');
  }
  const record = value as Record<string, unknown>;
  const keys = ['files', 'items', 'results'].filter(key => Object.hasOwn(record, key));
  if (keys.length !== 1) {
    throw new Error('Drive inventory response must contain exactly one files envelope');
  }
  const rows = record[keys[0]];
  const incompletePresent = Object.hasOwn(record, 'incompleteSearch');
  const completePresent = Object.hasOwn(record, 'complete') || Object.hasOwn(record, 'completed');
  const incompleteSearch = incompletePresent
    ? record.incompleteSearch
    : completePresent
      ? !(record.complete ?? record.completed)
      : undefined;
  if (typeof incompleteSearch !== 'boolean') {
    throw new Error(
      'Drive inventory response lacks an authoritative incompleteSearch/completion field',
    );
  }
  const completeValue = Object.hasOwn(record, 'complete')
    ? record.complete
    : Object.hasOwn(record, 'completed')
      ? record.completed
      : undefined;
  if (completeValue !== undefined && typeof completeValue !== 'boolean') {
    throw new Error('Drive inventory response completion field was invalid');
  }
  if (completeValue === true && incompleteSearch === true) {
    throw new Error('Drive inventory response has contradictory completion fields');
  }
  let nextPageToken: string | null = null;
  if (Object.hasOwn(record, 'nextPageToken') && Object.hasOwn(record, 'next_page_token')) {
    throw new Error('Drive inventory response has ambiguous pagination fields');
  }
  const rawToken = Object.hasOwn(record, 'nextPageToken')
    ? record.nextPageToken
    : record.next_page_token;
  if (rawToken !== undefined && rawToken !== null) {
    if (typeof rawToken !== 'string' || !rawToken.trim() || rawToken.length > 4096) {
      throw new Error('Drive inventory response pagination token was invalid');
    }
    nextPageToken = rawToken;
  }
  if (completeValue === true && nextPageToken) {
    throw new Error('Drive inventory response marked a paginated page complete');
  }
  return {
    files: rows,
    nextPageToken,
    incompleteSearch,
    complete: completeValue === undefined
      ? !incompleteSearch && !nextPageToken
      : completeValue && !nextPageToken,
  };
}

/**
 * Internal same-plugin Drive inventory adapter.  It intentionally is not
 * registered as a Gateway method or tool.  Any downstream consumer must remain
 * fail-closed until a caller can provide VerifiedDriveCredential.
 */
export async function readDriveInventory(options: DriveInventoryOptions) {
  const account = options.account;
  if (typeof account !== 'string' || !EMAIL.test(account) ||
      !options.allowedAccounts.includes(account)) {
    throw new Error('Drive inventory account is not allowed');
  }
  const identity = verifiedCredential(options.credential, account);
  const configuredParentId = boundedId(options.configuredParentId ?? '', 'configuredParentId', true);
  const parentId = options.parentId === undefined
    ? configuredParentId
    : boundedId(options.parentId, 'parentId', true);
  if (parentId !== configuredParentId) {
    throw new Error('Drive inventory parent scope does not match the configured parent');
  }
  const maxFiles = options.maxFiles === undefined ? 500 : Number(options.maxFiles);
  if (!Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > MAX_FILES) {
    throw new Error(`maxFiles must be an integer from 1 to ${MAX_FILES}`);
  }
  const pageToken = boundedPageToken(options.pageToken);
  options.signal?.throwIfAborted();
  const argv = [
    'drive', 'search', DEFAULT_QUERY, '--raw-query', '--max', String(maxFiles),
    '--all-drives', '--account', account, '--wrap-untrusted', '--readonly', '--json', '--no-input',
  ];
  if (pageToken) argv.push('--page', pageToken);
  if (parentId) argv.push('--parent', parentId);
  const raw = inventoryEnvelope(await options.read(argv, options.signal));
  options.signal?.throwIfAborted();
  return {
    account: identity,
    parentId: parentId || null,
    query: DEFAULT_QUERY,
    files: normalizeFiles(raw.files, parentId),
    nextPageToken: raw.nextPageToken,
    incompleteSearch: raw.incompleteSearch,
    complete: raw.complete,
  };
}
