import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { FocusSessionDTO, RealtimeEvent, TaskInstanceDTO } from '@doudou/shared';
import { parseStrictIsoTimestamp, type TaskRow } from '../tasks/scheduleRules';
import { mapTaskRow } from '../tasks/taskService';
import { calculateOnTimeRareBeads, calculateTaskReward, type TaskReward } from './rewardCalc';

export const BUFFER_DURATION_MS = 3 * 60 * 1000;
export const LEAVE_GRACE_SECONDS = 15;
export const DURATION_SUBMIT_TOLERANCE_SECONDS = 60;

export class FocusError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'FocusError';
    this.status = status;
  }
}

interface FocusSessionRow {
  id: string;
  task_id: string;
  started_at: string;
  ended_at: string | null;
  paused_at: string | null;
  accumulated_seconds: number;
  interrupted_count: number;
}

export interface FocusStatusResult {
  task: TaskInstanceDTO;
  session: FocusSessionDTO | null;
  elapsedSeconds: number;
  canSubmit: boolean;
  previewReward: TaskReward;
}

export interface FocusServiceDeps {
  now?: () => Date;
  onEvent?: (event: RealtimeEvent) => void;
}

export interface FocusService {
  activateBuffer(taskId: string, currentNow?: Date): TaskInstanceDTO;
  startFocus(taskId: string, currentNow?: Date): FocusStatusResult;
  reportLeave(taskId: string, awaySeconds: number, currentNow?: Date): FocusStatusResult;
  resumeFocus(taskId: string, currentNow?: Date): FocusStatusResult;
  getFocusElapsedSeconds(taskId: string, currentNow?: Date): number;
  canSubmitFocus(taskId: string, currentNow?: Date): boolean;
  getFocusStatus(taskId: string, currentNow?: Date): FocusStatusResult;
}

function mapSessionRow(row: FocusSessionRow): FocusSessionDTO {
  return {
    id: row.id,
    taskId: row.task_id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    pausedAt: row.paused_at,
    accumulatedSeconds: row.accumulated_seconds,
    interruptedCount: row.interrupted_count,
  };
}

function computeElapsedSeconds(
  task: Pick<TaskRow, 'focus_mode'>,
  session: FocusSessionRow | undefined,
  currentNow: Date,
): number {
  if (!session) {
    return 0;
  }
  const startedAt = parseStrictIsoTimestamp(session.started_at);
  if (!startedAt) {
    throw new FocusError(500, '专注会话开始时间异常');
  }

  if (task.focus_mode === 'offscreen_timer') {
    const endMs = session.ended_at
      ? parseStrictIsoTimestamp(session.ended_at)?.getTime()
      : currentNow.getTime();
    if (endMs === undefined) {
      throw new FocusError(500, '专注会话结束时间异常');
    }
    const activeSeconds = Math.max(0, Math.floor((endMs - startedAt.getTime()) / 1000));
    return session.accumulated_seconds + activeSeconds;
  }

  if (session.paused_at || session.ended_at) {
    return session.accumulated_seconds;
  }
  const activeSeconds = Math.max(0, Math.floor((currentNow.getTime() - startedAt.getTime()) / 1000));
  return session.accumulated_seconds + activeSeconds;
}

function evaluateCanSubmit(
  task: Pick<TaskRow, 'verification_type' | 'status' | 'timing_semantic' | 'estimated_minutes'>,
  elapsedSeconds: number,
): boolean {
  if (task.verification_type === 'screen_time_screenshot') {
    return true;
  }
  if (task.status === 'rework_required') {
    return true;
  }
  const hasStarted = task.status === 'focusing' || task.status === 'focus_paused';
  if (task.timing_semantic === 'deliverable') {
    return hasStarted;
  }
  return hasStarted && elapsedSeconds >= task.estimated_minutes * 60 - DURATION_SUBMIT_TOLERANCE_SECONDS;
}

function buildStatusResult(
  taskRow: TaskRow,
  sessionRow: FocusSessionRow | undefined,
  currentNow: Date,
): FocusStatusResult {
  const session = sessionRow ? mapSessionRow(sessionRow) : null;
  const elapsedSeconds = computeElapsedSeconds(taskRow, sessionRow, currentNow);
  const canSubmit = evaluateCanSubmit(taskRow, elapsedSeconds);
  const previewReward = calculateTaskReward(
    taskRow.base_beads,
    taskRow.on_time_rare_beads,
    Boolean(taskRow.unbroken_focus),
  );
  const task: TaskInstanceDTO = {
    ...mapTaskRow(taskRow),
    activeFocusSession: session && session.endedAt === null ? session : null,
  };
  return {
    task,
    session,
    elapsedSeconds,
    canSubmit,
    previewReward,
  };
}

export function createFocusService(
  db: Database.Database,
  deps: FocusServiceDeps = {},
): FocusService {
  const now = deps.now ?? (() => new Date());
  const emit = (event: RealtimeEvent) => {
    deps.onEvent?.(event);
  };

  const selectTaskByIdStmt = db.prepare('SELECT * FROM task_instances WHERE id = ?');
  const selectOtherFocusingTaskStmt = db.prepare(
    "SELECT id FROM task_instances WHERE status = 'focusing' AND id != ? LIMIT 1",
  );
  const selectLatestSessionByTaskStmt = db.prepare(
    'SELECT * FROM focus_sessions WHERE task_id = ? ORDER BY rowid DESC LIMIT 1',
  );
  const selectActiveSessionByTaskStmt = db.prepare(
    'SELECT * FROM focus_sessions WHERE task_id = ? AND ended_at IS NULL ORDER BY rowid DESC LIMIT 1',
  );

  const activateBufferStmt = db.prepare(`
    UPDATE task_instances
    SET buffer_used = 1, buffer_expires_at = ?, status = 'buffer_active', updated_at = ?
    WHERE id = ? AND status = 'pending' AND buffer_used = 0
  `);
  const startTaskFocusStmt = db.prepare(`
    UPDATE task_instances
    SET status = 'focusing', on_time_rare_beads = ?, updated_at = ?
    WHERE id = ? AND status IN ('pending', 'buffer_active')
  `);
  const insertFocusSessionStmt = db.prepare(`
    INSERT INTO focus_sessions (
      id, task_id, started_at, ended_at, paused_at, accumulated_seconds, interrupted_count
    ) VALUES (?, ?, ?, NULL, NULL, 0, 0)
  `);
  const pauseSessionStmt = db.prepare(`
    UPDATE focus_sessions
    SET accumulated_seconds = ?, paused_at = ?, interrupted_count = interrupted_count + 1
    WHERE id = ?
  `);
  const pauseTaskStmt = db.prepare(`
    UPDATE task_instances
    SET unbroken_focus = 0, status = 'focus_paused', updated_at = ?
    WHERE id = ?
  `);
  const resumeSessionStmt = db.prepare(`
    UPDATE focus_sessions
    SET started_at = ?, paused_at = NULL
    WHERE id = ?
  `);
  const resumeTaskStmt = db.prepare(`
    UPDATE task_instances
    SET status = 'focusing', updated_at = ?
    WHERE id = ?
  `);

  function requireTask(taskId: string): TaskRow {
    const row = selectTaskByIdStmt.get(taskId) as TaskRow | undefined;
    if (!row) {
      throw new FocusError(404, '任务不存在');
    }
    return row;
  }

  function getEffectiveSession(task: TaskRow): FocusSessionRow | undefined {
    if (task.status === 'pending' || task.status === 'buffer_active') {
      return undefined;
    }
    if (task.status === 'focusing' || task.status === 'focus_paused') {
      return selectActiveSessionByTaskStmt.get(task.id) as FocusSessionRow | undefined;
    }
    return selectLatestSessionByTaskStmt.get(task.id) as FocusSessionRow | undefined;
  }

  const runActivateBufferTx = db.transaction((taskId: string, currentNow: Date) => {
    const task = requireTask(taskId);
    if (task.buffer_used !== 0) {
      throw new FocusError(409, '本任务已使用过一次 3 分钟收尾缓冲');
    }
    if (task.status !== 'pending') {
      throw new FocusError(409, '当前状态不可启用收尾缓冲');
    }
    const timestamp = currentNow.toISOString();
    const expiresAt = new Date(currentNow.getTime() + BUFFER_DURATION_MS).toISOString();
    const info = activateBufferStmt.run(expiresAt, timestamp, taskId);
    if (info.changes !== 1) {
      throw new FocusError(409, '当前状态不可启用收尾缓冲');
    }
    const updated = requireTask(taskId);
    return { dto: mapTaskRow(updated), timestamp };
  });

  function activateBuffer(taskId: string, currentNow: Date = now()): TaskInstanceDTO {
    const { dto, timestamp } = runActivateBufferTx(taskId, currentNow);
    emit({
      type: 'task_buffer_started',
      timestamp,
      taskId: dto.id,
      message: `已开启 3 分钟收尾缓冲：${dto.title}`,
      payload: { task: dto, bufferExpiresAt: dto.bufferExpiresAt },
    });
    return dto;
  }

  const runStartFocusTx = db.transaction((taskId: string, currentNow: Date) => {
    const task = requireTask(taskId);
    if (task.status !== 'pending' && task.status !== 'buffer_active') {
      throw new FocusError(409, '当前状态不可开始专注');
    }
    const otherFocusing = selectOtherFocusingTaskStmt.get(taskId) as { id: string } | undefined;
    if (otherFocusing) {
      throw new FocusError(409, '当前已有正在专注的任务，请先完成或暂停');
    }
    const timestamp = currentNow.toISOString();
    const onTimeRare = calculateOnTimeRareBeads(
      task.planned_start_at,
      timestamp,
      Boolean(task.on_time_bonus_eligible),
    );
    const info = startTaskFocusStmt.run(onTimeRare, timestamp, taskId);
    if (info.changes !== 1) {
      throw new FocusError(409, '当前状态不可开始专注');
    }
    const sessionId = crypto.randomUUID();
    insertFocusSessionStmt.run(sessionId, taskId, timestamp);

    const updatedTask = requireTask(taskId);
    const sessionRow = selectLatestSessionByTaskStmt.get(taskId) as FocusSessionRow | undefined;
    return {
      result: buildStatusResult(updatedTask, sessionRow, currentNow),
      timestamp,
    };
  });

  function startFocus(taskId: string, currentNow: Date = now()): FocusStatusResult {
    const { result, timestamp } = runStartFocusTx(taskId, currentNow);
    emit({
      type: 'child_status_changed',
      timestamp,
      taskId: result.task.id,
      message: `开始专注：${result.task.title}`,
      payload: { task: result.task, session: result.session },
    });
    return result;
  }

  const runReportLeaveTx = db.transaction(
    (taskId: string, awaySeconds: number, currentNow: Date) => {
      const task = requireTask(taskId);
      const effectiveSession = getEffectiveSession(task);

      if (task.focus_mode === 'offscreen_timer') {
        return {
          result: buildStatusResult(task, effectiveSession, currentNow),
          shouldEmit: false,
        };
      }

      if (awaySeconds <= LEAVE_GRACE_SECONDS || task.status !== 'focusing') {
        return {
          result: buildStatusResult(task, effectiveSession, currentNow),
          shouldEmit: false,
        };
      }

      const activeSession = selectActiveSessionByTaskStmt.get(taskId) as FocusSessionRow | undefined;
      if (!activeSession) {
        throw new FocusError(409, '未找到活跃的专注记录');
      }

      const startedAt = parseStrictIsoTimestamp(activeSession.started_at);
      if (!startedAt) {
        throw new FocusError(500, '专注会话开始时间异常');
      }

      const leaveAtMs = currentNow.getTime() - awaySeconds * 1000;
      const segmentSeconds = Math.max(0, Math.floor((leaveAtMs - startedAt.getTime()) / 1000));
      const newAccumulated = activeSession.accumulated_seconds + segmentSeconds;
      const timestamp = currentNow.toISOString();

      pauseSessionStmt.run(newAccumulated, timestamp, activeSession.id);
      pauseTaskStmt.run(timestamp, taskId);

      const updatedTask = requireTask(taskId);
      const updatedSession = selectLatestSessionByTaskStmt.get(taskId) as FocusSessionRow | undefined;
      return {
        result: buildStatusResult(updatedTask, updatedSession, currentNow),
        shouldEmit: true,
        timestamp,
      };
    },
  );

  function reportLeave(
    taskId: string,
    awaySeconds: number,
    currentNow: Date = now(),
  ): FocusStatusResult {
    if (typeof awaySeconds !== 'number' || !Number.isFinite(awaySeconds) || awaySeconds < 0) {
      throw new FocusError(400, '离开时长必须是大于等于 0 的有限数字');
    }
    const { result, shouldEmit, timestamp } = runReportLeaveTx(taskId, awaySeconds, currentNow);
    if (shouldEmit) {
      emit({
        type: 'focus_interrupted',
        timestamp: timestamp ?? currentNow.toISOString(),
        taskId: result.task.id,
        message: `专注中断（离开 ${Math.round(awaySeconds)} 秒）：${result.task.title}`,
        payload: { task: result.task, session: result.session, awaySeconds },
      });
    }
    return result;
  }

  const runResumeFocusTx = db.transaction((taskId: string, currentNow: Date) => {
    const task = requireTask(taskId);
    if (task.status !== 'focus_paused') {
      throw new FocusError(409, '仅已暂停的专注任务可以继续');
    }
    const otherFocusing = selectOtherFocusingTaskStmt.get(taskId) as { id: string } | undefined;
    if (otherFocusing) {
      throw new FocusError(409, '当前已有正在专注的任务，请先完成或暂停');
    }
    const activeSession = selectActiveSessionByTaskStmt.get(taskId) as FocusSessionRow | undefined;
    if (!activeSession) {
      throw new FocusError(409, '未找到可继续的专注记录');
    }

    const timestamp = currentNow.toISOString();
    resumeSessionStmt.run(timestamp, activeSession.id);
    resumeTaskStmt.run(timestamp, taskId);

    const updatedTask = requireTask(taskId);
    const updatedSession = selectLatestSessionByTaskStmt.get(taskId) as FocusSessionRow | undefined;
    return {
      result: buildStatusResult(updatedTask, updatedSession, currentNow),
      timestamp,
    };
  });

  function resumeFocus(taskId: string, currentNow: Date = now()): FocusStatusResult {
    const { result, timestamp } = runResumeFocusTx(taskId, currentNow);
    emit({
      type: 'child_status_changed',
      timestamp,
      taskId: result.task.id,
      message: `恢复专注：${result.task.title}`,
      payload: { task: result.task, session: result.session },
    });
    return result;
  }

  function getFocusElapsedSeconds(taskId: string, currentNow: Date = now()): number {
    const task = requireTask(taskId);
    const session = getEffectiveSession(task);
    return computeElapsedSeconds(task, session, currentNow);
  }

  function canSubmitFocus(taskId: string, currentNow: Date = now()): boolean {
    const task = requireTask(taskId);
    const session = getEffectiveSession(task);
    const elapsedSeconds = computeElapsedSeconds(task, session, currentNow);
    return evaluateCanSubmit(task, elapsedSeconds);
  }

  function getFocusStatus(taskId: string, currentNow: Date = now()): FocusStatusResult {
    const task = requireTask(taskId);
    const session = getEffectiveSession(task);
    return buildStatusResult(task, session, currentNow);
  }

  return {
    activateBuffer,
    startFocus,
    reportLeave,
    resumeFocus,
    getFocusElapsedSeconds,
    canSubmitFocus,
    getFocusStatus,
  };
}
