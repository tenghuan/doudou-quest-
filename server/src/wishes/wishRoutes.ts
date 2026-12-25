import { Router, type Response } from 'express';
import type { PinAuth } from '../auth/pinAuth';
import { BeadError } from '../beads/beadWallet';
import { WishError, type WishService } from './wishService';

function handleWishError(res: Response, err: unknown): void {
  if (err instanceof WishError || err instanceof BeadError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error('[wishes]', err);
  res.status(500).json({ error: '服务器内部错误' });
}

export function createWishRouter(wishService: WishService, pinAuth: PinAuth): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    try {
      res.status(200).json(wishService.listWishes());
    } catch (err) {
      handleWishError(res, err);
    }
  });

  router.post('/', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const wish = wishService.createWish({
        title: body.title,
        note: body.note,
        imageUrl: body.imageUrl,
      });
      res.status(201).json(wish);
    } catch (err) {
      handleWishError(res, err);
    }
  });

  router.post('/:id/pin', (req, res) => {
    try {
      const wish = wishService.childPinWish(String(req.params.id));
      res.status(200).json(wish);
    } catch (err) {
      handleWishError(res, err);
    }
  });

  router.post('/:id/redeem', (req, res) => {
    try {
      const result = wishService.childRequestRedeem(String(req.params.id));
      res.status(200).json(result);
    } catch (err) {
      handleWishError(res, err);
    }
  });

  router.post('/:id/review', pinAuth.requireParent, (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const wish = wishService.parentReviewWish(String(req.params.id), {
        action: body.action,
        costPoints: body.costPoints,
        parentNote: body.parentNote,
      });
      res.status(200).json(wish);
    } catch (err) {
      handleWishError(res, err);
    }
  });

  router.post('/:id/fulfill', pinAuth.requireParent, (req, res) => {
    try {
      const wish = wishService.parentFulfillWish(String(req.params.id));
      res.status(200).json(wish);
    } catch (err) {
      handleWishError(res, err);
    }
  });

  return router;
}
