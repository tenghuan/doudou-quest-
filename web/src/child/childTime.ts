import type { FocusMode, TaskInstanceDTO, VerificationType } from '@doudou/shared';

export const SHANGHAI_TIME_ZONE = 'Asia/Shanghai';
export const LOCK_WINDOW_MS = 30 * 60 * 1000;
export const ON_TIME_TIER1_MS = 5 * 60 * 1000;
export const ON_TIME_TIER2_MS = 15 * 60 * 1000;

export const VERIFICATION_LABELS: Record<VerificationType, string> = {
  quality_review: '拍照抽检',
  habit_checkin: '习惯打卡',
  screen_time_screenshot: '屏幕时长',
};

export const FOCUS_MODE_LABELS: Record<FocusMode, string> = {
  desktop_companion: '桌前陪伴',
  offscreen_timer: '离屏计时',
};

const shanghaiHhmmFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: SHANGHAI_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function formatShanghaiHhmm(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '--:--';
  }
  const parts = shanghaiHhmmFormatter.formatToParts(date);
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour === '24' ? '00' : hour}:${minute}`;
}

export function formatShanghaiDateLabel(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    return dateStr;
  }
  return `${Number(match[2])}月${Number(match[3])}日`;
}

export function isValidHhmm(hhmm: string): boolean {
  return HHMM_RE.test(hhmm);
}

export function buildShanghaiIso(dateStr: string, hhmm: string): string {
  return `${dateStr}T${hhmm}:00+08:00`;
}

export interface RareBeadDecayState {
  bonus: 0 | 1 | 2;
  label: string;
  tone: 'gold' | 'amber' | 'muted';
}

export function computeLiveRareBeadDecay(
  task: Pick<TaskInstanceDTO, 'plannedStartAt' | 'onTimeBonusEligible'>,
  nowMs: number,
): RareBeadDecayState {
  if (!task.onTimeBonusEligible) {
    return { bonus: 0, label: '基础豆保留', tone: 'muted' };
  }
  const plannedMs = Date.parse(task.plannedStartAt);
  if (Number.isNaN(plannedMs)) {
    return { bonus: 0, label: '基础豆保留', tone: 'muted' };
  }
  const delayMs = nowMs - plannedMs;
  if (delayMs <= ON_TIME_TIER1_MS) {
    return { bonus: 2, label: '+2 闪光豆', tone: 'gold' };
  }
  if (delayMs <= ON_TIME_TIER2_MS) {
    return { bonus: 1, label: '+1 闪光豆', tone: 'amber' };
  }
  return { bonus: 0, label: '基础豆保留', tone: 'muted' };
}

export function isInLockWindow(
  task: Pick<TaskInstanceDTO, 'plannedStartAt'>,
  nowMs: number,
): boolean {
  const plannedMs = Date.parse(task.plannedStartAt);
  if (Number.isNaN(plannedMs)) {
    return false;
  }
  return nowMs > plannedMs - LOCK_WINDOW_MS;
}

export function isTaskOverdue(
  task: TaskInstanceDTO,
  nowMs: number,
  overdueTaskIds?: ReadonlySet<string>,
): boolean {
  if (task.status === 'buffer_active') {
    return true;
  }
  if (task.status !== 'pending') {
    return false;
  }
  if (overdueTaskIds?.has(task.id)) {
    return true;
  }
  const maybeOverdueSentAt = (task as TaskInstanceDTO & { overdueSentAt?: string | null })
    .overdueSentAt;
  if (maybeOverdueSentAt != null) {
    return true;
  }
  const plannedMs = Date.parse(task.plannedStartAt);
  if (Number.isNaN(plannedMs)) {
    return false;
  }
  return nowMs >= plannedMs + task.graceMinutes * 60_000;
}

export function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
