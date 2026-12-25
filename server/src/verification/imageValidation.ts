import fs from 'node:fs';

export type SupportedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

const SAFE_UPLOAD_URL_RE = /^\/uploads\/[a-zA-Z0-9._-]+$/;
const UNSAFE_URL_CHARS_RE = /[\u0000-\u001f\u007f\s]/;

export class InvalidImageUrlError extends Error {
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = 'InvalidImageUrlError';
  }
}

export function detectImageFormat(buffer: Buffer): SupportedImageMime | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function verifyUploadedImageMagicBytes(
  filePath: string,
  expectedMime: string,
): boolean {
  const header = Buffer.alloc(12);
  const fd = fs.openSync(filePath, 'r');
  let bytesRead = 0;
  try {
    bytesRead = fs.readSync(fd, header, 0, header.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  const detected = detectImageFormat(header.subarray(0, bytesRead));
  return detected !== null && detected === expectedMime;
}

export function normalizeOptionalImageUrl(
  value: unknown,
  fieldName = '图片地址',
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new InvalidImageUrlError(`${fieldName}必须是字符串`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.includes('..') || trimmed.includes('\\') || UNSAFE_URL_CHARS_RE.test(trimmed)) {
    throw new InvalidImageUrlError(`${fieldName}格式无效`);
  }
  if (trimmed.startsWith('/uploads/')) {
    if (!SAFE_UPLOAD_URL_RE.test(trimmed)) {
      throw new InvalidImageUrlError(`${fieldName}格式无效`);
    }
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      throw new InvalidImageUrlError(`${fieldName}格式无效`);
    }
    return trimmed;
  } catch (err) {
    if (err instanceof InvalidImageUrlError) {
      throw err;
    }
    throw new InvalidImageUrlError(`${fieldName}格式无效`);
  }
}
