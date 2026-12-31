import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { createApp } from '../src/app';
import { createDb } from '../src/db/client';
import { createBeadWallet } from '../src/beads/beadWallet';
import { CURATED_PATTERNS } from '../src/beads/patterns';
import { parseShanghaiDateTime } from '../src/tasks/scheduleRules';

describe('Bead tier unlocking, rework/wish semantics, immutable sparkle customColor, and compact payload', () => {
  let db: Database.Database;
  let dataDir: string;
  let currentNow: Date;
  let app: ReturnType<typeof createApp>;
  let parentToken: string;

  beforeEach(async () => {
    db = createDb(':memory:');
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'doudou-tiers-'));
    currentNow = parseShanghaiDateTime('2026-12-31', '18:00');
    app = createApp({
      db,
      defaultPin: '2026',
      now: () => currentNow,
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

  it('enforces 0/50/100/200 tier unlocks, keeps unlocked tiers after wish redeem, and deducts rework rollback points', async () => {
    const wallet = createBeadWallet(db, { now: () => currentNow });
    const lv1Pattern = CURATED_PATTERNS.find((p) => p.tier === 1 && p.id !== 'cat-paw')!;
    const lv2Pattern = CURATED_PATTERNS.find((p) => p.tier === 2)!;
    const lv3Pattern = CURATED_PATTERNS.find((p) => p.tier === 3)!;
    const lv4Pattern = CURATED_PATTERNS.find((p) => p.tier === 4)!;

    // 1. At 0 pts: GET /api/beads and GET /api/beads/patterns omit cells[] on all 70 patterns and report accurate tiers
    const state0 = await request(app).get('/api/beads');
    expect(state0.status).toBe(200);
    expect(state0.body.patterns).toHaveLength(70);
    expect(state0.body.patterns.every((p: Record<string, unknown>) => !('cells' in p))).toBe(true);
    const patternsEndpoint = await request(app).get('/api/beads/patterns');
    expect(patternsEndpoint.status).toBe(200);
    expect(patternsEndpoint.body.patterns).toHaveLength(70);
    expect(patternsEndpoint.body.patterns.every((p: Record<string, unknown>) => !('cells' in p))).toBe(true);
    expect(patternsEndpoint.body.tiers).toHaveLength(4);
    expect(state0.body.tiers).toEqual([
      expect.objectContaining({ tier: 1, unlockPoints: 0, unlocked: true, totalCount: 20, remainingPoints: 0 }),
      expect.objectContaining({ tier: 2, unlockPoints: 50, unlocked: false, totalCount: 20, remainingPoints: 50 }),
      expect.objectContaining({ tier: 3, unlockPoints: 100, unlocked: false, totalCount: 20, remainingPoints: 100 }),
      expect.objectContaining({ tier: 4, unlockPoints: 200, unlocked: false, totalCount: 10, remainingPoints: 200 }),
    ]);

    // Lv.1 selectable; Lv.2/3/4 return 403 on select-pattern & place
    expect((await request(app).post('/api/beads/select-pattern').send({ patternId: lv1Pattern.id })).status).toBe(200);
    expect((await request(app).post('/api/beads/select-pattern').send({ patternId: lv2Pattern.id })).status).toBe(403);
    expect((await request(app).post('/api/beads/select-pattern').send({ patternId: lv3Pattern.id })).status).toBe(403);
    expect((await request(app).post('/api/beads/select-pattern').send({ patternId: lv4Pattern.id })).status).toBe(403);

    const placeLocked = await request(app)
      .post('/api/beads/place')
      .send({
        patternId: lv2Pattern.id,
        cells: [{ x: lv2Pattern.cells[0].x, y: lv2Pattern.cells[0].y, sparkle: false }],
      });
    expect(placeLocked.status).toBe(403);

    // 2. Earn 55 points -> Lv.2 unlocks; redeem 40-pt wish -> Lv.2 stays unlocked!
    wallet.creditTaskReward('task-a', 45, 5, 'task_precredit'); // 45*1 + 5*2 = 55 pts
    wallet.debitWishPoints('wish-1', 40);
    expect(wallet.getWallet().wishPointsBalance).toBe(15);

    const stateAfterRedeem = await request(app).get('/api/beads');
    expect(stateAfterRedeem.body.tiers.find((t: { tier: number }) => t.tier === 2).unlocked).toBe(true);
    expect((await request(app).post('/api/beads/select-pattern').send({ patternId: lv2Pattern.id })).status).toBe(200);

    // 3. Rework rollback reduces effectiveEarnedPoints below 50 -> untouched Lv.2 pattern is blocked again
    const taskRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '高分作业',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 20,
        baseBeads: 15,
        plannedStartAt: currentNow.toISOString(),
        latestDeadlineAt: parseShanghaiDateTime('2026-12-31', '22:00').toISOString(),
        allowConflict: true,
      });
    expect(taskRes.status).toBe(201);
    const taskId = taskRes.body.id as string;

    // Simulate precredited 15 pts then rolled back 15 pts (total=70, balance=30 -> rollback 15 -> effective=55; rollback another task to drop <50)
    db.prepare('UPDATE task_instances SET precredited_wish_points = 15 WHERE id = ?').run(taskId);
    wallet.creditTaskReward(taskId, 15, 0, 'task_precredit'); // total=70, balance=30
    // Verify we can unlock Lv.3 at 100 pts, then rollback drops below 100
    const task2Res = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '冲刺任务',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 20,
        baseBeads: 35,
        plannedStartAt: currentNow.toISOString(),
        latestDeadlineAt: parseShanghaiDateTime('2026-12-31', '22:00').toISOString(),
        allowConflict: true,
      });
    const task2Id = task2Res.body.id as string;
    db.prepare('UPDATE task_instances SET precredited_wish_points = 35 WHERE id = ?').run(task2Id);
    wallet.creditTaskReward(task2Id, 35, 0, 'task_precredit'); // total=105 -> Lv.3 unlocked

    const stateLv3 = await request(app).get('/api/beads');
    expect(stateLv3.body.tiers.find((t: { tier: number }) => t.tier === 3).unlocked).toBe(true);

    // Roll back task2 (35 pts) -> effectiveEarnedPoints = 105 - 35 = 70 < 100 -> Lv.3 locked!
    wallet.rollbackTaskWishPoints(task2Id);
    const stateRolledBack = await request(app).get('/api/beads');
    expect(stateRolledBack.body.tiers.find((t: { tier: number }) => t.tier === 3).unlocked).toBe(false);
    expect((await request(app).post('/api/beads/select-pattern').send({ patternId: lv3Pattern.id })).status).toBe(403);
  });

  it('keeps legacy canvas_progress rows unlocked even at 0 points', async () => {
    // Seed a legacy Lv.2 progress row ('shiba-inu') at 0 points
    db.prepare(
      `INSERT INTO canvas_progress (pattern_id, placed_cells_json, completed_at, is_active, updated_at)
       VALUES ('shiba-inu', '[]', NULL, 0, ?)`,
    ).run(currentNow.toISOString());

    const stateRes = await request(app).get('/api/beads');
    const shiba = stateRes.body.patterns.find((p: { id: string }) => p.id === 'shiba-inu');
    expect(shiba.unlocked).toBe(true);

    const selectRes = await request(app)
      .post('/api/beads/select-pattern')
      .send({ patternId: 'shiba-inu' });
    expect(selectRes.status).toBe(200);
    expect(selectRes.body.activePatternId).toBe('shiba-inu');
  });

  it('validates customColor on sparkle beads only, normalizes hex, persists it, and forbids recoloring once placed', async () => {
    const wallet = createBeadWallet(db, { now: () => currentNow });
    wallet.creditTaskReward('task-colors', 5, 3, 'task_precredit');

    const catPaw = CURATED_PATTERNS.find((p) => p.id === 'cat-paw')!;
    const c0 = catPaw.cells[0];
    const c1 = catPaw.cells[1];

    // 1. Reject customColor on non-sparkle (base) bead
    const baseColorRes = await request(app)
      .post('/api/beads/place')
      .send({
        patternId: 'cat-paw',
        cells: [{ x: c0.x, y: c0.y, sparkle: false, customColor: '#FF85B3' }],
      });
    expect(baseColorRes.status).toBe(400);

    // 2. Reject invalid hex on sparkle bead (non-hex string and 5-digit hex)
    const badHexRes = await request(app)
      .post('/api/beads/place')
      .send({
        patternId: 'cat-paw',
        cells: [{ x: c0.x, y: c0.y, sparkle: true, customColor: 'pink' }],
      });
    expect(badHexRes.status).toBe(400);

    const shortHexRes = await request(app)
      .post('/api/beads/place')
      .send({
        patternId: 'cat-paw',
        cells: [{ x: c0.x, y: c0.y, sparkle: true, customColor: '#12345' }],
      });
    expect(shortHexRes.status).toBe(400);

    // 3. Accept valid lowercase hex on sparkle bead and normalize to uppercase
    const okRes = await request(app)
      .post('/api/beads/place')
      .send({
        patternId: 'cat-paw',
        cells: [
          { x: c0.x, y: c0.y, sparkle: true, customColor: '#ff85b3' },
          { x: c1.x, y: c1.y, sparkle: false },
        ],
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.placedCells).toEqual([
      { x: c0.x, y: c0.y, sparkle: true, customColor: '#FF85B3' },
      { x: c1.x, y: c1.y, sparkle: false },
    ]);

    // 4. Attempting to re-place or recolor already-placed sparkle bead returns 409 and preserves original color
    const recolorRes = await request(app)
      .post('/api/beads/place')
      .send({
        patternId: 'cat-paw',
        cells: [{ x: c0.x, y: c0.y, sparkle: true, customColor: '#00FF00' }],
      });
    expect(recolorRes.status).toBe(409);

    const stateAfter = await request(app).get('/api/beads');
    const saved = stateAfter.body.activeProgress.placedCells.find(
      (c: { x: number; y: number }) => c.x === c0.x && c.y === c0.y,
    );
    expect(saved).toEqual({ x: c0.x, y: c0.y, sparkle: true, customColor: '#FF85B3' });
  });
});
