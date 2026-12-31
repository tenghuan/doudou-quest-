import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type Database from 'better-sqlite3';
import type { RealtimeEvent } from '@doudou/shared';
import { createAuthRouter, type LoginRateLimitOptions } from './auth/authRoutes';
import { createPinAuth, extractBearerToken, type PinAuth } from './auth/pinAuth';
import { createBeadCanvasService, type BeadCanvasService } from './beads/beadCanvasService';
import { createBeadRouter } from './beads/beadRoutes';
import { createBeadWallet, type BeadWallet } from './beads/beadWallet';
import { createTaskCommentRouter, createWishCommentRouter } from './comments/commentRoutes';
import { createCommentService, type CommentService } from './comments/commentService';
import { createFocusRouter } from './focus/focusRoutes';
import { createFocusService, type FocusService } from './focus/focusService';
import { createScheduler, type Scheduler } from './realtime/scheduler';
import {
  createWebPushService,
  PushValidationError,
  type PushSender,
  type WebPushService,
} from './realtime/webPush';
import { createWsHub, type WsHub } from './realtime/wsHub';
import { createTaskRouter, createTemplateRouter } from './tasks/taskRoutes';
import { createTaskService, type TaskService } from './tasks/taskService';
import { createUploadRouter } from './verification/uploadMiddleware';
import { createVerificationRouter } from './verification/verificationRoutes';
import {
  createVerificationService,
  type VerificationService,
} from './verification/verificationService';
import { createWishRouter } from './wishes/wishRoutes';
import { createWishService, type WishService } from './wishes/wishService';

export interface AppDeps {
  db: Database.Database;
  defaultPin?: string;
  now?: () => Date;
  onEvent?: (event: RealtimeEvent) => void;
  dataDir?: string;
  vapidPublicKey?: string;
  vapidPrivateKey?: string;
  vapidSubject?: string;
  pushSender?: PushSender;
  schedulerIntervalMs?: number;
  loginRateLimit?: LoginRateLimitOptions;
}

export interface AppContext {
  app: Express;
  pinAuth: PinAuth;
  taskService: TaskService;
  focusService: FocusService;
  beadWallet: BeadWallet;
  beadCanvasService: BeadCanvasService;
  verificationService: VerificationService;
  wishService: WishService;
  commentService: CommentService;
  webPush: WebPushService;
  wsHub: WsHub;
  scheduler: Scheduler;
}

export function createAppContext(deps: AppDeps): AppContext {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const now = deps.now ?? (() => new Date());
  const dataDir = deps.dataDir ?? path.resolve(process.cwd(), 'data');
  const uploadsDir = path.join(dataDir, 'uploads');

  const pinAuth = createPinAuth(deps.db, deps.defaultPin ?? '2026', now);
  const webPush = createWebPushService(deps.db, {
    vapidPublicKey: deps.vapidPublicKey,
    vapidPrivateKey: deps.vapidPrivateKey,
    vapidSubject: deps.vapidSubject,
    now,
    sender: deps.pushSender,
  });

  let wsHub: WsHub | null = null;
  const broadcastEvent = (event: RealtimeEvent) => {
    deps.onEvent?.(event);
    wsHub?.broadcast(event);
  };
  const dispatchServiceEvent = (event: RealtimeEvent) => {
    broadcastEvent(event);
    if (event.type === 'parent_praise' || event.type === 'parent_nudge') {
      const title = event.type === 'parent_praise' ? '家长给你点了个赞 ✨' : '家长发来一条提醒';
      void webPush
        .sendToChild({
          title,
          body: event.message ?? '',
          url: '/child',
          tag: event.taskId ? `${event.type}:${event.taskId}` : event.type,
        })
        .catch((err) => {
          console.error('[webPush] 发送互动通知失败:', err);
        });
    } else if (event.type === 'comment_added') {
      const comment = event.payload?.comment as { authorRole?: string } | undefined;
      if (comment?.authorRole === 'parent') {
        void webPush
          .sendToChild({
            title: '家长回复了你 💬',
            body: event.message ?? '',
            url: event.wishId ? '/child/wishes' : '/child',
            tag: event.taskId
              ? `comment:${event.taskId}`
              : event.wishId
                ? `comment:${event.wishId}`
                : 'comment',
          })
          .catch((err) => {
            console.error('[webPush] 发送回复通知失败:', err);
          });
      }
    }
  };

  const taskService = createTaskService(deps.db, { now, onEvent: dispatchServiceEvent });
  const focusService = createFocusService(deps.db, { now, onEvent: dispatchServiceEvent });
  const beadWallet = createBeadWallet(deps.db, { now });
  const beadCanvasService = createBeadCanvasService(deps.db, beadWallet, { now });
  const verificationService = createVerificationService(deps.db, {
    focusService,
    beadWallet,
    now,
    onEvent: dispatchServiceEvent,
  });
  const wishService = createWishService(deps.db, {
    beadWallet,
    now,
    onEvent: dispatchServiceEvent,
  });
  const commentService = createCommentService(deps.db, {
    now,
    onEvent: dispatchServiceEvent,
  });

  wsHub = createWsHub({
    db: deps.db,
    pinAuth,
    focusService,
    now,
  });
  const scheduler = createScheduler({
    db: deps.db,
    taskService,
    focusService,
    webPush,
    now,
    onEvent: broadcastEvent,
    getLiveStatus: (currentNow) => wsHub!.getLiveStatus(currentNow),
    intervalMs: deps.schedulerIntervalMs,
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.get('/api/status/live', (_req, res) => {
    res.status(200).json(wsHub!.getLiveStatus());
  });

  app.get('/api/push/vapid-public-key', (_req, res) => {
    res.status(200).json({ publicKey: webPush.getPublicKey() });
  });

  app.post('/api/push/subscribe', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (body.role === 'parent') {
        const token = extractBearerToken(req.headers.authorization);
        if (!token) {
          res.status(401).json({ error: '需要家长口令验证' });
          return;
        }
        if (!pinAuth.validateToken(token)) {
          res.status(401).json({ error: '家长登录已失效，请重新输入口令' });
          return;
        }
      }
      const saved = webPush.saveSubscription(body.role, body.subscription);
      res.status(200).json(saved);
    } catch (err) {
      if (err instanceof PushValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[push]', err);
      res.status(500).json({ error: '服务器内部错误' });
    }
  });

  const DOWNLOAD_ONLY_EXTS = new Set(['.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt']);
  app.use(
    '/uploads',
    express.static(uploadsDir, {
      setHeaders: (res, filePath) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const ext = path.extname(filePath).toLowerCase();
        if (DOWNLOAD_ONLY_EXTS.has(ext)) {
          res.setHeader('Content-Disposition', 'attachment');
        }
      },
    }),
  );
  app.use('/api/uploads', createUploadRouter(uploadsDir, pinAuth));
  app.use('/api/auth', createAuthRouter(pinAuth, { ...deps.loginRateLimit, now }));
  app.use('/api/beads', createBeadRouter(beadWallet, beadCanvasService));
  app.use('/api/wishes', createWishRouter(wishService, pinAuth));
  app.use('/api/wishes', createWishCommentRouter(commentService, pinAuth));
  app.use('/api/tasks', createTaskRouter(taskService, pinAuth));
  app.use('/api/tasks', createTaskCommentRouter(commentService, pinAuth));
  app.use('/api/tasks', createFocusRouter(focusService));
  app.use('/api/tasks', createVerificationRouter(verificationService, pinAuth));
  app.use('/api/templates', createTemplateRouter(taskService, pinAuth));

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const typed = err as { type?: unknown; status?: unknown; statusCode?: unknown };
    if (
      typed?.type === 'entity.parse.failed' ||
      (err instanceof SyntaxError && (typed?.status === 400 || typed?.statusCode === 400))
    ) {
      res.status(400).json({ error: '请求体 JSON 格式无效' });
      return;
    }
    if (
      typed?.type === 'entity.too.large' ||
      typed?.status === 413 ||
      typed?.statusCode === 413
    ) {
      res.status(413).json({ error: '请求体过大' });
      return;
    }
    console.error('[express]', err);
    res.status(500).json({ error: '服务器内部错误' });
  });

  return {
    app,
    pinAuth,
    taskService,
    focusService,
    beadWallet,
    beadCanvasService,
    verificationService,
    wishService,
    commentService,
    webPush,
    wsHub,
    scheduler,
  };
}

export function createApp(deps: AppDeps): Express {
  return createAppContext(deps).app;
}
