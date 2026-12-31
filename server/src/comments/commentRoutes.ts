import { Router, type Response } from 'express';
import type { CommentTargetType } from '@doudou/shared';
import type { PinAuth } from '../auth/pinAuth';
import { CommentError, type CommentService } from './commentService';

function handleCommentError(res: Response, err: unknown): void {
  if (err instanceof CommentError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error('[comments]', err);
  res.status(500).json({ error: '服务器内部错误' });
}

function createTargetCommentRouter(
  targetType: CommentTargetType,
  commentService: CommentService,
  pinAuth: PinAuth,
): Router {
  const router = Router();

  router.post('/:id/child-comments', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const comment = commentService.addComment({
        targetType,
        targetId: String(req.params.id),
        authorRole: 'child',
        kind: 'reply',
        content: body.content,
      });
      res.status(201).json(comment);
    } catch (err) {
      handleCommentError(res, err);
    }
  });

  router.post('/:id/parent-comments', pinAuth.requireParent, (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const comment = commentService.addComment({
        targetType,
        targetId: String(req.params.id),
        authorRole: 'parent',
        kind: 'reply',
        content: body.content,
      });
      res.status(201).json(comment);
    } catch (err) {
      handleCommentError(res, err);
    }
  });

  return router;
}

export function createTaskCommentRouter(
  commentService: CommentService,
  pinAuth: PinAuth,
): Router {
  return createTargetCommentRouter('task', commentService, pinAuth);
}

export function createWishCommentRouter(
  commentService: CommentService,
  pinAuth: PinAuth,
): Router {
  return createTargetCommentRouter('wish', commentService, pinAuth);
}
