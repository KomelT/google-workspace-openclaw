import { promises as fs } from 'node:fs';
import path from 'node:path';

export const MAX_GMAIL_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const MESSAGE_ID = /^[A-Za-z0-9_-]{1,256}$/;
const ATTACHMENT_ID = /^[A-Za-z0-9_-]{1,4096}$/;
const MAX_MIME_PARTS = 10_000;
const ATTACHMENT_INDEX = /^(?:0|[1-9]\d{0,5})$/;

export type GmailAttachmentOptions = {
  account: string;
  messageId: string;
  attachmentId?: string;
  attachmentIndex?: number;
  downloadRoot: string;
  readMessage: (messageId: string, account: string, signal?: AbortSignal, indexed?: boolean) => Promise<unknown>;
  download: (args: string[], signal: AbortSignal | undefined, limitBytes: number) => Promise<{ code: number|null; timedOut: boolean; overflow: boolean; spawnError: boolean }>;
};

function exact(value: unknown, name: string, pattern: RegExp) {
  if (typeof value !== 'string' || !pattern.test(value) || value.startsWith('-')) throw new Error(`${name} must be an exact Gmail ID`);
  return value;
}
function safeName(value: string) {
  const base = path.basename(value.replaceAll('\\', '/')).replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^\.+/, '') || 'attachment';
  const bytes = Buffer.from(base, 'utf8');
  return bytes.length <= 180 ? base : bytes.subarray(0, 180).toString('utf8').replace(/\uFFFD$/, '') || 'attachment';
}
function attachmentParts(metadata: unknown): any[] {
  if (!metadata || typeof metadata !== 'object') return [];
  const root = (metadata as any).message?.payload;
  if (!root || typeof root !== 'object') return [];
  const found: any[] = [];
  const queue: any[] = [root];
  for (let i = 0; i < queue.length; i++) {
    if (i >= MAX_MIME_PARTS) throw new Error('Gmail message MIME structure exceeds the traversal limit');
    const part = queue[i];
    if (part && typeof part === 'object') {
      found.push(part);
      if (Array.isArray(part.parts)) {
        if (part.parts.length > MAX_MIME_PARTS - queue.length) throw new Error('Gmail message MIME structure exceeds the traversal limit');
        for (const child of part.parts) queue.push(child);
      }
    }
  }
  return found;
}

function indexedAttachment(metadata: any, value: string): any | undefined {
  if (!ATTACHMENT_INDEX.test(value)) return undefined;
  const index = Number(value);
  if (!Number.isSafeInteger(index)) return undefined;
  // With --use-indexed-attachment-ids gog deliberately removes the opaque
  // body.attachmentId values from the raw payload and exposes this curated
  // list instead.  Do not infer an index from arbitrary MIME parts: the
  // list is gog's attachment ordering contract.
  const attachments = metadata?.attachments;
  if (!Array.isArray(attachments)) return undefined;
  const matches = attachments.filter((a: any) => a?.attachmentIndex === index);
  if (matches.length > 1) throw new Error('Gmail metadata contains duplicate attachment indexes');
  return matches.length === 1 ? matches[0] : undefined;
}

/** Downloads exactly one attachment. gog v0.48.2 buffers its JSON/base64
 * response, so metadata is required and a conservative file limit is enforced. */
export async function downloadGmailAttachment(o: GmailAttachmentOptions) {
  const messageId = exact(o.messageId, 'messageId', MESSAGE_ID);
  if ((o.attachmentId === undefined) === (o.attachmentIndex === undefined)) {
    throw new Error('provide exactly one of attachmentIndex or attachmentId');
  }
  const attachmentId = o.attachmentIndex === undefined
    ? exact(o.attachmentId, 'attachmentId', ATTACHMENT_ID)
    : exact(String(o.attachmentIndex), 'attachmentIndex', ATTACHMENT_INDEX);
  const useIndex = o.attachmentIndex !== undefined;
  const metadata: any = await o.readMessage(messageId, o.account, undefined, useIndex);
  if (metadata?.message?.id !== messageId) throw new Error('Gmail metadata did not match messageId');
  const indexed = o.attachmentIndex === undefined ? undefined : indexedAttachment(metadata, attachmentId);
  if (useIndex && indexed === undefined) throw new Error('attachmentIndex is not an attachment of the exact message');
  const matches = useIndex ? [] : attachmentParts(metadata).filter(p => p?.body?.attachmentId === attachmentId);
  if (indexed === undefined && matches.length !== 1) {
    throw new Error('attachmentId is not an attachment of the exact message (opaque Gmail attachment IDs can change between reads; use the indexed attachment reference returned by this plugin)');
  }
  const selected: any = indexed ?? matches[0];
  const body = indexed === undefined ? selected.body : { size: selected.size };
  const size = body?.size;
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_GMAIL_ATTACHMENT_BYTES) {
    throw new Error('attachment has no authoritative size or exceeds the 25 MB limit');
  }
  const name = safeName(typeof selected.filename === 'string' ? selected.filename : 'attachment');
  const mimeType = typeof selected.mimeType === 'string' ? selected.mimeType : 'application/octet-stream';
  const root = await fs.realpath(o.downloadRoot).catch(() => { throw new Error('gmailAttachmentDownloadRoot is unavailable'); });
  const st = await fs.stat(root).catch(() => null);
  if (!st?.isDirectory()) throw new Error('gmailAttachmentDownloadRoot must be a directory');
  const staging = await fs.mkdtemp(path.join(root, '.gmail-attachment-'));
  try {
    await fs.chmod(staging, 0o700);
    const existing = await fs.lstat(path.join(staging, name)).catch(error => error?.code === 'ENOENT' ? null : Promise.reject(error));
    if (existing) throw new Error('refusing to overwrite an existing attachment path');
    const out = path.join(staging, name);
    const r = await o.download([
      'gmail', 'attachment', messageId, attachmentId, `--out=${out}`, `--account=${o.account}`,
      '--readonly', '--json', '--no-input',
      ...(indexed === undefined ? [] : ['--use-indexed-attachment-ids']),
    ], undefined, size);
    if (r.timedOut || r.overflow || r.spawnError || r.code !== 0) throw new Error('Gmail attachment download failed');
    const file = await fs.lstat(out).catch(() => null);
    if (!file?.isFile() || file.size !== size) throw new Error('Gmail attachment size changed or download was truncated');
    await fs.chmod(out, 0o600);
    return { localPath: out, name, mimeType, bytes: file.size, messageId, attachmentId };
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}
