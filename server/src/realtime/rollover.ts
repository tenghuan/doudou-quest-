import type Database from 'better-sqlite3';
import { getShanghaiDateStr } from '../tasks/scheduleRules';
import type { TaskService } from '../tasks/taskService';

export interface RolloverResult {
  date: string;
  archivedMissedCount: number;
  createdCount: number;
}

export function runMidnightRollover(
  db: Database.Database,
  taskService: TaskService,
  now: Date = new Date(),
): RolloverResult {
  const today = getShanghaiDateStr(now);
  const timestamp = now.toISOString();

  const closeOpenSessionsStmt = db.prepare(`
    UPDATE focus_sessions
    SET ended_at = ?
    WHERE ended_at IS NULL
      AND task_id IN (
        SELECT id FROM task_instances
        WHERE scheduled_date < ?
          AND status IN ('pending', 'buffer_active', 'focusing', 'focus_paused')
      )
  `);
  const archiveMissedStmt = db.prepare(`
    UPDATE task_instances
    SET status = 'missed', updated_at = ?
    WHERE scheduled_date < ?
      AND status IN ('pending', 'buffer_active', 'focusing', 'focus_paused')
  `);

  const archiveTx = db.transaction((): number => {
    closeOpenSessionsStmt.run(timestamp, today);
    const info = archiveMissedStmt.run(timestamp, today);
    return info.changes;
  });

  const archivedMissedCount = archiveTx();
  const created = taskService.ensureDailyInstances(today);

  return {
    date: today,
    archivedMissedCount,
    createdCount: created.length,
  };
}
