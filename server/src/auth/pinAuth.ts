import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type Database from 'better-sqlite3';

const PIN_HASH_KEY = 'parent_pin_hash';
const SCRYPT_KEYLEN = 64;
export const MAX_PIN_LENGTH = 64;
export const MAX_DEVICE_LABEL_LENGTH = 64;

export interface ParentSession {
  token: string;
  deviceLabel: string;
  createdAt: string;
}

export interface PinAuth {
  verifyPin(pin: string, deviceLabel: string): { token: string } | null;
  validateToken(token: string): boolean;
  getSession(token: string): ParentSession | null;
  requireParent(req: Request, res: Response, next: NextFunction): void;
}

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, SCRYPT_KEYLEN).toString('hex');
  return `${salt}:${derived}`;
}

function matchesPinHash(pin: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) {
    return false;
  }
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex || expectedHex.length !== SCRYPT_KEYLEN * 2) {
    return false;
  }
  const derived = crypto.scryptSync(pin, salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

export function extractBearerToken(authorizationHeader?: string): string | null {
  if (!authorizationHeader) {
    return null;
  }
  const match = authorizationHeader.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

export function createPinAuth(
  db: Database.Database,
  defaultPin: string,
  now: () => Date = () => new Date(),
): PinAuth {
  const upsertInitialPin = db.prepare(
    'INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)',
  );
  const existingPin = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(PIN_HASH_KEY) as { value: string } | undefined;

  if (!existingPin) {
    upsertInitialPin.run(PIN_HASH_KEY, hashPin(defaultPin));
  }

  const getPinHashStmt = db.prepare('SELECT value FROM app_settings WHERE key = ?');
  const insertSessionStmt = db.prepare(
    'INSERT INTO parent_sessions (token, device_label, created_at) VALUES (?, ?, ?)',
  );
  const getSessionStmt = db.prepare(
    'SELECT token, device_label, created_at FROM parent_sessions WHERE token = ?',
  );

  function getSession(token: string): ParentSession | null {
    if (!token) {
      return null;
    }
    const row = getSessionStmt.get(token) as
      | { token: string; device_label: string; created_at: string }
      | undefined;
    if (!row) {
      return null;
    }
    return {
      token: row.token,
      deviceLabel: row.device_label,
      createdAt: row.created_at,
    };
  }

  function validateToken(token: string): boolean {
    return getSession(token) !== null;
  }

  function verifyPin(pin: string, deviceLabel: string): { token: string } | null {
    if (typeof pin !== 'string' || pin.length === 0 || pin.length > MAX_PIN_LENGTH) {
      return null;
    }
    const row = getPinHashStmt.get(PIN_HASH_KEY) as { value: string } | undefined;
    if (!row || !matchesPinHash(pin, row.value)) {
      return null;
    }

    const token = crypto.randomBytes(32).toString('hex');
    const normalizedLabel = deviceLabel.trim().slice(0, MAX_DEVICE_LABEL_LENGTH) || '家长设备';
    insertSessionStmt.run(token, normalizedLabel, now().toISOString());
    return { token };
  }

  function requireParent(req: Request, res: Response, next: NextFunction): void {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({ error: '需要家长口令验证' });
      return;
    }
    const session = getSession(token);
    if (!session) {
      res.status(401).json({ error: '家长登录已失效，请重新输入口令' });
      return;
    }
    res.locals.parentSession = session;
    next();
  }

  return {
    verifyPin,
    validateToken,
    getSession,
    requireParent,
  };
}
