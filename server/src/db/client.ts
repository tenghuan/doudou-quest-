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
  const columns = db.prepare('PRAGMA table_info(task_instances)').all() as Array<{
    name: string;
  }>;
  const colNames = new Set(columns.map((c) => c.name));
  if (!colNames.has('submitted_image_urls_json')) {
    db.exec('ALTER TABLE task_instances ADD COLUMN submitted_image_urls_json TEXT');
  }
}
