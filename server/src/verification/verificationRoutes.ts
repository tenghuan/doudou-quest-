import { Router, type Response } from 'express';
import type { PinAuth } from '../auth/pinAuth';
import { BeadError } from '../beads/beadWallet';
import { FocusError } from '../focus/focusService';
import { VerificationError, type VerificationService } from './verificationService';

function handleVerificationError(res: Response, err: unknown): void {
  if (err instanceof VerificationError || err instanceof BeadError || err instanceof FocusError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error('[verification]', err);
  res.status(500).json({ error: '服务器内部错误' });
}

export function createVerificationRouter(
  verificationService: VerificationService,
  pinAuth: PinAuth,
): Router {
  const router = Router();

  router.post('/:id/submit', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = verificationService.submitTask(String(req.params.id), {
        note: body.note,
        imageUrl: body.imageUrl,
        imageUrls: body.imageUrls,
      });
      res.status(200).json(result);
    } catch (err) {
      handleVerificationError(res, err);
    }
  });

  router.post('/:id/approve', pinAuth.requireParent, (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = verificationService.parentApproveTask(String(req.params.id), {
        praise: body.praise,
        message: body.message,
      });
      res.status(200).json(result);
    } catch (err) {
      handleVerificationError(res, err);
    }
  });

  router.post('/:id/rework', pinAuth.requireParent, (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = verificationService.parentReworkTask(String(req.params.id), body.reason);
      res.status(200).json(result);
    } catch (err) {
      handleVerificationError(res, err);
    }
  });

  router.post('/:id/praise', pinAuth.requireParent, (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const praiseId =
        typeof body.praiseId === 'string' && body.praiseId.trim()
          ? body.praiseId.trim()
          : undefined;
      const result = verificationService.parentPraise(
        String(req.params.id),
        body.message,
        undefined,
        praiseId,
      );
      res.status(200).json(result);
    } catch (err) {
      handleVerificationError(res, err);
    }
  });

  router.post('/:id/nudge', pinAuth.requireParent, (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = verificationService.parentNudge(String(req.params.id), body.message);
      res.status(200).json(result);
    } catch (err) {
      handleVerificationError(res, err);
    }
  });

  return router;
}
