import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DRIVE_BRIDGE_MAX_BYTES = 1_400_000;
const DRIVE_ID = /^[A-Za-z0-9_-]{1,256}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DRIVE_NATIVE_EXPORTS = {
  'application/vnd.google-apps.document': { format: 'md', mediaType: 'text/markdown', extension: '.md' },
  'application/vnd.google-apps.spreadsheet': { format: 'xlsx', mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: '.xlsx' },
  'application/vnd.google-apps.presentation': { format: 'pptx', mediaType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', extension: '.pptx' },
} as const;

export type DriveDownloadRun = {
  readonly code: number | null;
  readonly timedOut: boolean;
  readonly overflow: boolean;
  readonly spawnError: boolean;
};

export type DriveDownloadOptions = {
  readonly account: string;
  readonly allowedAccounts: readonly string[];
  readonly fileId: unknown;
  readonly name?: unknown;
  readonly mimeType?: unknown;
  readonly readMetadata: (
    fileId: string,
    account: string,
    signal?: AbortSignal,
  ) => Promise<unknown>;
  readonly download: (
    argv: readonly string[],
    signal?: AbortSignal,
  ) => Promise<DriveDownloadRun>;
  readonly signal?: AbortSignal;
};

const boundedText = (value: unknown, name: string, max = 256) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new Error(name + ' must be a bounded nonempty string');
  }
  return value.trim();
};

const boundedResult = (value: unknown) => {
  const encoded = JSON.stringify(value);
  if (encoded === undefined || Buffer.byteLength(encoded) > DRIVE_BRIDGE_MAX_BYTES) {
    throw new Error('Drive result exceeded the configured output limit');
  }
  return value;
};

const fileId = (value: unknown) => {
  const id = boundedText(value, 'fileId');
  if (!DRIVE_ID.test(id)) throw new Error('fileId is invalid');
  return id;
};

function metadata(value: unknown) {
  const bounded = boundedResult(value);
  if (!bounded || typeof bounded !== 'object' || Array.isArray(bounded)) {
    throw new Error('Drive metadata was invalid');
  }
  const record = bounded as Record<string, unknown>;
  const nested = record.file;
  const source = nested && typeof nested === 'object' && !Array.isArray(nested)
    ? nested as Record<string, unknown>
    : record;
  const mimeType = typeof source.mimeType === 'string' ? source.mimeType : source.mime_type;
  if (typeof mimeType !== 'string' || !mimeType.trim()) {
    throw new Error('Drive metadata did not include a MIME type');
  }
  return { size: source.size, mimeType: boundedText(mimeType, 'Drive metadata MIME type') };
}

const throwIfCancelled = (signal?: AbortSignal) => signal?.throwIfAborted();

async function readBoundedFile(file: string, signal?: AbortSignal) {
  throwIfCancelled(signal);
  const pathStat = await fs.lstat(file);
  throwIfCancelled(signal);
  if (!pathStat.isFile()) throw new Error('Drive download did not produce a regular file');
  if (pathStat.size > DRIVE_BRIDGE_MAX_BYTES) {
    throw new Error('Drive file exceeds the configured output limit');
  }
  const handle = await fs.open(file, 'r');
  try {
    throwIfCancelled(signal);
    const initial = await handle.stat();
    throwIfCancelled(signal);
    if (!initial.isFile()) throw new Error('Drive download did not produce a regular file');
    if (initial.size > DRIVE_BRIDGE_MAX_BYTES) {
      throw new Error('Drive file exceeds the configured output limit');
    }
    const bytes = Buffer.alloc(Number(initial.size));
    let offset = 0;
    while (offset < bytes.length) {
      throwIfCancelled(signal);
      const read = await handle.read(bytes, offset, Math.min(64 * 1024, bytes.length - offset), offset);
      throwIfCancelled(signal);
      if (read.bytesRead === 0) throw new Error('Drive download size changed during transfer');
      offset += read.bytesRead;
    }
    const final = await handle.stat();
    throwIfCancelled(signal);
    if (final.size !== initial.size || offset !== final.size) {
      throw new Error('Drive download size changed during transfer');
    }
    return bytes;
  } finally {
    await handle.close().catch(() => undefined);
  }
}

/**
 * Internal Drive download/export adapter. It is intentionally not registered
 * as a Gateway method or tool. Its provider callbacks are supplied by a
 * same-plugin caller that has already established the credential context.
 */
export async function downloadDriveFile(options: DriveDownloadOptions) {
  if (typeof options.account !== 'string' || !EMAIL.test(options.account) ||
      !options.allowedAccounts.includes(options.account)) {
    throw new Error('Drive download account is not allowed');
  }
  const id = fileId(options.fileId);
  const name = options.name === undefined ? id : boundedText(options.name, 'name', 1024);
  const callerMimeType = options.mimeType === undefined ? '' : boundedText(options.mimeType, 'mimeType');
  throwIfCancelled(options.signal);

  const actual = metadata(await options.readMetadata(id, options.account, options.signal));
  const mimeType = actual.mimeType;
  const exportFormat = Object.hasOwn(DRIVE_NATIVE_EXPORTS, mimeType)
    ? DRIVE_NATIVE_EXPORTS[mimeType as keyof typeof DRIVE_NATIVE_EXPORTS]
    : undefined;
  if (!exportFormat && actual.size != null) {
    const size = actual.size;
    if (!(typeof size === 'number' && Number.isInteger(size) && size >= 0) &&
        !(typeof size === 'string' && /^\d+$/.test(size))) {
      throw new Error('DRIVE_INVALID_SIZE: refresh Drive metadata; expected a nonnegative byte count');
    }
    if (Number(size) > DRIVE_BRIDGE_MAX_BYTES) {
      throw new Error('DRIVE_FILE_TOO_LARGE: Drive file exceeds the configured output limit; choose a smaller file');
    }
  }
  const extension = exportFormat?.extension ?? path.extname(name).toLowerCase();
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'openclaw-drive-'));
  const output = path.join(directory, id + (extension || '.bin'));
  try {
    const argv = [
      'drive', 'download', id, '--out', output, '--overwrite',
      '--account', options.account, '--readonly', '--no-input',
    ];
    if (exportFormat) argv.push('--format', exportFormat.format);
    const result = await options.download(argv, options.signal);
    if (result.code !== 0 || result.timedOut || result.overflow || result.spawnError) {
      throw new Error('Drive download failed');
    }
    const bytes = await readBoundedFile(output, options.signal);
    throwIfCancelled(options.signal);
    return {
      fileId: id,
      name,
      mimeType,
      ...(callerMimeType && callerMimeType !== mimeType ? { requestedMimeType: callerMimeType } : {}),
      ...(exportFormat
        ? { format: exportFormat.format, mediaType: exportFormat.mediaType }
        : { mediaType: mimeType }),
      base64: bytes.toString('base64'),
      bytes: bytes.length,
    };
  } finally {
    await fs.rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
}
