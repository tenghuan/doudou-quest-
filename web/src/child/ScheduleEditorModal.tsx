import { useEffect, useId, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Clock, X } from 'lucide-react';
import type { TaskInstanceDTO } from '@doudou/shared';
import {
  buildShanghaiIso,
  formatShanghaiHhmm,
  isInLockWindow,
  isValidHhmm,
} from './childTime';

export interface ScheduleEditorModalProps {
  task: TaskInstanceDTO;
  nowMs: number;
  onClose: () => void;
  onSave: (taskId: string, plannedStartIso: string) => Promise<void>;
}

const LOCK_WARNING_COPY =
  '距离计划开始不足 30 分钟，往后推迟会取消本次「准点闪光豆」加成（基础拼豆仍保留）。如需家里临时改期可让家长端调整。';

export function ScheduleEditorModal({
  task,
  nowMs,
  onClose,
  onSave,
}: ScheduleEditorModalProps) {
  const inputId = useId();
  const [hhmm, setHhmm] = useState(() => formatShanghaiHhmm(task.plannedStartAt));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const deadlineHhmm = formatShanghaiHhmm(task.latestDeadlineAt);
  const currentStartMs = Date.parse(task.plannedStartAt);
  const deadlineMs = Date.parse(task.latestDeadlineAt);
  const validFormat = isValidHhmm(hhmm);
  const candidateIso = validFormat ? buildShanghaiIso(task.scheduledDate, hhmm) : null;
  const candidateMs = candidateIso ? Date.parse(candidateIso) : NaN;
  const isPastDeadline = validFormat && !Number.isNaN(candidateMs) && candidateMs > deadlineMs;
  const isPostponing = validFormat && !Number.isNaN(candidateMs) && candidateMs > currentStartMs;
  const inLockWindow = isInLockWindow(task, nowMs);
  const showLockWarning = task.onTimeBonusEligible && inLockWindow && isPostponing && !isPastDeadline;
  const showBonusSafe =
    task.onTimeBonusEligible && validFormat && !isPastDeadline && !isPostponing;

  const canSubmit = validFormat && !isPastDeadline && !saving;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!candidateIso || !canSubmit) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(task.id, candidateIso);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '调整时间失败，请稍后重试。');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`调整计划开始时间：${task.title}`}
        className="paper-card w-full max-w-md space-y-5 p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-ink-muted">调整计划开始时间</p>
            <h2 className="mt-0.5 text-lg font-semibold text-ink">{task.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-line bg-cream text-ink-muted transition hover:bg-cream-deep"
          >
            <X className="h-4 w-4" />
            <span className="sr-only">关闭</span>
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-2">
            <label htmlFor={inputId} className="block text-sm font-medium text-ink">
              新的开始时间
            </label>
            <div className="flex items-center gap-3">
              <div className="relative flex-1">
                <Clock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  id={inputId}
                  type="time"
                  value={hhmm}
                  onChange={(e) => {
                    setHhmm(e.target.value);
                    setError(null);
                  }}
                  className="min-h-[44px] w-full rounded-2xl border border-line bg-cream/60 pr-4 pl-10 text-base font-medium tabular-nums text-ink outline-none focus:border-lavender-deep focus:bg-paper"
                />
              </div>
              <span className="shrink-0 text-xs text-ink-muted">最晚 {deadlineHhmm}</span>
            </div>
            <p className="text-xs text-ink-muted">
              当前计划：{formatShanghaiHhmm(task.plannedStartAt)}（北京时间）
            </p>
          </div>

          {!validFormat ? (
            <div className="flex items-start gap-2 rounded-2xl border border-amber-soft-deep/60 bg-amber-soft/45 px-3.5 py-2.5 text-xs text-ink">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-soft-deep" />
              <span>请选择有效的开始时间（HH:mm）。</span>
            </div>
          ) : null}

          {isPastDeadline ? (
            <div className="flex items-start gap-2 rounded-2xl border border-blush-deep/80 bg-blush/40 px-3.5 py-2.5 text-xs text-ink">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-blush-deep" />
              <span>计划开始时间不能晚于最晚截止时间（{deadlineHhmm}）。</span>
            </div>
          ) : null}

          {showLockWarning ? (
            <div className="flex items-start gap-2 rounded-2xl border border-amber-soft-deep/70 bg-amber-soft/60 px-3.5 py-3 text-xs leading-relaxed text-ink">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-soft-deep" />
              <span>{LOCK_WARNING_COPY}</span>
            </div>
          ) : null}

          {showBonusSafe ? (
            <div className="flex items-start gap-2 rounded-2xl border border-mint-deep/50 bg-mint/45 px-3.5 py-2.5 text-xs leading-relaxed text-ink">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-mint-deep" />
              <span>
                {candidateMs < currentStartMs
                  ? '提前开始会完整保留「准点闪光豆」加成，很棒的安排！'
                  : '保持在当前计划内，会完整保留「准点闪光豆」加成。'}
              </span>
            </div>
          ) : null}

          {!task.onTimeBonusEligible && validFormat && !isPastDeadline ? (
            <p className="rounded-2xl bg-cream-deep/70 px-3.5 py-2.5 text-xs text-ink-muted">
              本次任务的基础拼豆仍会完整保留，选个舒服的时间完成就好。
            </p>
          ) : null}

          {error ? (
            <p className="rounded-2xl bg-blush/45 px-3.5 py-2.5 text-xs text-ink">{error}</p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-line bg-paper px-5 text-sm font-medium text-ink-muted transition hover:bg-cream-deep"
            >
              先不调了
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-lavender px-5 text-sm font-semibold text-ink transition hover:bg-lavender-deep/55 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? '保存中...' : '保存新时间'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
