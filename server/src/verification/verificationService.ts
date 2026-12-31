import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { BeadWalletDTO, RealtimeEvent, TaskInstanceDTO } from '@doudou/shared';
import type { BeadWallet } from '../beads/beadWallet';
import type { FocusService } from '../focus/focusService';
import { calculateTaskReward, type TaskReward } from '../focus/rewardCalc';
import { parseStrictIsoTimestamp, type TaskRow } from '../tasks/scheduleRules';
import { mapTaskRow } from '../tasks/taskService';
import { InvalidImageUrlError, normalizeOptionalImageUrl } from './imageValidation';

export class VerificationError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'VerificationError';
    this.status = status;
  }
}

interface OpenFocusSessionRow {
  id: string;
  started_at: string;
  paused_at: string | null;
  accumulated_seconds: number;
}

export const MAX_SUBMIT_IMAGES = 6;

export interface SubmitTaskInput {
  note?: unknown;
  imageUrl?: unknown;
  imageUrls?: unknown;
}

export interface SubmitTaskResult {
  task: TaskInstanceDTO;
  reward: TaskReward;
  idempotent: boolean;
  isResubmission?: boolean;
  wallet: BeadWalletDTO;
}

export interface ApproveTaskInput {
  praise?: unknown;
  message?: unknown;
}

export interface ApproveTaskResult {
  task: TaskInstanceDTO;
  restoredWishPoints: number;
  praiseGranted: boolean;
  wallet: BeadWalletDTO;
}

export interface ReworkTaskResult {
  task: TaskInstanceDTO;
  rolledBackWishPoints: number;
  wallet: BeadWalletDTO;
}

export interface PraiseTaskResult {
  task: TaskInstanceDTO;
  praiseGranted: boolean;
  message: string;
  wallet: BeadWalletDTO;
}

export interface NudgeTaskResult {
  task: TaskInstanceDTO;
  message: string;
}

export interface VerificationServiceDeps {
  focusService: FocusService;
  beadWallet: BeadWallet;
  now?: () => Date;
  onEvent?: (event: RealtimeEvent) => void;
}

export interface VerificationService {
  submitTask(taskId: string, input: SubmitTaskInput, currentNow?: Date): SubmitTaskResult;
  parentApproveTask(
    taskId: string,
    input?: ApproveTaskInput,
    currentNow?: Date,
  ): ApproveTaskResult;
  parentReworkTask(taskId: string, reason: unknown, currentNow?: Date): ReworkTaskResult;
  parentPraise(
    taskId: string,
    message?: unknown,
    currentNow?: Date,
    praiseId?: string,
  ): PraiseTaskResult;
  parentNudge(taskId: string, message?: unknown, currentNow?: Date): NudgeTaskResult;
}

function normalizeOptionalText(value: unknown, label: string): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new VerificationError(400, `${label}必须是字符串`);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseTaskImageUrl(value: unknown): string | null {
  try {
    return normalizeOptionalImageUrl(value, '图片地址');
  } catch (err) {
    if (err instanceof InvalidImageUrlError) {
      throw new VerificationError(400, err.message);
    }
    throw err;
  }
}

function parseTaskImageUrls(imageUrls: unknown, imageUrl: unknown): string[] {
  if (imageUrls !== undefined && imageUrls !== null) {
    if (!Array.isArray(imageUrls)) {
      throw new VerificationError(400, '图片列表格式无效');
    }
    if (imageUrls.length > MAX_SUBMIT_IMAGES) {
      throw new VerificationError(400, `单次最多上传 ${MAX_SUBMIT_IMAGES} 张照片或截图`);
    }
    const parsed: string[] = [];
    for (const item of imageUrls) {
      const normalized = parseTaskImageUrl(item);
      if (!normalized) {
        throw new VerificationError(400, '图片列表中不能包含空地址');
      }
      parsed.push(normalized);
    }
    return parsed;
  }

  const single = parseTaskImageUrl(imageUrl);
  return single ? [single] : [];
}

export function createVerificationService(
  db: Database.Database,
  deps: VerificationServiceDeps,
): VerificationService {
  const now = deps.now ?? (() => new Date());
  const emit = (event: RealtimeEvent) => {
    deps.onEvent?.(event);
  };

  const selectTaskByIdStmt = db.prepare('SELECT * FROM task_instances WHERE id = ?');
  const selectOpenSessionStmt = db.prepare(
    'SELECT id, started_at, paused_at, accumulated_seconds FROM focus_sessions WHERE task_id = ? AND ended_at IS NULL ORDER BY rowid DESC LIMIT 1',
  );
  const closeDesktopSessionWithFlushStmt = db.prepare(
    'UPDATE focus_sessions SET accumulated_seconds = ?, ended_at = ? WHERE id = ?',
  );
  const closeSessionWithoutFlushStmt = db.prepare(
    'UPDATE focus_sessions SET ended_at = ? WHERE id = ?',
  );
  const updateTaskFirstSubmitStmt = db.prepare(`
    UPDATE task_instances
    SET status = ?,
        submitted_image_url = ?,
        submitted_image_urls_json = ?,
        submitted_note = ?,
        submitted_at = ?,
        approved_at = ?,
        rework_reason = NULL,
        precredited_base_beads = ?,
        precredited_rare_beads = ?,
        precredited_wish_points = ?,
        updated_at = ?
    WHERE id = ?
  `);
  const updateTaskResubmitStmt = db.prepare(`
    UPDATE task_instances
    SET status = 'submitted_precredited',
        submitted_image_url = ?,
        submitted_image_urls_json = ?,
        submitted_note = ?,
        submitted_at = ?,
        rework_reason = NULL,
        updated_at = ?
    WHERE id = ?
  `);
  const updateTaskApprovedStmt = db.prepare(`
    UPDATE task_instances
    SET status = 'completed',
        approved_at = ?,
        rework_reason = NULL,
        updated_at = ?
    WHERE id = ?
  `);
  const updateTaskReworkStmt = db.prepare(`
    UPDATE task_instances
    SET status = 'rework_required',
        rework_reason = ?,
        updated_at = ?
    WHERE id = ?
  `);
  const insertInteractionStmt = db.prepare(`
    INSERT INTO interaction_events (id, task_id, event_type, message, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertTaskCommentStmt = db.prepare(`
    INSERT INTO comments (id, target_type, target_id, author_role, kind, content, created_at)
    VALUES (?, 'task', ?, 'parent', ?, ?, ?)
  `);

  function requireTask(taskId: string): TaskRow {
    const row = selectTaskByIdStmt.get(taskId) as TaskRow | undefined;
    if (!row) {
      throw new VerificationError(404, '任务不存在');
    }
    return row;
  }

  function closeOpenFocusSession(task: TaskRow, currentNow: Date): void {
    const openSession = selectOpenSessionStmt.get(task.id) as OpenFocusSessionRow | undefined;
    if (!openSession) {
      return;
    }
    const timestamp = currentNow.toISOString();
    if (task.focus_mode === 'desktop_companion' && openSession.paused_at === null) {
      const startedAt = parseStrictIsoTimestamp(openSession.started_at);
      if (!startedAt) {
        throw new VerificationError(500, '专注会话开始时间异常');
      }
      const finalSegment = Math.max(
        0,
        Math.floor((currentNow.getTime() - startedAt.getTime()) / 1000),
      );
      closeDesktopSessionWithFlushStmt.run(
        openSession.accumulated_seconds + finalSegment,
        timestamp,
        openSession.id,
      );
      return;
    }
    closeSessionWithoutFlushStmt.run(timestamp, openSession.id);
  }

  const runSubmitTaskTx = db.transaction(
    (taskId: string, input: SubmitTaskInput, currentNow: Date) => {
      const task = requireTask(taskId);

      // Idempotent double-submit safety
      if (task.status === 'submitted_precredited' || task.status === 'completed') {
        const dto = mapTaskRow(task);
        return {
          result: {
            task: dto,
            reward: {
              baseBeads: task.precredited_base_beads,
              rareBeads: task.precredited_rare_beads,
              wishPoints: task.precredited_wish_points,
            },
            idempotent: true,
            wallet: deps.beadWallet.getWallet(),
          } satisfies SubmitTaskResult,
          eventsToEmit: [] as RealtimeEvent[],
        };
      }

      if (task.status === 'missed') {
        throw new VerificationError(409, '该任务已归档为未完成，无法提交');
      }

      if (!deps.focusService.canSubmitFocus(taskId, currentNow)) {
        throw new VerificationError(
          409,
          task.timing_semantic === 'duration_target'
            ? '还没到达目标专注时长哦，再坚持一下吧'
            : '请先开始任务专注后再提交',
        );
      }

      const note = normalizeOptionalText(input.note, '打卡备注');
      const imageUrls = parseTaskImageUrls(input.imageUrls, input.imageUrl);
      const primaryImageUrl = imageUrls[0] ?? null;
      const imageUrlsJson = imageUrls.length > 0 ? JSON.stringify(imageUrls) : null;

      if (task.verification_type === 'quality_review' && imageUrls.length === 0) {
        throw new VerificationError(400, '请先上传作业照片或截图');
      }
      if (task.verification_type === 'screen_time_screenshot' && imageUrls.length === 0) {
        throw new VerificationError(400, '请上传屏幕使用时间截图');
      }
      if (task.verification_type === 'habit_checkin' && !note && imageUrls.length === 0) {
        throw new VerificationError(400, '请上传打卡照片/截图或填写一句记录');
      }

      closeOpenFocusSession(task, currentNow);
      const timestamp = currentNow.toISOString();

      if (task.status === 'rework_required') {
        updateTaskResubmitStmt.run(
          primaryImageUrl,
          imageUrlsJson,
          note,
          timestamp,
          timestamp,
          taskId,
        );
        const updated = mapTaskRow(requireTask(taskId));
        const wallet = deps.beadWallet.getWallet();
        return {
          result: {
            task: updated,
            reward: {
              baseBeads: 0,
              rareBeads: 0,
              wishPoints: 0,
            },
            idempotent: false,
            isResubmission: true,
            wallet,
          } satisfies SubmitTaskResult,
          eventsToEmit: [
            {
              type: 'task_submitted',
              timestamp,
              taskId: updated.id,
              message: `孩子已重新提交订正：${updated.title}`,
              payload: { task: updated, isResubmission: true },
            },
            {
              type: 'child_status_changed',
              timestamp,
              taskId: updated.id,
              message: `已重新提交：${updated.title}`,
              payload: { task: updated },
            },
          ] as RealtimeEvent[],
        };
      }

      const reward = calculateTaskReward(
        task.base_beads,
        task.on_time_rare_beads,
        Boolean(task.unbroken_focus),
      );
      const isHabitAutoComplete = task.verification_type === 'habit_checkin';
      const nextStatus = isHabitAutoComplete ? 'completed' : 'submitted_precredited';
      const ledgerReason = isHabitAutoComplete ? 'task_reward' : 'task_precredit';

      const credit = deps.beadWallet.creditTaskReward(
        taskId,
        reward.baseBeads,
        reward.rareBeads,
        ledgerReason,
      );

      updateTaskFirstSubmitStmt.run(
        nextStatus,
        primaryImageUrl,
        imageUrlsJson,
        note,
        timestamp,
        isHabitAutoComplete ? timestamp : null,
        reward.baseBeads,
        reward.rareBeads,
        reward.wishPoints,
        timestamp,
        taskId,
      );

      const updated = mapTaskRow(requireTask(taskId));
      const eventsToEmit: RealtimeEvent[] = [
        {
          type: 'task_submitted',
          timestamp,
          taskId: updated.id,
          message: isHabitAutoComplete
            ? `打卡已完成：${updated.title}`
            : `孩子已提交待验收：${updated.title}`,
          payload: { task: updated, reward, wallet: credit.wallet },
        },
        {
          type: 'child_status_changed',
          timestamp,
          taskId: updated.id,
          message: isHabitAutoComplete
            ? `已完成：${updated.title}`
            : `已提交：${updated.title}`,
          payload: { task: updated },
        },
      ];
      if (isHabitAutoComplete) {
        eventsToEmit.push({
          type: 'task_approved',
          timestamp,
          taskId: updated.id,
          message: `习惯打卡自动通过：${updated.title}`,
          payload: { task: updated, wallet: credit.wallet, autoApproved: true },
        });
      }

      return {
        result: {
          task: updated,
          reward,
          idempotent: false,
          wallet: credit.wallet,
        } satisfies SubmitTaskResult,
        eventsToEmit,
      };
    },
  );

  function submitTask(
    taskId: string,
    input: SubmitTaskInput,
    currentNow: Date = now(),
  ): SubmitTaskResult {
    const { result, eventsToEmit } = runSubmitTaskTx(taskId, input, currentNow);
    for (const event of eventsToEmit) {
      emit(event);
    }
    return result;
  }

  const runParentApproveTx = db.transaction(
    (taskId: string, input: ApproveTaskInput, currentNow: Date) => {
      const task = requireTask(taskId);
      if (task.status !== 'submitted_precredited') {
        throw new VerificationError(409, '仅待验收状态下的任务可以点击通过');
      }

      if (input.praise !== undefined && typeof input.praise !== 'boolean') {
        throw new VerificationError(400, 'praise 必须是布尔值');
      }
      const message =
        normalizeOptionalText(input.message, '鼓励留言') ?? '太棒啦，验收通过！';
      const timestamp = currentNow.toISOString();

      const restored = deps.beadWallet.restoreTaskWishPoints(taskId);
      updateTaskApprovedStmt.run(timestamp, timestamp, taskId);

      let praiseGranted = false;
      if (input.praise === true) {
        const praiseResult = deps.beadWallet.creditPraiseBead(taskId, 'approve');
        praiseGranted = praiseResult.applied;
        if (praiseGranted) {
          insertInteractionStmt.run(
            crypto.randomUUID(),
            taskId,
            'parent_praise',
            message,
            timestamp,
          );
          insertTaskCommentStmt.run(crypto.randomUUID(), taskId, 'praise', message, timestamp);
        }
      }

      const updated = mapTaskRow(requireTask(taskId));
      const wallet = deps.beadWallet.getWallet();
      const eventsToEmit: RealtimeEvent[] = [
        {
          type: 'task_approved',
          timestamp,
          taskId: updated.id,
          message,
          payload: {
            task: updated,
            restoredWishPoints: restored.wishPoints,
            praiseGranted,
            wallet,
          },
        },
      ];
      if (praiseGranted) {
        eventsToEmit.push({
          type: 'parent_praise',
          timestamp,
          taskId: updated.id,
          message,
          payload: { task: updated, wallet },
        });
      }

      return {
        result: {
          task: updated,
          restoredWishPoints: restored.wishPoints,
          praiseGranted,
          wallet,
        } satisfies ApproveTaskResult,
        eventsToEmit,
      };
    },
  );

  function parentApproveTask(
    taskId: string,
    input: ApproveTaskInput = {},
    currentNow: Date = now(),
  ): ApproveTaskResult {
    const { result, eventsToEmit } = runParentApproveTx(taskId, input, currentNow);
    for (const event of eventsToEmit) {
      emit(event);
    }
    return result;
  }

  const runParentReworkTx = db.transaction(
    (taskId: string, reason: unknown, currentNow: Date) => {
      const task = requireTask(taskId);
      if (task.status !== 'submitted_precredited') {
        throw new VerificationError(409, '仅待验收状态下的任务可以退回重做');
      }
      const trimmedReason = normalizeOptionalText(reason, '退回原因');
      if (!trimmedReason) {
        throw new VerificationError(400, '请填写退回重做原因');
      }

      const timestamp = currentNow.toISOString();
      const rollback = deps.beadWallet.rollbackTaskWishPoints(taskId);
      updateTaskReworkStmt.run(trimmedReason, timestamp, taskId);
      insertInteractionStmt.run(
        crypto.randomUUID(),
        taskId,
        'task_rework_required',
        trimmedReason,
        timestamp,
      );
      insertTaskCommentStmt.run(crypto.randomUUID(), taskId, 'rework', trimmedReason, timestamp);

      const updated = mapTaskRow(requireTask(taskId));
      const wallet = deps.beadWallet.getWallet();
      return {
        result: {
          task: updated,
          rolledBackWishPoints: rollback.wishPoints,
          wallet,
        } satisfies ReworkTaskResult,
        event: {
          type: 'task_rework_required',
          timestamp,
          taskId: updated.id,
          message: trimmedReason,
          payload: {
            task: updated,
            rolledBackWishPoints: rollback.wishPoints,
            wallet,
          },
        } satisfies RealtimeEvent,
      };
    },
  );

  function parentReworkTask(
    taskId: string,
    reason: unknown,
    currentNow: Date = now(),
  ): ReworkTaskResult {
    const { result, event } = runParentReworkTx(taskId, reason, currentNow);
    emit(event);
    return result;
  }

  const runParentPraiseTx = db.transaction(
    (taskId: string, message: unknown, currentNow: Date, praiseId?: string) => {
      const task = requireTask(taskId);
      const finalMessage =
        normalizeOptionalText(message, '点赞留言') ?? '做得真棒，继续加油！';
      const timestamp = currentNow.toISOString();
      const key = praiseId ?? crypto.randomUUID();
      const praiseResult = deps.beadWallet.creditPraiseBead(taskId, key);

      if (praiseResult.applied) {
        insertInteractionStmt.run(
          crypto.randomUUID(),
          taskId,
          'parent_praise',
          finalMessage,
          timestamp,
        );
        insertTaskCommentStmt.run(crypto.randomUUID(), taskId, 'praise', finalMessage, timestamp);
      }

      const dto = mapTaskRow(task);
      return {
        result: {
          task: dto,
          praiseGranted: praiseResult.applied,
          message: finalMessage,
          wallet: praiseResult.wallet,
        } satisfies PraiseTaskResult,
        event: praiseResult.applied
          ? ({
              type: 'parent_praise',
              timestamp,
              taskId: dto.id,
              message: finalMessage,
              payload: { task: dto, wallet: praiseResult.wallet },
            } satisfies RealtimeEvent)
          : null,
      };
    },
  );

  function parentPraise(
    taskId: string,
    message?: unknown,
    currentNow: Date = now(),
    praiseId?: string,
  ): PraiseTaskResult {
    const { result, event } = runParentPraiseTx(taskId, message, currentNow, praiseId);
    if (event) {
      emit(event);
    }
    return result;
  }

  const runParentNudgeTx = db.transaction(
    (taskId: string, message: unknown, currentNow: Date) => {
      const task = requireTask(taskId);
      const finalMessage =
        normalizeOptionalText(message, '提醒内容') ?? '宝贝，记得准备开始这项任务啦～';
      const timestamp = currentNow.toISOString();

      insertInteractionStmt.run(
        crypto.randomUUID(),
        taskId,
        'parent_nudge',
        finalMessage,
        timestamp,
      );
      insertTaskCommentStmt.run(crypto.randomUUID(), taskId, 'nudge', finalMessage, timestamp);

      return { dto: mapTaskRow(task), finalMessage, timestamp };
    },
  );

  function parentNudge(
    taskId: string,
    message?: unknown,
    currentNow: Date = now(),
  ): NudgeTaskResult {
    const { dto, finalMessage, timestamp } = runParentNudgeTx(taskId, message, currentNow);
    emit({
      type: 'parent_nudge',
      timestamp,
      taskId: dto.id,
      message: finalMessage,
      payload: { task: dto },
    });

    return { task: dto, message: finalMessage };
  }

  return {
    submitTask,
    parentApproveTask,
    parentReworkTask,
    parentPraise,
    parentNudge,
  };
}
