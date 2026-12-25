import { Router } from 'express';
import { extractBearerToken, type ParentSession, type PinAuth } from './pinAuth';

export function createAuthRouter(pinAuth: PinAuth): Router {
  const router = Router();

  router.post('/parent-login', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const pin = typeof body.pin === 'string' ? body.pin : '';
    const deviceLabel =
      typeof body.deviceLabel === 'string' && body.deviceLabel.trim()
        ? body.deviceLabel.trim()
        : '家长设备';

    const result = pinAuth.verifyPin(pin, deviceLabel);
    if (!result) {
      res.status(401).json({ error: '家长口令不正确' });
      return;
    }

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
