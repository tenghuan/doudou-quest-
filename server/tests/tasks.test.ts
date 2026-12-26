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

    // Exactly 30m00s before start: still freely editable, postponing preserves bonus
    const atExactBoundary = new Date('2026-12-25T09:30:00.000Z');
    expect(evaluateChildReschedule(task, '2026-12-25T10:30:00.000Z', atExactBoundary)).toEqual({
      allowed: true,
      onTimeBonusEligible: true,
    });

    // 29m59s before start: inside lock window, postponing forfeits bonus
    const insideLock = new Date('2026-12-25T09:30:01.000Z');
    expect(evaluateChildReschedule(task, '2026-12-25T10:30:00.000Z', insideLock)).toEqual({
      allowed: true,
      onTimeBonusEligible: false,
    });

    // Already past plannedStartAt (now > plannedStartAt): postponing allowed before deadline, forfeits bonus
    const afterStart = new Date('2026-12-25T10:15:00.000Z');
    expect(evaluateChildReschedule(task, '2026-12-25T10:45:00.000Z', afterStart)).toEqual({
      allowed: true,
      onTimeBonusEligible: false,
    });

    // Already forfeited bonus cannot be restored by moving earlier
    const forfeitedTask = { ...task, on_time_bonus_eligible: 0 };
    expect(
      evaluateChildReschedule(forfeitedTask, '2026-12-25T09:50:00.000Z', insideLock),
    ).toEqual({
      allowed: true,
      onTimeBonusEligible: false,
    });

    // Invalid ISO strings (no timezone offset, calendar rollover) are rejected
    expect(evaluateChildReschedule(task, 'invalid-iso', beforeLock).allowed).toBe(false);
    expect(evaluateChildReschedule(task, '2026-12-25T18:00:00', beforeLock).allowed).toBe(false);
    expect(evaluateChildReschedule(task, '2026-02-30T10:00:00+08:00', beforeLock).allowed).toBe(
      false,
    );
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
    currentNow = parseShanghaiDateTime('2026-12-24', '14:00');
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
    currentNow = new Date('2026-12-25T08:00:00.000Z');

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

  it('keeps GET /api/tasks/today?date=... strictly read-only for non-today dates', async () => {
    const tplRes = await request(app)
      .post('/api/templates')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '每日阅读',
        verificationType: 'habit_checkin',
        focusMode: 'offscreen_timer',
        timingSemantic: 'duration_target',
        estimatedMinutes: 30,
        baseBeads: 10,
        latestDeadlineHhmm: '21:00',
        isDailyRepeat: true,
        active: true,
      });
    expect(tplRes.status).toBe(201);

    events.length = 0;
    const futureRes = await request(app).get('/api/tasks/today?date=2099-01-01');
    expect(futureRes.status).toBe(200);
    expect(futureRes.body.date).toBe('2099-01-01');
    expect(futureRes.body.tasks).toEqual([]);
    expect(events).toEqual([]);

    const futureCount = db
      .prepare('SELECT COUNT(*) AS count FROM task_instances WHERE scheduled_date = ?')
      .get('2099-01-01') as { count: number };
    expect(futureCount.count).toBe(0);
  });

  it('rejects timezone-less and calendar-rollover ISO timestamps with 400', async () => {
    const noOffsetCreate = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '无时区任务',
        verificationType: 'habit_checkin',
        focusMode: 'offscreen_timer',
        timingSemantic: 'duration_target',
        estimatedMinutes: 20,
        baseBeads: 5,
        latestDeadlineAt: '2026-12-25T18:00:00',
      });
    expect(noOffsetCreate.status).toBe(400);

    const rolloverCreate = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '无效日期任务',
        verificationType: 'habit_checkin',
        focusMode: 'offscreen_timer',
        timingSemantic: 'duration_target',
        estimatedMinutes: 20,
        baseBeads: 5,
        latestDeadlineAt: '2026-02-30T10:00:00+08:00',
      });
    expect(rolloverCreate.status).toBe(400);

    const validTask = await createTaskAsParent({
      title: '合法任务',
      verificationType: 'habit_checkin',
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 20,
      baseBeads: 5,
      latestDeadlineAt: '2026-12-25T21:00:00+08:00',
    });

    const badChildStart = await request(app)
      .patch(`/api/tasks/${validTask.id}/child-schedule`)
      .send({ plannedStartAt: '2026-12-25T18:00:00' });
    expect(badChildStart.status).toBe(400);

    const badParentStart = await request(app)
      .patch(`/api/tasks/${validTask.id}/parent-reschedule`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ plannedStartAt: '2026-02-30T10:00:00+08:00' });
    expect(badParentStart.status).toBe(400);
  });

  it('guards parent reschedule by status and preserves onTimeBonusEligible on deadline-only update', async () => {
    const task = await createTaskAsParent({
      title: '数学作业',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      estimatedMinutes: 30,
      baseBeads: 12,
      plannedStartAt: parseShanghaiDateTime('2026-12-25', '18:00').toISOString(),
      latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '20:00').toISOString(),
    });

    // Child postpones inside lock window -> forfeits onTimeBonusEligible
    currentNow = parseShanghaiDateTime('2026-12-25', '17:45');
    const childPostpone = await request(app)
      .patch(`/api/tasks/${task.id}/child-schedule`)
      .send({ plannedStartAt: parseShanghaiDateTime('2026-12-25', '18:30').toISOString() });
    expect(childPostpone.status).toBe(200);
    expect(childPostpone.body.onTimeBonusEligible).toBe(false);

    // Parent extends ONLY latestDeadlineAt -> preserves existing onTimeBonusEligible=false
    const deadlineOnly = await request(app)
      .patch(`/api/tasks/${task.id}/parent-reschedule`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:00').toISOString() });
    expect(deadlineOnly.status).toBe(200);
    expect(deadlineOnly.body.onTimeBonusEligible).toBe(false);

    // Parent passing the exact same plannedStartAt with deadline change also preserves false
    const sameStart = await request(app)
      .patch(`/api/tasks/${task.id}/parent-reschedule`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        plannedStartAt: parseShanghaiDateTime('2026-12-25', '18:30').toISOString(),
        latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:30').toISOString(),
      });
    expect(sameStart.status).toBe(200);
    expect(sameStart.body.onTimeBonusEligible).toBe(false);

    // Parent explicitly resetting bonus restores onTimeBonusEligible=true
    const explicitReset = await request(app)
      .patch(`/api/tasks/${task.id}/parent-reschedule`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:45').toISOString(),
        resetBonusEligible: true,
      });
    expect(explicitReset.status).toBe(200);
    expect(explicitReset.body.onTimeBonusEligible).toBe(true);

    // buffer_active is allowed
    db.prepare("UPDATE task_instances SET status = 'buffer_active' WHERE id = ?").run(task.id);
    const bufferRes = await request(app)
      .patch(`/api/tasks/${task.id}/parent-reschedule`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ plannedStartAt: parseShanghaiDateTime('2026-12-25', '19:00').toISOString() });
    expect(bufferRes.status).toBe(200);

    // Non-schedulable statuses are rejected with 400
    for (const status of [
      'completed',
      'submitted_precredited',
      'missed',
      'focusing',
      'focus_paused',
    ]) {
      db.prepare('UPDATE task_instances SET status = ? WHERE id = ?').run(status, task.id);
      const blocked = await request(app)
        .patch(`/api/tasks/${task.id}/parent-reschedule`)
        .set('Authorization', `Bearer ${parentToken}`)
        .send({ plannedStartAt: parseShanghaiDateTime('2026-12-25', '19:15').toISOString() });
      expect(blocked.status).toBe(400);
    }
  });

  it('GET /api/tasks/pending-review requires parent auth and returns cross-day submitted_precredited tasks ordered by submitted_at', async () => {
    const unauth = await request(app).get('/api/tasks/pending-review');
    expect(unauth.status).toBe(401);

    currentNow = parseShanghaiDateTime('2026-12-24', '14:00');
    const yesterdayTask = await createTaskAsParent({
      title: '昨日数学练习',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      estimatedMinutes: 30,
      baseBeads: 10,
      scheduledDate: '2026-12-24',
      latestDeadlineAt: parseShanghaiDateTime('2026-12-24', '21:00').toISOString(),
    });
    currentNow = new Date('2026-12-25T08:00:00.000Z');
    const todayPendingReview = await createTaskAsParent({
      title: '今日屏幕截图',
      verificationType: 'screen_time_screenshot',
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 20,
      baseBeads: 4,
      scheduledDate: '2026-12-25',
      latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:00').toISOString(),
    });
    const otherTask = await createTaskAsParent({
      title: '未提交任务',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      estimatedMinutes: 20,
      baseBeads: 5,
      scheduledDate: '2026-12-25',
      latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:00').toISOString(),
    });

    db.prepare(
      "UPDATE task_instances SET status = 'submitted_precredited', submitted_at = ? WHERE id = ?",
    ).run('2026-12-24T20:30:00.000Z', yesterdayTask.id);
    db.prepare(
      "UPDATE task_instances SET status = 'submitted_precredited', submitted_at = ? WHERE id = ?",
    ).run('2026-12-25T10:00:00.000Z', todayPendingReview.id);
    db.prepare("UPDATE task_instances SET status = 'completed' WHERE id = ?").run(otherTask.id);

    const res = await request(app)
      .get('/api/tasks/pending-review')
      .set('Authorization', `Bearer ${parentToken}`);
    expect(res.status).toBe(200);
    expect(res.body.tasks.map((t: { id: string }) => t.id)).toEqual([
      yesterdayTask.id,
      todayPendingReview.id,
    ]);
  });

  it('clears prewarn_sent_at and overdue_sent_at only when plannedStartAt changes, and respects explicit resetBonusEligible=false', async () => {
    const task = await createTaskAsParent({
      title: '语文默写',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      estimatedMinutes: 25,
      baseBeads: 8,
      plannedStartAt: parseShanghaiDateTime('2026-12-25', '18:00').toISOString(),
      latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:00').toISOString(),
    });

    const seedAlerts = () => {
      db.prepare(
        'UPDATE task_instances SET prewarn_sent_at = ?, overdue_sent_at = ? WHERE id = ?',
      ).run('2026-12-25T09:50:00.000Z', '2026-12-25T10:10:00.000Z', task.id);
    };
    const readAlerts = () =>
      db
        .prepare('SELECT prewarn_sent_at, overdue_sent_at FROM task_instances WHERE id = ?')
        .get(task.id) as { prewarn_sent_at: string | null; overdue_sent_at: string | null };

    // Child sortOrder-only update preserves alerts
    seedAlerts();
    const sortOnly = await request(app)
      .patch(`/api/tasks/${task.id}/child-schedule`)
      .send({ sortOrder: 5 });
    expect(sortOnly.status).toBe(200);
    expect(readAlerts()).toEqual({
      prewarn_sent_at: '2026-12-25T09:50:00.000Z',
      overdue_sent_at: '2026-12-25T10:10:00.000Z',
    });

    // Child plannedStartAt change clears alerts
    const childMove = await request(app)
      .patch(`/api/tasks/${task.id}/child-schedule`)
      .send({ plannedStartAt: parseShanghaiDateTime('2026-12-25', '18:30').toISOString() });
    expect(childMove.status).toBe(200);
    expect(readAlerts()).toEqual({ prewarn_sent_at: null, overdue_sent_at: null });

    // Parent deadline-only update preserves alerts
    seedAlerts();
    const deadlineOnly = await request(app)
      .patch(`/api/tasks/${task.id}/parent-reschedule`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:30').toISOString() });
    expect(deadlineOnly.status).toBe(200);
    expect(readAlerts()).toEqual({
      prewarn_sent_at: '2026-12-25T09:50:00.000Z',
      overdue_sent_at: '2026-12-25T10:10:00.000Z',
    });

    // Parent new plannedStartAt + explicit resetBonusEligible=false clears alerts and persists false
    const parentKeepFalse = await request(app)
      .patch(`/api/tasks/${task.id}/parent-reschedule`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        plannedStartAt: parseShanghaiDateTime('2026-12-25', '19:00').toISOString(),
        resetBonusEligible: false,
      });
    expect(parentKeepFalse.status).toBe(200);
    expect(parentKeepFalse.body.onTimeBonusEligible).toBe(false);
    expect(readAlerts()).toEqual({ prewarn_sent_at: null, overdue_sent_at: null });

    // Parent new plannedStartAt omitting resetBonusEligible resets bonus to true
    const parentResetDefault = await request(app)
      .patch(`/api/tasks/${task.id}/parent-reschedule`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        plannedStartAt: parseShanghaiDateTime('2026-12-25', '19:15').toISOString(),
      });
    expect(parentResetDefault.status).toBe(200);
    expect(parentResetDefault.body.onTimeBonusEligible).toBe(true);
  });

  it('rejects ad-hoc tasks with past deadline or start < now-5m, allows within -5m, and clamps omitted default start to now', async () => {
    currentNow = parseShanghaiDateTime('2026-12-25', '16:00');

    const pastDeadline = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '过期截止任务',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 30,
        baseBeads: 5,
        latestDeadlineHhmm: '15:59',
      });
    expect(pastDeadline.status).toBe(400);

    const pastStart = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '过期开始任务',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 30,
        baseBeads: 5,
        plannedStartHhmm: '15:50',
        latestDeadlineHhmm: '18:00',
      });
    expect(pastStart.status).toBe(400);

    // Within 5-min grace window (15:56 when now is 16:00) is allowed
    const graceStart = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '马上开始任务',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 20,
        baseBeads: 4,
        plannedStartHhmm: '15:56',
        latestDeadlineHhmm: '17:00',
      });
    expect(graceStart.status).toBe(201);

    // Omitted plannedStart when deadline - duration - 60m < now clamps plannedStartAt to now
    const clamped = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '紧急补做任务',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 30,
        baseBeads: 5,
        latestDeadlineHhmm: '16:50',
        allowConflict: true,
      });
    expect(clamped.status).toBe(201);
    expect(clamped.body.plannedStartAt).toBe(currentNow.toISOString());
  });

  it('skips creating expired today instance when daily template is created after its deadline', async () => {
    currentNow = parseShanghaiDateTime('2026-12-25', '21:30');

    const tplRes = await request(app)
      .post('/api/templates')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '早起晨读',
        verificationType: 'habit_checkin',
        focusMode: 'offscreen_timer',
        timingSemantic: 'duration_target',
        estimatedMinutes: 30,
        baseBeads: 4,
        suggestedStartHhmm: '08:00',
        latestDeadlineHhmm: '08:30',
        isDailyRepeat: true,
        active: true,
      });
    expect(tplRes.status).toBe(201);

    const todayRes = await request(app).get('/api/tasks/today');
    expect(todayRes.status).toBe(200);
    expect(todayRes.body.tasks).toHaveLength(0);

    // Next morning at 07:00, rollover/today fetch instantiates it cleanly
    currentNow = parseShanghaiDateTime('2026-12-26', '07:00');
    const tomorrowRes = await request(app).get('/api/tasks/today');
    expect(tomorrowRes.status).toBe(200);
    expect(tomorrowRes.body.tasks).toHaveLength(1);
    expect(tomorrowRes.body.tasks[0].title).toBe('早起晨读');
  });

  it('returns 409 SCHEDULE_CONFLICT on overlapping intervals, ignores adjacent/screenshot/completed tasks, and allows override with allowConflict=true', async () => {
    currentNow = parseShanghaiDateTime('2026-12-25', '14:00');

    const first = await createTaskAsParent({
      title: '数学练习',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      estimatedMinutes: 30,
      baseBeads: 6,
      plannedStartHhmm: '16:00',
      latestDeadlineHhmm: '18:00',
    });

    // Adjacent back-to-back (16:30–17:00) must NOT conflict
    const adjacent = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '英语听力',
        verificationType: 'habit_checkin',
        focusMode: 'offscreen_timer',
        timingSemantic: 'duration_target',
        estimatedMinutes: 30,
        baseBeads: 4,
        plannedStartHhmm: '16:30',
        latestDeadlineHhmm: '18:00',
      });
    expect(adjacent.status).toBe(201);

    // screen_time_screenshot overlapping 16:00 must NOT conflict
    const screenTask = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '晚间屏幕截图',
        verificationType: 'screen_time_screenshot',
        focusMode: 'offscreen_timer',
        timingSemantic: 'deliverable',
        estimatedMinutes: 10,
        baseBeads: 3,
        plannedStartHhmm: '16:10',
        latestDeadlineHhmm: '21:00',
      });
    expect(screenTask.status).toBe(201);

    // Overlapping 16:15–16:45 conflicts with BOTH first and adjacent
    const conflictRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '科学实验',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 30,
        baseBeads: 5,
        plannedStartHhmm: '16:15',
        latestDeadlineHhmm: '19:00',
      });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.code).toBe('SCHEDULE_CONFLICT');
    expect(conflictRes.body.conflicts).toHaveLength(2);
    expect(conflictRes.body.conflicts.map((c: { id: string }) => c.id)).toEqual([
      first.id,
      adjacent.body.id,
    ]);

    // Retrying with allowConflict: true succeeds
    const overrideRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '科学实验',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 30,
        baseBeads: 5,
        plannedStartHhmm: '16:15',
        latestDeadlineHhmm: '19:00',
        allowConflict: true,
      });
    expect(overrideRes.status).toBe(201);

    // Completed task does NOT trigger conflict
    db.prepare("UPDATE task_instances SET status = 'completed' WHERE id = ?").run(first.id);
    db.prepare("UPDATE task_instances SET status = 'completed' WHERE id = ?").run(overrideRes.body.id);
    const afterComplete = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '新语文背诵',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 20,
        baseBeads: 4,
        plannedStartHhmm: '16:00',
        latestDeadlineHhmm: '17:00',
      });
    expect(afterComplete.status).toBe(201);
  });

  it('allows parent to withdraw unsettled/active tasks, emits task_withdrawn, and blocks withdrawing submitted/completed tasks', async () => {
    currentNow = parseShanghaiDateTime('2026-12-25', '14:00');
    const pending = await createTaskAsParent({
      title: '可撤回待开始',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      estimatedMinutes: 20,
      baseBeads: 4,
      plannedStartHhmm: '15:00',
      latestDeadlineHhmm: '17:00',
    });
    const focusing = await createTaskAsParent({
      title: '可撤回进行中',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      estimatedMinutes: 20,
      baseBeads: 4,
      plannedStartHhmm: '16:00',
      latestDeadlineHhmm: '18:00',
    });
    const settled = await createTaskAsParent({
      title: '已提交不可撤回',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      estimatedMinutes: 20,
      baseBeads: 4,
      plannedStartHhmm: '17:00',
      latestDeadlineHhmm: '19:00',
    });

    // Unauthorized withdraw rejected
    const unauth = await request(app).delete(`/api/tasks/${pending.id}`);
    expect(unauth.status).toBe(401);

    // Start focus on `focusing`
    await request(app).post(`/api/tasks/${focusing.id}/focus/start`).send();
    db.prepare("UPDATE task_instances SET status = 'submitted_precredited' WHERE id = ?").run(
      settled.id,
    );

    events.length = 0;
    const delPending = await request(app)
      .delete(`/api/tasks/${pending.id}`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(delPending.status).toBe(200);
    expect(delPending.body).toEqual({ withdrawn: true, id: pending.id, title: '可撤回待开始' });
    expect(events.some((e) => e.type === 'task_withdrawn' && e.taskId === pending.id)).toBe(true);

    const delFocusing = await request(app)
      .delete(`/api/tasks/${focusing.id}`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(delFocusing.status).toBe(200);
    const remainingSessions = db
      .prepare('SELECT COUNT(*) AS cnt FROM focus_sessions WHERE task_id = ?')
      .get(focusing.id) as { cnt: number };
    expect(remainingSessions.cnt).toBe(0);

    const delSettled = await request(app)
      .delete(`/api/tasks/${settled.id}`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(delSettled.status).toBe(409);
  });

  it('allows parent to force-stop active focusing/buffer tasks, closing session without beads and resetting to pending', async () => {
    currentNow = parseShanghaiDateTime('2026-12-25', '15:55');
    const task = await createTaskAsParent({
      title: '专注中的作业',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      estimatedMinutes: 30,
      baseBeads: 6,
      plannedStartHhmm: '16:00',
      latestDeadlineHhmm: '18:00',
    });

    // Force-stop on pending task rejected with 409
    const stopPending = await request(app)
      .post(`/api/tasks/${task.id}/force-stop`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(stopPending.status).toBe(409);

    // Start focus (gets +2 on-time rare beads) then interrupt (>15s) so unbroken_focus = 0
    await request(app).post(`/api/tasks/${task.id}/focus/start`).send();
    currentNow = parseShanghaiDateTime('2026-12-25', '16:02');
    await request(app).post(`/api/tasks/${task.id}/focus/leave`).send({ awaySeconds: 20 });

    events.length = 0;
    const stopped = await request(app)
      .post(`/api/tasks/${task.id}/force-stop`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(stopped.status).toBe(200);
    expect(stopped.body.status).toBe('pending');
    expect(stopped.body.bufferUsed).toBe(false);
    expect(stopped.body.bufferExpiresAt).toBeNull();
    expect(stopped.body.onTimeRareBeads).toBe(0);
    expect(stopped.body.unbrokenFocus).toBe(true);
    expect(events.some((e) => e.type === 'task_force_stopped' && e.taskId === task.id)).toBe(true);

    // Open focus session was closed and zero beads granted
    const openSessions = db
      .prepare('SELECT COUNT(*) AS cnt FROM focus_sessions WHERE task_id = ? AND ended_at IS NULL')
      .get(task.id) as { cnt: number };
    expect(openSessions.cnt).toBe(0);
    const ledgerCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM bead_ledger WHERE ref_id = ?')
      .get(task.id) as { cnt: number };
    expect(ledgerCount.cnt).toBe(0);
  });

  it('does not recreate a withdrawn daily template task on subsequent today queries, while still generating next day', async () => {
    currentNow = parseShanghaiDateTime('2026-12-25', '10:00');
    const tplRes = await request(app)
      .post('/api/templates')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '每日古诗背诵',
        verificationType: 'habit_checkin',
        focusMode: 'offscreen_timer',
        timingSemantic: 'duration_target',
        estimatedMinutes: 15,
        baseBeads: 3,
        suggestedStartHhmm: '16:00',
        latestDeadlineHhmm: '20:00',
        isDailyRepeat: true,
      });
    expect(tplRes.status).toBe(201);

    const todayBefore = await request(app).get('/api/tasks/today');
    expect(todayBefore.status).toBe(200);
    const todayTask = todayBefore.body.tasks.find(
      (t: { title: string }) => t.title === '每日古诗背诵',
    );
    expect(todayTask).toBeDefined();

    // Parent withdraws today's instance of the daily template
    const delRes = await request(app)
      .delete(`/api/tasks/${todayTask.id}`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(delRes.status).toBe(200);

    // Subsequent GET /api/tasks/today MUST NOT resurrect today's withdrawn task
    const todayAfter = await request(app).get('/api/tasks/today');
    expect(todayAfter.status).toBe(200);
    expect(
      todayAfter.body.tasks.some((t: { title: string }) => t.title === '每日古诗背诵'),
    ).toBe(false);

    // Next morning, daily template instantiates normally for the new day
    currentNow = parseShanghaiDateTime('2026-12-26', '09:00');
    const tomorrow = await request(app).get('/api/tasks/today');
    expect(tomorrow.status).toBe(200);
    expect(
      tomorrow.body.tasks.some((t: { title: string }) => t.title === '每日古诗背诵'),
    ).toBe(true);
  });

  it('blocks withdrawing rework_required or already-precredited tasks to protect bead ledger consistency', async () => {
    currentNow = parseShanghaiDateTime('2026-12-25', '15:55');
    const task = await createTaskAsParent({
      title: '数学订正作业',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      estimatedMinutes: 20,
      baseBeads: 4,
      plannedStartHhmm: '16:00',
      latestDeadlineHhmm: '18:00',
    });

    await request(app).post(`/api/tasks/${task.id}/focus/start`).send();
    const submitRes = await request(app)
      .post(`/api/tasks/${task.id}/submit`)
      .send({ imageUrls: ['/uploads/hw-1.jpg'] });
    expect(submitRes.status).toBe(200);

    const reworkRes = await request(app)
      .post(`/api/tasks/${task.id}/rework`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ reason: '第 2 题漏写单位' });
    expect(reworkRes.status).toBe(200);
    expect(reworkRes.body.task.status).toBe('rework_required');

    // Withdrawing rework_required task must be rejected with 409 to protect bead ledger
    const delRework = await request(app)
      .delete(`/api/tasks/${task.id}`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(delRework.status).toBe(409);

    const stillExists = db
      .prepare('SELECT status FROM task_instances WHERE id = ?')
      .get(task.id) as { status: string } | undefined;
    expect(stillExists?.status).toBe('rework_required');
  });

  it('resets focus status to session=null, elapsedSeconds=0, canSubmit=false and blocks direct submit after force-stop', async () => {
    currentNow = parseShanghaiDateTime('2026-12-25', '15:55');
    const task = await createTaskAsParent({
      title: '强停后不可直接提交的作业',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      estimatedMinutes: 20,
      baseBeads: 4,
      plannedStartHhmm: '16:00',
      latestDeadlineHhmm: '18:00',
    });

    await request(app).post(`/api/tasks/${task.id}/focus/start`).send();
    currentNow = parseShanghaiDateTime('2026-12-25', '16:00');
    const stopRes = await request(app)
      .post(`/api/tasks/${task.id}/force-stop`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(stopRes.status).toBe(200);

    const statusRes = await request(app).get(`/api/tasks/${task.id}/focus/status`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.task.status).toBe('pending');
    expect(statusRes.body.session).toBeNull();
    expect(statusRes.body.elapsedSeconds).toBe(0);
    expect(statusRes.body.canSubmit).toBe(false);

    // Direct submit while pending after force-stop must be rejected
    const submitRes = await request(app)
      .post(`/api/tasks/${task.id}/submit`)
      .send({ imageUrls: ['/uploads/bypass.jpg'] });
    expect(submitRes.status).toBe(409);
  });
});
