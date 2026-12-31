import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { SCHEMA_DDL } from './schema';

export function createDb(dbPath: string): Database.Database {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec(SCHEMA_DDL);
  runIncrementalMigrations(db);

  return db;
}

function runIncrementalMigrations(db: Database.Database): void {
  const taskCols = new Set(
    (db.prepare('PRAGMA table_info(task_instances)').all() as Array<{ name: string }>).map(
      (c) => c.name,
    ),
  );
  if (!taskCols.has('submitted_image_urls_json')) {
    db.exec('ALTER TABLE task_instances ADD COLUMN submitted_image_urls_json TEXT');
  }
  if (!taskCols.has('attachments_json')) {
    db.exec('ALTER TABLE task_instances ADD COLUMN attachments_json TEXT');
  }

  const tplCols = new Set(
    (db.prepare('PRAGMA table_info(task_templates)').all() as Array<{ name: string }>).map(
      (c) => c.name,
    ),
  );
  if (!tplCols.has('attachments_json')) {
    db.exec('ALTER TABLE task_templates ADD COLUMN attachments_json TEXT');
  }

  const backfilled = db
    .prepare("SELECT value FROM app_settings WHERE key = 'migration_comments_backfill_v1'")
    .get() as { value: string } | undefined;

  if (backfilled?.value !== '1') {
    const runBackfillTx = db.transaction(() => {
      db.exec(`
        INSERT OR IGNORE INTO comments (id, target_type, target_id, author_role, kind, content, created_at)
        SELECT
          'legacy-ie-' || ie.id,
          'task',
          ie.task_id,
          'parent',
          CASE ie.event_type
            WHEN 'parent_praise' THEN 'praise'
            WHEN 'parent_nudge' THEN 'nudge'
            WHEN 'task_rework_required' THEN 'rework'
          END,
          TRIM(ie.message),
          ie.created_at
        FROM interaction_events ie
        INNER JOIN task_instances ti ON ti.id = ie.task_id
        WHERE ie.event_type IN ('parent_praise', 'parent_nudge', 'task_rework_required')
          AND ie.task_id IS NOT NULL
          AND ie.message IS NOT NULL
          AND TRIM(ie.message) != '';

        INSERT OR IGNORE INTO comments (id, target_type, target_id, author_role, kind, content, created_at)
        SELECT
          'legacy-wish-note-' || w.id,
          'wish',
          w.id,
          'parent',
          'wish_review',
          TRIM(w.parent_note),
          COALESCE(w.reviewed_at, w.created_at)
        FROM wishes w
        WHERE w.parent_note IS NOT NULL
          AND TRIM(w.parent_note) != '';

        INSERT OR REPLACE INTO app_settings (key, value)
        VALUES ('migration_comments_backfill_v1', '1');
      `);
    });
    runBackfillTx();
  }
}
