import { Router, type Response } from 'express';
import { FocusError, type FocusService } from './focusService';

function handleFocusError(res: Response, err: unknown): void {
  if (err instanceof FocusError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error('[focus]', err);
  res.status(500).json({ error: '服务器内部错误' });
}

export function createFocusRouter(focusService: FocusService): Router {
  const router = Router();

  router.get('/:id/focus/status', (req, res) => {
    try {
      const status = focusService.getFocusStatus(String(req.params.id));
      res.status(200).json(status);
    } catch (err) {
      handleFocusError(res, err);
    }
  });

  router.post('/:id/buffer', (req, res) => {
    try {
      const task = focusService.activateBuffer(String(req.params.id));
      res.status(200).json(task);
    } catch (err) {
      handleFocusError(res, err);
    }
  });

  router.post('/:id/focus/start', (req, res) => {
    try {
      const result = focusService.startFocus(String(req.params.id));
      res.status(200).json(result);
    } catch (err) {
      handleFocusError(res, err);
    }
  });

  router.post('/:id/focus/leave', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = focusService.reportLeave(
        String(req.params.id),
        body.awaySeconds as number,
      );
      res.status(200).json(result);
    } catch (err) {
      handleFocusError(res, err);
    }
  });

  router.post('/:id/focus/resume', (req, res) => {
    try {
      const result = focusService.resumeFocus(String(req.params.id));
      res.status(200).json(result);
    } catch (err) {
      handleFocusError(res, err);
    }
  });

  return router;
}
