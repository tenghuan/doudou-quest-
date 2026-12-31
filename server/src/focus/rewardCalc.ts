import { parseStrictIsoTimestamp } from '../tasks/scheduleRules';

export const ON_TIME_TIER1_MS = 5 * 60 * 1000;
export const ON_TIME_TIER2_MS = 15 * 60 * 1000;

export interface TaskReward {
  baseBeads: number;
  rareBeads: number;
  wishPoints: number;
}

export function calculateOnTimeRareBeads(
  plannedStartIso: string,
  actualStartIso: string,
  eligible: boolean,
): number {
  if (!eligible) {
    return 0;
  }
  const planned = parseStrictIsoTimestamp(plannedStartIso);
  const actual = parseStrictIsoTimestamp(actualStartIso);
  if (!planned || !actual) {
    throw new Error('无效的 ISO-8601 时间戳');
  }
  const delayMs = actual.getTime() - planned.getTime();
  if (delayMs <= ON_TIME_TIER1_MS) {
    return 2;
  }
  if (delayMs <= ON_TIME_TIER2_MS) {
    return 1;
  }
  return 0;
}

export function calculateTaskReward(
  baseBeads: number,
  onTimeRare: number,
  unbrokenFocus: boolean,
): TaskReward {
  if (!Number.isInteger(baseBeads) || baseBeads < 0) {
    throw new Error('基础豆数必须是大于等于 0 的整数');
  }
  if (!Number.isInteger(onTimeRare) || onTimeRare < 0) {
    throw new Error('准时稀有豆必须是大于等于 0 的整数');
  }
  const rareBeads = onTimeRare + (unbrokenFocus ? 1 : 0);
  const wishPoints = baseBeads * 1 + rareBeads * 2;
  return { baseBeads, rareBeads, wishPoints };
}
