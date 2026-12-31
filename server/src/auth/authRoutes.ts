import { Router } from 'express';
import {
  extractBearerToken,
  MAX_DEVICE_LABEL_LENGTH,
  MAX_PIN_LENGTH,
  type ParentSession,
  type PinAuth,
} from './pinAuth';

export const DEFAULT_LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const DEFAULT_LOGIN_RATE_LIMIT_MAX_ATTEMPTS = 10;

export interface LoginRateLimitOptions {
  windowMs?: number;
  maxAttempts?: number;
  globalMaxAttempts?: number;
}

export interface AuthRouterOptions extends LoginRateLimitOptions {
  now?: () => Date;
}

export function createAuthRouter(pinAuth: PinAuth, options: AuthRouterOptions = {}): Router {
  const router = Router();
  const now = options.now ?? (() => new Date());
  const windowMs = options.windowMs ?? DEFAULT_LOGIN_RATE_LIMIT_WINDOW_MS;
  const maxAttempts = options.maxAttempts ?? DEFAULT_LOGIN_RATE_LIMIT_MAX_ATTEMPTS;
  const globalMaxAttempts = options.globalMaxAttempts ?? Math.max(maxAttempts * 5, 50);

  const ipFailures = new Map<string, number[]>();
  let globalFailures: number[] = [];

  function pruneWindow(timestamps: number[], cutoff: number): number[] {
    let startIdx = 0;
    while (startIdx < timestamps.length && timestamps[startIdx] <= cutoff) {
      startIdx += 1;
    }
    return startIdx > 0 ? timestamps.slice(startIdx) : timestamps;
  }

  function getActiveIpFailures(ip: string, cutoff: number): number[] {
    const existing = ipFailures.get(ip);
    if (!existing) {
      return [];
    }
    const pruned = pruneWindow(existing, cutoff);
    if (pruned.length === 0) {
      ipFailures.delete(ip);
    } else if (pruned.length !== existing.length) {
      ipFailures.set(ip, pruned);
    }
    return pruned;
  }

  router.post('/parent-login', (req, res) => {
    const nowMs = now().getTime();
    const cutoff = nowMs - windowMs;
    const ip = req.socket.remoteAddress || 'unknown';
    const currentIpFailures = getActiveIpFailures(ip, cutoff);
    globalFailures = pruneWindow(globalFailures, cutoff);

    if (
      currentIpFailures.length >= maxAttempts ||
      globalFailures.length >= globalMaxAttempts
    ) {
      res.status(429).json({ error: '口令尝试次数过多，请 15 分钟后再试' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const pin = typeof body.pin === 'string' ? body.pin : '';
    if (pin.length > MAX_PIN_LENGTH) {
      res.status(400).json({ error: '家长口令长度不能超过 64 位' });
      return;
    }

    const rawLabel = typeof body.deviceLabel === 'string' ? body.deviceLabel.trim() : '';
    const deviceLabel = rawLabel.slice(0, MAX_DEVICE_LABEL_LENGTH) || '家长设备';

    const result = pinAuth.verifyPin(pin, deviceLabel);
    if (!result) {
      ipFailures.set(ip, [...currentIpFailures, nowMs]);
      globalFailures.push(nowMs);
      res.status(401).json({ error: '家长口令不正确' });
      return;
    }

    ipFailures.delete(ip);
    res.status(200).json({
      token: result.token,
      deviceLabel,
    });
  });

  router.get('/parent-check', pinAuth.requireParent, (_req, res) => {
    const session = res.locals.parentSession as ParentSession;
    res.status(200).json({
      ok: true,
      deviceLabel: session.deviceLabel,
    });
  });

  router.get('/me', (req, res) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(200).json({ authenticated: false });
      return;
    }
    const session = pinAuth.getSession(token);
    if (!session) {
      res.status(200).json({ authenticated: false });
      return;
    }
    res.status(200).json({
      authenticated: true,
      deviceLabel: session.deviceLabel,
    });
  });

  return router;
}
