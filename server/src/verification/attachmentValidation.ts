import fs from 'node:fs';
import path from 'node:path';
import type { AttachmentKind, TaskAttachmentDTO } from '@doudou/shared';
import { detectImageFormat } from './imageValidation';

export const MAX_TASK_ATTACHMENTS = 6;
export const MAX_ATTACHMENT_UPLOAD_BYTES = 50 * 1024 * 1024;

export const MAX_ATTACHMENT_BYTES_BY_KIND: Record<AttachmentKind, number> = {
  image: 10 * 1024 * 1024,
  audio: 20 * 1024 * 1024,
  document: 30 * 1024 * 1024,
  video: 50 * 1024 * 1024,
};

export interface AttachmentTypeSpec {
  kind: AttachmentKind;
  ext: string;
  canonicalMime: string;
  maxBytes: number;
}

const MIME_SPECS: Record<string, AttachmentTypeSpec> = {
  'image/jpeg': {
    kind: 'image',
    ext: '.jpg',
    canonicalMime: 'image/jpeg',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.image,
  },
  'image/png': {
    kind: 'image',
    ext: '.png',
    canonicalMime: 'image/png',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.image,
  },
  'image/webp': {
    kind: 'image',
    ext: '.webp',
    canonicalMime: 'image/webp',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.image,
  },
  'audio/mpeg': {
    kind: 'audio',
    ext: '.mp3',
    canonicalMime: 'audio/mpeg',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.audio,
  },
  'audio/mp3': {
    kind: 'audio',
    ext: '.mp3',
    canonicalMime: 'audio/mpeg',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.audio,
  },
  'audio/mp4': {
    kind: 'audio',
    ext: '.m4a',
    canonicalMime: 'audio/mp4',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.audio,
  },
  'audio/x-m4a': {
    kind: 'audio',
    ext: '.m4a',
    canonicalMime: 'audio/mp4',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.audio,
  },
  'audio/m4a': {
    kind: 'audio',
    ext: '.m4a',
    canonicalMime: 'audio/mp4',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.audio,
  },
  'audio/aac': {
    kind: 'audio',
    ext: '.aac',
    canonicalMime: 'audio/aac',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.audio,
  },
  'audio/x-aac': {
    kind: 'audio',
    ext: '.aac',
    canonicalMime: 'audio/aac',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.audio,
  },
  'audio/wav': {
    kind: 'audio',
    ext: '.wav',
    canonicalMime: 'audio/wav',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.audio,
  },
  'audio/wave': {
    kind: 'audio',
    ext: '.wav',
    canonicalMime: 'audio/wav',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.audio,
  },
  'audio/x-wav': {
    kind: 'audio',
    ext: '.wav',
    canonicalMime: 'audio/wav',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.audio,
  },
  'audio/ogg': {
    kind: 'audio',
    ext: '.ogg',
    canonicalMime: 'audio/ogg',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.audio,
  },
  'audio/webm': {
    kind: 'audio',
    ext: '.webm',
    canonicalMime: 'audio/webm',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.audio,
  },
  'video/mp4': {
    kind: 'video',
    ext: '.mp4',
    canonicalMime: 'video/mp4',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.video,
  },
  'video/quicktime': {
    kind: 'video',
    ext: '.mov',
    canonicalMime: 'video/quicktime',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.video,
  },
  'video/webm': {
    kind: 'video',
    ext: '.webm',
    canonicalMime: 'video/webm',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.video,
  },
  'application/pdf': {
    kind: 'document',
    ext: '.pdf',
    canonicalMime: 'application/pdf',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.document,
  },
  'application/msword': {
    kind: 'document',
    ext: '.doc',
    canonicalMime: 'application/msword',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.document,
  },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    kind: 'document',
    ext: '.docx',
    canonicalMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.document,
  },
  'application/vnd.ms-excel': {
    kind: 'document',
    ext: '.xls',
    canonicalMime: 'application/vnd.ms-excel',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.document,
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    kind: 'document',
    ext: '.xlsx',
    canonicalMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.document,
  },
  'application/vnd.ms-powerpoint': {
    kind: 'document',
    ext: '.ppt',
    canonicalMime: 'application/vnd.ms-powerpoint',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.document,
  },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
    kind: 'document',
    ext: '.pptx',
    canonicalMime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.document,
  },
  'text/plain': {
    kind: 'document',
    ext: '.txt',
    canonicalMime: 'text/plain',
    maxBytes: MAX_ATTACHMENT_BYTES_BY_KIND.document,
  },
};

const EXT_FALLBACK_MIMES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain',
};

const SAFE_UPLOAD_PATH_RE = /^\/uploads\/[a-zA-Z0-9._-]+$/;
const VALID_KINDS = new Set<AttachmentKind>(['image', 'audio', 'video', 'document']);

export class AttachmentValidationError extends Error {
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = 'AttachmentValidationError';
  }
}

export function normalizeMimeType(rawMime: string): string {
  return rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
}

export function resolveAttachmentSpec(
  rawMime: string,
  originalFilename?: string,
): AttachmentTypeSpec | null {
  const normalized = normalizeMimeType(rawMime);
  if (MIME_SPECS[normalized]) {
    return MIME_SPECS[normalized];
  }
  if (normalized === 'application/octet-stream' && originalFilename) {
    const ext = path.extname(originalFilename).toLowerCase();
    const fallbackMime = EXT_FALLBACK_MIMES[ext];
    if (fallbackMime && MIME_SPECS[fallbackMime]) {
      return MIME_SPECS[fallbackMime];
    }
  }
  return null;
}

export function sanitizeDisplayFilename(rawName: string | undefined, fallbackExt: string): string {
  if (!rawName) {
    return `附件${fallbackExt}`;
  }
  let decoded = rawName;
  // Recover UTF-8 filenames decoded as latin1 by busboy/multer
  if (/[\u0080-\u00ff]/.test(rawName) && !/[\u4e00-\u9fff]/.test(rawName)) {
    try {
      const candidate = Buffer.from(rawName, 'latin1').toString('utf8');
      if (!candidate.includes('\ufffd')) {
        decoded = candidate;
      }
    } catch {
      decoded = rawName;
    }
  }
  const base = path.basename(decoded).replace(/[\u0000-\u001f\u007f\\/]/g, '').trim();
  if (!base) {
    return `附件${fallbackExt}`;
  }
  return base.slice(0, 120);
}

export function verifyUploadedAttachmentMagicBytes(
  filePath: string,
  spec: AttachmentTypeSpec,
): boolean {
  const header = Buffer.alloc(512);
  const fd = fs.openSync(filePath, 'r');
  let bytesRead = 0;
  try {
    bytesRead = fs.readSync(fd, header, 0, header.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  const buf = header.subarray(0, bytesRead);
  if (buf.length === 0) {
    return false;
  }

  switch (spec.canonicalMime) {
    case 'image/jpeg':
    case 'image/png':
    case 'image/webp': {
      const detected = detectImageFormat(buf);
      return detected !== null && detected === spec.canonicalMime;
    }
    case 'application/pdf':
      return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
    case 'application/vnd.openxmlformats-officedocument.presentationml.presentation':
      return (
        buf.length >= 4 &&
        buf[0] === 0x50 &&
        buf[1] === 0x4b &&
        (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07)
      );
    case 'application/msword':
    case 'application/vnd.ms-excel':
    case 'application/vnd.ms-powerpoint':
      return (
        buf.length >= 4 &&
        buf[0] === 0xd0 &&
        buf[1] === 0xcf &&
        buf[2] === 0x11 &&
        buf[3] === 0xe0
      );
    case 'text/plain':
      return !buf.includes(0x00);
    case 'audio/mpeg':
      return (
        (buf.length >= 3 && buf.subarray(0, 3).toString('ascii') === 'ID3') ||
        (buf.length >= 2 && buf[0] === 0xff && (buf[1]! & 0xe0) === 0xe0)
      );
    case 'audio/aac':
      return (
        (buf.length >= 2 && buf[0] === 0xff && (buf[1]! & 0xf6) === 0xf0) ||
        (buf.length >= 3 && buf.subarray(0, 3).toString('ascii') === 'ID3') ||
        (buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp')
      );
    case 'audio/wav':
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WAVE'
      );
    case 'audio/ogg':
      return buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS';
    case 'audio/webm':
    case 'video/webm':
      return (
        buf.length >= 4 &&
        buf[0] === 0x1a &&
        buf[1] === 0x45 &&
        buf[2] === 0xdf &&
        buf[3] === 0xa3
      );
    case 'audio/mp4':
    case 'video/mp4':
    case 'video/quicktime': {
      if (buf.length < 8) {
        return false;
      }
      const box = buf.subarray(4, 8).toString('ascii');
      return box === 'ftyp' || box === 'moov' || box === 'mdat' || box === 'wide' || box === 'free';
    }
    default:
      return false;
  }
}

export function parseTaskAttachments(raw: unknown): TaskAttachmentDTO[] {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new AttachmentValidationError('附件列表必须是数组');
  }
  if (raw.length > MAX_TASK_ATTACHMENTS) {
    throw new AttachmentValidationError(`每个任务最多附带 ${MAX_TASK_ATTACHMENTS} 个资料附件`);
  }

  const normalized: TaskAttachmentDTO[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      throw new AttachmentValidationError('附件项格式无效');
    }
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 80) : '';
    const url = typeof obj.url === 'string' ? obj.url.trim() : '';
    const kind = obj.kind as AttachmentKind;
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 120) : '';
    const mimeType = typeof obj.mimeType === 'string' ? normalizeMimeType(obj.mimeType) : '';
    const sizeBytes = typeof obj.sizeBytes === 'number' ? obj.sizeBytes : -1;

    if (!id || !name || !mimeType) {
      throw new AttachmentValidationError('附件信息不完整');
    }
    if (!VALID_KINDS.has(kind)) {
      throw new AttachmentValidationError('附件类型无效');
    }
    if (url.includes('..') || !SAFE_UPLOAD_PATH_RE.test(url)) {
      throw new AttachmentValidationError('附件地址格式无效');
    }
    if (!Number.isInteger(sizeBytes) || sizeBytes < 0 || sizeBytes > MAX_ATTACHMENT_UPLOAD_BYTES) {
      throw new AttachmentValidationError('附件大小数值无效');
    }

    normalized.push({ id, url, kind, name, mimeType, sizeBytes });
  }
  return normalized;
}

export function decodeTaskAttachments(json: string | null | undefined): TaskAttachmentDTO[] {
  if (!json) {
    return [];
  }
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is TaskAttachmentDTO =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as TaskAttachmentDTO).url === 'string' &&
        typeof (item as TaskAttachmentDTO).kind === 'string' &&
        typeof (item as TaskAttachmentDTO).name === 'string',
    );
  } catch {
    return [];
  }
}
