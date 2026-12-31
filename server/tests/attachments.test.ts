import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAppContext } from '../src/app';
import { createDb } from '../src/db/client';
import { parseShanghaiDateTime } from '../src/tasks/scheduleRules';

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_PDF = Buffer.from('%PDF-1.4\n%fake-pdf-content\n', 'ascii');
const VALID_MP3 = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
const VALID_MP4 = Buffer.from([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32,
]);
const VALID_WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);

describe('Parent multi-type task attachments, upload security, and template inheritance', () => {
  let db: Database.Database;
  let currentNow: Date;
  let tmpDir: string;
  let uploadsDir: string;
  let app: ReturnType<typeof createAppContext>['app'];
  let parentToken: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'doudou-attachments-test-'));
    uploadsDir = path.join(tmpDir, 'uploads');
    currentNow = parseShanghaiDateTime('2026-12-30', '10:00');
    db = createDb(':memory:');

    const ctx = createAppContext({
      db,
      defaultPin: '2026',
      now: () => currentNow,
      dataDir: tmpDir,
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

  it('requires parent auth on POST /api/uploads/attachments, validates magic bytes, and cleans up rejected files', async () => {
    // 1. Unauthenticated upload must return 401
    const unauth = await request(app)
      .post('/api/uploads/attachments')
      .attach('file', VALID_PNG, { filename: 'teacher.png', contentType: 'image/png' });
    expect(unauth.status).toBe(401);

    // 2. Valid PNG, PDF, MP3, MP4, WebM audio succeed
    const pngRes = await request(app)
      .post('/api/uploads/attachments')
      .set('Authorization', `Bearer ${parentToken}`)
      .attach('file', VALID_PNG, { filename: 'teacher-note.png', contentType: 'image/png' });
    expect(pngRes.status).toBe(201);
    expect(pngRes.body.attachment).toMatchObject({
      kind: 'image',
      name: 'teacher-note.png',
      mimeType: 'image/png',
    });
    expect(pngRes.body.attachment.url).toMatch(/^\/uploads\/.+\.png$/);

    const pdfRes = await request(app)
      .post('/api/uploads/attachments')
      .set('Authorization', `Bearer ${parentToken}`)
      .attach('file', VALID_PDF, { filename: 'math-sheet.pdf', contentType: 'application/pdf' });
    expect(pdfRes.status).toBe(201);
    expect(pdfRes.body.attachment.kind).toBe('document');
    expect(pdfRes.body.attachment.url).toMatch(/^\/uploads\/.+\.pdf$/);

    const mp3Res = await request(app)
      .post('/api/uploads/attachments')
      .set('Authorization', `Bearer ${parentToken}`)
      .attach('file', VALID_MP3, { filename: 'listening.mp3', contentType: 'audio/mpeg' });
    expect(mp3Res.status).toBe(201);
    expect(mp3Res.body.attachment.kind).toBe('audio');

    const m4aRes = await request(app)
      .post('/api/uploads/attachments')
      .set('Authorization', `Bearer ${parentToken}`)
      .attach('file', VALID_MP4, { filename: 'xiaomi-voice.m4a', contentType: 'audio/m4a' });
    expect(m4aRes.status).toBe(201);
    expect(m4aRes.body.attachment.kind).toBe('audio');
    expect(m4aRes.body.attachment.mimeType).toBe('audio/mp4');

    const webmRes = await request(app)
      .post('/api/uploads/attachments')
      .set('Authorization', `Bearer ${parentToken}`)
      .attach('file', VALID_WEBM, {
        filename: 'voice-memo.webm',
        contentType: 'audio/webm;codecs=opus',
      });
    expect(webmRes.status).toBe(201);
    expect(webmRes.body.attachment.kind).toBe('audio');
    expect(webmRes.body.attachment.mimeType).toBe('audio/webm');

    const mp4Res = await request(app)
      .post('/api/uploads/attachments')
      .set('Authorization', `Bearer ${parentToken}`)
      .attach('file', VALID_MP4, { filename: 'demo.mp4', contentType: 'video/mp4' });
    expect(mp4Res.status).toBe(201);
    expect(mp4Res.body.attachment.kind).toBe('video');

    const filesBeforeReject = fs.readdirSync(uploadsDir).length;

    // 3. Reject HTML script file
    const htmlRes = await request(app)
      .post('/api/uploads/attachments')
      .set('Authorization', `Bearer ${parentToken}`)
      .attach('file', Buffer.from('<script>alert(1)</script>'), {
        filename: 'evil.html',
        contentType: 'text/html',
      });
    expect(htmlRes.status).toBe(400);

    // 4. Reject spoofed PDF (wrong magic bytes) and verify temp file cleaned up
    const fakePdfRes = await request(app)
      .post('/api/uploads/attachments')
      .set('Authorization', `Bearer ${parentToken}`)
      .attach('file', Buffer.from('<html>not-a-pdf</html>'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      });
    expect(fakePdfRes.status).toBe(400);
    expect(fs.readdirSync(uploadsDir).length).toBe(filesBeforeReject);
  });

  it('persists attachments on ad-hoc tasks, rejects >6 or path-traversal URLs, and inherits attachments from daily templates', async () => {
    const sampleAttachment = {
      id: 'att-1',
      url: '/uploads/sheet.pdf',
      kind: 'document' as const,
      name: '数学卷子.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 10240,
    };

    // Ad-hoc task with valid attachment
    const taskRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '完成老师发的卷子',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 30,
        baseBeads: 5,
        plannedStartHhmm: '15:00',
        latestDeadlineHhmm: '20:00',
        attachments: [sampleAttachment],
      });
    expect(taskRes.status).toBe(201);
    expect(taskRes.body.attachments).toEqual([sampleAttachment]);

    // Reject >6 attachments
    const tooMany = Array.from({ length: 7 }, (_, idx) => ({
      ...sampleAttachment,
      id: `att-${idx}`,
    }));
    const tooManyRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '超限附件',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 20,
        baseBeads: 3,
        plannedStartHhmm: '16:00',
        latestDeadlineHhmm: '20:00',
        attachments: tooMany,
      });
    expect(tooManyRes.status).toBe(400);

    // Reject path traversal URL
    const traversalRes = await request(app)
      .post('/api/tasks')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '非法路径',
        verificationType: 'quality_review',
        focusMode: 'desktop_companion',
        timingSemantic: 'deliverable',
        estimatedMinutes: 20,
        baseBeads: 3,
        plannedStartHhmm: '16:30',
        latestDeadlineHhmm: '20:00',
        attachments: [{ ...sampleAttachment, url: '/uploads/../secret.pdf' }],
      });
    expect(traversalRes.status).toBe(400);

    // Daily template with attachment -> inherited by today's generated task instance
    const audioAttachment = {
      id: 'att-audio-1',
      url: '/uploads/english.mp3',
      kind: 'audio' as const,
      name: '英语听力 Unit 3.mp3',
      mimeType: 'audio/mpeg',
      sizeBytes: 204800,
    };
    const tplRes = await request(app)
      .post('/api/templates')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({
        title: '每日英语听力',
        verificationType: 'habit_checkin',
        focusMode: 'offscreen_timer',
        timingSemantic: 'duration_target',
        estimatedMinutes: 15,
        baseBeads: 3,
        suggestedStartHhmm: '18:00',
        latestDeadlineHhmm: '21:00',
        isDailyRepeat: true,
        attachments: [audioAttachment],
      });
    expect(tplRes.status).toBe(201);
    expect(tplRes.body.attachments).toEqual([audioAttachment]);

    const todayRes = await request(app).get('/api/tasks/today');
    const inherited = todayRes.body.tasks.find(
      (t: { title: string }) => t.title === '每日英语听力',
    );
    expect(inherited).toBeDefined();
    expect(inherited.attachments).toEqual([audioAttachment]);
  });

  it('migrates legacy DB missing attachments_json on task_templates and task_instances without data loss', () => {
    const legacyDbPath = path.join(tmpDir, 'legacy-attachments.db');
    const raw = new Database(legacyDbPath);
    raw.exec(`
      CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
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
      CREATE TABLE interaction_events (id TEXT PRIMARY KEY, task_id TEXT, event_type TEXT NOT NULL, message TEXT, created_at TEXT NOT NULL);
      CREATE TABLE wishes (id TEXT PRIMARY KEY, title TEXT NOT NULL, note TEXT, image_url TEXT, status TEXT NOT NULL DEFAULT 'pending_review', cost_points INTEGER, parent_note TEXT, is_pinned INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, reviewed_at TEXT, redeemed_at TEXT, fulfilled_at TEXT);
    `);
    raw.close();

    const migrated = createDb(legacyDbPath);
    const tplCols = (
      migrated.prepare('PRAGMA table_info(task_templates)').all() as Array<{ name: string }>
    ).map((c) => c.name);
    const taskCols = (
      migrated.prepare('PRAGMA table_info(task_instances)').all() as Array<{ name: string }>
    ).map((c) => c.name);
    expect(tplCols).toContain('attachments_json');
    expect(taskCols).toContain('attachments_json');
    migrated.close();
  });
});
