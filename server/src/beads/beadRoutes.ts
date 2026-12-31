import { Router, type Response } from 'express';
import type { BeadCanvasService } from './beadCanvasService';
import { BeadError, type BeadWallet } from './beadWallet';

function handleBeadError(res: Response, err: unknown): void {
  if (err instanceof BeadError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error('[beads]', err);
  res.status(500).json({ error: '服务器内部错误' });
}

export function createBeadRouter(
  beadWallet: BeadWallet,
  beadCanvasService: BeadCanvasService,
): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    try {
      res.status(200).json(beadCanvasService.getCanvasState());
    } catch (err) {
      handleBeadError(res, err);
    }
  });

  router.get('/wallet', (_req, res) => {
    try {
      res.status(200).json(beadWallet.getWallet());
    } catch (err) {
      handleBeadError(res, err);
    }
  });

  router.get('/patterns', (_req, res) => {
    try {
      const state = beadCanvasService.getCanvasState();
      res.status(200).json({ patterns: state.patterns, tiers: state.tiers });
    } catch (err) {
      handleBeadError(res, err);
    }
  });

  router.post('/select-pattern', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const state = beadCanvasService.selectPattern(body.patternId);
      res.status(200).json(state);
    } catch (err) {
      handleBeadError(res, err);
    }
  });

  router.post('/place', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = beadCanvasService.placeBeads(body.cells, body.patternId);
      res.status(200).json(result);
    } catch (err) {
      handleBeadError(res, err);
    }
  });

  return router;
}
