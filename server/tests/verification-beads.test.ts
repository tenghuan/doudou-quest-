import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import type { RealtimeEvent } from '@doudou/shared';
import { createApp } from '../src/app';
import { createDb } from '../src/db/client';
import { parseShanghaiDateTime } from '../src/tasks/scheduleRules';
import { CURATED_PATTERNS } from '../src/beads/patterns';
import { createBeadWallet, InsufficientPointsError } from '../src/beads/beadWallet';
import { createFocusService } from '../src/focus/focusService';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('Unified bead wallet, Perler canvas, and idempotent verification/rework', () => {
  let db: Database.Database;
  let dataDir: string;
  let currentNow: Date;
  let events: RealtimeEvent[];
  let app: ReturnType<typeof createApp>;
  let parentToken: string;

  async function createTask(overrides: Record<string, unknown> = {}) {
    const res = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '数学作业',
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
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'doudou-task4-'));
    currentNow = parseShanghaiDateTime('2026-12-25', '18:00');
    events = [];
    app = createApp({
      db,
      defaultPin: '2026',
      now: () => currentNow,
      onEvent: (event) => events.push(event),
      dataDir,
    });

    const loginRes = await request(app)
      .post('/api/auth/parent-login')
      .send({ pin: '2026', deviceLabel: '妈妈手机' });
    expect(loginRes.status).toBe(200);
    parentToken = loginRes.body.token;
  });

  afterEach(() => {
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('credits 1 base bead = 1 wish point and 1 rare bead = 2 wish points, and placing beads on canvas does not deduct wish points', async () => {
    const wallet = createBeadWallet(db, { now: () => currentNow });

    // Credit 4 base beads + 2 rare beads => 4*1 + 2*2 = 8 wish points
    const first = wallet.creditTaskReward('task-1', 4, 2, 'task_precredit');
    expect(first.applied).toBe(true);
    expect(first.wallet).toMatchObject({
      totalBaseBeadsEarned: 4,
      totalRareBeadsEarned: 2,
      placedBaseBeads: 0,
      placedRareBeads: 0,
      availableBaseBeads: 4,
      availableRareBeads: 2,
      totalWishPointsEarned: 8,
      spentWishPoints: 0,
      rolledBackWishPoints: 0,
      wishPointsBalance: 8,
    });

    // Idempotent duplicate credit for same taskId + reason
    const dup = wallet.creditTaskReward('task-1', 4, 2, 'task_precredit');
    expect(dup.applied).toBe(false);
    expect(dup.wallet.totalBaseBeadsEarned).toBe(4);
    expect(dup.wallet.wishPointsBalance).toBe(8);

    // Fetch canvas state (auto-activates first pattern 'cat-paw')
    const stateRes = await request(app).get('/api/beads');
    expect(stateRes.status).toBe(200);
    expect(stateRes.body.activePatternId).toBe('cat-paw');
    expect(stateRes.body.wallet.wishPointsBalance).toBe(8);

    const catPaw = CURATED_PATTERNS.find((p) => p.id === 'cat-paw')!;
    const placeRes = await request(app)
      .post('/api/beads/place')
      .send({
        cells: [
          { x: catPaw.cells[0].x, y: catPaw.cells[0].y, sparkle: false },
          { x: catPaw.cells[1].x, y: catPaw.cells[1].y, sparkle: false },
          { x: catPaw.cells[2].x, y: catPaw.cells[2].y, sparkle: true },
        ],
      });
    expect(placeRes.status).toBe(200);
    expect(placeRes.body.state.wallet).toMatchObject({
      totalBaseBeadsEarned: 4,
      totalRareBeadsEarned: 2,
      placedBaseBeads: 2,
      placedRareBeads: 1,
      availableBaseBeads: 2,
      availableRareBeads: 1,
      wishPointsBalance: 8, // placing beads NEVER deducts wish points
    });

    // debitWishPoints checks balance atomically and throws typed InsufficientPointsError
    expect(() => wallet.debitWishPoints('wish-too-big', 9)).toThrow(InsufficientPointsError);
    try {
      wallet.debitWishPoints('wish-too-big', 9);
    } catch (err) {
      expect(err).toBeInstanceOf(InsufficientPointsError);
      expect((err as InsufficientPointsError).status).toBe(400);
    }

    const debited = wallet.debitWishPoints('wish-1', 5);
    expect(debited.applied).toBe(true);
    expect(debited.wallet.spentWishPoints).toBe(5);
    expect(debited.wallet.wishPointsBalance).toBe(3);

    // Idempotent duplicate wish debit
    const debitedDup = wallet.debitWishPoints('wish-1', 5);
    expect(debitedDup.applied).toBe(false);
    expect(debitedDup.wallet.wishPointsBalance).toBe(3);
  });

  it('quality_review submit immediately pre-credits beads, closes open desktop_companion session, and double-submit is idempotent', async () => {
    const task = await createTask({ baseBeads: 10, focusMode: 'desktop_companion' });

    // Cannot submit before starting focus
    const beforeStart = await request(app)
      .post(`/api/tasks/${task.id}/submit`)
      .send({ imageUrl: '/uploads/hw1.jpg' });
    expect(beforeStart.status).toBe(409);

    await request(app).post(`/api/tasks/${task.id}/focus/start`);

    // Missing photo rejected
    const noPhoto = await request(app)
      .post(`/api/tasks/${task.id}/submit`)
      .send({ note: '做完啦' });
    expect(noPhoto.status).toBe(400);

    // Work 125s then submit
    currentNow = new Date(currentNow.getTime() + 125_000);
    events.length = 0;

    const submitRes = await request(app)
      .post(`/api/tasks/${task.id}/submit`)
      .send({ imageUrl: '/uploads/hw1.jpg', note: '口算两页都检查过啦' });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.idempotent).toBe(false);
    expect(submitRes.body.task.status).toBe('submitted_precredited');
    expect(submitRes.body.task.precreditedBaseBeads).toBe(10);
    expect(submitRes.body.task.precreditedRareBeads).toBe(3); // +2 on-time + 1 unbroken
    expect(submitRes.body.task.precreditedWishPoints).toBe(16);
    expect(submitRes.body.reward).toEqual({ baseBeads: 10, rareBeads: 3, wishPoints: 16 });
    expect(events.some((e) => e.type === 'task_submitted' && e.taskId === task.id)).toBe(true);
    expect(events.some((e) => e.type === 'child_status_changed' && e.taskId === task.id)).toBe(
      true,
    );

    // Verify open focus session was closed & flushed final 125s for desktop_companion
    const focusService = createFocusService(db, { now: () => currentNow });
    const sessionRow = db
      .prepare('SELECT * FROM focus_sessions WHERE task_id = ?')
      .get(task.id) as { ended_at: string | null; accumulated_seconds: number };
    expect(sessionRow.ended_at).toBe(currentNow.toISOString());
    expect(sessionRow.accumulated_seconds).toBe(125);
    currentNow = new Date(currentNow.getTime() + 60_000);
    expect(focusService.getFocusElapsedSeconds(task.id, currentNow)).toBe(125);

    // Double-submit is idempotent: HTTP 200, no duplicate credits, no duplicate events
    events.length = 0;
    const dupSubmitRes = await request(app)
      .post(`/api/tasks/${task.id}/submit`)
      .send({ imageUrl: '/uploads/hw1.jpg', note: '重复点击' });
    expect(dupSubmitRes.status).toBe(200);
    expect(dupSubmitRes.body.idempotent).toBe(true);
    expect(dupSubmitRes.body.reward).toEqual({ baseBeads: 10, rareBeads: 3, wishPoints: 16 });
    expect(events).toEqual([]);

    const walletRes = await request(app).get('/api/beads/wallet');
    expect(walletRes.status).toBe(200);
    expect(walletRes.body).toMatchObject({
      totalBaseBeadsEarned: 10,
      totalRareBeadsEarned: 3,
      wishPointsBalance: 16,
    });

    // Missed task cannot be submitted
    const missed = await createTask({ title: '已归档任务' });
    db.prepare("UPDATE task_instances SET status = 'missed' WHERE id = ?").run(missed.id);
    const missedSubmit = await request(app)
      .post(`/api/tasks/${missed.id}/submit`)
      .send({ imageUrl: '/uploads/missed.jpg' });
    expect(missedSubmit.status).toBe(409);
  });

  it('closes open offscreen_timer focus session without adding to accumulated_seconds', async () => {
    const task = await createTask({
      title: '跳绳 10 分钟',
      verificationType: 'habit_checkin',
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 10,
      baseBeads: 6,
    });

    await request(app).post(`/api/tasks/${task.id}/focus/start`);
    currentNow = new Date(currentNow.getTime() + 600_000);

    const submitRes = await request(app)
      .post(`/api/tasks/${task.id}/submit`)
      .send({ note: '跳绳 1200 个' });
    expect(submitRes.status).toBe(200);

    const sessionRow = db
      .prepare('SELECT * FROM focus_sessions WHERE task_id = ?')
      .get(task.id) as { ended_at: string | null; accumulated_seconds: number };
    expect(sessionRow.ended_at).toBe(currentNow.toISOString());
    expect(sessionRow.accumulated_seconds).toBe(0);

    const focusService = createFocusService(db, { now: () => currentNow });
    currentNow = new Date(currentNow.getTime() + 300_000);
    expect(focusService.getFocusElapsedSeconds(task.id, currentNow)).toBe(600);
  });

  it('parent rework rolls back wish points (never < 0), keeps canvas beads safe, and resubmission approval restores credit without granting duplicate beads', async () => {
    const task = await createTask({ baseBeads: 10 });
    await request(app).post(`/api/tasks/${task.id}/focus/start`);
    currentNow = new Date(currentNow.getTime() + 60_000);

    // Pre-credit: 10 base + 3 rare => 16 wish points
    const submitRes = await request(app)
      .post(`/api/tasks/${task.id}/submit`)
      .send({ imageUrl: '/uploads/hw-first.jpg' });
    expect(submitRes.status).toBe(200);

    // Child places some beads on canvas BEFORE rework
    const catPaw = CURATED_PATTERNS[0];
    const placeRes = await request(app)
      .post('/api/beads/place')
      .send({
        cells: [
          { x: catPaw.cells[0].x, y: catPaw.cells[0].y, sparkle: false },
          { x: catPaw.cells[1].x, y: catPaw.cells[1].y, sparkle: true },
        ],
      });
    expect(placeRes.status).toBe(200);

    // Child already spent 10 wish points on a wish, leaving balance = 6 (< precredited 16)
    const wallet = createBeadWallet(db, { now: () => currentNow });
    wallet.debitWishPoints('wish-spent', 10);
    expect(wallet.getWallet().wishPointsBalance).toBe(6);

    // Rework requires parent auth & non-empty reason
    const unauthRework = await request(app)
      .post(`/api/tasks/${task.id}/rework`)
      .send({ reason: '少了一页' });
    expect(unauthRework.status).toBe(401);

    const emptyReason = await request(app)
      .post(`/api/tasks/${task.id}/rework`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ reason: '   ' });
    expect(emptyReason.status).toBe(400);

    // Parent requests rework: rolls back only available 6 wish points (clamped >= 0)
    events.length = 0;
    const reworkRes = await request(app)
      .post(`/api/tasks/${task.id}/rework`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ reason: '第 3 题漏做了，补拍哦' });
    expect(reworkRes.status).toBe(200);
    expect(reworkRes.body.task.status).toBe('rework_required');
    expect(reworkRes.body.task.reworkReason).toBe('第 3 题漏做了，补拍哦');
    expect(reworkRes.body.task.rolledBackWishPoints).toBe(6);
    expect(reworkRes.body.wallet).toMatchObject({
      totalBaseBeadsEarned: 10,
      totalRareBeadsEarned: 3,
      placedBaseBeads: 1,
      placedRareBeads: 1,
      availableBaseBeads: 9,
      availableRareBeads: 2,
      spentWishPoints: 10,
      rolledBackWishPoints: 6,
      wishPointsBalance: 0, // clamped >= 0, never negative
    });
    expect(
      events.some((e) => e.type === 'task_rework_required' && e.taskId === task.id),
    ).toBe(true);

    // Resubmission works without starting focus again and grants ZERO new beads/points
    const resubmitRes = await request(app)
      .post(`/api/tasks/${task.id}/submit`)
      .send({ imageUrl: '/uploads/hw-fixed.jpg', note: '补好第 3 题啦' });
    expect(resubmitRes.status).toBe(200);
    expect(resubmitRes.body.task.status).toBe('submitted_precredited');
    expect(resubmitRes.body.task.submittedImageUrl).toBe('/uploads/hw-fixed.jpg');
    expect(resubmitRes.body.task.reworkReason).toBeNull();
    expect(resubmitRes.body.isResubmission).toBe(true);
    expect(resubmitRes.body.reward).toEqual({
      baseBeads: 0,
      rareBeads: 0,
      wishPoints: 0,
    });
    expect(wallet.getWallet()).toMatchObject({
      totalBaseBeadsEarned: 10,
      totalRareBeadsEarned: 3,
      wishPointsBalance: 0,
      rolledBackWishPoints: 6,
    });

    // Approval requires parent auth
    const unauthApprove = await request(app)
      .post(`/api/tasks/${task.id}/approve`)
      .send({ praise: true });
    expect(unauthApprove.status).toBe(401);

    // Parent approves WITH praise -> restores exact 6 rolled-back pts + 1 praise rare bead (+2 pts)
    // and does NOT duplicate the original 10 base + 3 rare beads or inflate totalWishPointsEarned
    events.length = 0;
    const approveRes = await request(app)
      .post(`/api/tasks/${task.id}/approve`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ praise: true, message: '订正得很认真！' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.task.status).toBe('completed');
    expect(approveRes.body.task.rolledBackWishPoints).toBe(0);
    expect(approveRes.body.restoredWishPoints).toBe(6);
    expect(approveRes.body.praiseGranted).toBe(true);
    expect(approveRes.body.wallet).toMatchObject({
      totalBaseBeadsEarned: 10,
      totalRareBeadsEarned: 4, // 3 original + 1 praise only
      totalWishPointsEarned: 18, // 16 original + 2 praise (NOT 16 + 6 + 2)
      spentWishPoints: 10,
      rolledBackWishPoints: 0,
      wishPointsBalance: 8, // 18 - 10 = 8
    });
    expect(events.some((e) => e.type === 'task_approved' && e.taskId === task.id)).toBe(true);
    expect(events.some((e) => e.type === 'parent_praise' && e.taskId === task.id)).toBe(true);

    // Second approve attempt rejected with 409
    const secondApprove = await request(app)
      .post(`/api/tasks/${task.id}/approve`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ praise: true });
    expect(secondApprove.status).toBe(409);
  });

  it('habit_checkin auto-completes immediately after target duration; screen_time_screenshot accepts evening screenshot', async () => {
    // 1. habit_checkin with duration_target 15 minutes
    const habit = await createTask({
      title: '课外阅读 15 分钟',
      verificationType: 'habit_checkin',
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 15,
      baseBeads: 5,
    });

    await request(app).post(`/api/tasks/${habit.id}/focus/start`);

    // Too early (10m < 14m threshold)
    currentNow = new Date(currentNow.getTime() + 10 * 60_000);
    const earlyHabit = await request(app)
      .post(`/api/tasks/${habit.id}/submit`)
      .send({ note: '看了两章' });
    expect(earlyHabit.status).toBe(409);

    // At 14m (within 60s tolerance) without note or photo -> 400
    currentNow = new Date(currentNow.getTime() + 4 * 60_000);
    const emptyHabit = await request(app).post(`/api/tasks/${habit.id}/submit`).send({ note: '  ' });
    expect(emptyHabit.status).toBe(400);

    // With note -> immediately completed + credited
    const doneHabit = await request(app)
      .post(`/api/tasks/${habit.id}/submit`)
      .send({ note: '读完了《夏洛的网》第 5 章' });
    expect(doneHabit.status).toBe(200);
    expect(doneHabit.body.task.status).toBe('completed');
    expect(doneHabit.body.task.approvedAt).toBe(currentNow.toISOString());
    expect(doneHabit.body.reward).toEqual({ baseBeads: 5, rareBeads: 3, wishPoints: 11 });

    // 2. screen_time_screenshot submitted without starting focus
    const screenTask = await createTask({
      title: '晚间屏幕使用时间截图',
      verificationType: 'screen_time_screenshot',
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 20,
      baseBeads: 4,
    });

    const missingShot = await request(app)
      .post(`/api/tasks/${screenTask.id}/submit`)
      .send({ note: '看了一会儿' });
    expect(missingShot.status).toBe(400);

    const shotRes = await request(app)
      .post(`/api/tasks/${screenTask.id}/submit`)
      .send({ imageUrl: '/uploads/screen-time.png', note: '今日视频 28 分钟' });
    expect(shotRes.status).toBe(200);
    expect(shotRes.body.task.status).toBe('submitted_precredited');
    expect(shotRes.body.task.precreditedBaseBeads).toBe(4);
    expect(shotRes.body.task.precreditedWishPoints).toBeGreaterThanOrEqual(4);
  });

  it('provides curated macaron patterns and moves completed artwork into gallery so next pattern can start', async () => {
    expect(CURATED_PATTERNS.map((p) => p.id)).toEqual(
      expect.arrayContaining([
        'cat-paw',
        'strawberry-cake',
        'shiba-inu',
        'rainbow-cloud',
        'bunny',
        'matcha-pudding',
        'sakura',
        'star-whale',
      ]),
    );
    for (const pattern of CURATED_PATTERNS) {
      expect(pattern.width).toBeGreaterThanOrEqual(10);
      expect(pattern.width).toBeLessThanOrEqual(50);
      expect(pattern.height).toBeGreaterThanOrEqual(10);
      expect(pattern.height).toBeLessThanOrEqual(50);
      expect(pattern.rows.length).toBe(pattern.height);
      expect(pattern.rows.every((row) => row.length === pattern.width)).toBe(true);
      expect(pattern.totalCells).toBe(pattern.cells.length);
      expect(pattern.totalCells).toBeGreaterThan(20);
      expect(pattern.title.length).toBeGreaterThan(0);
    }

    const catPaw = CURATED_PATTERNS[0];
    const wallet = createBeadWallet(db, { now: () => currentNow });
    wallet.creditTaskReward('seed-1', catPaw.totalCells + 10, 5, 'task_reward');

    // Out-of-bounds cell rejected
    const badCoord = await request(app)
      .post('/api/beads/place')
      .send({ cells: [{ x: 99, y: 99, sparkle: false }] });
    expect(badCoord.status).toBe(400);

    // Duplicate cell in same batch rejected
    const dupInBatch = await request(app)
      .post('/api/beads/place')
      .send({
        cells: [
          { x: catPaw.cells[0].x, y: catPaw.cells[0].y, sparkle: false },
          { x: catPaw.cells[0].x, y: catPaw.cells[0].y, sparkle: false },
        ],
      });
    expect(dupInBatch.status).toBe(400);

    // Insufficient rare beads rejected
    const tooManyRare = await request(app)
      .post('/api/beads/place')
      .send({
        cells: catPaw.cells.slice(0, 6).map((c) => ({ x: c.x, y: c.y, sparkle: true })),
      });
    expect(tooManyRare.status).toBe(400);

    // Place all cells of cat-paw to complete it
    const completeRes = await request(app)
      .post('/api/beads/place')
      .send({
        cells: catPaw.cells.map((c) => ({ x: c.x, y: c.y, sparkle: false })),
      });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.completedNow).toBe(true);
    expect(completeRes.body.completedAt).toBe(currentNow.toISOString());
    expect(completeRes.body.state.gallery).toHaveLength(1);
    expect(completeRes.body.state.gallery[0].patternId).toBe('cat-paw');

    // Already completed pattern cannot be modified again
    const reworkCanvas = await request(app)
      .post('/api/beads/place')
      .send({
        patternId: 'cat-paw',
        cells: [{ x: catPaw.cells[0].x, y: catPaw.cells[0].y, sparkle: false }],
      });
    expect(reworkCanvas.status).toBe(409);

    // Select next pattern 'strawberry-cake' and place one cell
    const selectRes = await request(app)
      .post('/api/beads/select-pattern')
      .send({ patternId: 'strawberry-cake' });
    expect(selectRes.status).toBe(200);
    expect(selectRes.body.activePatternId).toBe('strawberry-cake');
    expect(selectRes.body.gallery).toHaveLength(1);

    const cake = CURATED_PATTERNS.find((p) => p.id === 'strawberry-cake')!;
    const placeCake = await request(app)
      .post('/api/beads/place')
      .send({ cells: [{ x: cake.cells[0].x, y: cake.cells[0].y, sparkle: true }] });
    expect(placeCake.status).toBe(200);
    expect(placeCake.body.state.activeProgress.placedCells).toHaveLength(1);
  });

  it('supports parentPraise (+1 rare bead) and parentNudge with parent auth and interaction_events', async () => {
    const task = await createTask();

    expect((await request(app).post(`/api/tasks/${task.id}/praise`).send({})).status).toBe(401);
    expect((await request(app).post(`/api/tasks/${task.id}/nudge`).send({})).status).toBe(401);

    events.length = 0;
    const praiseRes = await request(app)
      .post(`/api/tasks/${task.id}/praise`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ message: '今天字写得真工整！' });
    expect(praiseRes.status).toBe(200);
    expect(praiseRes.body.wallet).toMatchObject({
      totalRareBeadsEarned: 1,
      availableRareBeads: 1,
      wishPointsBalance: 2,
    });
    expect(events.some((e) => e.type === 'parent_praise' && e.taskId === task.id)).toBe(true);

    events.length = 0;
    const nudgeRes = await request(app)
      .post(`/api/tasks/${task.id}/nudge`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ message: '收尾视频准备开始数学作业啦' });
    expect(nudgeRes.status).toBe(200);
    expect(events.some((e) => e.type === 'parent_nudge' && e.taskId === task.id)).toBe(true);

    const logRows = db
      .prepare('SELECT event_type, message FROM interaction_events WHERE task_id = ? ORDER BY rowid ASC')
      .all(task.id) as Array<{ event_type: string; message: string }>;
    expect(logRows).toEqual([
      { event_type: 'parent_praise', message: '今天字写得真工整！' },
      { event_type: 'parent_nudge', message: '收尾视频准备开始数学作业啦' },
    ]);
  });

  it('handles POST /api/uploads with UUID filenames, static /uploads serving, mime & size limits', async () => {
    const uploadRes = await request(app)
      .post('/api/uploads')
      .attach('file', TINY_PNG, { filename: '../../evil.png', contentType: 'image/png' });
    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.imageUrl).toMatch(/^\/uploads\/[0-9a-f-]{36}\.png$/);

    const fetched = await request(app).get(uploadRes.body.imageUrl);
    expect(fetched.status).toBe(200);
    expect(fetched.headers['content-type']).toMatch(/image\/png/);
    expect(fetched.headers['x-content-type-options']).toBe('nosniff');

    // Valid JPEG & WebP magic bytes pass
    const tinyJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    const jpegRes = await request(app)
      .post('/api/uploads')
      .attach('file', tinyJpeg, { filename: 'photo.jpg', contentType: 'image/jpeg' });
    expect(jpegRes.status).toBe(201);
    expect(jpegRes.body.imageUrl).toMatch(/^\/uploads\/[0-9a-f-]{36}\.jpg$/);

    const tinyWebp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
    const webpRes = await request(app)
      .post('/api/uploads')
      .attach('file', tinyWebp, { filename: 'photo.webp', contentType: 'image/webp' });
    expect(webpRes.status).toBe(201);
    expect(webpRes.body.imageUrl).toMatch(/^\/uploads\/[0-9a-f-]{36}\.webp$/);

    // Forged MIME type (plain text labeled image/png) rejected and deleted from disk
    const uploadsDir = path.join(dataDir, 'uploads');
    const filesBefore = fs.readdirSync(uploadsDir).sort();
    const forged = await request(app)
      .post('/api/uploads')
      .attach('file', Buffer.from('not really a png file'), {
        filename: 'fake.png',
        contentType: 'image/png',
      });
    expect(forged.status).toBe(400);
    expect(forged.body.error).toContain('JPEG/PNG/WebP');
    expect(fs.readdirSync(uploadsDir).sort()).toEqual(filesBefore);

    // Invalid mime rejected
    const badMime = await request(app)
      .post('/api/uploads')
      .attach('file', Buffer.from('<script>alert(1)</script>'), {
        filename: 'bad.svg',
        contentType: 'image/svg+xml',
      });
    expect(badMime.status).toBe(400);

    // Missing file rejected
    const missing = await request(app).post('/api/uploads');
    expect(missing.status).toBe(400);

    // Oversized file (> 5 MB) rejected
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 10, 0x01);
    const tooBig = await request(app)
      .post('/api/uploads')
      .attach('file', oversized, { filename: 'huge.jpg', contentType: 'image/jpeg' });
    expect(tooBig.status).toBe(413);
  });

  it('rejects traversal and unsafe imageUrl values on both task submit and wish creation', async () => {
    const task = await createTask();
    await request(app).post(`/api/tasks/${task.id}/focus/start`);

    const badUrls = [
      '/uploads/../etc/passwd',
      '/uploads/sub/file.png',
      '/uploads/a\\b.png',
      '/uploads/a b.png',
      '/uploads/bad\u0000.png',
      'javascript:alert(1)',
      'https://example.com/a..b.png',
    ];

    for (const badUrl of badUrls) {
      const submitRes = await request(app)
        .post(`/api/tasks/${task.id}/submit`)
        .send({ imageUrl: badUrl });
      expect(submitRes.status).toBe(400);

      const wishRes = await request(app)
        .post('/api/wishes')
        .send({ title: '测试心愿', imageUrl: badUrl });
      expect(wishRes.status).toBe(400);
    }

    const okWish = await request(app)
      .post('/api/wishes')
      .send({ title: '合法外链心愿', imageUrl: 'https://example.com/wish.png' });
    expect(okWish.status).toBe(201);
    expect(okWish.body.imageUrl).toBe('https://example.com/wish.png');
  });

  it('supports multi-photo/screenshot submission (up to 6 images), rejects >6 or unsafe URLs, and replaces images on rework resubmit', async () => {
    const task = await createTask();
    await request(app).post(`/api/tasks/${task.id}/focus/start`);

    // > 6 images rejected with 400
    const tooMany = await request(app)
      .post(`/api/tasks/${task.id}/submit`)
      .send({
        imageUrls: [
          '/uploads/1.jpg',
          '/uploads/2.jpg',
          '/uploads/3.jpg',
          '/uploads/4.jpg',
          '/uploads/5.jpg',
          '/uploads/6.jpg',
          '/uploads/7.jpg',
        ],
      });
    expect(tooMany.status).toBe(400);

    // Array containing traversal rejected with 400
    const badArr = await request(app)
      .post(`/api/tasks/${task.id}/submit`)
      .send({ imageUrls: ['/uploads/ok.jpg', '/uploads/../secret.jpg'] });
    expect(badArr.status).toBe(400);

    // 3 valid images succeed
    const submitRes = await request(app)
      .post(`/api/tasks/${task.id}/submit`)
      .send({
        imageUrls: ['/uploads/a.jpg', '/uploads/b.jpg', '/uploads/c.jpg'],
        note: '一共写了三页练习册',
      });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.task.submittedImageUrl).toBe('/uploads/a.jpg');
    expect(submitRes.body.task.submittedImageUrls).toEqual([
      '/uploads/a.jpg',
      '/uploads/b.jpg',
      '/uploads/c.jpg',
    ]);

    // Parent requests rework, child resubmits with 2 new images replacing old 3
    const reworkRes = await request(app)
      .post(`/api/tasks/${task.id}/rework`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ reason: '第二页补拍清楚一点' });
    expect(reworkRes.status).toBe(200);

    const resubmitRes = await request(app)
      .post(`/api/tasks/${task.id}/submit`)
      .send({ imageUrls: ['/uploads/new1.jpg', '/uploads/new2.jpg'] });
    expect(resubmitRes.status).toBe(200);
    expect(resubmitRes.body.isResubmission).toBe(true);
    expect(resubmitRes.body.reward).toEqual({ baseBeads: 0, rareBeads: 0, wishPoints: 0 });
    expect(resubmitRes.body.task.submittedImageUrl).toBe('/uploads/new1.jpg');
    expect(resubmitRes.body.task.submittedImageUrls).toEqual([
      '/uploads/new1.jpg',
      '/uploads/new2.jpg',
    ]);
  });

  it('migrates legacy SQLite DB without submitted_image_urls_json and exposes legacy submittedImageUrl inside submittedImageUrls', async () => {
    const legacyDbPath = path.join(dataDir, 'legacy.db');
    const rawDb = new Database(legacyDbPath);
    rawDb.exec(`
      CREATE TABLE task_instances (
        id TEXT PRIMARY KEY,
        template_id TEXT,
        scheduled_date TEXT NOT NULL,
        title TEXT NOT NULL,
        verification_type TEXT NOT NULL,
        focus_mode TEXT NOT NULL,
        timing_semantic TEXT NOT NULL,
        estimated_minutes INTEGER NOT NULL,
        base_beads INTEGER NOT NULL,
        grace_minutes INTEGER NOT NULL DEFAULT 10,
        planned_start_at TEXT NOT NULL,
        latest_deadline_at TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending',
        on_time_bonus_eligible INTEGER NOT NULL DEFAULT 1,
        on_time_rare_beads INTEGER NOT NULL DEFAULT 0,
        unbroken_focus INTEGER NOT NULL DEFAULT 1,
        buffer_used INTEGER NOT NULL DEFAULT 0,
        buffer_expires_at TEXT,
        submitted_image_url TEXT,
        submitted_note TEXT,
        submitted_at TEXT,
        approved_at TEXT,
        rework_reason TEXT,
        precredited_base_beads INTEGER NOT NULL DEFAULT 0,
        precredited_rare_beads INTEGER NOT NULL DEFAULT 0,
        precredited_wish_points INTEGER NOT NULL DEFAULT 0,
        rolled_back_wish_points INTEGER NOT NULL DEFAULT 0,
        prewarn_sent_at TEXT,
        overdue_sent_at TEXT,
        buffer_expired_sent_at TEXT,
        offscreen_done_sent_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    rawDb
      .prepare(
        `INSERT INTO task_instances (
          id, scheduled_date, title, verification_type, focus_mode, timing_semantic,
          estimated_minutes, base_beads, planned_start_at, latest_deadline_at,
          status, submitted_image_url, submitted_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'legacy-task-1',
        '2026-12-25',
        '旧版单图作业',
        'quality_review',
        'desktop_companion',
        'deliverable',
        20,
        5,
        '2026-12-25T10:00:00.000Z',
        '2026-12-25T13:00:00.000Z',
        'submitted_precredited',
        '/uploads/legacy.jpg',
        '2026-12-25T10:25:00.000Z',
        '2026-12-25T09:00:00.000Z',
        '2026-12-25T10:25:00.000Z',
      );
    rawDb.close();

    const migratedDb = createDb(legacyDbPath);
    try {
      const migratedApp = createApp({
        db: migratedDb,
        defaultPin: '2026',
        now: () => currentNow,
        dataDir,
      });
      const login = await request(migratedApp)
        .post('/api/auth/parent-login')
        .send({ pin: '2026', deviceLabel: '妈妈手机' });
      expect(login.status).toBe(200);

      const pendingRes = await request(migratedApp)
        .get('/api/tasks/pending-review')
        .set('Authorization', `Bearer ${login.body.token}`);
      expect(pendingRes.status).toBe(200);
      expect(pendingRes.body.tasks).toHaveLength(1);
      expect(pendingRes.body.tasks[0].submittedImageUrl).toBe('/uploads/legacy.jpg');
      expect(pendingRes.body.tasks[0].submittedImageUrls).toEqual(['/uploads/legacy.jpg']);
    } finally {
      migratedDb.close();
    }
  });
});
