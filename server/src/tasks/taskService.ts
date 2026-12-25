import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  FocusMode,
  RealtimeEvent,
  TaskInstanceDTO,
  TaskTemplateDTO,
  TimingSemantic,
  VerificationType,
} from '@doudou/shared';
import {
  computeDefaultPlannedStart,
  evaluateChildReschedule,
  getShanghaiDateStr,
  isValidDateStr,
  isValidHhmm,
  parseShanghaiDateTime,
  parseStrictIsoTimestamp,
  type TaskRow,
  type TaskTemplateRow,
} from './scheduleRules';

const VERIFICATION_TYPES: readonly VerificationType[] = [
  'quality_review',
  'habit_checkin',
  'screen_time_screenshot',
];
const FOCUS_MODES: readonly FocusMode[] = ['desktop_companion', 'offscreen_timer'];
const TIMING_SEMANTICS: readonly TimingSemantic[] = ['deliverable', 'duration_target'];

export class TaskError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'TaskError';
    this.status = status;
  }
}

export interface CreateTemplateInput {
  title: unknown;
  verificationType: unknown;
  focusMode: unknown;
  timingSemantic: unknown;
  estimatedMinutes: unknown;
  baseBeads: unknown;
  graceMinutes?: unknown;
  suggestedStartHhmm?: unknown;
  latestDeadlineHhmm: unknown;
  isDailyRepeat?: unknown;
  active?: unknown;
  sortOrder?: unknown;
}

export interface CreateAdhocTaskInput {
  title: unknown;
  verificationType: unknown;
  focusMode: unknown;
  timingSemantic: unknown;
  estimatedMinutes: unknown;
  baseBeads: unknown;
  graceMinutes?: unknown;
  scheduledDate?: unknown;
  plannedStartAt?: unknown;
  plannedStartHhmm?: unknown;
  latestDeadlineAt?: unknown;
  latestDeadlineHhmm?: unknown;
  sortOrder?: unknown;
}

export interface TodayTasksResult {
  date: string;
  tasks: TaskInstanceDTO[];
  reworkTasks: TaskInstanceDTO[];
}

export interface TaskServiceDeps {
  now?: () => Date;
  onEvent?: (event: RealtimeEvent) => void;
}

export interface TaskService {
  createTemplate(input: CreateTemplateInput): TaskTemplateDTO;
  listTemplates(): TaskTemplateDTO[];
  toggleTemplate(id: string, active: unknown): TaskTemplateDTO;
  deleteTemplate(id: string): { deleted: true; id: string };
  createAdhocTask(input: CreateAdhocTaskInput, currentNow?: Date): TaskInstanceDTO;
  listTodayTasks(dateStr?: string): TodayTasksResult;
  listPendingReviewTasks(): TaskInstanceDTO[];
  childRescheduleTask(
    id: string,
    newPlannedStartIso: unknown,
    sortOrder: unknown,
    currentNow?: Date,
  ): TaskInstanceDTO;
  parentRescheduleTask(
    id: string,
    newPlannedStartIso: unknown,
    newDeadlineIso: unknown,
    resetBonusEligible?: unknown,
    currentNow?: Date,
  ): TaskInstanceDTO;
  ensureDailyInstances(dateStr: string): TaskInstanceDTO[];
}

function mapTemplateRow(row: TaskTemplateRow): TaskTemplateDTO {
  return {
    id: row.id,
    title: row.title,
    verificationType: row.verification_type,
    focusMode: row.focus_mode,
    timingSemantic: row.timing_semantic,
    estimatedMinutes: row.estimated_minutes,
    baseBeads: row.base_beads,
    graceMinutes: row.grace_minutes,
    suggestedStartHhmm: row.suggested_start_hhmm,
    latestDeadlineHhmm: row.latest_deadline_hhmm,
    isDailyRepeat: Boolean(row.is_daily_repeat),
    active: Boolean(row.active),
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

export function mapTaskRow(row: TaskRow): TaskInstanceDTO {
  return {
    id: row.id,
    templateId: row.template_id,
    scheduledDate: row.scheduled_date,
    title: row.title,
    verificationType: row.verification_type,
    focusMode: row.focus_mode,
    timingSemantic: row.timing_semantic,
    estimatedMinutes: row.estimated_minutes,
    baseBeads: row.base_beads,
    graceMinutes: row.grace_minutes,
    plannedStartAt: row.planned_start_at,
    latestDeadlineAt: row.latest_deadline_at,
    sortOrder: row.sort_order,
    status: row.status,
    onTimeBonusEligible: Boolean(row.on_time_bonus_eligible),
    onTimeRareBeads: row.on_time_rare_beads,
    unbrokenFocus: Boolean(row.unbroken_focus),
    bufferUsed: Boolean(row.buffer_used),
    bufferExpiresAt: row.buffer_expires_at,
    submittedImageUrl: row.submitted_image_url,
    submittedNote: row.submitted_note,
    submittedAt: row.submitted_at,
    approvedAt: row.approved_at,
    reworkReason: row.rework_reason,
    precreditedBaseBeads: row.precredited_base_beads,
    precreditedRareBeads: row.precredited_rare_beads,
    precreditedWishPoints: row.precredited_wish_points,
    rolledBackWishPoints: row.rolled_back_wish_points,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function requireTitle(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new TaskError(400, '任务标题不能为空');
  }
  return value.trim();
}

function requireEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new TaskError(400, `${label}无效`);
  }
  return value as T;
}

function requireInt(value: unknown, min: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new TaskError(400, `${label}必须是大于等于 ${min} 的整数`);
  }
  return value;
}

function optionalInt(value: unknown, min: number, fallback: number, label: string): number {
  if (value === undefined || value === null) {
    return fallback;
  }
  return requireInt(value, min, label);
}

function optionalBoolean(value: unknown, fallback: boolean, label: string): boolean {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== 'boolean') {
    throw new TaskError(400, `${label}必须是布尔值`);
  }
  return value;
}

function requireHhmm(value: unknown, label: string): string {
  if (typeof value !== 'string' || !isValidHhmm(value.trim())) {
    throw new TaskError(400, `${label}格式应为 HH:MM`);
  }
  return value.trim();
}

function optionalHhmm(value: unknown, label: string): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new TaskError(400, `${label}格式应为 HH:MM`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (!isValidHhmm(trimmed)) {
    throw new TaskError(400, `${label}格式应为 HH:MM`);
  }
  return trimmed;
}

function parseIsoTimestamp(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new TaskError(400, `${label}格式无效，须为包含时区的 ISO-8601 时间`);
  }
  const parsed = parseStrictIsoTimestamp(value);
  if (!parsed) {
    throw new TaskError(400, `${label}格式无效，须为包含时区的 ISO-8601 时间`);
  }
  return parsed.toISOString();
}

export function createTaskService(
  db: Database.Database,
  deps: TaskServiceDeps = {},
): TaskService {
  const now = deps.now ?? (() => new Date());
  const emit = (event: RealtimeEvent) => {
    deps.onEvent?.(event);
  };

  const insertTemplateStmt = db.prepare(`
    INSERT INTO task_templates (
      id, title, verification_type, focus_mode, timing_semantic,
      estimated_minutes, base_beads, grace_minutes,
      suggested_start_hhmm, latest_deadline_hhmm,
      is_daily_repeat, active, sort_order, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const selectTemplateByIdStmt = db.prepare('SELECT * FROM task_templates WHERE id = ?');
  const selectAllTemplatesStmt = db.prepare(
    'SELECT * FROM task_templates ORDER BY sort_order ASC, created_at ASC',
  );
  const selectActiveDailyTemplatesStmt = db.prepare(
    'SELECT * FROM task_templates WHERE is_daily_repeat = 1 AND active = 1 ORDER BY sort_order ASC, created_at ASC',
  );
  const updateTemplateActiveStmt = db.prepare(
    'UPDATE task_templates SET active = ? WHERE id = ?',
  );
  const deleteTemplateStmt = db.prepare('DELETE FROM task_templates WHERE id = ?');

  const insertTaskStmt = db.prepare(`
    INSERT INTO task_instances (
      id, template_id, scheduled_date, title, verification_type, focus_mode, timing_semantic,
      estimated_minutes, base_beads, grace_minutes,
      planned_start_at, latest_deadline_at, sort_order,
      status, on_time_bonus_eligible, on_time_rare_beads, unbroken_focus, buffer_used,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, 0, 1, 0, ?, ?)
  `);

  const insertDailyTaskIgnoreStmt = db.prepare(`
    INSERT OR IGNORE INTO task_instances (
      id, template_id, scheduled_date, title, verification_type, focus_mode, timing_semantic,
      estimated_minutes, base_beads, grace_minutes,
      planned_start_at, latest_deadline_at, sort_order,
      status, on_time_bonus_eligible, on_time_rare_beads, unbroken_focus, buffer_used,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, 0, 1, 0, ?, ?)
  `);

  const selectTaskByIdStmt = db.prepare('SELECT * FROM task_instances WHERE id = ?');
  const selectTasksByDateStmt = db.prepare(
    'SELECT * FROM task_instances WHERE scheduled_date = ? ORDER BY sort_order ASC, created_at ASC',
  );
  const selectPriorReworkTasksStmt = db.prepare(
    "SELECT * FROM task_instances WHERE scheduled_date < ? AND status = 'rework_required' ORDER BY scheduled_date ASC, sort_order ASC, created_at ASC",
  );
  const selectPendingReviewTasksStmt = db.prepare(
    "SELECT * FROM task_instances WHERE status = 'submitted_precredited' ORDER BY submitted_at ASC, created_at ASC",
  );
  const updateChildScheduleStmt = db.prepare(`
    UPDATE task_instances
    SET planned_start_at = ?,
        on_time_bonus_eligible = ?,
        sort_order = ?,
        prewarn_sent_at = CASE WHEN ? = 1 THEN NULL ELSE prewarn_sent_at END,
        overdue_sent_at = CASE WHEN ? = 1 THEN NULL ELSE overdue_sent_at END,
        updated_at = ?
    WHERE id = ?
  `);
  const updateParentRescheduleStmt = db.prepare(`
    UPDATE task_instances
    SET planned_start_at = ?,
        latest_deadline_at = ?,
        on_time_bonus_eligible = ?,
        prewarn_sent_at = CASE WHEN ? = 1 THEN NULL ELSE prewarn_sent_at END,
        overdue_sent_at = CASE WHEN ? = 1 THEN NULL ELSE overdue_sent_at END,
        updated_at = ?
    WHERE id = ?
  `);

  function emitTaskChanged(task: TaskInstanceDTO, timestamp: string, message: string) {
    emit({
      type: 'child_status_changed',
      timestamp,
      taskId: task.id,
      message,
      payload: { task },
    });
  }

  const runEnsureDailyTx = db.transaction((dateStr: string, timestamp: string): TaskInstanceDTO[] => {
    const templates = selectActiveDailyTemplatesStmt.all() as TaskTemplateRow[];
    const created: TaskInstanceDTO[] = [];

    for (const tpl of templates) {
      const latestDeadlineAt = parseShanghaiDateTime(dateStr, tpl.latest_deadline_hhmm).toISOString();
      const plannedStartAt = tpl.suggested_start_hhmm
        ? parseShanghaiDateTime(dateStr, tpl.suggested_start_hhmm).toISOString()
        : computeDefaultPlannedStart(latestDeadlineAt, tpl.estimated_minutes);
      const id = crypto.randomUUID();
      const info = insertDailyTaskIgnoreStmt.run(
        id,
        tpl.id,
        dateStr,
        tpl.title,
        tpl.verification_type,
        tpl.focus_mode,
        tpl.timing_semantic,
        tpl.estimated_minutes,
        tpl.base_beads,
        tpl.grace_minutes,
        plannedStartAt,
        latestDeadlineAt,
        tpl.sort_order,
        timestamp,
        timestamp,
      );
      if (info.changes > 0) {
        const row = selectTaskByIdStmt.get(id) as TaskRow;
        created.push(mapTaskRow(row));
      }
    }

    return created;
  });

  function ensureDailyInstances(dateStr: string): TaskInstanceDTO[] {
    if (!isValidDateStr(dateStr)) {
      throw new TaskError(400, '日期格式应为 YYYY-MM-DD');
    }
    const timestamp = now().toISOString();
    const created = runEnsureDailyTx(dateStr, timestamp);
    for (const task of created) {
      emitTaskChanged(task, timestamp, `已生成今日任务：${task.title}`);
    }
    return created;
  }

  function createTemplate(input: CreateTemplateInput): TaskTemplateDTO {
    const title = requireTitle(input.title);
    const verificationType = requireEnum(input.verificationType, VERIFICATION_TYPES, '验收方式');
    const focusMode = requireEnum(input.focusMode, FOCUS_MODES, '专注模式');
    const timingSemantic = requireEnum(input.timingSemantic, TIMING_SEMANTICS, '计时语义');
    const estimatedMinutes = requireInt(input.estimatedMinutes, 1, '预计时长');
    const baseBeads = requireInt(input.baseBeads, 0, '基础豆数');
    const graceMinutes = optionalInt(input.graceMinutes, 0, 10, '缓冲时长');
    const suggestedStartHhmm = optionalHhmm(input.suggestedStartHhmm, '建议开始时间');
    const latestDeadlineHhmm = requireHhmm(input.latestDeadlineHhmm, '最晚截止时间');
    const isDailyRepeat = optionalBoolean(input.isDailyRepeat, true, '是否每日重复');
    const active = optionalBoolean(input.active, true, '是否启用');
    const sortOrder = optionalInt(input.sortOrder, 0, 0, '排序值');

    if (suggestedStartHhmm) {
      const refStart = parseShanghaiDateTime('2026-01-01', suggestedStartHhmm).getTime();
      const refDeadline = parseShanghaiDateTime('2026-01-01', latestDeadlineHhmm).getTime();
      if (refStart > refDeadline) {
        throw new TaskError(400, '建议开始时间不能晚于最晚截止时间');
      }
    }

    const id = crypto.randomUUID();
    const currentNow = now();
    const createdAt = currentNow.toISOString();

    insertTemplateStmt.run(
      id,
      title,
      verificationType,
      focusMode,
      timingSemantic,
      estimatedMinutes,
      baseBeads,
      graceMinutes,
      suggestedStartHhmm,
      latestDeadlineHhmm,
      isDailyRepeat ? 1 : 0,
      active ? 1 : 0,
      sortOrder,
      createdAt,
    );

    if (isDailyRepeat && active) {
      ensureDailyInstances(getShanghaiDateStr(currentNow));
    }

    const row = selectTemplateByIdStmt.get(id) as TaskTemplateRow;
    return mapTemplateRow(row);
  }

  function listTemplates(): TaskTemplateDTO[] {
    const rows = selectAllTemplatesStmt.all() as TaskTemplateRow[];
    return rows.map(mapTemplateRow);
  }

  function toggleTemplate(id: string, active: unknown): TaskTemplateDTO {
    if (typeof active !== 'boolean') {
      throw new TaskError(400, 'active 必须是布尔值');
    }
    const existing = selectTemplateByIdStmt.get(id) as TaskTemplateRow | undefined;
    if (!existing) {
      throw new TaskError(404, '任务模板不存在');
    }
    updateTemplateActiveStmt.run(active ? 1 : 0, id);
    if (active && existing.is_daily_repeat === 1) {
      ensureDailyInstances(getShanghaiDateStr(now()));
    }
    const updated = selectTemplateByIdStmt.get(id) as TaskTemplateRow;
    return mapTemplateRow(updated);
  }

  function deleteTemplate(id: string): { deleted: true; id: string } {
    const info = deleteTemplateStmt.run(id);
    if (info.changes === 0) {
      throw new TaskError(404, '任务模板不存在');
    }
    return { deleted: true, id };
  }

  function createAdhocTask(
    input: CreateAdhocTaskInput,
    currentNow: Date = now(),
  ): TaskInstanceDTO {
    const title = requireTitle(input.title);
    const verificationType = requireEnum(input.verificationType, VERIFICATION_TYPES, '验收方式');
    const focusMode = requireEnum(input.focusMode, FOCUS_MODES, '专注模式');
    const timingSemantic = requireEnum(input.timingSemantic, TIMING_SEMANTICS, '计时语义');
    const estimatedMinutes = requireInt(input.estimatedMinutes, 1, '预计时长');
    const baseBeads = requireInt(input.baseBeads, 0, '基础豆数');
    const graceMinutes = optionalInt(input.graceMinutes, 0, 10, '缓冲时长');
    const sortOrder = optionalInt(input.sortOrder, 0, 0, '排序值');

    let explicitDate: string | undefined;
    if (input.scheduledDate !== undefined && input.scheduledDate !== null) {
      if (typeof input.scheduledDate !== 'string' || !isValidDateStr(input.scheduledDate)) {
        throw new TaskError(400, '任务日期格式应为 YYYY-MM-DD');
      }
      explicitDate = input.scheduledDate;
    }

    let scheduledDate: string;
    let latestDeadlineAt: string;
    if (input.latestDeadlineAt !== undefined && input.latestDeadlineAt !== null) {
      latestDeadlineAt = parseIsoTimestamp(input.latestDeadlineAt, '最晚截止时间');
      scheduledDate = explicitDate ?? getShanghaiDateStr(new Date(latestDeadlineAt));
    } else if (input.latestDeadlineHhmm !== undefined && input.latestDeadlineHhmm !== null) {
      scheduledDate = explicitDate ?? getShanghaiDateStr(currentNow);
      const hhmm = requireHhmm(input.latestDeadlineHhmm, '最晚截止时间');
      latestDeadlineAt = parseShanghaiDateTime(scheduledDate, hhmm).toISOString();
    } else {
      throw new TaskError(400, '请提供最晚截止时间');
    }

    let plannedStartAt: string;
    if (input.plannedStartAt !== undefined && input.plannedStartAt !== null) {
      plannedStartAt = parseIsoTimestamp(input.plannedStartAt, '计划开始时间');
    } else if (input.plannedStartHhmm !== undefined && input.plannedStartHhmm !== null) {
      const hhmm = requireHhmm(input.plannedStartHhmm, '计划开始时间');
      plannedStartAt = parseShanghaiDateTime(scheduledDate, hhmm).toISOString();
    } else {
      plannedStartAt = computeDefaultPlannedStart(latestDeadlineAt, estimatedMinutes);
    }

    if (Date.parse(plannedStartAt) > Date.parse(latestDeadlineAt)) {
      throw new TaskError(400, '计划开始时间不能晚于最晚截止时间');
    }

    const id = crypto.randomUUID();
    const timestamp = currentNow.toISOString();
    insertTaskStmt.run(
      id,
      null,
      scheduledDate,
      title,
      verificationType,
      focusMode,
      timingSemantic,
      estimatedMinutes,
      baseBeads,
      graceMinutes,
      plannedStartAt,
      latestDeadlineAt,
      sortOrder,
      timestamp,
      timestamp,
    );

    const row = selectTaskByIdStmt.get(id) as TaskRow;
    const dto = mapTaskRow(row);
    emitTaskChanged(dto, timestamp, `已派发新任务：${dto.title}`);
    return dto;
  }

  function listTodayTasks(dateStr: string = getShanghaiDateStr(now())): TodayTasksResult {
    if (!isValidDateStr(dateStr)) {
      throw new TaskError(400, '日期格式应为 YYYY-MM-DD');
    }
    if (dateStr === getShanghaiDateStr(now())) {
      ensureDailyInstances(dateStr);
    }
    const todayRows = selectTasksByDateStmt.all(dateStr) as TaskRow[];
    const reworkRows = selectPriorReworkTasksStmt.all(dateStr) as TaskRow[];
    return {
      date: dateStr,
      tasks: todayRows.map(mapTaskRow),
      reworkTasks: reworkRows.map(mapTaskRow),
    };
  }

  function listPendingReviewTasks(): TaskInstanceDTO[] {
    const rows = selectPendingReviewTasksStmt.all() as TaskRow[];
    return rows.map(mapTaskRow);
  }

  function childRescheduleTask(
    id: string,
    newPlannedStartIso: unknown,
    sortOrder: unknown,
    currentNow: Date = now(),
  ): TaskInstanceDTO {
    const row = selectTaskByIdStmt.get(id) as TaskRow | undefined;
    if (!row) {
      throw new TaskError(404, '任务不存在');
    }
    if (row.status !== 'pending' && row.status !== 'rework_required') {
      throw new TaskError(400, '当前状态不可调整计划开始时间');
    }
    if (newPlannedStartIso === undefined && sortOrder === undefined) {
      throw new TaskError(400, '请提供需要调整的开始时间或排序');
    }

    let nextPlannedStartAt = row.planned_start_at;
    let nextBonusEligible = row.on_time_bonus_eligible;
    if (newPlannedStartIso !== undefined) {
      if (typeof newPlannedStartIso !== 'string') {
        throw new TaskError(400, '计划开始时间格式无效');
      }
      const evaluation = evaluateChildReschedule(row, newPlannedStartIso, currentNow);
      if (!evaluation.allowed) {
        throw new TaskError(400, evaluation.reason ?? '无法调整计划开始时间');
      }
      nextPlannedStartAt = parseStrictIsoTimestamp(newPlannedStartIso)!.toISOString();
      nextBonusEligible = evaluation.onTimeBonusEligible ? 1 : 0;
    }

    const plannedStartChanged =
      newPlannedStartIso !== undefined && nextPlannedStartAt !== row.planned_start_at;
    const clearAlertsFlag = plannedStartChanged ? 1 : 0;
    const nextSortOrder =
      sortOrder !== undefined ? requireInt(sortOrder, 0, '排序值') : row.sort_order;
    const timestamp = currentNow.toISOString();

    updateChildScheduleStmt.run(
      nextPlannedStartAt,
      nextBonusEligible,
      nextSortOrder,
      clearAlertsFlag,
      clearAlertsFlag,
      timestamp,
      id,
    );

    const updated = selectTaskByIdStmt.get(id) as TaskRow;
    const dto = mapTaskRow(updated);
    emitTaskChanged(dto, timestamp, `孩子调整了任务计划：${dto.title}`);
    return dto;
  }

  function parentRescheduleTask(
    id: string,
    newPlannedStartIso: unknown,
    newDeadlineIso: unknown,
    resetBonusEligible?: unknown,
    currentNow: Date = now(),
  ): TaskInstanceDTO {
    const row = selectTaskByIdStmt.get(id) as TaskRow | undefined;
    if (!row) {
      throw new TaskError(404, '任务不存在');
    }
    if (
      row.status !== 'pending' &&
      row.status !== 'buffer_active' &&
      row.status !== 'rework_required'
    ) {
      throw new TaskError(400, '当前状态不可调整任务时间');
    }
    if (
      newPlannedStartIso === undefined &&
      newDeadlineIso === undefined &&
      resetBonusEligible !== true
    ) {
      throw new TaskError(400, '请提供需要调整的开始时间或最晚截止时间');
    }
    if (resetBonusEligible !== undefined && typeof resetBonusEligible !== 'boolean') {
      throw new TaskError(400, 'resetBonusEligible 必须是布尔值');
    }

    const nextPlannedStartAt =
      newPlannedStartIso !== undefined
        ? parseIsoTimestamp(newPlannedStartIso, '计划开始时间')
        : row.planned_start_at;
    const nextDeadlineAt =
      newDeadlineIso !== undefined
        ? parseIsoTimestamp(newDeadlineIso, '最晚截止时间')
        : row.latest_deadline_at;

    if (Date.parse(nextPlannedStartAt) > Date.parse(nextDeadlineAt)) {
      throw new TaskError(400, '计划开始时间不能晚于最晚截止时间');
    }

    const plannedStartChanged =
      newPlannedStartIso !== undefined && nextPlannedStartAt !== row.planned_start_at;
    const clearAlertsFlag = plannedStartChanged ? 1 : 0;
    const nextBonusEligible =
      resetBonusEligible === true
        ? 1
        : resetBonusEligible === false
          ? 0
          : plannedStartChanged
            ? 1
            : row.on_time_bonus_eligible;

    const timestamp = currentNow.toISOString();
    updateParentRescheduleStmt.run(
      nextPlannedStartAt,
      nextDeadlineAt,
      nextBonusEligible,
      clearAlertsFlag,
      clearAlertsFlag,
      timestamp,
      id,
    );

    const updated = selectTaskByIdStmt.get(id) as TaskRow;
    const dto = mapTaskRow(updated);
    emitTaskChanged(dto, timestamp, `家长调整了任务时间：${dto.title}`);
    return dto;
  }

  return {
    createTemplate,
    listTemplates,
    toggleTemplate,
    deleteTemplate,
    createAdhocTask,
    listTodayTasks,
    listPendingReviewTasks,
    childRescheduleTask,
    parentRescheduleTask,
    ensureDailyInstances,
  };
}
