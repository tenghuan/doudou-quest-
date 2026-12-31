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
  desktop_companion: '防切出（纸质作业/阅读）',
  offscreen_timer: '允许切后台/离屏（iPad内App/运动）',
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
  overdueEntries?: ReadonlySet<string> | ReadonlyMap<string, string | null>,
): boolean {
  if (task.status === 'buffer_active') {
    return true;
  }
  if (task.status !== 'pending') {
    return false;
  }
  if (overdueEntries) {
    if (overdueEntries instanceof Map || ('get' in overdueEntries && typeof overdueEntries.get === 'function')) {
      const map = overdueEntries as ReadonlyMap<string, string | null>;
      if (map.has(task.id)) {
        const recordedStart = map.get(task.id);
        if (recordedStart === null || recordedStart === task.plannedStartAt) {
          return true;
        }
      }
    } else if ((overdueEntries as ReadonlySet<string>).has(task.id)) {
      return true;
    }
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

export function computeReorderUpdates(
  regularTasks: TaskInstanceDTO[],
  taskId: string,
  direction: 'up' | 'down',
): Array<{ id: string; sortOrder: number }> {
  const pendingIndices: number[] = [];
  regularTasks.forEach((task, index) => {
    if (task.status === 'pending') {
      pendingIndices.push(index);
    }
  });

  const pendingPos = pendingIndices.findIndex((idx) => regularTasks[idx].id === taskId);
  if (pendingPos === -1) {
    return [];
  }
  const targetPendingPos = direction === 'up' ? pendingPos - 1 : pendingPos + 1;
  if (targetPendingPos < 0 || targetPendingPos >= pendingIndices.length) {
    return [];
  }

  const currentIdx = pendingIndices[pendingPos];
  const neighborIdx = pendingIndices[targetPendingPos];
  const current = regularTasks[currentIdx];
  const neighbor = regularTasks[neighborIdx];

  const nextRegular = [...regularTasks];
  nextRegular[currentIdx] = neighbor;
  nextRegular[neighborIdx] = current;

  // Fast path: if simply swapping sortOrder yields the exact desired order, emit only 2 updates
  if (current.sortOrder !== neighbor.sortOrder) {
    const simulatedOrder = new Map<string, number>([
      [current.id, neighbor.sortOrder],
      [neighbor.id, current.sortOrder],
    ]);
    const sortedAfterSwap = [...regularTasks].sort((a, b) => {
      const orderA = simulatedOrder.get(a.id) ?? a.sortOrder;
      const orderB = simulatedOrder.get(b.id) ?? b.sortOrder;
      if (orderA !== orderB) {
        return orderA - orderB;
      }
      return a.createdAt.localeCompare(b.createdAt);
    });
    const matches = sortedAfterSwap.every((item, idx) => item.id === nextRegular[idx].id);
    if (matches) {
      return [
        { id: current.id, sortOrder: neighbor.sortOrder },
        { id: neighbor.id, sortOrder: current.sortOrder },
      ];
    }
  }

  // Segment-based normalization: preserve fixed (non-pending) task sortOrder positions
  const assigned = new Map<string, number>();
  let segStart = 0;
  let prevFixedOrder = -1;

  const assignSegment = (endIdx: number, nextFixedOrder: number) => {
    const segmentPending: TaskInstanceDTO[] = [];
    for (let i = segStart; i < endIdx; i += 1) {
      if (nextRegular[i].status === 'pending') {
        segmentPending.push(nextRegular[i]);
      }
    }
    if (segmentPending.length === 0) {
      return;
    }
    const strictStart = prevFixedOrder < 0 ? 0 : prevFixedOrder + 1;
    const fitsBeforeNext =
      !Number.isFinite(nextFixedOrder) ||
      nextFixedOrder - strictStart >= segmentPending.length;
    const base = fitsBeforeNext ? strictStart : Math.max(0, prevFixedOrder);
    segmentPending.forEach((item, offset) => {
      assigned.set(item.id, base + offset);
    });
  };

  for (let i = 0; i < nextRegular.length; i += 1) {
    const item = nextRegular[i];
    if (item.status !== 'pending') {
      assignSegment(i, item.sortOrder);
      prevFixedOrder = Math.max(prevFixedOrder, item.sortOrder);
      segStart = i + 1;
    }
  }
  assignSegment(nextRegular.length, Number.POSITIVE_INFINITY);

  // Guarantee monotonic order across all pending tasks if tight fixed slots caused overlap
  let lastPendingOrder = -1;
  for (const item of nextRegular) {
    if (item.status === 'pending') {
      const candidate = assigned.get(item.id) ?? item.sortOrder;
      const finalOrder = Math.max(candidate, lastPendingOrder + 1);
      assigned.set(item.id, finalOrder);
      lastPendingOrder = finalOrder;
    }
  }

  const updates: Array<{ id: string; sortOrder: number }> = [];
  for (const item of nextRegular) {
    if (item.status !== 'pending') {
      continue;
    }
    const nextOrder = assigned.get(item.id);
    if (nextOrder !== undefined && nextOrder !== item.sortOrder) {
      updates.push({ id: item.id, sortOrder: nextOrder });
    }
  }
  return updates;
}

export function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
