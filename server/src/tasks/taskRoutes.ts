import { Router, type Response } from 'express';
import type { PinAuth } from '../auth/pinAuth';
import { TaskError, type CreateAdhocTaskInput, type CreateTemplateInput, type TaskService } from './taskService';

function handleTaskError(res: Response, err: unknown): void {
  if (err instanceof TaskError) {
    res.status(err.status).json({
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
      ...(err.conflicts ? { conflicts: err.conflicts } : {}),
    });
    return;
  }
  console.error('[tasks]', err);
  res.status(500).json({ error: '服务器内部错误' });
}

export function createTaskRouter(taskService: TaskService, pinAuth: PinAuth): Router {
  const router = Router();

  router.get('/today', (req, res) => {
    try {
      const dateParam = typeof req.query.date === 'string' && req.query.date.trim()
        ? req.query.date.trim()
        : undefined;
      const result = taskService.listTodayTasks(dateParam);
      res.status(200).json(result);
    } catch (err) {
      handleTaskError(res, err);
    }
  });

  router.get('/pending-review', pinAuth.requireParent, (_req, res) => {
    try {
      const tasks = taskService.listPendingReviewTasks();
      res.status(200).json({ tasks });
    } catch (err) {
      handleTaskError(res, err);
    }
  });

  router.post('/', pinAuth.requireParent, (req, res) => {
    try {
      const body = (req.body ?? {}) as CreateAdhocTaskInput;
      const task = taskService.createAdhocTask(body);
      res.status(201).json(task);
    } catch (err) {
      handleTaskError(res, err);
    }
  });

  router.patch('/:id/child-schedule', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const task = taskService.childRescheduleTask(
        String(req.params.id),
        body.plannedStartAt,
        body.sortOrder,
      );
      res.status(200).json(task);
    } catch (err) {
      handleTaskError(res, err);
    }
  });

  router.patch('/:id/parent-reschedule', pinAuth.requireParent, (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const task = taskService.parentRescheduleTask(
        String(req.params.id),
        body.plannedStartAt,
        body.latestDeadlineAt,
        body.resetBonusEligible,
      );
      res.status(200).json(task);
    } catch (err) {
      handleTaskError(res, err);
    }
  });

  router.delete('/:id', pinAuth.requireParent, (req, res) => {
    try {
      const result = taskService.withdrawTask(String(req.params.id));
      res.status(200).json(result);
    } catch (err) {
      handleTaskError(res, err);
    }
  });

  router.post('/:id/force-stop', pinAuth.requireParent, (req, res) => {
    try {
      const task = taskService.forceStopTask(String(req.params.id));
      res.status(200).json(task);
    } catch (err) {
      handleTaskError(res, err);
    }
  });

  return router;
}

export function createTemplateRouter(taskService: TaskService, pinAuth: PinAuth): Router {
  const router = Router();
  router.use(pinAuth.requireParent);

  router.get('/', (_req, res) => {
    try {
      const templates = taskService.listTemplates();
      res.status(200).json(templates);
    } catch (err) {
      handleTaskError(res, err);
    }
  });

  router.post('/', (req, res) => {
    try {
      const body = (req.body ?? {}) as CreateTemplateInput;
      const template = taskService.createTemplate(body);
      res.status(201).json(template);
    } catch (err) {
      handleTaskError(res, err);
    }
  });

  router.patch('/:id', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const template = taskService.toggleTemplate(String(req.params.id), body.active);
      res.status(200).json(template);
    } catch (err) {
      handleTaskError(res, err);
    }
  });

  router.delete('/:id', (req, res) => {
    try {
      const result = taskService.deleteTemplate(String(req.params.id));
      res.status(200).json(result);
    } catch (err) {
      handleTaskError(res, err);
    }
  });

  return router;
}
