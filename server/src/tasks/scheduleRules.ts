import type {
  FocusMode,
  TaskConflictDTO,
  TaskStatus,
  TimingSemantic,
  VerificationType,
} from '@doudou/shared';

export const SHANGHAI_TIME_ZONE = 'Asia/Shanghai';
export const LOCK_WINDOW_MS = 30 * 60 * 1000;
export const DEFAULT_LEAD_MINUTES = 60;
export const PAST_START_GRACE_MS = 5 * 60 * 1000;

const DATE_STR_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const STRICT_ISO_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|([+-])(\d{2}):(\d{2}))$/;

const shanghaiDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SHANGHAI_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export interface TaskTemplateRow {
  id: string;
  title: string;
  verification_type: VerificationType;
  focus_mode: FocusMode;
  timing_semantic: TimingSemantic;
  estimated_minutes: number;
  base_beads: number;
  grace_minutes: number;
  suggested_start_hhmm: string | null;
  latest_deadline_hhmm: string;
  is_daily_repeat: number;
  active: number;
  sort_order: number;
  attachments_json?: string | null;
  created_at: string;
}

export interface TaskRow {
  id: string;
  template_id: string | null;
  scheduled_date: string;
  title: string;
  verification_type: VerificationType;
  focus_mode: FocusMode;
  timing_semantic: TimingSemantic;
  estimated_minutes: number;
  base_beads: number;
  grace_minutes: number;
  planned_start_at: string;
  latest_deadline_at: string;
  sort_order: number;
  status: TaskStatus;
  on_time_bonus_eligible: number;
  on_time_rare_beads: number;
  unbroken_focus: number;
  buffer_used: number;
  buffer_expires_at: string | null;
  submitted_image_url: string | null;
  submitted_image_urls_json: string | null;
  attachments_json?: string | null;
  submitted_note: string | null;
  submitted_at: string | null;
  approved_at: string | null;
  rework_reason: string | null;
  precredited_base_beads: number;
  precredited_rare_beads: number;
  precredited_wish_points: number;
  rolled_back_wish_points: number;
  prewarn_sent_at: string | null;
  overdue_sent_at: string | null;
  buffer_expired_sent_at: string | null;
  offscreen_done_sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChildRescheduleEvaluation {
  allowed: boolean;
  reason?: string;
  onTimeBonusEligible: boolean;
}

export function isValidDateStr(dateStr: string): boolean {
  if (!DATE_STR_RE.test(dateStr)) {
    return false;
  }
  const probe = new Date(`${dateStr}T12:00:00+08:00`);
  if (Number.isNaN(probe.getTime())) {
    return false;
  }
  return getShanghaiDateStr(probe) === dateStr;
}

export function isValidHhmm(hhmm: string): boolean {
  return HHMM_RE.test(hhmm);
}

export function getShanghaiDateStr(now: Date): string {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new Error('无效的时间对象');
  }
  const parts = shanghaiDateFormatter.formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (!year || !month || !day) {
    throw new Error('无法格式化上海时区日期');
  }
  return `${year}-${month}-${day}`;
}

export function parseShanghaiDateTime(dateStr: string, hhmm: string): Date {
  if (!isValidDateStr(dateStr)) {
    throw new Error(`无效的日期格式: ${dateStr}`);
  }
  if (!isValidHhmm(hhmm)) {
    throw new Error(`无效的时间格式: ${hhmm}`);
  }
  const parsed = new Date(`${dateStr}T${hhmm}:00+08:00`);
  if (Number.isNaN(parsed.getTime()) || getShanghaiDateStr(parsed) !== dateStr) {
    throw new Error(`无法解析上海时区时间: ${dateStr} ${hhmm}`);
  }
  return parsed;
}

export function parseStrictIsoTimestamp(value: string): Date | null {
  const trimmed = value.trim();
  const match = STRICT_ISO_RE.exec(trimmed);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] !== undefined ? Number(match[6]) : 0;
  const tz = match[7];

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  if (tz !== 'Z') {
    const offsetHour = Number(match[9]);
    const offsetMinute = Number(match[10]);
    if (offsetHour > 23 || offsetMinute > 59) {
      return null;
    }
  }

  const calendarCheck = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function computeDefaultPlannedStart(
  latestDeadlineIso: string,
  estimatedMinutes: number,
): string {
  const deadline = parseStrictIsoTimestamp(latestDeadlineIso);
  if (!deadline) {
    throw new Error(`无效的最晚截止时间: ${latestDeadlineIso}`);
  }
  if (!Number.isFinite(estimatedMinutes) || estimatedMinutes < 0) {
    throw new Error(`无效的预计时长: ${estimatedMinutes}`);
  }
  const leadMs = (estimatedMinutes + DEFAULT_LEAD_MINUTES) * 60 * 1000;
  return new Date(deadline.getTime() - leadMs).toISOString();
}

export function evaluateChildReschedule(
  task: Pick<TaskRow, 'planned_start_at' | 'latest_deadline_at' | 'on_time_bonus_eligible'>,
  newPlannedStartIso: string,
  now: Date,
): ChildRescheduleEvaluation {
  const existingEligible = Boolean(task.on_time_bonus_eligible);
  const newStart = parseStrictIsoTimestamp(newPlannedStartIso);
  if (!newStart) {
    return {
      allowed: false,
      reason: '计划开始时间格式无效，须为包含时区的 ISO-8601 时间',
      onTimeBonusEligible: existingEligible,
    };
  }

  const currentStart = parseStrictIsoTimestamp(task.planned_start_at);
  const latestDeadline = parseStrictIsoTimestamp(task.latest_deadline_at);
  const nowMs = now.getTime();
  if (!currentStart || !latestDeadline || Number.isNaN(nowMs)) {
    return {
      allowed: false,
      reason: '任务时间信息异常，无法调整',
      onTimeBonusEligible: existingEligible,
    };
  }

  const newStartMs = newStart.getTime();
  const currentStartMs = currentStart.getTime();
  const latestDeadlineMs = latestDeadline.getTime();

  if (newStartMs > latestDeadlineMs) {
    return {
      allowed: false,
      reason: '计划开始时间不能晚于最晚截止时间',
      onTimeBonusEligible: existingEligible,
    };
  }

  const inLockWindow = nowMs > currentStartMs - LOCK_WINDOW_MS;
  if (inLockWindow && newStartMs > currentStartMs) {
    return {
      allowed: true,
      onTimeBonusEligible: false,
    };
  }

  return {
    allowed: true,
    onTimeBonusEligible: existingEligible,
  };
}

export function findConflictingTasks(
  existingTasks: ReadonlyArray<
    Pick<TaskRow, 'id' | 'title' | 'planned_start_at' | 'estimated_minutes' | 'status' | 'verification_type'>
  >,
  candidateStartIso: string,
  candidateEstimatedMinutes: number,
  excludeId?: string,
): TaskConflictDTO[] {
  const candidateStart = parseStrictIsoTimestamp(candidateStartIso);
  if (!candidateStart || !Number.isFinite(candidateEstimatedMinutes) || candidateEstimatedMinutes <= 0) {
    return [];
  }
  const candStartMs = candidateStart.getTime();
  const candEndMs = candStartMs + candidateEstimatedMinutes * 60 * 1000;

  const activeStatuses = new Set<TaskStatus>([
    'pending',
    'buffer_active',
    'focusing',
    'focus_paused',
  ]);
  const conflicts: TaskConflictDTO[] = [];

  for (const row of existingTasks) {
    if (excludeId && row.id === excludeId) {
      continue;
    }
    if (!activeStatuses.has(row.status)) {
      continue;
    }
    if (row.verification_type === 'screen_time_screenshot') {
      continue;
    }
    const rowStart = parseStrictIsoTimestamp(row.planned_start_at);
    if (!rowStart) {
      continue;
    }
    const rowStartMs = rowStart.getTime();
    const rowEndMs = rowStartMs + Math.max(1, row.estimated_minutes) * 60 * 1000;
    if (candStartMs < rowEndMs && rowStartMs < candEndMs) {
      conflicts.push({
        id: row.id,
        title: row.title,
        plannedStartAt: row.planned_start_at,
        estimatedMinutes: row.estimated_minutes,
      });
    }
  }

  return conflicts;
}
