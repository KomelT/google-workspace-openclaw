import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;
export const MAX_DOWNLOAD_ITEMS = 10_000;
export const MAX_DOWNLOAD_DEPTH = 32;
export const MAX_DOWNLOAD_PAGES = 100;
const DRIVE_ID = /^[A-Za-z0-9_-]{1,256}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const FOLDER = 'application/vnd.google-apps.folder';
const SHORTCUT = 'application/vnd.google-apps.shortcut';
export const DRIVE_NATIVE_EXPORTS = {
  'application/vnd.google-apps.document': { format: 'md', mediaType: 'text/markdown', extension: '.md' },
  'application/vnd.google-apps.spreadsheet': { format: 'xlsx', mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: '.xlsx' },
  'application/vnd.google-apps.presentation': { format: 'pptx', mediaType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', extension: '.pptx' },
} as const;

export type DriveDownloadRun = { readonly code: number | null; readonly timedOut: boolean; readonly overflow: boolean; readonly spawnError: boolean };
export type DriveDownloadOptions = {
  readonly account: string; readonly allowedAccounts: readonly string[]; readonly fileId: unknown;
  readonly downloadRoot: string;
  readonly readMetadata: (id: string, account: string, signal?: AbortSignal) => Promise<unknown>;
  readonly listChildren: (id: string, account: string, pageToken?: string, signal?: AbortSignal, driveId?: string) => Promise<unknown>;
  readonly download: (argv: readonly string[], signal?: AbortSignal, limitBytes?: number) => Promise<DriveDownloadRun>;
  readonly signal?: AbortSignal;
};
type Meta = { id: string; name: string; mimeType: string; size?: number; driveId?: string };
type ChildPage = { files: Meta[]; nextPageToken: string | null; incompleteSearch: boolean };

const text = (v: unknown, n: string, max = 1024) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max || v.includes('\0')) throw new Error(`${n} must be a bounded nonempty string`);
  return v.trim();
};
const id = (v: unknown) => {
  const x = text(v, 'fileId', 256);
  if (!DRIVE_ID.test(x)) throw new Error('fileId is invalid');
  return x;
};
const record = (v: unknown, n: string): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${n} was invalid`);
  return v as Record<string, unknown>;
};
const unwrap = (v: unknown): Record<string, unknown> => {
  const r = record(v, 'Drive metadata');
  return r.file && typeof r.file === 'object' && !Array.isArray(r.file) ? r.file as Record<string, unknown> : r;
};
function metadata(v: unknown): Meta {
  const r = unwrap(v);
  const fileId = id(r.id);
  const name = text(r.name ?? fileId, 'Drive name');
  const mimeType = text(r.mimeType ?? r.mime_type, 'Drive MIME type', 256);
  const rawSize = r.size;
  const size = rawSize === undefined ? undefined : Number(rawSize);
  if (size !== undefined && (!Number.isSafeInteger(size) || size < 0)) throw new Error('Drive size was invalid');
  const rawDriveId = r.driveId ?? r.drive_id;
  const driveId = rawDriveId === undefined ? undefined : id(rawDriveId);
  return { id: fileId, name, mimeType, ...(size === undefined ? {} : { size }), ...(driveId ? { driveId } : {}) };
}
function page(v: unknown): ChildPage {
  const r = record(v, 'Drive folder listing');
  const rows = r.files ?? r.items ?? r.results;
  if (!Array.isArray(rows)) throw new Error('Drive folder listing did not contain files');
  // gog v0.48.2 deliberately exposes only has_more/nextPageToken. It does
  // not expose Drive's incompleteSearch field; callers must not invent it.
  if (Object.hasOwn(r, 'incompleteSearch') && r.incompleteSearch === true) throw new Error('Drive folder listing was incomplete');
  const incomplete = false;
  const rawToken = r.nextPageToken ?? r.next_page_token;
  if (rawToken !== undefined && rawToken !== null && (typeof rawToken !== 'string' || rawToken.length > 4096)) throw new Error('Drive folder listing pagination token was invalid');
  const token = rawToken === undefined || rawToken === null || rawToken === '' ? null : rawToken;
  if (typeof r.has_more !== 'boolean') throw new Error('Drive folder listing lacks gog has_more metadata');
  if (r.has_more !== Boolean(token)) throw new Error('Drive folder listing has inconsistent has_more and nextPageToken');
  if (r.count !== undefined && (typeof r.count !== 'number' || r.count !== rows.length)) throw new Error('Drive folder listing count was inconsistent');
  return { files: rows.map(metadata), nextPageToken: token ?? null, incompleteSearch: incomplete };
}
function safeName(name: string) {
  if (name === '.' || name === '..' || /[/\\\0-\x1f\x7f]/.test(name) || name.trim() !== name || name.length > 255) throw new Error('Drive item has an unsafe filename');
  return name;
}
const aborted = (signal?: AbortSignal) => signal?.throwIfAborted();

async function regularFile(file: string, expected?: number, signal?: AbortSignal) {
  aborted(signal);
  const st = await fs.lstat(file);
  if (!st.isFile() || st.isSymbolicLink()) throw new Error('Drive download did not produce a regular file');
  if (expected !== undefined && st.size !== expected) throw new Error('Drive download size changed during transfer');
  if (st.size > MAX_DOWNLOAD_BYTES) throw new Error('Drive download exceeds the 200 MB limit');
  return st.size;
}

/**
 * Downloads only into the administrator-configured root. The CLI writes to a
 * staging directory; source sizes are rejected before transfer when available,
 * and the provider callback must enforce the remaining byte budget during
 * transfer. The resulting file is checked before the local artifact is
 * returned.
 */
export async function downloadDriveSelection(options: DriveDownloadOptions) {
  if (typeof options.account !== 'string' || !EMAIL.test(options.account) || !options.allowedAccounts.includes(options.account)) throw new Error('Drive download account is not allowed');
  if (!path.isAbsolute(options.downloadRoot) || options.downloadRoot.includes('\0')) throw new Error('downloadRoot must be an absolute path');
  const root = await fs.realpath(options.downloadRoot).catch(() => { throw new Error('configured downloadRoot is unavailable'); });
  if (!(await fs.stat(root)).isDirectory()) throw new Error('configured downloadRoot must be a directory');
  const requestedId = id(options.fileId);
  const rootMeta = metadata(await options.readMetadata(requestedId, options.account, options.signal));
  if (rootMeta.id !== requestedId) throw new Error('Drive metadata did not match the requested ID');
  const staging = await fs.mkdtemp(path.join(root, `.google-workspace-download-${randomUUID()}-`));
  try {
    await fs.chmod(staging, 0o700);
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
  const seen = new Set<string>();
  let items = 0;
  let bytes = 0;
  let pages = 0;
  let successful = false;
  try {
    const visit = async (item: Meta, relative: string, depth: number, inheritedDriveId?: string): Promise<void> => {
      aborted(options.signal);
      if (++items > MAX_DOWNLOAD_ITEMS) throw new Error('Drive download exceeds the 10,000 item limit');
      if (depth > MAX_DOWNLOAD_DEPTH) throw new Error('Drive folder nesting exceeds the limit');
      if (item.mimeType === SHORTCUT) throw new Error('Drive shortcuts are not followed; select the target item instead');
      const name = safeName(item.name);
      const effectiveDriveId = item.driveId ?? inheritedDriveId;
      const rel = relative ? path.join(relative, name) : name;
      const resolved = path.resolve(staging, rel);
      if (resolved !== staging && !resolved.startsWith(staging + path.sep)) throw new Error('Drive filename escaped the staging directory');
      if (seen.has(rel)) throw new Error('Drive folder contains a filename collision');
      seen.add(rel);
      if (item.mimeType === FOLDER) {
        await fs.mkdir(resolved, { recursive: false, mode: 0o700 });
        let token: string | undefined;
        const tokens = new Set<string>();
        do {
          if (++pages > MAX_DOWNLOAD_PAGES) throw new Error('Drive folder listing exceeds the page limit');
          const listed = page(await options.listChildren(item.id, options.account, token, options.signal, effectiveDriveId));
          if (listed.incompleteSearch) throw new Error('Drive folder listing was incomplete; nothing was committed');
          for (const child of listed.files) await visit(child, rel, depth + 1, effectiveDriveId);
          token = listed.nextPageToken ?? undefined;
          if (token && (tokens.has(token))) throw new Error('Drive folder listing repeated a page token');
          if (token) tokens.add(token);
        } while (token);
        return;
      }
      const exportFormat = DRIVE_NATIVE_EXPORTS[item.mimeType as keyof typeof DRIVE_NATIVE_EXPORTS];
      if (bytes >= MAX_DOWNLOAD_BYTES) throw new Error('Drive download exceeds the 200 MB total limit');
      if (!exportFormat && item.size !== undefined &&
          item.size > MAX_DOWNLOAD_BYTES - bytes) throw new Error('Drive download exceeds the remaining 200 MB budget');
      const extension = exportFormat?.extension ?? path.extname(name);
      const output = extension && !name.toLowerCase().endsWith(extension) ? resolved + extension : resolved;
      if (await fs.lstat(output).then(() => true, () => false)) throw new Error('Drive download would overwrite an existing file');
      const argv = ['drive', 'download', `--out=${output}`, `--account=${options.account}`, '--readonly', '--no-input'];
      if (exportFormat) argv.push(`--format=${exportFormat.format}`);
      argv.push('--', item.id);
      const result = await options.download(argv, options.signal, Math.min(MAX_DOWNLOAD_BYTES - bytes, MAX_DOWNLOAD_BYTES));
      if (result.code !== 0 || result.timedOut || result.overflow || result.spawnError) throw new Error('Drive download failed');
      const written = await regularFile(output, exportFormat ? undefined : item.size, options.signal);
      bytes += written;
      if (bytes > MAX_DOWNLOAD_BYTES) throw new Error('Drive download exceeds the 200 MB total limit');
    };
    await visit(rootMeta, '', 0, rootMeta.driveId);
    const rootExtension = rootMeta.mimeType === FOLDER ? '' : (DRIVE_NATIVE_EXPORTS[rootMeta.mimeType as keyof typeof DRIVE_NATIVE_EXPORTS]?.extension ?? path.extname(rootMeta.name));
    const finalName = safeName(rootMeta.name) + (rootExtension && !rootMeta.name.toLowerCase().endsWith(rootExtension) ? rootExtension : '');
    const destination = path.join(staging, finalName);
    successful = true;
    return { fileId: rootMeta.id, name: rootMeta.name, kind: rootMeta.mimeType === FOLDER ? 'folder' : 'file', localPath: destination, items, bytes };
  } finally {
    if (!successful) await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
  }
}
