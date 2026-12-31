import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import WebSocket from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type Database from 'better-sqlite3';
import type { LiveStatusDTO, RealtimeEvent } from '@doudou/shared';
import { createAppContext } from '../src/app';
import { createDb } from '../src/db/client';
import { parseShanghaiDateTime } from '../src/tasks/scheduleRules';
import { runMidnightRollover } from '../src/realtime/rollover';
import { createScheduler } from '../src/realtime/scheduler';
import { createWebPushService, type PushSendArgs } from '../src/realtime/webPush';

function waitForOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', (err) => reject(err));
  });
}

function waitForMessage(
  ws: WebSocket,
  predicate: (event: RealtimeEvent) => boolean,
  timeoutMs = 2000,
): Promise<RealtimeEvent> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMessage);
      reject(new Error(`Timed out waiting for WebSocket message after ${timeoutMs}ms`));
    }, timeoutMs);

    const onMessage = (raw: WebSocket.RawData) => {
      try {
        const parsed = JSON.parse(raw.toString()) as RealtimeEvent;
        if (predicate(parsed)) {
          clearTimeout(timer);
          ws.off('message', onMessage);
          resolve(parsed);
        }
      } catch (err) {
        clearTimeout(timer);
        ws.off('message', onMessage);
        reject(err);
      }
    };

    ws.on('message', onMessage);
  });
}

function closeSocket(ws: WebSocket): Promise<void> {
  return new Promise((resolve) => {
    if (ws.readyState === WebSocket.CLOSED) {
      resolve();
      return;
    }
    ws.once('close', () => resolve());
    ws.close();
  });
}

function expectUpgradeRejected(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('unexpected-response', (_req, res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    ws.once('open', () => {
      ws.close();
      reject(new Error(`Expected WebSocket upgrade to be rejected for ${url}`));
    });
    ws.once('error', () => {
      // unexpected-response may be followed by error in ws
    });
  });
}

describe('Wishlist lifecycle, WebSocket hub, Web Push, scheduler, and Asia/Shanghai midnight rollover', () => {
  let db: Database.Database;
  let currentNow: Date;
  let events: RealtimeEvent[];
  let pushCalls: PushSendArgs[];
  let pushFailuresByEndpoint: Map<string, { statusCode: number; message: string }>;
  let ctx: ReturnType<typeof createAppContext>;
  let parentToken: string;
  let server: http.Server | null;

  beforeEach(async () => {
    db = createDb(':memory:');
    currentNow = parseShanghaiDateTime('2026-12-25', '17:00');
    events = [];
    pushCalls = [];
    pushFailuresByEndpoint = new Map();
    server = null;

    ctx = createAppContext({
      db,
      defaultPin: '2026',
      now: () => currentNow,
      onEvent: (event) => events.push(event),
      pushSender: async (subscription, payload) => {
        const failure = pushFailuresByEndpoint.get(subscription.endpoint);
        if (failure) {
          const err = new Error(failure.message) as Error & { statusCode: number };
          err.statusCode = failure.statusCode;
          throw err;
        }
        pushCalls.push({ subscription, payload });
      },
    });

    const loginRes = await request(ctx.app)
      .post('/api/auth/parent-login')
      .send({ pin: '2026', deviceLabel: '妈妈手机' });
    expect(loginRes.status).toBe(200);
    parentToken = loginRes.body.token;
  });

  afterEach(async () => {
    ctx.scheduler.stop();
    await ctx.wsHub.close();
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
    db.close();
  });

  async function startHttpServer(): Promise<number> {
    server = http.createServer(ctx.app);
    ctx.wsHub.attach(server);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    return (server.address() as AddressInfo).port;
  }

  async function createTask(overrides: Record<string, unknown> = {}) {
    const res = await request(ctx.app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '数学作业',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 20,
        baseBeads: 10,
        graceMinutes: 10,
        plannedStartAt: parseShanghaiDateTime('2026-12-25', '18:00').toISOString(),
        latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:00').toISOString(),
        allowConflict: true,
        ...overrides,
      });
    expect(res.status).toBe(201);
    return res.body;
  }

  it('completes full wishlist flow: child creates -> parent approves & prices -> child pins -> child redeems (deducts points) -> parent fulfills', async () => {
    // Seed 20 base beads + 2 rare beads => 24 wish points
    ctx.beadWallet.creditTaskReward('seed-task', 20, 2, 'task_reward');

    // Child creates two wishes (no login required)
    const create1 = await request(ctx.app).post('/api/wishes').send({
      title: '周末去天文馆',
      note: '想看星空电影',
    });
    expect(create1.status).toBe(201);
    expect(create1.body.status).toBe('pending_review');
    expect(create1.body.isPinned).toBe(false);
    expect(events.some((e) => e.type === 'wish_created' && e.wishId === create1.body.id)).toBe(true);

    const create2 = await request(ctx.app).post('/api/wishes').send({
      title: '买一套彩笔',
    });
    expect(create2.status).toBe(201);

    // Parent auth required for review & fulfill
    const unauthReview = await request(ctx.app)
      .post(`/api/wishes/${create1.body.id}/review`)
      .send({ action: 'approve', costPoints: 15 });
    expect(unauthReview.status).toBe(401);

    // Return requires non-empty parentNote
    const badReturn = await request(ctx.app)
      .post(`/api/wishes/${create1.body.id}/review`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ action: 'return', parentNote: '   ' });
    expect(badReturn.status).toBe(400);

    // Parent returns wish 1, then approves it after discussion
    const returnedRes = await request(ctx.app)
      .post(`/api/wishes/${create1.body.id}/review`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ action: 'return', parentNote: '可以换个近一点的时间哦' });
    expect(returnedRes.status).toBe(200);
    expect(returnedRes.body.status).toBe('returned');

    // Cannot pin unapproved wish
    const badPin = await request(ctx.app).post(`/api/wishes/${create1.body.id}/pin`);
    expect(badPin.status).toBe(409);

    // Approve requires positive integer costPoints
    const badApprove = await request(ctx.app)
      .post(`/api/wishes/${create1.body.id}/review`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ action: 'approve', costPoints: 0 });
    expect(badApprove.status).toBe(400);

    // Parent approves both wishes
    const approve1 = await request(ctx.app)
      .post(`/api/wishes/${create1.body.id}/review`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ action: 'approve', costPoints: 15, parentNote: '就定这周六' });
    expect(approve1.status).toBe(200);
    expect(approve1.body.status).toBe('approved');
    expect(approve1.body.costPoints).toBe(15);
    expect(approve1.body.reviewedAt).toBeTruthy();

    const approve2 = await request(ctx.app)
      .post(`/api/wishes/${create2.body.id}/review`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ action: 'approve', costPoints: 8 });
    expect(approve2.status).toBe(200);

    // Child pins wish 2, then pins wish 1 (atomically unpins wish 2)
    const pin2 = await request(ctx.app).post(`/api/wishes/${create2.body.id}/pin`);
    expect(pin2.status).toBe(200);
    expect(pin2.body.isPinned).toBe(true);

    const pin1 = await request(ctx.app).post(`/api/wishes/${create1.body.id}/pin`);
    expect(pin1.status).toBe(200);
    expect(pin1.body.isPinned).toBe(true);

    const listAfterPin = await request(ctx.app).get('/api/wishes');
    expect(listAfterPin.status).toBe(200);
    expect(listAfterPin.body.pinnedWish.id).toBe(create1.body.id);
    expect(listAfterPin.body.wishPoints).toBe(24);
    expect(
      listAfterPin.body.wishes.filter((w: { isPinned: boolean }) => w.isPinned),
    ).toHaveLength(1);

    // Child cannot fulfill or bypass redeem
    const earlyFulfill = await request(ctx.app)
      .post(`/api/wishes/${create1.body.id}/fulfill`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(earlyFulfill.status).toBe(409);

    // Child redeems wish 1 (deducts 15 points, unpins, sets redeem_requested)
    const redeemRes = await request(ctx.app).post(`/api/wishes/${create1.body.id}/redeem`);
    expect(redeemRes.status).toBe(200);
    expect(redeemRes.body.wish.status).toBe('redeem_requested');
    expect(redeemRes.body.wish.isPinned).toBe(false);
    expect(redeemRes.body.wish.redeemedAt).toBeTruthy();
    expect(redeemRes.body.wallet.wishPointsBalance).toBe(9);
    expect(
      events.some((e) => e.type === 'wish_redeem_requested' && e.wishId === create1.body.id),
    ).toBe(true);

    // Duplicate redeem blocked cleanly
    const dupRedeem = await request(ctx.app).post(`/api/wishes/${create1.body.id}/redeem`);
    expect(dupRedeem.status).toBe(409);
    expect(ctx.beadWallet.getWallet().wishPointsBalance).toBe(9);

    // Unauthenticated fulfill rejected
    const unauthFulfill = await request(ctx.app).post(`/api/wishes/${create1.body.id}/fulfill`);
    expect(unauthFulfill.status).toBe(401);

    // Parent fulfills wish 1
    const fulfillRes = await request(ctx.app)
      .post(`/api/wishes/${create1.body.id}/fulfill`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(fulfillRes.status).toBe(200);
    expect(fulfillRes.body.status).toBe('fulfilled');
    expect(fulfillRes.body.fulfilledAt).toBeTruthy();

    const finalList = await request(ctx.app).get('/api/wishes');
    expect(finalList.status).toBe(200);
    expect(finalList.body.pinnedWish).toBeNull();
    expect(finalList.body.wishPoints).toBe(9);
  });

  it('blocks redemption when wish points are insufficient', async () => {
    ctx.beadWallet.creditTaskReward('small-task', 5, 0, 'task_reward');

    const created = await request(ctx.app).post('/api/wishes').send({ title: '乐高积木' });
    expect(created.status).toBe(201);

    const approved = await request(ctx.app)
      .post(`/api/wishes/${created.body.id}/review`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ action: 'approve', costPoints: 20 });
    expect(approved.status).toBe(200);

    await request(ctx.app).post(`/api/wishes/${created.body.id}/pin`);

    const redeemRes = await request(ctx.app).post(`/api/wishes/${created.body.id}/redeem`);
    expect(redeemRes.status).toBe(400);

    const listRes = await request(ctx.app).get('/api/wishes');
    expect(listRes.body.wishPoints).toBe(5);
    const wish = listRes.body.wishes.find((w: { id: string }) => w.id === created.body.id);
    expect(wish.status).toBe('approved');
    expect(wish.isPinned).toBe(true);
    expect(events.some((e) => e.type === 'wish_redeem_requested')).toBe(false);
  });

  it('midnight rollover at 00:01 Asia/Shanghai archives unfinished regular tasks as missed, preserves rework_required tasks, and is idempotent on repeat run', async () => {
    // Active daily template created on 2026-12-25
    const tplRes = await request(ctx.app)
      .post('/api/templates')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '每日阅读',
        verificationType: 'habit_checkin',
        focusMode: 'offscreen_timer',
        timingSemantic: 'duration_target',
        estimatedMinutes: 30,
        baseBeads: 5,
        suggestedStartHhmm: '19:00',
        latestDeadlineHhmm: '21:00',
        isDailyRepeat: true,
        active: true,
      });
    expect(tplRes.status).toBe(201);

    // Create prior-day tasks covering every status
    const pendingTask = await createTask({ title: '待开始任务' });
    const bufferTask = await createTask({ title: '缓冲中任务' });
    const focusingTask = await createTask({ title: '专注中任务' });
    const pausedTask = await createTask({ title: '已暂停任务' });
    const reworkTask = await createTask({ title: '退回重做任务' });
    const submittedTask = await createTask({ title: '待验收任务' });
    const completedTask = await createTask({ title: '已完成任务' });

    ctx.focusService.activateBuffer(bufferTask.id, parseShanghaiDateTime('2026-12-25', '18:00'));
    ctx.focusService.startFocus(focusingTask.id, parseShanghaiDateTime('2026-12-25', '18:00'));

    // Start and pause pausedTask via leave > 15s
    db.prepare("UPDATE task_instances SET status = 'pending' WHERE id = ?").run(pausedTask.id);
    db.prepare("UPDATE task_instances SET status = 'completed' WHERE id = ?").run(completedTask.id);
    db.prepare("UPDATE task_instances SET status = 'submitted_precredited' WHERE id = ?").run(
      submittedTask.id,
    );
    db.prepare(
      "UPDATE task_instances SET status = 'rework_required', rework_reason = '字迹需要重写' WHERE id = ?",
    ).run(reworkTask.id);
    db.prepare("UPDATE task_instances SET status = 'focus_paused' WHERE id = ?").run(pausedTask.id);
    db.prepare(
      `INSERT INTO focus_sessions (id, task_id, started_at, ended_at, paused_at, accumulated_seconds, interrupted_count)
       VALUES (?, ?, ?, NULL, ?, 120, 1)`,
    ).run(
      'paused-session-1',
      pausedTask.id,
      parseShanghaiDateTime('2026-12-25', '18:00').toISOString(),
      parseShanghaiDateTime('2026-12-25', '18:02').toISOString(),
    );

    // 2026-12-25T16:01:00Z is 2026-12-26 00:01:00 Asia/Shanghai (still 2026-12-25 in UTC!)
    const shanghaiMidnightPlus1 = new Date('2026-12-25T16:01:00.000Z');
    currentNow = shanghaiMidnightPlus1;

    const firstRollover = runMidnightRollover(db, ctx.taskService, shanghaiMidnightPlus1);
    expect(firstRollover).toEqual({
      date: '2026-12-26',
      archivedMissedCount: 5, // today's daily reading + pending + buffer + focusing + paused
      createdCount: 1, // daily reading for 2026-12-26
    });

    const getStatus = (id: string) =>
      (db.prepare('SELECT status FROM task_instances WHERE id = ?').get(id) as { status: string })
        .status;
    expect(getStatus(pendingTask.id)).toBe('missed');
    expect(getStatus(bufferTask.id)).toBe('missed');
    expect(getStatus(focusingTask.id)).toBe('missed');
    expect(getStatus(pausedTask.id)).toBe('missed');
    expect(getStatus(reworkTask.id)).toBe('rework_required');
    expect(getStatus(submittedTask.id)).toBe('submitted_precredited');
    expect(getStatus(completedTask.id)).toBe('completed');

    // All open focus sessions for archived tasks must be closed
    const openSessions = db
      .prepare('SELECT COUNT(*) AS cnt FROM focus_sessions WHERE ended_at IS NULL')
      .get() as { cnt: number };
    expect(openSessions.cnt).toBe(0);

    // Prior-day rework task surfaces in today's carryover reworkTasks banner
    const todayRes = await request(ctx.app).get('/api/tasks/today');
    expect(todayRes.status).toBe(200);
    expect(todayRes.body.date).toBe('2026-12-26');
    expect(todayRes.body.tasks).toHaveLength(1);
    expect(todayRes.body.tasks[0].title).toBe('每日阅读');
    expect(todayRes.body.reworkTasks).toHaveLength(1);
    expect(todayRes.body.reworkTasks[0].id).toBe(reworkTask.id);

    // Repeat run 15 seconds later is strictly idempotent
    const secondRollover = runMidnightRollover(
      db,
      ctx.taskService,
      new Date('2026-12-25T16:01:15.000Z'),
    );
    expect(secondRollover).toEqual({
      date: '2026-12-26',
      archivedMissedCount: 0,
      createdCount: 0,
    });
    const newDayRows = db
      .prepare("SELECT COUNT(*) AS cnt FROM task_instances WHERE scheduled_date = '2026-12-26'")
      .get() as { cnt: number };
    expect(newDayRows.cnt).toBe(1);
  });

  it('scheduler fires T-10 prewarning, T+10 overdue, 3-min buffer expiry, and offscreen focus completion each exactly once and broadcasts live events', async () => {
    const port = await startHttpServer();
    const childWs = new WebSocket(`ws://127.0.0.1:${port}/ws?role=child`);
    const parentWs = new WebSocket(`ws://127.0.0.1:${port}/ws?role=parent&token=${parentToken}`);
    await Promise.all([waitForOpen(childWs), waitForOpen(parentWs)]);

    // Register active child push subscription + stale 410 subscription
    const subOk = await request(ctx.app).post('/api/push/subscribe').send({
      role: 'child',
      subscription: {
        endpoint: 'https://push.example.test/child-ok',
        keys: { p256dh: 'p256dh-ok', auth: 'auth-ok' },
      },
    });
    expect(subOk.status).toBe(200);

    const subGone = await request(ctx.app).post('/api/push/subscribe').send({
      role: 'child',
      subscription: {
        endpoint: 'https://push.example.test/child-gone',
        keys: { p256dh: 'p256dh-gone', auth: 'auth-gone' },
      },
    });
    expect(subGone.status).toBe(200);
    pushFailuresByEndpoint.set('https://push.example.test/child-gone', {
      statusCode: 410,
      message: 'Gone',
    });

    const regularTask = await createTask({
      title: '语文背诵',
      graceMinutes: 10,
      plannedStartAt: parseShanghaiDateTime('2026-12-25', '18:00').toISOString(),
      latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '20:00').toISOString(),
    });
    const bufferTask = await createTask({
      title: '英语听写',
      plannedStartAt: parseShanghaiDateTime('2026-12-25', '19:00').toISOString(),
      latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:00').toISOString(),
    });
    const offscreenTask = await createTask({
      title: '跳绳运动',
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 20,
      plannedStartAt: parseShanghaiDateTime('2026-12-25', '18:30').toISOString(),
      latestDeadlineAt: parseShanghaiDateTime('2026-12-25', '21:30').toISOString(),
    });

    const childReceived: RealtimeEvent[] = [];
    const parentReceived: RealtimeEvent[] = [];
    childWs.on('message', (raw) => childReceived.push(JSON.parse(raw.toString())));
    parentWs.on('message', (raw) => parentReceived.push(JSON.parse(raw.toString())));

    // 17:49:59 -> no prewarning yet
    currentNow = new Date('2026-12-25T17:49:59+08:00');
    await ctx.scheduler.tick(currentNow);
    expect(events.filter((e) => e.type === 'task_prewarning')).toHaveLength(0);

    // 17:50:00 -> T-10 prewarning fires once (and prunes 410 subscription)
    const prewarnPromise = waitForMessage(
      childWs,
      (e) => e.type === 'task_prewarning' && e.taskId === regularTask.id,
    );
    currentNow = new Date('2026-12-25T17:50:00+08:00');
    const prewarnTick = await ctx.scheduler.tick(currentNow);
    expect(prewarnTick.prewarningsSent).toBe(1);
    await prewarnPromise;
    expect(pushCalls).toHaveLength(1);
    const remainingSubs = db.prepare('SELECT endpoint FROM push_subscriptions').all() as Array<{
      endpoint: string;
    }>;
    expect(remainingSubs.map((s) => s.endpoint)).toEqual(['https://push.example.test/child-ok']);

    // Repeat tick at 17:50:15 AND on a brand-new Scheduler instance -> never double-fires
    currentNow = new Date('2026-12-25T17:50:15+08:00');
    await ctx.scheduler.tick(currentNow);
    const freshScheduler = createScheduler({
      db,
      taskService: ctx.taskService,
      focusService: ctx.focusService,
      webPush: ctx.webPush,
      now: () => currentNow,
      onEvent: (e) => events.push(e),
    });
    await freshScheduler.tick(currentNow);
    expect(events.filter((e) => e.type === 'task_prewarning')).toHaveLength(1);
    expect(pushCalls).toHaveLength(1);

    // 18:09:59 -> no overdue yet
    currentNow = new Date('2026-12-25T18:09:59+08:00');
    await ctx.scheduler.tick(currentNow);
    expect(events.filter((e) => e.type === 'task_overdue')).toHaveLength(0);

    // 18:10:00 -> T+10 overdue fires once for regularTask
    const parentOverduePromise = waitForMessage(
      parentWs,
      (e) => e.type === 'task_overdue' && e.taskId === regularTask.id,
    );
    currentNow = new Date('2026-12-25T18:10:00+08:00');
    await ctx.scheduler.tick(currentNow);
    await parentOverduePromise;
    await ctx.scheduler.tick(new Date('2026-12-25T18:10:15+08:00'));
    expect(events.filter((e) => e.type === 'task_overdue' && e.taskId === regularTask.id)).toHaveLength(1);

    // Activate 3-min buffer on bufferTask at 18:11:00 -> expires at 18:14:00
    currentNow = new Date('2026-12-25T18:11:00+08:00');
    ctx.focusService.activateBuffer(bufferTask.id, currentNow);
    await ctx.scheduler.tick(new Date('2026-12-25T18:13:59+08:00'));
    expect(events.filter((e) => e.type === 'task_buffer_expired')).toHaveLength(0);

    const bufferExpiredPromise = waitForMessage(
      childWs,
      (e) => e.type === 'task_buffer_expired' && e.taskId === bufferTask.id,
    );
    currentNow = new Date('2026-12-25T18:14:00+08:00');
    await ctx.scheduler.tick(currentNow);
    await bufferExpiredPromise;
    await ctx.scheduler.tick(new Date('2026-12-25T18:14:15+08:00'));
    expect(events.filter((e) => e.type === 'task_buffer_expired')).toHaveLength(1);

    // Start off-screen focus task (20 min) at 18:30:00 -> reaches target at 18:50:00
    currentNow = new Date('2026-12-25T18:30:00+08:00');
    ctx.focusService.startFocus(offscreenTask.id, currentNow);
    await ctx.scheduler.tick(new Date('2026-12-25T18:49:59+08:00'));
    expect(events.filter((e) => e.type === 'focus_target_reached')).toHaveLength(0);

    const offscreenDonePromise = waitForMessage(
      childWs,
      (e) => e.type === 'focus_target_reached' && e.taskId === offscreenTask.id,
    );
    currentNow = new Date('2026-12-25T18:50:00+08:00');
    await ctx.scheduler.tick(currentNow);
    await offscreenDonePromise;
    await ctx.scheduler.tick(new Date('2026-12-25T18:50:15+08:00'));
    expect(events.filter((e) => e.type === 'focus_target_reached')).toHaveLength(1);

    // Verify praise/nudge also trigger child Web Push
    const pushCountBefore = pushCalls.length;
    const nudgeRes = await request(ctx.app)
      .post(`/api/tasks/${regularTask.id}/nudge`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ message: '快开始背诵啦！' });
    expect(nudgeRes.status).toBe(200);
    const praiseRes = await request(ctx.app)
      .post(`/api/tasks/${regularTask.id}/praise`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ message: '加油宝贝！', praiseId: 'p1' });
    expect(praiseRes.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(pushCalls.length).toBe(pushCountBefore + 2);

    await Promise.all([closeSocket(childWs), closeSocket(parentWs)]);
    expect(childReceived.length).toBeGreaterThan(0);
    expect(parentReceived.length).toBeGreaterThan(0);
  });

  it('validates parent WebSocket auth, sends state_snapshot on connect, serves live status, and persists VAPID keys', async () => {
    const port = await startHttpServer();

    // Unauthorized parent WebSocket rejected with HTTP 401 before upgrade
    const rejectedStatus = await expectUpgradeRejected(
      `ws://127.0.0.1:${port}/ws?role=parent&token=invalid-token`,
    );
    expect(rejectedStatus).toBe(401);

    const missingTokenStatus = await expectUpgradeRejected(
      `ws://127.0.0.1:${port}/ws?role=parent`,
    );
    expect(missingTokenStatus).toBe(401);

    // Prepare active task + wish counts
    const task = await createTask({ title: '科学实验' });
    ctx.focusService.startFocus(task.id, new Date('2026-12-25T17:00:00+08:00'));
    await request(ctx.app).post('/api/wishes').send({ title: '望远镜' });

    currentNow = new Date('2026-12-25T17:02:30+08:00');
    const liveRes = await request(ctx.app).get('/api/status/live');
    expect(liveRes.status).toBe(200);
    const live = liveRes.body as LiveStatusDTO;
    expect(live.state).toBe('focusing');
    expect(live.activeTask?.id).toBe(task.id);
    expect(live.elapsedSeconds).toBe(150);
    expect(live.totalTodayCount).toBe(1);
    expect(live.completedTodayCount).toBe(0);
    expect(live.pendingWishCount).toBe(1);

    // Connect valid parent socket & receive immediate state_snapshot
    const parentWs = new WebSocket(`ws://127.0.0.1:${port}/ws?role=parent&token=${parentToken}`);
    const snapshotPromise = waitForMessage(parentWs, (e) => e.type === 'state_snapshot');
    await waitForOpen(parentWs);
    const snapshotEvent = await snapshotPromise;
    expect((snapshotEvent.payload as LiveStatusDTO).state).toBe('focusing');
    expect((snapshotEvent.payload as LiveStatusDTO).activeTask?.id).toBe(task.id);
    await closeSocket(parentWs);

    // VAPID public key auto-generated, persisted, and reused across restarts
    const vapidRes = await request(ctx.app).get('/api/push/vapid-public-key');
    expect(vapidRes.status).toBe(200);
    expect(typeof vapidRes.body.publicKey).toBe('string');
    expect(vapidRes.body.publicKey.length).toBeGreaterThan(20);

    const ctx2 = createAppContext({ db, now: () => currentNow });
    expect(ctx2.webPush.getPublicKey()).toBe(vapidRes.body.publicKey);

    // Safe no-op sendToChild when no subscriptions exist
    const sendResult = await ctx2.webPush.sendToChild({ title: '测试', body: '内容' });
    expect(sendResult).toEqual({ sent: 0, pruned: 0, failed: 0 });
  });

  it('fires active buffer and offscreen timers carried over from a prior scheduled_date', async () => {
    // Create prior-date (2026-12-25) active buffer task & offscreen focus task before midnight
    currentNow = new Date('2026-12-25T23:45:00+08:00');
    const priorBuffer = await createTask({
      title: '跨日缓冲任务',
      scheduledDate: '2026-12-25',
      plannedStartAt: '2026-12-25T23:55:00+08:00',
      latestDeadlineAt: '2026-12-26T01:00:00+08:00',
    });
    const priorOffscreen = await createTask({
      title: '跨日离屏任务',
      scheduledDate: '2026-12-25',
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 10,
      plannedStartAt: '2026-12-25T23:50:00+08:00',
      latestDeadlineAt: '2026-12-26T01:00:00+08:00',
    });

    // Prime scheduler rollover for 2026-12-26 first, then re-activate carried-over tasks (e.g. reworked prior-day items)
    const day2Now = new Date('2026-12-26T00:01:00+08:00');
    currentNow = day2Now;
    await ctx.scheduler.tick(day2Now);
    db.prepare("UPDATE task_instances SET status = 'pending' WHERE id IN (?, ?)").run(
      priorBuffer.id,
      priorOffscreen.id,
    );
    ctx.focusService.activateBuffer(priorBuffer.id, new Date('2026-12-25T23:59:00+08:00'));
    ctx.focusService.startFocus(priorOffscreen.id, new Date('2026-12-25T23:55:00+08:00'));

    // At 2026-12-26 00:02:00+08:00 buffer expired (00:02 >= 00:02), offscreen not done yet (7m < 10m)
    currentNow = new Date('2026-12-26T00:02:00+08:00');
    const tick1 = await ctx.scheduler.tick(currentNow);
    expect(tick1.bufferExpiredSent).toBe(1);
    expect(tick1.offscreenDoneSent).toBe(0);
    expect(
      events.some((e) => e.type === 'task_buffer_expired' && e.taskId === priorBuffer.id),
    ).toBe(true);

    // At 2026-12-26 00:05:00+08:00 offscreen timer reached target (10m >= 10m)
    currentNow = new Date('2026-12-26T00:05:00+08:00');
    const tick2 = await ctx.scheduler.tick(currentNow);
    expect(tick2.bufferExpiredSent).toBe(0);
    expect(tick2.offscreenDoneSent).toBe(1);
    expect(
      events.some((e) => e.type === 'focus_target_reached' && e.taskId === priorOffscreen.id),
    ).toBe(true);
  });

  it('broadcasts state_snapshot to connected sockets when scheduler triggers midnight rollover', async () => {
    const port = await startHttpServer();

    const tplRes = await request(ctx.app)
      .post('/api/templates')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '每日朗读',
        verificationType: 'habit_checkin',
        focusMode: 'offscreen_timer',
        timingSemantic: 'duration_target',
        estimatedMinutes: 15,
        baseBeads: 5,
        suggestedStartHhmm: '19:00',
        latestDeadlineHhmm: '21:00',
        isDailyRepeat: true,
        active: true,
      });
    expect(tplRes.status).toBe(201);

    const reworkTask = await createTask({ title: '需订正作业' });
    db.prepare(
      "UPDATE task_instances SET status = 'rework_required', rework_reason = '再检查一遍' WHERE id = ?",
    ).run(reworkTask.id);

    // Prime initial rollover on 2026-12-25 before crossing midnight
    currentNow = new Date('2026-12-25T23:59:00+08:00');
    await ctx.scheduler.tick(currentNow);

    const childWs = new WebSocket(`ws://127.0.0.1:${port}/ws?role=child`);
    const parentWs = new WebSocket(`ws://127.0.0.1:${port}/ws?role=parent&token=${parentToken}`);
    const childInitial = waitForMessage(childWs, (e) => e.type === 'state_snapshot');
    const parentInitial = waitForMessage(parentWs, (e) => e.type === 'state_snapshot');
    await Promise.all([waitForOpen(childWs), waitForOpen(parentWs)]);
    await Promise.all([childInitial, parentInitial]);

    // Rollover at 00:01 Asia/Shanghai must broadcast fresh state_snapshot to both clients
    const rolloverTime = new Date('2026-12-25T16:01:00.000Z');
    const childRolloverSnap = waitForMessage(
      childWs,
      (e) => e.type === 'state_snapshot' && e.timestamp === rolloverTime.toISOString(),
    );
    const parentRolloverSnap = waitForMessage(
      parentWs,
      (e) => e.type === 'state_snapshot' && e.timestamp === rolloverTime.toISOString(),
    );
    currentNow = rolloverTime;
    const tickRes = await ctx.scheduler.tick(rolloverTime);
    expect(tickRes.rolloverRan).toBe(true);

    const [childSnap, parentSnap] = await Promise.all([childRolloverSnap, parentRolloverSnap]);
    for (const snap of [childSnap, parentSnap]) {
      const status = snap.payload as LiveStatusDTO;
      expect(status.updatedAt).toBe(rolloverTime.toISOString());
      expect(status.totalTodayCount).toBe(1);
      expect(status.completedTodayCount).toBe(0);
      expect(status.reworkCount).toBe(1);
    }

    await Promise.all([closeSocket(childWs), closeSocket(parentWs)]);
  });

  it('requires parent auth for role=parent push subscriptions while keeping role=child unauthenticated', async () => {
    const parentSubPayload = {
      role: 'parent',
      subscription: {
        endpoint: 'https://push.example.test/parent-1',
        keys: { p256dh: 'parent-p256dh', auth: 'parent-auth' },
      },
    };

    const unauthParent = await request(ctx.app)
      .post('/api/push/subscribe')
      .send(parentSubPayload);
    expect(unauthParent.status).toBe(401);

    const badTokenParent = await request(ctx.app)
      .post('/api/push/subscribe')
      .set('Authorization', 'Bearer invalid-token')
      .send(parentSubPayload);
    expect(badTokenParent.status).toBe(401);

    const authedParent = await request(ctx.app)
      .post('/api/push/subscribe')
      .set('Authorization', `Bearer ${parentToken}`)
      .send(parentSubPayload);
    expect(authedParent.status).toBe(200);
    expect(authedParent.body.role).toBe('parent');

    const childSub = await request(ctx.app).post('/api/push/subscribe').send({
      role: 'child',
      subscription: {
        endpoint: 'https://push.example.test/child-1',
        keys: { p256dh: 'child-p256dh', auth: 'child-auth' },
      },
    });
    expect(childSub.status).toBe(200);
    expect(childSub.body.role).toBe('child');
  });

  it('times out a hung Web Push sender quickly so sendToChild never stalls the scheduler loop', async () => {
    const hangingPush = createWebPushService(db, {
      now: () => currentNow,
      sendTimeoutMs: 50,
      sender: () => new Promise(() => {}),
    });
    hangingPush.saveSubscription('child', {
      endpoint: 'https://push.example.test/hung-endpoint',
      keys: { p256dh: 'p256dh-hung', auth: 'auth-hung' },
    });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const startedAt = Date.now();
      const res = await hangingPush.sendToChild({ title: '超时测试', body: '不应该卡住' });
      const elapsedMs = Date.now() - startedAt;

      expect(res).toEqual({ sent: 0, pruned: 0, failed: 1 });
      expect(elapsedMs).toBeLessThan(1000);
      expect(errorSpy).toHaveBeenCalledTimes(1);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
