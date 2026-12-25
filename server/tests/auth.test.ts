import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { createDb } from '../src/db/client';

const EXPECTED_TABLES = [
  'app_settings',
  'parent_sessions',
  'task_templates',
  'task_instances',
  'focus_sessions',
  'bead_ledger',
  'canvas_progress',
  'wishes',
  'push_subscriptions',
  'interaction_events',
];

describe('Single-family PIN auth & DB schema', () => {
  let db: Database.Database;
  let app: ReturnType<typeof createApp>;
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'doudou-auth-test-'));
    db = createDb(':memory:');
    app = createApp({ db, defaultPin: '2026' });
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates all 10 required tables and enables foreign keys and WAL mode on file DB', () => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((row) => (row as { name: string }).name);

    for (const table of EXPECTED_TABLES) {
      expect(tables).toContain(table);
    }

    const fk = db.pragma('foreign_keys', { simple: true });
    expect(fk).toBe(1);

    const fileDbPath = path.join(tmpDir, 'nested', 'test.db');
    const fileDb = createDb(fileDbPath);
    try {
      const mode = fileDb.pragma('journal_mode', { simple: true });
      expect(mode).toBe('wal');
      expect(fileDb.pragma('foreign_keys', { simple: true })).toBe(1);
    } finally {
      fileDb.close();
    }
  });

  it('stores PIN as a salted scrypt hash rather than plaintext', () => {
    const row = db
      .prepare("SELECT value FROM app_settings WHERE key = 'parent_pin_hash'")
      .get() as { value: string } | undefined;

    expect(row).toBeDefined();
    expect(row?.value).not.toContain('2026');
    expect(row?.value).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
  });

  it('allows child/health endpoints without login and rejects parent routes without valid token', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ ok: true });

    const meAnon = await request(app).get('/api/auth/me');
    expect(meAnon.status).toBe(200);
    expect(meAnon.body).toEqual({ authenticated: false });

    const unauth = await request(app).get('/api/auth/parent-check');
    expect(unauth.status).toBe(401);

    const badToken = await request(app)
      .get('/api/auth/parent-check')
      .set('Authorization', 'Bearer not-a-real-token');
    expect(badToken.status).toBe(401);
  });

  it('issues distinct session tokens for two parent devices with correct PIN and rejects wrong PIN', async () => {
    const missing = await request(app).post('/api/auth/parent-login').send({ deviceLabel: '妈妈小米' });
    expect(missing.status).toBe(401);

    const bad = await request(app)
      .post('/api/auth/parent-login')
      .send({ pin: '0000', deviceLabel: '妈妈小米' });
    expect(bad.status).toBe(401);

    const mom = await request(app)
      .post('/api/auth/parent-login')
      .send({ pin: '2026', deviceLabel: '妈妈小米' });
    const dad = await request(app)
      .post('/api/auth/parent-login')
      .send({ pin: '2026', deviceLabel: '爸爸手机' });

    expect(mom.status).toBe(200);
    expect(dad.status).toBe(200);
    expect(mom.body.token).toMatch(/^[0-9a-f]{64}$/);
    expect(dad.body.token).toMatch(/^[0-9a-f]{64}$/);
    expect(mom.body.token).not.toBe(dad.body.token);

    const momCheck = await request(app)
      .get('/api/auth/parent-check')
      .set('Authorization', `Bearer ${mom.body.token}`);
    expect(momCheck.status).toBe(200);
    expect(momCheck.body.ok).toBe(true);

    const dadMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${dad.body.token}`);
    expect(dadMe.status).toBe(200);
    expect(dadMe.body).toEqual({ authenticated: true, deviceLabel: '爸爸手机' });

    const sessionCount = db
      .prepare('SELECT COUNT(*) AS count FROM parent_sessions')
      .get() as { count: number };
    expect(sessionCount.count).toBe(2);
  });

  it('loads default config values and respects environment overrides', () => {
    const defaults = loadConfig({});
    expect(defaults.port).toBe(3000);
    expect(defaults.parentPin).toBe('2026');
    expect(defaults.dbPath).toBe(path.join(defaults.dataDir, 'doudou.db'));

    const custom = loadConfig({
      PORT: '8080',
      DATA_DIR: '/tmp/custom-doudou',
      PARENT_PIN: '8888',
      VAPID_PUBLIC_KEY: 'pub',
      VAPID_PRIVATE_KEY: 'priv',
      VAPID_SUBJECT: 'mailto:test@example.com',
    });
    expect(custom.port).toBe(8080);
    expect(custom.dataDir).toBe(path.resolve('/tmp/custom-doudou'));
    expect(custom.dbPath).toBe(path.join(path.resolve('/tmp/custom-doudou'), 'doudou.db'));
    expect(custom.parentPin).toBe('8888');
    expect(custom.vapidPublicKey).toBe('pub');
    expect(custom.vapidPrivateKey).toBe('priv');
    expect(custom.vapidSubject).toBe('mailto:test@example.com');
  });
});
