import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import type { RealtimeEvent } from '@doudou/shared';
import { createApp } from '../src/app';
import { createDb } from '../src/db/client';
import {
  computeDefaultPlannedStart,
  evaluateChildReschedule,
  getShanghaiDateStr,
  parseShanghaiDateTime,
} from '../src/tasks/scheduleRules';

describe('Schedule rules (Asia/Shanghai timezone)', () => {
  it('computes Shanghai YYYY-MM-DD even across UTC midnight boundary', () => {
    // 2026-12-25T16:30:00Z is 2026-12-26T00:30:00+08:00 in Asia/Shanghai
    const now = new Date('2026-12-25T16:30:00.000Z');
    expect(getShanghaiDateStr(now)).toBe('2026-12-26');

    // 2026-12-25T15:59:59Z is still 2026-12-25T23:59:59+08:00
    expect(getShanghaiDateStr(new Date('2026-12-25T15:59:59.000Z'))).toBe('2026-12-25');
  });

  it('parses HH:MM in Asia/Shanghai (UTC+8) and rejects invalid dates/times', () => {
    const parsed = parseShanghaiDateTime('2026-12-25', '20:30');
    expect(parsed.toISOString()).toBe('2026-12-25T12:30:00.000Z');

    expect(() => parseShanghaiDateTime('2026-02-30', '10:00')).toThrow();
    expect(() => parseShanghaiDateTime('2026-12-25', '24:00')).toThrow();
    expect(() => parseShanghaiDateTime('not-a-date', '10:00')).toThrow();
  });

  it('pins the exact 30-minute lock boundary in evaluateChildReschedule', () => {
    const task = {
      planned_start_at: '2026-12-25T10:00:00.000Z', // 18:00 CST
      latest_deadline_at: '2026-12-25T12:00:00.000Z', // 20:00 CST
      on_time_bonus_eligible: 1,
    };

    // 30m01s before start: postponing still preserves bonus
    const beforeLock = new Date('2026-12-25T09:29:59.000Z');
    expect(evaluateChildReschedule(task, '2026-12-25T10:30:00.000Z', beforeLock)).toEqual({
      allowed: true,
      onTimeBonusEligible: true,
    });

    // Exactly 30m00s before start: inside lock window, postponing forfeits bonus
    const atExactBoundary = new Date('2026-12-25T09:30:00.000Z');
    expect(evaluateChildReschedule(task, '2026-12-25T10:30:00.000Z', atExactBoundary)).toEqual({
      allowed: true,
      onTimeBonusEligible: false,
    });

    // Already forfeited bonus cannot be restored by moving earlier
    const forfeitedTask = { ...task, on_time_bonus_eligible: 0 };
    expect(
      evaluateChildReschedule(forfeitedTask, '2026-12-25T09:50:00.000Z', atExactBoundary),
    ).toEqual({
      allowed: true,
      onTimeBonusEligible: false,
    });

    // Invalid ISO timestamp is rejected
    expect(evaluateChildReschedule(task, 'invalid-iso', beforeLock).allowed).toBe(false);
  });
});

describe('Task creation & child 30-min reschedule lock', () => {
  let db: Database.Database;
  let currentNow: Date;
  let events: RealtimeEvent[];
  let app: ReturnType<typeof createApp>;
  let parentToken: string;

  async function createTaskAsParent(payload: Record<string, unknown>) {
    const res = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send(payload);
    expect(res.status).toBe(201);
    return res.body;
  }

  beforeEach(async () => {
    db = createDb(':memory:');
    // 2026-12-25 16:00:00 CST (08:00:00Z)
    currentNow = new Date('2026-12-25T08:00:00.000Z');
    events = [];
    app = createApp({
      db,
      defaultPin: '2026',
      now: () => currentNow,
      onEvent: (event) => events.push(event),
    });

    const loginRes = await request(app)
      .post('/api/auth/parent-login')
      .send({ pin: '2026', deviceLabel: '妈妈手机' });
    expect(loginRes.status).toBe(200);
    parentToken = loginRes.body.token;
  });

  afterEach(() => {
    db.close();
  });

  it('derives default plannedStartAt as latestDeadline - estimatedMinutes - 60min when omitted', async () => {
    const deadlineIso = parseShanghaiDateTime('2026-12-25', '21:00').toISOString();
    expect(computeDefaultPlannedStart(deadlineIso, 40)).toBe(
      parseShanghaiDateTime('2026-12-25', '19:20').toISOString(),
    );

    const task = await createTaskAsParent({
      title: '数学口算练习',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      estimatedMinutes: 40,
      baseBeads: 12,
      latestDeadlineAt: deadlineIso,
    });

    expect(task.scheduledDate).toBe('2026-12-25');
    expect(task.latestDeadlineAt).toBe(deadlineIso);
    expect(task.plannedStartAt).toBe(parseShanghaiDateTime('2026-12-25', '19:20').toISOString());
    expect(task.onTimeBonusEligible).toBe(true);
    expect(events.some((e) => e.type === 'child_status_changed' && e.taskId === task.id)).toBe(
      true,
    );
  });

  it('allows child to freely move plannedStartAt earlier or later when > 30 min before start, keeping bonus', async () => {
    const task = await createTaskAsParent({
      title: '英语绘本阅读',
      verificationType: 'habit_checkin',
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 30,
      baseBeads: 10,
      plannedStartAt: parseShanghaiDateTime('2026-12-25', '18:00').toISOString(),
      latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:00').toISOString(),
    });

    // Current time is 16:00 CST (120 min before 18:00) -> postpone to 19:00
    events.length = 0;
    const laterRes = await request(app)
      .patch(`/api/tasks/${task.id}/child-schedule`)
      .send({
        plannedStartAt: parseShanghaiDateTime('2026-12-25', '19:00').toISOString(),
        sortOrder: 2,
      });

    expect(laterRes.status).toBe(200);
    expect(laterRes.body.plannedStartAt).toBe(
      parseShanghaiDateTime('2026-12-25', '19:00').toISOString(),
    );
    expect(laterRes.body.sortOrder).toBe(2);
    expect(laterRes.body.onTimeBonusEligible).toBe(true);
    expect(events.some((e) => e.type === 'child_status_changed' && e.taskId === task.id)).toBe(
      true,
    );

    // Move earlier to 17:30 -> still > 30 min before 19:00
    const earlierRes = await request(app)
      .patch(`/api/tasks/${task.id}/child-schedule`)
      .send({
        plannedStartAt: parseShanghaiDateTime('2026-12-25', '17:30').toISOString(),
      });

    expect(earlierRes.status).toBe(200);
    expect(earlierRes.body.plannedStartAt).toBe(
      parseShanghaiDateTime('2026-12-25', '17:30').toISOString(),
    );
    expect(earlierRes.body.onTimeBonusEligible).toBe(true);
  });

  it('blocks child from moving plannedStartAt past latestDeadline (400)', async () => {
    const task = await createTaskAsParent({
      title: '练字半小时',
      verificationType: 'quality_review',
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 30,
      baseBeads: 8,
      plannedStartAt: parseShanghaiDateTime('2026-12-25', '18:00').toISOString(),
      latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '20:00').toISOString(),
    });

    const res = await request(app)
      .patch(`/api/tasks/${task.id}/child-schedule`)
      .send({
        plannedStartAt: parseShanghaiDateTime('2026-12-25', '20:01').toISOString(),
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();

    const today = await request(app).get('/api/tasks/today');
    expect(today.status).toBe(200);
    expect(today.body.tasks[0].plannedStartAt).toBe(
      parseShanghaiDateTime('2026-12-25', '18:00').toISOString(),
    );
  });

  it('within 30 min of plannedStartAt: moving earlier keeps onTimeBonusEligible=true, postponing sets onTimeBonusEligible=false', async () => {
    const task = await createTaskAsParent({
      title: '语文背诵',
      verificationType: 'quality_review',
      focusMode: 'offscreen_timer',
      timingSemantic: 'deliverable',
      estimatedMinutes: 25,
      baseBeads: 10,
      plannedStartAt: parseShanghaiDateTime('2026-12-25', '18:00').toISOString(),
      latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:00').toISOString(),
    });

    // Advance clock to 17:40 CST (20 min before 18:00 -> within lock window)
    currentNow = parseShanghaiDateTime('2026-12-25', '17:40');

    // Moving earlier (18:00 -> 17:50) keeps bonus intact
    const earlierRes = await request(app)
      .patch(`/api/tasks/${task.id}/child-schedule`)
      .send({
        plannedStartAt: parseShanghaiDateTime('2026-12-25', '17:50').toISOString(),
      });

    expect(earlierRes.status).toBe(200);
    expect(earlierRes.body.plannedStartAt).toBe(
      parseShanghaiDateTime('2026-12-25', '17:50').toISOString(),
    );
    expect(earlierRes.body.onTimeBonusEligible).toBe(true);

    // Postponing (17:50 -> 18:30) is allowed so child isn't trapped, but drops bonus
    const postponeRes = await request(app)
      .patch(`/api/tasks/${task.id}/child-schedule`)
      .send({
        plannedStartAt: parseShanghaiDateTime('2026-12-25', '18:30').toISOString(),
      });

    expect(postponeRes.status).toBe(200);
    expect(postponeRes.body.plannedStartAt).toBe(
      parseShanghaiDateTime('2026-12-25', '18:30').toISOString(),
    );
    expect(postponeRes.body.onTimeBonusEligible).toBe(false);
  });

  it('allows parent reschedule override within 30 min while preserving onTimeBonusEligible=true', async () => {
    const task = await createTaskAsParent({
      title: '钢琴练习',
      verificationType: 'screen_time_screenshot',
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 30,
      baseBeads: 15,
      plannedStartAt: parseShanghaiDateTime('2026-12-25', '18:00').toISOString(),
      latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '20:00').toISOString(),
    });

    // Advance clock into 30-min lock window
    currentNow = parseShanghaiDateTime('2026-12-25', '17:45');

    // Requires parent auth
    const unauthRes = await request(app)
      .patch(`/api/tasks/${task.id}/parent-reschedule`)
      .send({
        plannedStartAt: parseShanghaiDateTime('2026-12-25', '19:30').toISOString(),
      });
    expect(unauthRes.status).toBe(401);

    const newStart = parseShanghaiDateTime('2026-12-25', '19:30').toISOString();
    const newDeadline = parseShanghaiDateTime('2026-12-25', '21:30').toISOString();
    events.length = 0;
    const res = await request(app)
      .patch(`/api/tasks/${task.id}/parent-reschedule`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        plannedStartAt: newStart,
        latestDeadlineAt: newDeadline,
      });

    expect(res.status).toBe(200);
    expect(res.body.plannedStartAt).toBe(newStart);
    expect(res.body.latestDeadlineAt).toBe(newDeadline);
    expect(res.body.onTimeBonusEligible).toBe(true);
    expect(events.some((e) => e.type === 'child_status_changed' && e.taskId === task.id)).toBe(
      true,
    );
  });

  it('creates daily repeating template and instantiates today task immediately without duplicates', async () => {
    const unauthTpl = await request(app).post('/api/templates').send({ title: '未经授权' });
    expect(unauthTpl.status).toBe(401);

    const createRes = await request(app)
      .post('/api/templates')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '每日跳绳',
        verificationType: 'habit_checkin',
        focusMode: 'offscreen_timer',
        timingSemantic: 'duration_target',
        estimatedMinutes: 20,
        baseBeads: 8,
        graceMinutes: 10,
        suggestedStartHhmm: null,
        latestDeadlineHhmm: '20:30',
        isDailyRepeat: true,
        active: true,
        sortOrder: 1,
      });

    expect(createRes.status).toBe(201);
    const templateId = createRes.body.id;

    // Immediately instantiated for today without duplicates even after repeated GET /api/tasks/today
    const today1 = await request(app).get('/api/tasks/today');
    const today2 = await request(app).get('/api/tasks/today');
    expect(today1.status).toBe(200);
    expect(today2.status).toBe(200);
    expect(today1.body.date).toBe('2026-12-25');
    expect(today1.body.tasks).toHaveLength(1);
    expect(today2.body.tasks).toHaveLength(1);
    expect(today1.body.tasks[0].templateId).toBe(templateId);
    expect(today1.body.tasks[0].plannedStartAt).toBe(
      parseShanghaiDateTime('2026-12-25', '19:10').toISOString(),
    );
    expect(today1.body.tasks[0].latestDeadlineAt).toBe(
      parseShanghaiDateTime('2026-12-25', '20:30').toISOString(),
    );

    // Toggle inactive and delete template
    const listRes = await request(app)
      .get('/api/templates')
      .set('Authorization', `Bearer ${parentToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body).toHaveLength(1);

    const toggleRes = await request(app)
      .patch(`/api/templates/${templateId}`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ active: false });
    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.active).toBe(false);

    // Next day does not instantiate inactive template
    currentNow = parseShanghaiDateTime('2026-12-26', '09:00');
    const tomorrow = await request(app).get('/api/tasks/today');
    expect(tomorrow.status).toBe(200);
    expect(tomorrow.body.date).toBe('2026-12-26');
    expect(tomorrow.body.tasks).toHaveLength(0);

    // Delete template leaves historical instance intact
    const delRes = await request(app)
      .delete(`/api/templates/${templateId}`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(delRes.status).toBe(200);

    const listAfterDel = await request(app)
      .get('/api/templates')
      .set('Authorization', `Bearer ${parentToken}`);
    expect(listAfterDel.body).toHaveLength(0);

    const countRow = db
      .prepare('SELECT COUNT(*) AS count FROM task_instances WHERE scheduled_date = ?')
      .get('2026-12-25') as { count: number };
    expect(countRow.count).toBe(1);
  });

  it('includes prior-day rework_required carryover tasks in GET /api/tasks/today', async () => {
    const yesterdayTask = await createTaskAsParent({
      title: '昨天的作文',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      estimatedMinutes: 45,
      baseBeads: 15,
      scheduledDate: '2026-12-24',
      latestDeadlineAt: parseShanghaiDateTime('2026-12-24', '21:00').toISOString(),
    });

    db.prepare(
      "UPDATE task_instances SET status = 'rework_required', rework_reason = '字迹需要再工整一些' WHERE id = ?",
    ).run(yesterdayTask.id);

    const todayTask = await createTaskAsParent({
      title: '今天的阅读',
      verificationType: 'habit_checkin',
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 30,
      baseBeads: 10,
      latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:00').toISOString(),
    });

    const todayRes = await request(app).get('/api/tasks/today');
    expect(todayRes.status).toBe(200);
    expect(todayRes.body.date).toBe('2026-12-25');
    expect(todayRes.body.tasks.map((t: { id: string }) => t.id)).toEqual([todayTask.id]);
    expect(todayRes.body.reworkTasks.map((t: { id: string }) => t.id)).toEqual([yesterdayTask.id]);
  });

  it('protects parent task creation and keeps GET /api/tasks/today accessible without login', async () => {
    const unauthCreate = await request(app).post('/api/tasks').send({ title: '测试' });
    expect(unauthCreate.status).toBe(401);

    const unauthGetTemplates = await request(app).get('/api/templates');
    expect(unauthGetTemplates.status).toBe(401);

    const childToday = await request(app).get('/api/tasks/today');
    expect(childToday.status).toBe(200);
    expect(childToday.body).toEqual({
      date: '2026-12-25',
      tasks: [],
      reworkTasks: [],
    });
  });
});
