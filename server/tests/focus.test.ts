import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import type { RealtimeEvent } from '@doudou/shared';
import { createApp } from '../src/app';
import { createDb } from '../src/db/client';
import { calculateOnTimeRareBeads, calculateTaskReward } from '../src/focus/rewardCalc';
import { parseShanghaiDateTime } from '../src/tasks/scheduleRules';

describe('Anti-procrastination decay, 3-min buffer, and dual focus engine', () => {
  let db: Database.Database;
  let currentNow: Date;
  let events: RealtimeEvent[];
  let app: ReturnType<typeof createApp>;
  let parentToken: string;

  async function createTask(overrides: Record<string, unknown> = {}) {
    const res = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '数学口算练习',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 20,
        baseBeads: 10,
        plannedStartAt: currentNow.toISOString(),
        latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:00').toISOString(),
        allowConflict: true,
        ...overrides,
      });
    expect(res.status).toBe(201);
    return res.body;
  }

  beforeEach(async () => {
    db = createDb(':memory:');
    // 2026-12-25 18:00:00 CST (10:00:00Z)
    currentNow = parseShanghaiDateTime('2026-12-25', '18:00');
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

  it('awards +2 rare beads within +5m, +1 within +15m, 0 after +15m, and always keeps base beads', () => {
    const planned = parseShanghaiDateTime('2026-12-25', '18:00').toISOString();

    // Early start (-10m) -> +2
    expect(
      calculateOnTimeRareBeads(
        planned,
        parseShanghaiDateTime('2026-12-25', '17:50').toISOString(),
        true,
      ),
    ).toBe(2);

    // Exact +5m00s -> +2
    expect(
      calculateOnTimeRareBeads(
        planned,
        parseShanghaiDateTime('2026-12-25', '18:05').toISOString(),
        true,
      ),
    ).toBe(2);

    // +5m01s -> +1
    expect(
      calculateOnTimeRareBeads(planned, new Date(Date.parse(planned) + 5 * 60_000 + 1000).toISOString(), true),
    ).toBe(1);

    // Exact +15m00s -> +1
    expect(
      calculateOnTimeRareBeads(
        planned,
        parseShanghaiDateTime('2026-12-25', '18:15').toISOString(),
        true,
      ),
    ).toBe(1);

    // +15m01s -> 0
    expect(
      calculateOnTimeRareBeads(
        planned,
        new Date(Date.parse(planned) + 15 * 60_000 + 1000).toISOString(),
        true,
      ),
    ).toBe(0);

    // Ineligible (e.g., child postponed inside 30-min lock) -> 0 even when starting on time
    expect(calculateOnTimeRareBeads(planned, planned, false)).toBe(0);

    // Reward calculation: wishPoints = baseBeads * 1 + rareBeads * 2; unbroken adds +1 rare bead
    expect(calculateTaskReward(10, 2, true)).toEqual({
      baseBeads: 10,
      rareBeads: 3,
      wishPoints: 16,
    });
    expect(calculateTaskReward(10, 1, false)).toEqual({
      baseBeads: 10,
      rareBeads: 1,
      wishPoints: 12,
    });
    expect(calculateTaskReward(10, 0, false)).toEqual({
      baseBeads: 10,
      rareBeads: 0,
      wishPoints: 10,
    });
  });

  it('rejects invalid ISO timestamps in calculateOnTimeRareBeads', () => {
    const planned = parseShanghaiDateTime('2026-12-25', '18:00').toISOString();
    expect(() => calculateOnTimeRareBeads('2026-12-25T18:00:00', planned, true)).toThrow();
    expect(() => calculateOnTimeRareBeads(planned, '2026-02-30T18:00:00+08:00', true)).toThrow();
  });

  it('allows activating "再看 3 分钟收尾" buffer exactly once per task and rejects a second attempt with 409', async () => {
    const task = await createTask();
    events.length = 0;

    const firstRes = await request(app).post(`/api/tasks/${task.id}/buffer`);
    expect(firstRes.status).toBe(200);
    expect(firstRes.body.status).toBe('buffer_active');
    expect(firstRes.body.bufferUsed).toBe(true);
    expect(firstRes.body.bufferExpiresAt).toBe(
      new Date(currentNow.getTime() + 3 * 60_000).toISOString(),
    );
    expect(events.some((e) => e.type === 'task_buffer_started' && e.taskId === task.id)).toBe(true);

    // Second attempt rejected with 409
    events.length = 0;
    const secondRes = await request(app).post(`/api/tasks/${task.id}/buffer`);
    expect(secondRes.status).toBe(409);
    expect(events).toEqual([]);

    // Can still start focus from buffer_active; +2m elapsed keeps +2 rare beads
    currentNow = new Date(currentNow.getTime() + 2 * 60_000);
    const startRes = await request(app).post(`/api/tasks/${task.id}/focus/start`);
    expect(startRes.status).toBe(200);
    expect(startRes.body.task.status).toBe('focusing');
    expect(startRes.body.task.onTimeRareBeads).toBe(2);
    expect(events.some((e) => e.type === 'child_status_changed' && e.taskId === task.id)).toBe(
      true,
    );

    // Buffer cannot be activated once focusing either
    const thirdTask = await createTask({ title: '英语听力' });
    const startThird = await request(app).post(`/api/tasks/${thirdTask.id}/focus/start`);
    expect(startThird.status).toBe(409); // concurrent focusing task blocked

    // Reset first task to completed so we can test buffer rejection on focusing
    db.prepare("UPDATE task_instances SET status = 'completed' WHERE id = ?").run(task.id);
    const startThirdOk = await request(app).post(`/api/tasks/${thirdTask.id}/focus/start`);
    expect(startThirdOk.status).toBe(200);
    const bufferWhileFocusing = await request(app).post(`/api/tasks/${thirdTask.id}/buffer`);
    expect(bufferWhileFocusing.status).toBe(409);
  });

  it('desktop_companion: leaving for 10s keeps focusing & unbroken bonus; leaving for 16s pauses, drops bonus, and emits focus_interrupted', async () => {
    const task = await createTask({
      focusMode: 'desktop_companion',
      timingSemantic: 'duration_target',
      estimatedMinutes: 10,
      baseBeads: 12,
    });

    // Start at 18:00 -> +2 rare beads locked
    const startRes = await request(app).post(`/api/tasks/${task.id}/focus/start`);
    expect(startRes.status).toBe(200);
    expect(startRes.body.task.status).toBe('focusing');
    expect(startRes.body.task.onTimeRareBeads).toBe(2);
    expect(startRes.body.task.unbrokenFocus).toBe(true);
    expect(startRes.body.elapsedSeconds).toBe(0);
    expect(startRes.body.previewReward).toEqual({
      baseBeads: 12,
      rareBeads: 3,
      wishPoints: 18,
    });

    // Work 60s then report leave for 10s (<= 15s grace -> strictly no-op)
    currentNow = new Date(currentNow.getTime() + 60_000);
    events.length = 0;
    const leaveShortRes = await request(app)
      .post(`/api/tasks/${task.id}/focus/leave`)
      .send({ awaySeconds: 10 });
    expect(leaveShortRes.status).toBe(200);
    expect(leaveShortRes.body.task.status).toBe('focusing');
    expect(leaveShortRes.body.task.unbrokenFocus).toBe(true);
    expect(leaveShortRes.body.session.interruptedCount).toBe(0);
    expect(leaveShortRes.body.session.pausedAt).toBeNull();
    expect(leaveShortRes.body.elapsedSeconds).toBe(60);
    expect(events).toEqual([]);

    // Exact 15s boundary is also a no-op
    currentNow = new Date(currentNow.getTime() + 15_000);
    const leaveExact15Res = await request(app)
      .post(`/api/tasks/${task.id}/focus/leave`)
      .send({ awaySeconds: 15 });
    expect(leaveExact15Res.status).toBe(200);
    expect(leaveExact15Res.body.task.status).toBe('focusing');
    expect(leaveExact15Res.body.task.unbrokenFocus).toBe(true);
    expect(events).toEqual([]);

    // Advance 41s (total 116s since start), leave for 16s (> 15s -> pause & accumulate 100s)
    currentNow = new Date(currentNow.getTime() + 41_000);
    events.length = 0;
    const leaveLongRes = await request(app)
      .post(`/api/tasks/${task.id}/focus/leave`)
      .send({ awaySeconds: 16 });
    expect(leaveLongRes.status).toBe(200);
    expect(leaveLongRes.body.task.status).toBe('focus_paused');
    expect(leaveLongRes.body.task.unbrokenFocus).toBe(false);
    expect(leaveLongRes.body.session.interruptedCount).toBe(1);
    expect(leaveLongRes.body.session.pausedAt).toBe(currentNow.toISOString());
    expect(leaveLongRes.body.session.accumulatedSeconds).toBe(100);
    expect(leaveLongRes.body.elapsedSeconds).toBe(100);
    expect(leaveLongRes.body.previewReward).toEqual({
      baseBeads: 12,
      rareBeads: 2,
      wishPoints: 16,
    });
    expect(events.some((e) => e.type === 'focus_interrupted' && e.taskId === task.id)).toBe(true);

    // Wait 5 minutes while paused -> elapsed time does not advance
    currentNow = new Date(currentNow.getTime() + 5 * 60_000);
    const statusPaused = await request(app).get(`/api/tasks/${task.id}/focus/status`);
    expect(statusPaused.status).toBe(200);
    expect(statusPaused.body.elapsedSeconds).toBe(100);

    // Reporting leave again while already paused is a no-op (no double count)
    events.length = 0;
    const leaveAgain = await request(app)
      .post(`/api/tasks/${task.id}/focus/leave`)
      .send({ awaySeconds: 30 });
    expect(leaveAgain.status).toBe(200);
    expect(leaveAgain.body.session.interruptedCount).toBe(1);
    expect(events).toEqual([]);

    // Resume at paused+5m, then focus 30s -> elapsed becomes 130s
    events.length = 0;
    const resumeRes = await request(app).post(`/api/tasks/${task.id}/focus/resume`);
    expect(resumeRes.status).toBe(200);
    expect(resumeRes.body.task.status).toBe('focusing');
    expect(resumeRes.body.session.pausedAt).toBeNull();
    expect(resumeRes.body.elapsedSeconds).toBe(100);
    expect(events.some((e) => e.type === 'child_status_changed' && e.taskId === task.id)).toBe(
      true,
    );

    currentNow = new Date(currentNow.getTime() + 30_000);
    const statusResumed = await request(app).get(`/api/tasks/${task.id}/focus/status`);
    expect(statusResumed.status).toBe(200);
    expect(statusResumed.body.elapsedSeconds).toBe(130);
    expect(statusResumed.body.task.unbrokenFocus).toBe(false);
  });

  it('desktop_companion clamps accumulated seconds >= 0 when awaySeconds exceeds elapsed time', async () => {
    const task = await createTask({ focusMode: 'desktop_companion' });
    await request(app).post(`/api/tasks/${task.id}/focus/start`);

    currentNow = new Date(currentNow.getTime() + 5_000);
    const leaveRes = await request(app)
      .post(`/api/tasks/${task.id}/focus/leave`)
      .send({ awaySeconds: 25 });
    expect(leaveRes.status).toBe(200);
    expect(leaveRes.body.task.status).toBe('focus_paused');
    expect(leaveRes.body.session.accumulatedSeconds).toBe(0);
    expect(leaveRes.body.elapsedSeconds).toBe(0);
  });

  it('validates awaySeconds on POST /api/tasks/:id/focus/leave', async () => {
    const task = await createTask({ focusMode: 'desktop_companion' });
    await request(app).post(`/api/tasks/${task.id}/focus/start`);

    for (const bad of [-1, '10', null, undefined]) {
      const res = await request(app)
        .post(`/api/tasks/${task.id}/focus/leave`)
        .send(bad === undefined ? {} : { awaySeconds: bad });
      expect(res.status).toBe(400);
    }
  });

  it('offscreen_timer: reporting screen lock / leave never pauses timer or drops unbroken bonus', async () => {
    const task = await createTask({
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 30,
      baseBeads: 15,
    });

    const startRes = await request(app).post(`/api/tasks/${task.id}/focus/start`);
    expect(startRes.status).toBe(200);

    // 10 minutes later, phone screen locked / user reports leaving for 600s
    currentNow = new Date(currentNow.getTime() + 10 * 60_000);
    events.length = 0;
    const leaveRes = await request(app)
      .post(`/api/tasks/${task.id}/focus/leave`)
      .send({ awaySeconds: 600 });
    expect(leaveRes.status).toBe(200);
    expect(leaveRes.body.task.status).toBe('focusing');
    expect(leaveRes.body.task.unbrokenFocus).toBe(true);
    expect(leaveRes.body.session.pausedAt).toBeNull();
    expect(leaveRes.body.session.interruptedCount).toBe(0);
    expect(leaveRes.body.elapsedSeconds).toBe(600);
    expect(events).toEqual([]);

    // Timer continues seamlessly to 30m
    currentNow = new Date(currentNow.getTime() + 20 * 60_000);
    const statusRes = await request(app).get(`/api/tasks/${task.id}/focus/status`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.elapsedSeconds).toBe(1800);
    expect(statusRes.body.canSubmit).toBe(true);
    expect(statusRes.body.task.unbrokenFocus).toBe(true);
  });

  it('deliverable allows early submit & overtime count-up; duration_target blocks submit until within 60s of target', async () => {
    // 1. Deliverable task
    const deliverable = await createTask({
      title: '完成数学试卷',
      timingSemantic: 'deliverable',
      estimatedMinutes: 30,
      focusMode: 'desktop_companion',
    });

    // Before starting focus, deliverable cannot submit yet
    const beforeStart = await request(app).get(`/api/tasks/${deliverable.id}/focus/status`);
    expect(beforeStart.status).toBe(200);
    expect(beforeStart.body.canSubmit).toBe(false);

    // Immediately after starting focus (0s elapsed), deliverable allows early submit
    const startDeliv = await request(app).post(`/api/tasks/${deliverable.id}/focus/start`);
    expect(startDeliv.status).toBe(200);
    expect(startDeliv.body.canSubmit).toBe(true);

    // Overtime count-up past 30m keeps counting up cleanly
    currentNow = new Date(currentNow.getTime() + 35 * 60_000);
    const overtimeDeliv = await request(app).get(`/api/tasks/${deliverable.id}/focus/status`);
    expect(overtimeDeliv.status).toBe(200);
    expect(overtimeDeliv.body.elapsedSeconds).toBe(35 * 60);
    expect(overtimeDeliv.body.canSubmit).toBe(true);

    // Complete deliverable so duration_target can start focusing
    db.prepare("UPDATE task_instances SET status = 'completed' WHERE id = ?").run(deliverable.id);

    // 2. Duration target task (10 minutes = 600s, submit allowed at >= 540s)
    const durationTask = await createTask({
      title: '英文朗读 10 分钟',
      timingSemantic: 'duration_target',
      estimatedMinutes: 10,
      focusMode: 'offscreen_timer',
    });

    const startDur = await request(app).post(`/api/tasks/${durationTask.id}/focus/start`);
    expect(startDur.status).toBe(200);
    expect(startDur.body.canSubmit).toBe(false);

    // At 539s (61s short of target) -> blocked
    currentNow = new Date(currentNow.getTime() + 539_000);
    const at539 = await request(app).get(`/api/tasks/${durationTask.id}/focus/status`);
    expect(at539.status).toBe(200);
    expect(at539.body.elapsedSeconds).toBe(539);
    expect(at539.body.canSubmit).toBe(false);

    // At 540s (exactly 60s short of target) -> allowed
    currentNow = new Date(currentNow.getTime() + 1_000);
    const at540 = await request(app).get(`/api/tasks/${durationTask.id}/focus/status`);
    expect(at540.status).toBe(200);
    expect(at540.body.elapsedSeconds).toBe(540);
    expect(at540.body.canSubmit).toBe(true);
  });

  it('allows immediate submit for screen_time_screenshot and rework_required without starting focus', async () => {
    const screenshotTask = await createTask({
      title: 'iPad 屏幕使用时间截图',
      verificationType: 'screen_time_screenshot',
      timingSemantic: 'duration_target',
      estimatedMinutes: 30,
      focusMode: 'offscreen_timer',
    });

    const screenshotStatus = await request(app).get(`/api/tasks/${screenshotTask.id}/focus/status`);
    expect(screenshotStatus.status).toBe(200);
    expect(screenshotStatus.body.canSubmit).toBe(true);

    const reworkTask = await createTask({
      title: '订正数学卷',
      verificationType: 'quality_review',
      timingSemantic: 'duration_target',
      estimatedMinutes: 20,
      focusMode: 'desktop_companion',
    });
    db.prepare("UPDATE task_instances SET status = 'rework_required' WHERE id = ?").run(
      reworkTask.id,
    );

    const reworkStatus = await request(app).get(`/api/tasks/${reworkTask.id}/focus/status`);
    expect(reworkStatus.status).toBe(200);
    expect(reworkStatus.body.canSubmit).toBe(true);
  });

  it('locks on-time rare beads when startFocus runs across decay tiers and respects ineligible flag', async () => {
    // Create t2 & t3 at 18:00 before clock advances
    const t2 = await createTask({ title: '任务二' });
    const t3 = await createTask({ title: '任务三', baseBeads: 14 });

    // Tier 2: +10m -> +1 rare bead
    currentNow = parseShanghaiDateTime('2026-12-25', '18:10');
    const res2 = await request(app).post(`/api/tasks/${t2.id}/focus/start`);
    expect(res2.status).toBe(200);
    expect(res2.body.task.onTimeRareBeads).toBe(1);
    db.prepare("UPDATE task_instances SET status = 'completed' WHERE id = ?").run(t2.id);

    // Tier 3: +20m -> 0 rare beads, base beads kept
    currentNow = parseShanghaiDateTime('2026-12-25', '18:20');
    const res3 = await request(app).post(`/api/tasks/${t3.id}/focus/start`);
    expect(res3.status).toBe(200);
    expect(res3.body.task.onTimeRareBeads).toBe(0);
    expect(res3.body.previewReward).toEqual({
      baseBeads: 14,
      rareBeads: 1, // unbroken bonus still eligible
      wishPoints: 16,
    });
    db.prepare("UPDATE task_instances SET status = 'completed' WHERE id = ?").run(t3.id);

    // Child postponed inside lock window -> onTimeBonusEligible=false -> 0 rare beads even at planned start
    const t4 = await createTask({
      title: '任务四',
      plannedStartAt: parseShanghaiDateTime('2026-12-25', '19:00').toISOString(),
    });
    currentNow = parseShanghaiDateTime('2026-12-25', '18:45');
    const postponeRes = await request(app)
      .patch(`/api/tasks/${t4.id}/child-schedule`)
      .send({ plannedStartAt: parseShanghaiDateTime('2026-12-25', '19:30').toISOString() });
    expect(postponeRes.status).toBe(200);
    expect(postponeRes.body.onTimeBonusEligible).toBe(false);

    currentNow = parseShanghaiDateTime('2026-12-25', '19:30');
    const res4 = await request(app).post(`/api/tasks/${t4.id}/focus/start`);
    expect(res4.status).toBe(200);
    expect(res4.body.task.onTimeRareBeads).toBe(0);
  });

  it('prevents resuming a paused task while another task is focusing and handles 404s cleanly', async () => {
    const taskA = await createTask({ title: '任务A' });
    const taskB = await createTask({ title: '任务B' });

    await request(app).post(`/api/tasks/${taskA.id}/focus/start`);
    currentNow = new Date(currentNow.getTime() + 30_000);
    await request(app).post(`/api/tasks/${taskA.id}/focus/leave`).send({ awaySeconds: 20 });

    // Start task B while task A is paused
    const startB = await request(app).post(`/api/tasks/${taskB.id}/focus/start`);
    expect(startB.status).toBe(200);

    // Resuming task A while task B is focusing -> 409
    const resumeA = await request(app).post(`/api/tasks/${taskA.id}/focus/resume`);
    expect(resumeA.status).toBe(409);

    // Resuming a non-paused task -> 409
    const resumeB = await request(app).post(`/api/tasks/${taskB.id}/focus/resume`);
    expect(resumeB.status).toBe(409);

    // 404 checks
    expect((await request(app).post('/api/tasks/missing-id/buffer')).status).toBe(404);
    expect((await request(app).post('/api/tasks/missing-id/focus/start')).status).toBe(404);
    expect(
      (await request(app).post('/api/tasks/missing-id/focus/leave').send({ awaySeconds: 5 }))
        .status,
    ).toBe(404);
    expect((await request(app).post('/api/tasks/missing-id/focus/resume')).status).toBe(404);
    expect((await request(app).get('/api/tasks/missing-id/focus/status')).status).toBe(404);
  });
});
