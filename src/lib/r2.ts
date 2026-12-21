import type { AttachmentRow, Env } from '../types';
import { nowIso } from './dates';

// 100% Free Cloudflare D1 Storage Limits (D1 Free = 500 MB/DB, max 2 MB/BLOB, zero billing)
export const MAX_ATTACHMENT_SIZE_BYTES = 1 * 1024 * 1024; // 1 MB per attachment
export const MAX_ATTACHMENTS_PER_NOTE = 5;
export const MAX_AVATAR_SIZE_BYTES = 256 * 1024; // 256 KB server ceiling (client compresses to ~5-25 KB WebP)
export const MAX_STORAGE_TOTAL_BYTES = 250 * 1024 * 1024; // 250 MB cap (50/50 split of 500 MB D1 Free: 250 MB files + 250 MB text/logs)

const ALLOWED_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'pdf',
  'txt',
  'md',
  'csv',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'zip',
]);

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
};

const SAFE_INLINE_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

function matchesImageMagicBytes(ext: string, bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  if (ext === 'jpg' || ext === 'jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (ext === 'png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (ext === 'gif') {
    return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
  }
  if (ext === 'webp') {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

function detectImageTypeFromBytes(bytes: Uint8Array): { ext: string; mime: string } | null {
  if (matchesImageMagicBytes('webp', bytes)) return { ext: 'webp', mime: 'image/webp' };
  if (matchesImageMagicBytes('jpg', bytes)) return { ext: 'jpg', mime: 'image/jpeg' };
  if (matchesImageMagicBytes('png', bytes)) return { ext: 'png', mime: 'image/png' };
  if (matchesImageMagicBytes('gif', bytes)) return { ext: 'gif', mime: 'image/gif' };
  return null;
}

function coerceD1Blob(raw: unknown): Uint8Array | null {
  if (!raw) return null;
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (Array.isArray(raw)) return new Uint8Array(raw as number[]);
  return null;
}

export async function getStoredFileBlob(env: Env, storageKey: string): Promise<Uint8Array | null> {
  if (!storageKey) return null;
  const row = await env.DB.prepare('SELECT data FROM file_blobs WHERE storage_key = ?')
    .bind(storageKey)
    .first<{ data: unknown }>();
  return coerceD1Blob(row?.data);
}

async function putStoredFileBlob(env: Env, storageKey: string, buffer: ArrayBuffer): Promise<void> {
  const bytes = new Uint8Array(buffer);
  await env.DB.prepare(
    `INSERT INTO file_blobs (storage_key, data, created_at)
     VALUES (?, ?, ?)
     ON CONFLICT(storage_key) DO UPDATE SET data = excluded.data, created_at = excluded.created_at`
  )
    .bind(storageKey, bytes, nowIso())
    .run();
}

async function deleteStoredFileBlob(env: Env, storageKey: string): Promise<void> {
  if (!storageKey) return;
  try {
    await env.DB.prepare('DELETE FROM file_blobs WHERE storage_key = ?').bind(storageKey).run();
  } catch (err) {
    console.error('Failed to delete D1 file blob:', storageKey, err);
  }
}

export function sanitizeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() || 'file';
  const cleaned = base.replace(/[^A-Za-z0-9ก-๙._ -]/g, '_').trim();
  return (cleaned || 'file').slice(0, 120);
}

export function getExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx < 0) return '';
  return name.slice(idx + 1).toLowerCase();
}

export function isImageContentType(contentType: string): boolean {
  return SAFE_INLINE_IMAGE_MIMES.has(contentType.toLowerCase());
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export async function getTotalStorageUsageBytes(env: Env): Promise<number> {
  const [attRow, avatarRow] = await Promise.all([
    env.DB.prepare('SELECT COALESCE(SUM(file_size), 0) AS total_bytes FROM attachments').first<{
      total_bytes: number;
    }>(),
    env.DB.prepare('SELECT COALESCE(SUM(avatar_size), 0) AS total_bytes FROM users').first<{
      total_bytes: number;
    }>(),
  ]);
  return Number(attRow?.total_bytes ?? 0) + Number(avatarRow?.total_bytes ?? 0);
}

export async function checkStorageQuotaForFiles(
  env: Env,
  files: File[]
): Promise<{ allowed: boolean; currentBytes: number; incomingBytes: number; error?: string }> {
  const incomingBytes = files.reduce((sum, f) => sum + f.size, 0);
  if (incomingBytes <= 0) {
    return { allowed: true, currentBytes: 0, incomingBytes: 0 };
  }
  const currentBytes = await getTotalStorageUsageBytes(env);
  if (currentBytes + incomingBytes > MAX_STORAGE_TOTAL_BYTES) {
    return {
      allowed: false,
      currentBytes,
      incomingBytes,
      error: `ไม่สามารถอัปโหลดได้: พื้นที่จัดเก็บไฟล์รวมถึงเพดานความปลอดภัย 250 MB แล้ว (ใช้งานอยู่ ${formatFileSize(currentBytes)} / 250 MB) กรุณาลบไฟล์แนบเก่าก่อน`,
    };
  }
  return { allowed: true, currentBytes, incomingBytes };
}

export function validateAttachmentFile(file: File): string | null {
  if (file.size <= 0) {
    return `ไฟล์ "${file.name}" มีขนาด 0 ไบต์`;
  }
  if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
    return `ไฟล์ "${file.name}" มีขนาดเกิน 1 MB (${formatFileSize(file.size)}) — แผนฟรี 100% บน D1 รองรับสูงสุด 1 MB ต่อไฟล์`;
  }
  const ext = getExtension(file.name);
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return `ไฟล์ "${file.name}" ไม่รองรับนามสกุล .${ext || '?'} (รองรับรูปภาพ, PDF, เอกสาร Office, TXT, CSV, ZIP)`;
  }
  return null;
}

export async function uploadNoteAttachment(
  env: Env,
  userId: string,
  noteId: string,
  file: File
): Promise<AttachmentRow> {
  const currentBytes = await getTotalStorageUsageBytes(env);
  if (currentBytes + file.size > MAX_STORAGE_TOTAL_BYTES) {
    throw new Error('STORAGE_QUOTA_EXCEEDED');
  }

  const id = crypto.randomUUID();
  const safeName = sanitizeFileName(file.name);
  const ext = getExtension(safeName);
  const buffer = await file.arrayBuffer();
  const mappedMime = EXT_TO_MIME[ext] || 'application/octet-stream';

  let contentType = mappedMime;
  if (SAFE_INLINE_IMAGE_MIMES.has(mappedMime)) {
    const header = new Uint8Array(buffer.slice(0, 16));
    if (!matchesImageMagicBytes(ext, header)) {
      contentType = 'application/octet-stream';
    }
  }

  const storageKey = `users/${userId}/notes/${noteId}/${id}-${safeName.replace(/\s+/g, '_')}`;
  const now = nowIso();

  await putStoredFileBlob(env, storageKey, buffer);

  await env.DB.prepare(
    `INSERT INTO attachments (id, note_id, user_id, file_name, content_type, file_size, r2_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, noteId, userId, safeName, contentType, file.size, storageKey, now)
    .run();

  return {
    id,
    note_id: noteId,
    user_id: userId,
    file_name: safeName,
    content_type: contentType,
    file_size: file.size,
    r2_key: storageKey,
    created_at: now,
  };
}

export async function deleteNoteAttachment(env: Env, attachment: AttachmentRow): Promise<void> {
  await deleteStoredFileBlob(env, attachment.r2_key);
  await env.DB.prepare('DELETE FROM attachments WHERE id = ?').bind(attachment.id).run();
}

export async function deleteAllNoteAttachments(env: Env, noteId: string, userId: string): Promise<void> {
  const rows = await env.DB.prepare(
    'SELECT * FROM attachments WHERE note_id = ? AND user_id = ?'
  )
    .bind(noteId, userId)
    .all<AttachmentRow>();

  for (const att of rows.results) {
    await deleteNoteAttachment(env, att);
  }
}

export async function uploadUserAvatar(
  env: Env,
  userId: string,
  oldStorageKey: string,
  file: File
): Promise<{ ok: true; r2Key: string; contentType: string; size: number } | { ok: false; error: string }> {
  if (!file || file.size <= 0) {
    return { ok: false, error: 'กรุณาเลือกไฟล์รูปภาพ' };
  }
  if (file.size > MAX_AVATAR_SIZE_BYTES) {
    return {
      ok: false,
      error: `ไฟล์รูปโปรไฟล์มีขนาดใหญ่เกินไป (${formatFileSize(file.size)}) — สูงสุดไม่เกิน 256 KB`,
    };
  }

  const buffer = await file.arrayBuffer();
  const header = new Uint8Array(buffer.slice(0, 16));
  const detected = detectImageTypeFromBytes(header);
  if (!detected) {
    return {
      ok: false,
      error: 'รองรับเฉพาะไฟล์รูปภาพจริง (WebP, JPG, PNG, GIF) เท่านั้น',
    };
  }

  const currentBytes = await getTotalStorageUsageBytes(env);
  if (currentBytes + file.size > MAX_STORAGE_TOTAL_BYTES) {
    return {
      ok: false,
      error: 'พื้นที่จัดเก็บไฟล์รวมถึงเพดาน 250 MB แล้ว ไม่สามารถอัปโหลดรูปได้',
    };
  }

  const storageKey = `avatars/${userId}/${crypto.randomUUID()}.${detected.ext}`;
  await putStoredFileBlob(env, storageKey, buffer);

  if (oldStorageKey && oldStorageKey !== storageKey) {
    await deleteStoredFileBlob(env, oldStorageKey);
  }

  return { ok: true, r2Key: storageKey, contentType: detected.mime, size: file.size };
}

export async function deleteUserAvatarObject(env: Env, storageKey: string): Promise<void> {
  await deleteStoredFileBlob(env, storageKey);
}
