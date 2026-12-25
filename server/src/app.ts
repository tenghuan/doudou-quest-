import express, { type Express } from 'express';
import type Database from 'better-sqlite3';
import type { RealtimeEvent } from '@doudou/shared';
import { createAuthRouter } from './auth/authRoutes';
import { createPinAuth } from './auth/pinAuth';
import { createFocusRouter } from './focus/focusRoutes';
import { createFocusService } from './focus/focusService';
import { createTaskRouter, createTemplateRouter } from './tasks/taskRoutes';
import { createTaskService } from './tasks/taskService';

export interface AppDeps {
  db: Database.Database;
  defaultPin?: string;
  now?: () => Date;
  onEvent?: (event: RealtimeEvent) => void;
  dataDir?: string;
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const now = deps.now ?? (() => new Date());
  const pinAuth = createPinAuth(deps.db, deps.defaultPin ?? '2026', now);
  const taskService = createTaskService(deps.db, { now, onEvent: deps.onEvent });
  const focusService = createFocusService(deps.db, { now, onEvent: deps.onEvent });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.use('/api/auth', createAuthRouter(pinAuth));
  app.use('/api/tasks', createTaskRouter(taskService, pinAuth));
  app.use('/api/tasks', createFocusRouter(focusService));
  app.use('/api/templates', createTemplateRouter(taskService, pinAuth));

  return app;
}
