import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeEvent } from '@doudou/shared';
import { createAppContext } from '../src/app';
import { createDb } from '../src/db/client';
import { parseShanghaiDateTime } from '../src/tasks/scheduleRules';

describe('Unified task & wish comments, legacy backfill, auth separation, and realtime events', () => {
  let db: Database.Database;
  let currentNow: Date;
  let events: RealtimeEvent[];
  let pushCalls: Array<{ title: string; body: string }>;
  let app: ReturnType<typeof createAppContext>['app'];
  let parentToken: string;
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'doudou-comments-test-'));
    currentNow = parseShanghaiDateTime('2026-12-29', '15:00');
    events = [];
    pushCalls = [];
    db = createDb(':memory:');

    const ctx = createAppContext({
      db,
      defaultPin: '2026',
      now: () => currentNow,
      onEvent: (event) => events.push(event),
      pushSender: vi.fn(async (_sub, payload) => {
        const parsed = JSON.parse(payload) as { title: string; body: string };
        pushCalls.push(parsed);
      }),
    });
    app = ctx.app;

    const loginRes = await request(app)
      .post('/api/auth/parent-login')
      .send({ pin: '2026', deviceLabel: '测试小米手机' });
    parentToken = loginRes.body.token as string;
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('backfills legacy interaction_events and wishes.parent_note on first createDb() and stays duplicate-free on restart', () => {
    const legacyDbPath = path.join(tmpDir, 'legacy.db');
    const raw = new Database(legacyDbPath);
    raw.exec(`
      CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE parent_sessions (token TEXT PRIMARY KEY, device_label TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE task_templates (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, verification_type TEXT NOT NULL,
        focus_mode TEXT NOT NULL, timing_semantic TEXT NOT NULL, estimated_minutes INTEGER NOT NULL,
        base_beads INTEGER NOT NULL, grace_minutes INTEGER NOT NULL DEFAULT 10,
        suggested_start_hhmm TEXT, latest_deadline_hhmm TEXT NOT NULL,
        is_daily_repeat INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
      );
      CREATE TABLE task_instances (
        id TEXT PRIMARY KEY, template_id TEXT, scheduled_date TEXT NOT NULL, title TEXT NOT NULL,
        verification_type TEXT NOT NULL, focus_mode TEXT NOT NULL, timing_semantic TEXT NOT NULL,
        estimated_minutes INTEGER NOT NULL, base_beads INTEGER NOT NULL,
        grace_minutes INTEGER NOT NULL DEFAULT 10, planned_start_at TEXT NOT NULL,
        latest_deadline_at TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending', on_time_bonus_eligible INTEGER NOT NULL DEFAULT 1,
        on_time_rare_beads INTEGER NOT NULL DEFAULT 0, unbroken_focus INTEGER NOT NULL DEFAULT 1,
        buffer_used INTEGER NOT NULL DEFAULT 0, buffer_expires_at TEXT,
        submitted_image_url TEXT, submitted_image_urls_json TEXT, submitted_note TEXT,
        submitted_at TEXT, approved_at TEXT, rework_reason TEXT,
        precredited_base_beads INTEGER NOT NULL DEFAULT 0,
        precredited_rare_beads INTEGER NOT NULL DEFAULT 0,
        precredited_wish_points INTEGER NOT NULL DEFAULT 0,
        rolled_back_wish_points INTEGER NOT NULL DEFAULT 0,
        prewarn_sent_at TEXT, overdue_sent_at TEXT, buffer_expired_sent_at TEXT,
        offscreen_done_sent_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE interaction_events (
        id TEXT PRIMARY KEY, task_id TEXT, event_type TEXT NOT NULL,
        message TEXT, created_at TEXT NOT NULL
      );
      CREATE TABLE wishes (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, note TEXT, image_url TEXT,
        status TEXT NOT NULL DEFAULT 'pending_review', cost_points INTEGER,
        parent_note TEXT, is_pinned INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL, reviewed_at TEXT, redeemed_at TEXT, fulfilled_at TEXT
      );
    `);

    raw
      .prepare(
        `INSERT INTO task_instances (
          id, scheduled_date, title, verification_type, focus_mode, timing_semantic,
          estimated_minutes, base_beads, planned_start_at, latest_deadline_at, status, created_at, updated_at
        ) VALUES ('t-legacy', '2026-12-28', '历史作业', 'quality_review', 'desktop_companion', 'deliverable',
          20, 4, '2026-12-28T16:00:00+08:00', '2026-12-28T20:00:00+08:00', 'completed',
          '2026-12-28T10:00:00Z', '2026-12-28T10:00:00Z')`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO interaction_events (id, task_id, event_type, message, created_at) VALUES
          ('ie-1', 't-legacy', 'parent_nudge', '快开始吧', '2026-12-28T16:05:00Z'),
          ('ie-2', 't-legacy', 'task_rework_required', '第2题拍糊了', '2026-12-28T16:30:00Z'),
          ('ie-3', 't-legacy', 'parent_praise', '订正得很工整！', '2026-12-28T16:45:00Z'),
          ('ie-orphan', 't-deleted', 'parent_praise', '孤儿事件不应迁移', '2026-12-28T16:50:00Z')`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO wishes (id, title, status, cost_points, parent_note, created_at, reviewed_at)
         VALUES ('w-legacy', '拼豆补充包', 'approved', 30, '期末考完就买！', '2026-12-28T11:00:00Z', '2026-12-28T12:00:00Z')`,
      )
      .run();
    raw.close();

    // First upgrade open
    const migrated1 = createDb(legacyDbPath);
    const rows1 = migrated1
      .prepare('SELECT target_type, target_id, author_role, kind, content FROM comments ORDER BY created_at ASC')
      .all() as Array<{
      target_type: string;
      target_id: string;
      author_role: string;
      kind: string;
      content: string;
    }>;
    expect(rows1).toHaveLength(4);
    expect(rows1).toEqual([
      {
        target_type: 'wish',
        target_id: 'w-legacy',
        author_role: 'parent',
        kind: 'wish_review',
        content: '期末考完就买！',
      },
      {
        target_type: 'task',
        target_id: 't-legacy',
        author_role: 'parent',
        kind: 'nudge',
        content: '快开始吧',
      },
      {
        target_type: 'task',
        target_id: 't-legacy',
        author_role: 'parent',
        kind: 'rework',
        content: '第2题拍糊了',
      },
      {
        target_type: 'task',
        target_id: 't-legacy',
        author_role: 'parent',
        kind: 'praise',
        content: '订正得很工整！',
      },
    ]);
    migrated1.close();

    // Second open (restart) must stay duplicate-free
    const migrated2 = createDb(legacyDbPath);
    const count2 = (
      migrated2.prepare('SELECT COUNT(*) AS cnt FROM comments').get() as { cnt: number }
    ).cnt;
    expect(count2).toBe(4);
    migrated2.close();
  });

  it('auto-records parent praise/nudge/rework/wish-review comments and supports child & parent replies with auth separation', async () => {
    // Register child push subscription so we can verify parent reply triggers Web Push
    await request(app)
      .post('/api/push/subscribe')
      .send({
        role: 'child',
        subscription: {
          endpoint: 'https://push.example.test/child-sub',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        },
      });

    // 1. Create a task and add parent nudge + praise
    const taskRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '数学应用题',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 20,
        baseBeads: 4,
        plannedStartHhmm: '16:00',
        latestDeadlineHhmm: '19:00',
      });
    expect(taskRes.status).toBe(201);
    const taskId = taskRes.body.id as string;

    await request(app)
      .post(`/api/tasks/${taskId}/nudge`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ message: '准备开始写作业啦～' });
    await request(app)
      .post(`/api/tasks/${taskId}/praise`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ message: '坐姿很端正！', praiseId: 'praise-1' });

    // 2. Child replies to task (spoofed authorRole in body must be ignored)
    events.length = 0;
    const childReply = await request(app)
      .post(`/api/tasks/${taskId}/child-comments`)
      .send({ content: '  收到啦，谢谢爸爸妈妈！  ', authorRole: 'parent' });
    expect(childReply.status).toBe(201);
    expect(childReply.body.authorRole).toBe('child');
    expect(childReply.body.kind).toBe('reply');
    expect(childReply.body.content).toBe('收到啦，谢谢爸爸妈妈！');
    expect(
      events.some(
        (e) =>
          e.type === 'comment_added' &&
          e.taskId === taskId &&
          (e.payload?.comment as { authorRole?: string })?.authorRole === 'child',
      ),
    ).toBe(true);

    // 3. Parent reply requires auth
    const unauthParent = await request(app)
      .post(`/api/tasks/${taskId}/parent-comments`)
      .send({ content: '加油！' });
    expect(unauthParent.status).toBe(401);

    pushCalls.length = 0;
    const parentReply = await request(app)
      .post(`/api/tasks/${taskId}/parent-comments`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ content: '写完可以拼豆哦' });
    expect(parentReply.status).toBe(201);
    expect(parentReply.body.authorRole).toBe('parent');
    expect(pushCalls.some((p) => p.body.includes('写完可以拼豆哦'))).toBe(true);

    // Validation: empty, >200 chars, unknown task
    expect(
      (await request(app).post(`/api/tasks/${taskId}/child-comments`).send({ content: '   ' }))
        .status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post(`/api/tasks/${taskId}/child-comments`)
          .send({ content: 'a'.repeat(201) })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/tasks/non-existent/child-comments')
          .send({ content: '你好' })
      ).status,
    ).toBe(404);

    // GET /api/tasks/today attaches all 4 comments in chronological order
    const todayRes = await request(app).get('/api/tasks/today');
    const fetchedTask = todayRes.body.tasks.find((t: { id: string }) => t.id === taskId);
    expect(fetchedTask.comments).toHaveLength(4);
    expect(fetchedTask.comments.map((c: { content: string }) => c.content)).toEqual([
      '准备开始写作业啦～',
      '坐姿很端正！',
      '收到啦，谢谢爸爸妈妈！',
      '写完可以拼豆哦',
    ]);

    // 4. Wish review + child & parent wish replies
    const wishRes = await request(app)
      .post('/api/wishes')
      .send({ title: '奶油风贴纸套装', note: '想要紫色系' });
    expect(wishRes.status).toBe(201);
    const wishId = wishRes.body.id as string;

    await request(app)
      .post(`/api/wishes/${wishId}/review`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ action: 'approve', costPoints: 35, parentNote: '加油攒积分，达标就买！' });

    const childWishReply = await request(app)
      .post(`/api/wishes/${wishId}/child-comments`)
      .send({ content: '好耶，我会加油攒积分！' });
    expect(childWishReply.status).toBe(201);
    expect(childWishReply.body.authorRole).toBe('child');
    expect(childWishReply.body.targetType).toBe('wish');

    expect(
      (
        await request(app)
          .post(`/api/wishes/${wishId}/parent-comments`)
          .send({ content: '未授权' })
      ).status,
    ).toBe(401);

    const parentWishReply = await request(app)
      .post(`/api/wishes/${wishId}/parent-comments`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ content: '这周表现很棒！' });
    expect(parentWishReply.status).toBe(201);
    expect(parentWishReply.body.authorRole).toBe('parent');

    const wishesList = await request(app).get('/api/wishes');
    const fetchedWish = wishesList.body.wishes.find((w: { id: string }) => w.id === wishId);
    expect(fetchedWish.comments).toHaveLength(3);
    expect(fetchedWish.comments.map((c: { content: string }) => c.content)).toEqual([
      '加油攒积分，达标就买！',
      '好耶，我会加油攒积分！',
      '这周表现很棒！',
    ]);
  });

  it('deletes associated comments in the same transaction when withdrawing a pending task', async () => {
    const taskRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '临时待撤回任务',
        verificationType: 'habit_checkin',
        focusMode: 'offscreen_timer',
        timingSemantic: 'duration_target',
        estimatedMinutes: 15,
        baseBeads: 2,
        plannedStartHhmm: '17:00',
        latestDeadlineHhmm: '19:00',
      });
    const taskId = taskRes.body.id as string;

    await request(app)
      .post(`/api/tasks/${taskId}/child-comments`)
      .send({ content: '等会儿开始～' });

    const beforeCount = (
      db
        .prepare("SELECT COUNT(*) AS cnt FROM comments WHERE target_type = 'task' AND target_id = ?")
        .get(taskId) as { cnt: number }
    ).cnt;
    expect(beforeCount).toBe(1);

    const delRes = await request(app)
      .delete(`/api/tasks/${taskId}`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(delRes.status).toBe(200);

    const afterCount = (
      db
        .prepare("SELECT COUNT(*) AS cnt FROM comments WHERE target_type = 'task' AND target_id = ?")
        .get(taskId) as { cnt: number }
    ).cnt;
    expect(afterCount).toBe(0);
  });

  it('wraps parentReviewWish and parentNudge with comment insertion in atomic transactions', async () => {
    const wishRes = await request(app)
      .post('/api/wishes')
      .send({ title: '原子性测试心愿' });
    const wishId = wishRes.body.id as string;

    const taskRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '原子性测试任务',
        verificationType: 'habit_checkin',
        focusMode: 'offscreen_timer',
        timingSemantic: 'duration_target',
        estimatedMinutes: 15,
        baseBeads: 2,
        plannedStartHhmm: '17:00',
        latestDeadlineHhmm: '19:00',
      });
    const taskId = taskRes.body.id as string;

    // Force comments insert to fail so non-transactional writes would leave partial DB state
    db.exec(`
      CREATE TRIGGER fail_comments_insert
      BEFORE INSERT ON comments
      BEGIN
        SELECT RAISE(ABORT, 'simulated comment write failure');
      END;
    `);

    const reviewRes = await request(app)
      .post(`/api/wishes/${wishId}/review`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ action: 'approve', costPoints: 30, parentNote: '通过留言' });
    expect(reviewRes.status).toBe(500);

    const nudgeRes = await request(app)
      .post(`/api/tasks/${taskId}/nudge`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ message: '提醒一下' });
    expect(nudgeRes.status).toBe(500);

    db.exec('DROP TRIGGER fail_comments_insert');

    const wishRow = db
      .prepare('SELECT status, parent_note FROM wishes WHERE id = ?')
      .get(wishId) as { status: string; parent_note: string | null };
    expect(wishRow.status).toBe('pending_review');
    expect(wishRow.parent_note).toBeNull();

    const nudgeCount = (
      db
        .prepare("SELECT COUNT(*) AS cnt FROM interaction_events WHERE task_id = ? AND event_type = 'parent_nudge'")
        .get(taskId) as { cnt: number }
    ).cnt;
    expect(nudgeCount).toBe(0);
  });
});
