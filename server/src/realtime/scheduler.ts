import type Database from 'better-sqlite3';
import type { LiveStatusDTO, RealtimeEvent } from '@doudou/shared';
import type { FocusService } from '../focus/focusService';
import { getShanghaiDateStr, type TaskRow } from '../tasks/scheduleRules';
import { mapTaskRow, type TaskService } from '../tasks/taskService';
import { runMidnightRollover } from './rollover';
import type { WebPushService } from './webPush';

const PREWARN_WINDOW_MS = 10 * 60 * 1000;
const DEFAULT_INTERVAL_MS = 15_000;

export interface SchedulerDeps {
  db: Database.Database;
  taskService: TaskService;
  focusService: FocusService;
  webPush: WebPushService;
  now?: () => Date;
  onEvent?: (event: RealtimeEvent) => void;
  getLiveStatus?: (currentNow: Date) => LiveStatusDTO;
  intervalMs?: number;
}

export interface SchedulerTickResult {
  date: string;
  rolloverRan: boolean;
  prewarningsSent: number;
  overduesSent: number;
  bufferExpiredSent: number;
  offscreenDoneSent: number;
}

export interface Scheduler {
  tick(currentNow?: Date): Promise<SchedulerTickResult>;
  start(): void;
  stop(): void;
}

export function createScheduler(deps: SchedulerDeps): Scheduler {
  const now = deps.now ?? (() => new Date());
  const emit = (event: RealtimeEvent) => {
    deps.onEvent?.(event);
  };
  const intervalMs = deps.intervalMs ?? DEFAULT_INTERVAL_MS;

  let lastRolloverDate: string | null = null;
  let timer: NodeJS.Timeout | null = null;
  let inFlight = false;

  const selectPrewarnCandidatesStmt = deps.db.prepare(`
    SELECT * FROM task_instances
    WHERE scheduled_date = ?
      AND status = 'pending'
      AND prewarn_sent_at IS NULL
  `);
  const markPrewarnSentStmt = deps.db.prepare(`
    UPDATE task_instances
    SET prewarn_sent_at = ?, updated_at = ?
    WHERE id = ? AND status = 'pending' AND prewarn_sent_at IS NULL
  `);

  const selectOverdueCandidatesStmt = deps.db.prepare(`
    SELECT * FROM task_instances
    WHERE scheduled_date = ?
      AND status = 'pending'
      AND overdue_sent_at IS NULL
  `);
  const markOverdueSentStmt = deps.db.prepare(`
    UPDATE task_instances
    SET overdue_sent_at = ?, updated_at = ?
    WHERE id = ? AND status = 'pending' AND overdue_sent_at IS NULL
  `);

  const selectBufferExpiredCandidatesStmt = deps.db.prepare(`
    SELECT * FROM task_instances
    WHERE status = 'buffer_active'
      AND buffer_expired_sent_at IS NULL
      AND buffer_expires_at IS NOT NULL
  `);
  const markBufferExpiredSentStmt = deps.db.prepare(`
    UPDATE task_instances
    SET buffer_expired_sent_at = ?, updated_at = ?
    WHERE id = ? AND status = 'buffer_active' AND buffer_expired_sent_at IS NULL
  `);

  const selectOffscreenCandidatesStmt = deps.db.prepare(`
    SELECT * FROM task_instances
    WHERE status = 'focusing'
      AND focus_mode = 'offscreen_timer'
      AND offscreen_done_sent_at IS NULL
  `);
  const markOffscreenDoneSentStmt = deps.db.prepare(`
    UPDATE task_instances
    SET offscreen_done_sent_at = ?, updated_at = ?
    WHERE id = ? AND status = 'focusing' AND focus_mode = 'offscreen_timer' AND offscreen_done_sent_at IS NULL
  `);

  async function tick(currentNow: Date = now()): Promise<SchedulerTickResult> {
    const today = getShanghaiDateStr(currentNow);
    const nowMs = currentNow.getTime();
    const timestamp = currentNow.toISOString();

    let rolloverRan = false;
    if (lastRolloverDate !== today) {
      runMidnightRollover(deps.db, deps.taskService, currentNow);
      lastRolloverDate = today;
      rolloverRan = true;
      if (deps.getLiveStatus) {
        const snapshotEvent: RealtimeEvent<LiveStatusDTO> = {
          type: 'state_snapshot',
          timestamp,
          payload: deps.getLiveStatus(currentNow),
        };
        emit(snapshotEvent as unknown as RealtimeEvent);
      }
    }

    const pushPromises: Promise<unknown>[] = [];
    let prewarningsSent = 0;
    let overduesSent = 0;
    let bufferExpiredSent = 0;
    let offscreenDoneSent = 0;

    // 1. T - 10 min pre-warning
    const prewarnCandidates = selectPrewarnCandidatesStmt.all(today) as TaskRow[];
    for (const row of prewarnCandidates) {
      const plannedStartMs = Date.parse(row.planned_start_at);
      if (nowMs >= plannedStartMs - PREWARN_WINDOW_MS && nowMs < plannedStartMs) {
        const info = markPrewarnSentStmt.run(timestamp, timestamp, row.id);
        if (info.changes === 1) {
          prewarningsSent += 1;
          const message = `还有 10 分钟就要开始「${row.title}」啦，可以准备收尾咯`;
          emit({
            type: 'task_prewarning',
            timestamp,
            taskId: row.id,
            message,
            payload: { task: mapTaskRow(row) },
          });
          pushPromises.push(
            deps.webPush.sendToChild({
              title: '任务即将开始 ⏰',
              body: message,
              url: '/child',
              tag: `task_prewarning:${row.id}`,
            }),
          );
        }
      }
    }

    // 2. T + grace_minutes overdue
    const overdueCandidates = selectOverdueCandidatesStmt.all(today) as TaskRow[];
    for (const row of overdueCandidates) {
      const plannedStartMs = Date.parse(row.planned_start_at);
      const overdueAtMs = plannedStartMs + row.grace_minutes * 60 * 1000;
      if (nowMs >= overdueAtMs) {
        const info = markOverdueSentStmt.run(timestamp, timestamp, row.id);
        if (info.changes === 1) {
          overduesSent += 1;
          const message = `「${row.title}」已经超过计划开始时间啦，快去开启专注吧`;
          emit({
            type: 'task_overdue',
            timestamp,
            taskId: row.id,
            message,
            payload: { task: mapTaskRow(row) },
          });
          pushPromises.push(
            deps.webPush.sendToChild({
              title: '任务待开始提示',
              body: message,
              url: '/child',
              tag: `task_overdue:${row.id}`,
            }),
          );
        }
      }
    }

    // 3. 3-minute buffer expiry
    const bufferCandidates = selectBufferExpiredCandidatesStmt.all() as TaskRow[];
    for (const row of bufferCandidates) {
      const expiresAtMs = Date.parse(row.buffer_expires_at!);
      if (nowMs >= expiresAtMs) {
        const info = markBufferExpiredSentStmt.run(timestamp, timestamp, row.id);
        if (info.changes === 1) {
          bufferExpiredSent += 1;
          const message = `「${row.title}」的 3 分钟收尾缓冲已结束，现在就开始吧`;
          emit({
            type: 'task_buffer_expired',
            timestamp,
            taskId: row.id,
            message,
            payload: { task: mapTaskRow(row) },
          });
          pushPromises.push(
            deps.webPush.sendToChild({
              title: '收尾缓冲结束啦',
              body: message,
              url: '/child',
              tag: `task_buffer_expired:${row.id}`,
            }),
          );
        }
      }
    }

    // 4. Off-screen focus timer target reached
    const offscreenCandidates = selectOffscreenCandidatesStmt.all() as TaskRow[];
    for (const row of offscreenCandidates) {
      const elapsedSeconds = deps.focusService.getFocusElapsedSeconds(row.id, currentNow);
      if (elapsedSeconds >= row.estimated_minutes * 60) {
        const info = markOffscreenDoneSentStmt.run(timestamp, timestamp, row.id);
        if (info.changes === 1) {
          offscreenDoneSent += 1;
          const message = `太棒了！「${row.title}」专注时间到，快来打卡领取豆豆吧`;
          emit({
            type: 'focus_target_reached',
            timestamp,
            taskId: row.id,
            message,
            payload: { task: mapTaskRow(row), elapsedSeconds },
          });
          pushPromises.push(
            deps.webPush.sendToChild({
              title: '专注时间到 🎉',
              body: message,
              url: '/child',
              tag: `focus_target_reached:${row.id}`,
            }),
          );
        }
      }
    }

    if (pushPromises.length > 0) {
      await Promise.allSettled(pushPromises);
    }

    return {
      date: today,
      rolloverRan,
      prewarningsSent,
      overduesSent,
      bufferExpiredSent,
      offscreenDoneSent,
    };
  }

  function runSafeTick(): void {
    if (inFlight) {
      return;
    }
    inFlight = true;
    void tick()
      .catch((err) => {
        console.error('[scheduler] tick 失败:', err);
      })
      .finally(() => {
        inFlight = false;
      });
  }

  function start(): void {
    if (timer) {
      return;
    }
    runSafeTick();
    timer = setInterval(runSafeTick, intervalMs);
  }

  function stop(): void {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return {
    tick,
    start,
    stop,
  };
}
