import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  Heart,
  Loader2,
  OctagonX,
  PauseCircle,
  RefreshCw,
  Send,
  Sparkles,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import type { TaskInstanceDTO, TaskStatus } from '@doudou/shared';
import { CommentThread } from '../components/CommentThread';
import { TaskAttachmentsView } from '../components/TaskAttachmentsView';
import { api } from '../lib/api';
import {
  FOCUS_MODE_LABELS,
  VERIFICATION_LABELS,
  buildShanghaiIso,
  formatCountdown,
  formatShanghaiDateLabel,
  formatShanghaiHhmm,
  isTaskOverdue,
  isValidHhmm,
} from '../child/childTime';
import { useParentAuth } from './ParentAuthGate';
import { useParentRealtime } from './ParentLayout';

const PRAISE_PRESETS = [
  '今天准点开动太棒了！',
  '专注力在线👍',
  '写得很认真，继续保持',
] as const;

const NUDGE_PRESETS = [
  '到点啦，准备收尾开动吧~',
  '需要家长帮忙一起看题吗？',
] as const;

const STATUS_META: Record<TaskStatus, { label: string; className: string }> = {
  pending: { label: '待开始', className: 'bg-cream-deep text-ink-muted' },
  buffer_active: { label: '3 分钟缓冲', className: 'bg-amber-soft/85 text-ink' },
  focusing: { label: '专注中', className: 'bg-mint/85 text-ink' },
  focus_paused: { label: '已暂停', className: 'bg-amber-soft text-ink' },
  submitted_precredited: { label: '待验收', className: 'bg-blush/75 text-ink' },
  rework_required: { label: '待补充', className: 'bg-amber-soft text-ink' },
  completed: { label: '已完成', className: 'bg-mint/65 text-ink' },
  missed: { label: '已过期', className: 'bg-cream-deep text-ink-muted' },
};

function generatePraiseId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `praise-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function addMinutesHhmm(hhmm: string, minutesToAdd: number): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  if (!match) {
    return hhmm;
  }
  const total = Math.min(23 * 60 + 59, Number(match[1]) * 60 + Number(match[2]) + minutesToAdd);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

interface RescheduleModalProps {
  task: TaskInstanceDTO;
  onClose: () => void;
  onSave: (
    taskId: string,
    payload: { plannedStartAt: string; latestDeadlineAt: string; resetBonusEligible: boolean },
  ) => Promise<void>;
}

function ParentRescheduleModal({ task, onClose, onSave }: RescheduleModalProps) {
  const startId = useId();
  const deadlineId = useId();
  const keepBonusId = useId();

  const [plannedHhmm, setPlannedHhmm] = useState(() => formatShanghaiHhmm(task.plannedStartAt));
  const [deadlineHhmm, setDeadlineHhmm] = useState(() => formatShanghaiHhmm(task.latestDeadlineAt));
  const [resetBonusEligible, setResetBonusEligible] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  const bumpMinutes = (delta: number) => {
    setPlannedHhmm((prev) => addMinutesHhmm(prev, delta));
    setDeadlineHhmm((prev) => addMinutesHhmm(prev, delta));
    setError(null);
  };

  const handleSubmit = async () => {
    if (saving) {
      return;
    }
    if (!isValidHhmm(plannedHhmm) || !isValidHhmm(deadlineHhmm)) {
      setError('请选择有效的开始和截止时间');
      return;
    }
    const plannedIso = buildShanghaiIso(task.scheduledDate, plannedHhmm);
    const deadlineIso = buildShanghaiIso(task.scheduledDate, deadlineHhmm);
    if (Date.parse(plannedIso) > Date.parse(deadlineIso)) {
      setError('计划开始时间不能晚于最晚截止时间');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave(task.id, {
        plannedStartAt: plannedIso,
        latestDeadlineAt: deadlineIso,
        resetBonusEligible,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '调整时间失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-3 backdrop-blur-[2px] sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="顺延 / 调整时间"
        className="paper-card w-full max-w-md space-y-4 p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">顺延 / 调整时间</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              {task.title} · {formatShanghaiDateLabel(task.scheduledDate)}
            </p>
          </div>
          <button
            type="button"
            aria-label="关闭弹窗"
            disabled={saving}
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-line bg-cream text-ink-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => bumpMinutes(30)}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full border border-line bg-cream text-xs font-medium text-ink transition hover:bg-cream-deep"
          >
            整体顺延 +30 分钟
          </button>
          <button
            type="button"
            onClick={() => bumpMinutes(60)}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full border border-line bg-cream text-xs font-medium text-ink transition hover:bg-cream-deep"
          >
            整体顺延 +60 分钟
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor={startId} className="block text-xs font-medium text-ink">
              新的计划开始时间
            </label>
            <input
              id={startId}
              type="time"
              value={plannedHhmm}
              onChange={(e) => {
                setPlannedHhmm(e.target.value);
                if (error) setError(null);
              }}
              className="min-h-[46px] w-full rounded-2xl border border-line bg-cream/70 px-3 text-sm tabular-nums text-ink focus:border-lavender-deep focus:bg-paper focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={deadlineId} className="block text-xs font-medium text-ink">
              新的最晚截止时间
            </label>
            <input
              id={deadlineId}
              type="time"
              value={deadlineHhmm}
              onChange={(e) => {
                setDeadlineHhmm(e.target.value);
                if (error) setError(null);
              }}
              className="min-h-[46px] w-full rounded-2xl border border-line bg-cream/70 px-3 text-sm tabular-nums text-ink focus:border-lavender-deep focus:bg-paper focus:outline-none"
            />
          </div>
        </div>

        <label
          htmlFor={keepBonusId}
          className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-2xl bg-mint/30 px-3.5 py-2 text-xs text-ink"
        >
          <input
            id={keepBonusId}
            type="checkbox"
            checked={resetBonusEligible}
            onChange={(e) => setResetBonusEligible(e.target.checked)}
            className="h-4 w-4 accent-[#8fbca9]"
          />
          <span>保留「准点闪光豆」加成（适用于家里临时外出/调整）</span>
        </label>

        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-amber-soft-deep/60 bg-amber-soft/40 px-3 py-2 text-xs text-ink"
          >
            {error}
          </p>
        ) : null}

        <div className="flex gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="inline-flex min-h-[46px] flex-1 items-center justify-center rounded-full border border-line bg-paper text-sm text-ink-muted"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit()}
            className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-full bg-mint text-sm font-semibold text-ink transition hover:bg-mint-deep/60 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>确认调整</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function LiveDashboardPage() {
  const { token } = useParentAuth();
  const { refreshTick, liveStatus, refreshAll } = useParentRealtime();
  const customPraiseInputId = useId();

  const [todayDate, setTodayDate] = useState('');
  const [tasks, setTasks] = useState<TaskInstanceDTO[]>([]);
  const [reworkTasks, setReworkTasks] = useState<TaskInstanceDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [elapsedSyncedAtMs, setElapsedSyncedAtMs] = useState(() => Date.now());

  const [customPraise, setCustomPraise] = useState('');
  const [praiseBusy, setPraiseBusy] = useState(false);
  const [nudgeBusyId, setNudgeBusyId] = useState<string | null>(null);
  const [openNudgeTaskId, setOpenNudgeTaskId] = useState<string | null>(null);
  const [openPraiseTaskId, setOpenPraiseTaskId] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<TaskInstanceDTO | null>(null);
  const [forceStopTarget, setForceStopTarget] = useState<TaskInstanceDTO | null>(null);
  const [withdrawTarget, setWithdrawTarget] = useState<TaskInstanceDTO | null>(null);
  const [controlBusy, setControlBusy] = useState(false);

  const praisingRef = useRef(false);
  const pendingPraiseRef = useRef<{ key: string; id: string } | null>(null);

  const loadTasks = useCallback(async (isInitial = false) => {
    if (isInitial) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await api.getTodayTasks();
      setTodayDate(res.date);
      setTasks(res.tasks);
      setReworkTasks(res.reworkTasks);
      setNowMs(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载今日任务失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTasks(true);
  }, [loadTasks]);

  useEffect(() => {
    if (refreshTick > 0) {
      void loadTasks(false);
    }
  }, [refreshTick, loadTasks]);

  useEffect(() => {
    setElapsedSyncedAtMs(Date.now());
  }, [liveStatus?.updatedAt, liveStatus?.elapsedSeconds, liveStatus?.state]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!forceStopTarget && !withdrawTarget) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !controlBusy) {
        setForceStopTarget(null);
        setWithdrawTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [forceStopTarget, withdrawTarget, controlBusy]);

  const combinedReworkTasks = useMemo(() => {
    const map = new Map<string, TaskInstanceDTO>();
    for (const item of reworkTasks) {
      map.set(item.id, item);
    }
    for (const item of tasks) {
      if (item.status === 'rework_required') {
        map.set(item.id, item);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  }, [reworkTasks, tasks]);

  const overnightRework = useMemo(
    () => combinedReworkTasks.filter((t) => todayDate === '' || t.scheduledDate !== todayDate),
    [combinedReworkTasks, todayDate],
  );

  const sortedTodayTasks = useMemo(
    () =>
      [...tasks].sort((a, b) => {
        if (a.sortOrder !== b.sortOrder) {
          return a.sortOrder - b.sortOrder;
        }
        return a.createdAt.localeCompare(b.createdAt);
      }),
    [tasks],
  );

  const overdueTodayCount = useMemo(
    () => tasks.filter((t) => t.status === 'pending' && isTaskOverdue(t, nowMs)).length,
    [tasks, nowMs],
  );

  const activeTask = liveStatus?.activeTask ?? null;
  const liveState = liveStatus?.state ?? 'idle';

  const liveElapsedSeconds = useMemo(() => {
    const base = liveStatus?.elapsedSeconds ?? 0;
    if (liveState !== 'focusing') {
      return base;
    }
    return base + Math.max(0, Math.floor((nowMs - elapsedSyncedAtMs) / 1000));
  }, [liveStatus?.elapsedSeconds, liveState, nowMs, elapsedSyncedAtMs]);

  const liveElapsedMinutes = Math.floor(liveElapsedSeconds / 60);

  const completedTodayCount =
    liveStatus?.completedTodayCount ?? tasks.filter((t) => t.status === 'completed').length;
  const totalTodayCount = liveStatus?.totalTodayCount ?? tasks.length;
  const pendingReviewCount = liveStatus?.pendingReviewCount ?? 0;
  const reworkCount = Math.max(liveStatus?.reworkCount ?? 0, combinedReworkTasks.length);

  // 顶部快捷点赞默认指向当前活跃任务，否则指向最新待验收/已完成或第一项任务
  const quickPraiseTarget = useMemo(() => {
    if (activeTask) {
      return activeTask;
    }
    return (
      sortedTodayTasks.find((t) => t.status === 'submitted_precredited') ??
      sortedTodayTasks.find((t) => t.status === 'completed') ??
      sortedTodayTasks[0] ??
      null
    );
  }, [activeTask, sortedTodayTasks]);

  const getStablePraiseId = (taskId: string, message: string): string => {
    const key = `${taskId}::${message}`;
    if (pendingPraiseRef.current && pendingPraiseRef.current.key === key) {
      return pendingPraiseRef.current.id;
    }
    const id = generatePraiseId();
    pendingPraiseRef.current = { key, id };
    return id;
  };

  const handlePraise = async (taskId: string, rawMessage: string) => {
    if (praisingRef.current) {
      return;
    }
    const message = rawMessage.trim();
    if (!message) {
      setError('请先写一句温暖的夸夸再发送哦');
      return;
    }

    praisingRef.current = true;
    setPraiseBusy(true);
    setError(null);
    setFeedback(null);
    const praiseId = getStablePraiseId(taskId, message);

    try {
      const res = await api.praiseTask(token, taskId, { message, praiseId });
      pendingPraiseRef.current = null;
      setCustomPraise('');
      setOpenPraiseTaskId(null);
      setFeedback(
        res.praiseGranted
          ? `已送出「${res.message}」和 +1 闪光豆！`
          : `刚刚已经送出这份赞赏啦～`,
      );
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送赞赏失败，请重试');
    } finally {
      praisingRef.current = false;
      setPraiseBusy(false);
    }
  };

  const handleNudge = async (taskId: string, message: string) => {
    if (nudgeBusyId !== null) {
      return;
    }
    setNudgeBusyId(taskId);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.nudgeTask(token, taskId, message);
      setOpenNudgeTaskId(null);
      setFeedback(`已轻轻提醒孩子：「${res.message}」`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送提醒失败，请稍后重试');
    } finally {
      setNudgeBusyId(null);
    }
  };

  const handleRescheduleSave = async (
    taskId: string,
    payload: { plannedStartAt: string; latestDeadlineAt: string; resetBonusEligible: boolean },
  ) => {
    const updated = await api.parentRescheduleTask(token, taskId, payload);
    setTasks((prev) =>
      prev.map((t) =>
        t.id === updated.id ? { ...updated, comments: updated.comments ?? t.comments } : t,
      ),
    );
    setReworkTasks((prev) =>
      prev.map((t) =>
        t.id === updated.id ? { ...updated, comments: updated.comments ?? t.comments } : t,
      ),
    );
    setFeedback(
      `已调整「${updated.title}」的时间，${
        updated.onTimeBonusEligible ? '准点加成已保留' : '已按当前资格保留基础豆'
      }`,
    );
    refreshAll();
  };

  const handleForceStopConfirm = async (task: TaskInstanceDTO) => {
    if (controlBusy) {
      return;
    }
    setControlBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await api.forceStopTask(token, task.id);
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setReworkTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setForceStopTarget(null);
      setFeedback(`已停止「${task.title}」的专注，任务已退回待开始`);
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : '强制停止失败，请稍后重试');
      setForceStopTarget(null);
    } finally {
      setControlBusy(false);
    }
  };

  const handleWithdrawConfirm = async (task: TaskInstanceDTO) => {
    if (controlBusy) {
      return;
    }
    setControlBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await api.withdrawTask(token, task.id);
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      setReworkTasks((prev) => prev.filter((t) => t.id !== task.id));
      setForceStopTarget(null);
      setWithdrawTarget(null);
      setFeedback(`已撤回任务「${task.title}」`);
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : '撤回任务失败，请稍后重试');
      setForceStopTarget(null);
      setWithdrawTarget(null);
    } finally {
      setControlBusy(false);
    }
  };

  const statusCardTone =
    liveState === 'focusing'
      ? 'border-mint-deep/70 bg-gradient-to-br from-mint/45 via-paper to-paper'
      : liveState === 'focus_paused' || liveState === 'buffer_active'
        ? 'border-amber-soft-deep/70 bg-gradient-to-br from-amber-soft/55 via-paper to-paper'
        : overdueTodayCount > 0
          ? 'border-blush-deep/65 bg-gradient-to-br from-blush/35 via-paper to-paper'
          : 'bg-paper';

  const bufferRemainingMs =
    liveState === 'buffer_active' && activeTask?.bufferExpiresAt
      ? Date.parse(activeTask.bufferExpiresAt) - nowMs
      : 0;

  if (loading && !liveStatus) {
    return (
      <div className="paper-card flex min-h-[200px] items-center justify-center p-6 text-sm text-ink-muted">
        正在同步孩子当前状态...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {feedback ? (
        <div
          role="status"
          className="paper-card flex items-center justify-between gap-2 border-mint-deep/60 bg-mint/35 px-4 py-3 text-xs text-ink"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-mint-deep" />
            <span>{feedback}</span>
          </span>
          <button
            type="button"
            aria-label="关闭提示"
            onClick={() => setFeedback(null)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-ink-muted"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="paper-card flex items-center justify-between gap-3 border-amber-soft-deep/70 bg-amber-soft/45 px-4 py-3 text-xs text-ink"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              void loadTasks(false);
              refreshAll();
            }}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-line bg-paper px-3 text-xs font-medium text-ink"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>重试</span>
          </button>
        </div>
      ) : null}

      {/* Top Live Child Status Card */}
      <section className={`paper-card space-y-4 p-4 sm:p-5 ${statusCardTone}`}>
        <div className="flex items-start gap-3">
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-paper shadow-xs">
            {liveState === 'focusing' ? (
              <Timer className="h-5 w-5 text-mint-deep" />
            ) : liveState === 'focus_paused' ? (
              <PauseCircle className="h-5 w-5 text-amber-soft-deep" />
            ) : liveState === 'buffer_active' ? (
              <Clock className="h-5 w-5 text-amber-soft-deep" />
            ) : overdueTodayCount > 0 ? (
              <AlertCircle className="h-5 w-5 text-blush-deep" />
            ) : (
              <Sparkles className="h-5 w-5 text-lavender-deep" />
            )}
          </span>

          <div className="min-w-0 flex-1 space-y-1">
            {liveState === 'focusing' && activeTask ? (
              <>
                <h1 className="text-base font-semibold leading-snug text-ink">
                  正在专注：{activeTask.title}
                </h1>
                <p className="text-sm tabular-nums text-ink-muted">
                  已进行 {liveElapsedMinutes} 分钟 · {FOCUS_MODE_LABELS[activeTask.focusMode]}
                </p>
              </>
            ) : liveState === 'focus_paused' && activeTask ? (
              <>
                <h1 className="text-base font-semibold text-ink">专注已暂停（离开专注页）</h1>
                <p className="text-xs text-ink-muted">
                  {activeTask.title} · 已累计 {liveElapsedMinutes} 分钟
                </p>
              </>
            ) : liveState === 'buffer_active' && activeTask ? (
              <>
                <h1 className="text-base font-semibold text-ink">已启用 3 分钟收尾缓冲</h1>
                <p className="text-xs tabular-nums text-ink-muted">
                  {activeTask.title} · 剩余 {formatCountdown(bufferRemainingMs)}
                </p>
              </>
            ) : overdueTodayCount > 0 ? (
              <>
                <h1 className="text-base font-semibold text-ink">有超时待启动任务</h1>
                <p className="text-xs text-ink-muted">
                  目前有 {overdueTodayCount} 项任务已到时间，可轻戳提醒或顺延
                </p>
              </>
            ) : (
              <>
                <h1 className="text-base font-semibold text-ink">当前空闲</h1>
                <p className="text-xs text-ink-muted">
                  {todayDate ? `${formatShanghaiDateLabel(todayDate)} · ` : ''}暂时没有正在进行中的专注任务
                </p>
              </>
            )}
          </div>

          {activeTask &&
          (liveState === 'focusing' ||
            liveState === 'focus_paused' ||
            liveState === 'buffer_active') ? (
            <button
              type="button"
              disabled={controlBusy}
              onClick={() => setForceStopTarget(activeTask)}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-blush-deep/70 bg-paper px-3 text-xs font-semibold text-ink transition hover:bg-blush/35 disabled:opacity-50"
            >
              <OctagonX className="h-3.5 w-3.5 text-blush-deep" />
              <span>强制停止</span>
            </button>
          ) : null}
        </div>

        {/* Summary pills */}
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-paper px-3 py-1.5 font-medium tabular-nums text-ink shadow-xs">
            今日已完成 {completedTodayCount} / {totalTodayCount} 项
          </span>
          <span className="rounded-full bg-paper px-3 py-1.5 font-medium tabular-nums text-ink shadow-xs">
            待补充作业 {reworkCount} 项
          </span>
          {pendingReviewCount > 0 ? (
            <Link
              to="/parent/review"
              className="rounded-full bg-blush/80 px-3 py-1.5 font-semibold tabular-nums text-ink"
            >
              待验收 {pendingReviewCount} 项
            </Link>
          ) : null}
        </div>

        {/* Quick 1-tap zero-nag praise */}
        {quickPraiseTarget ? (
          <div className="space-y-2.5 border-t border-line/70 pt-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-medium text-ink">
                <Heart className="h-3.5 w-3.5 text-blush-deep" />
                <span>一键夸夸（+1 闪光豆）· {quickPraiseTarget.title}</span>
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {PRAISE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={praiseBusy}
                  onClick={() => void handlePraise(quickPraiseTarget.id, preset)}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-blush-deep/50 bg-paper px-3.5 text-xs font-medium text-ink transition hover:bg-blush/40 disabled:opacity-50"
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <label htmlFor={customPraiseInputId} className="sr-only">
                自定义鼓励留言
              </label>
              <input
                id={customPraiseInputId}
                type="text"
                maxLength={80}
                value={customPraise}
                onChange={(e) => setCustomPraise(e.target.value)}
                placeholder="写一句专属鼓励..."
                className="min-h-[44px] min-w-0 flex-1 rounded-full border border-line bg-paper px-4 text-xs text-ink placeholder:text-ink-muted/70 focus:border-blush-deep focus:outline-none"
              />
              <button
                type="button"
                disabled={praiseBusy || !customPraise.trim()}
                onClick={() => void handlePraise(quickPraiseTarget.id, customPraise)}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full bg-blush px-4 text-xs font-semibold text-ink transition hover:bg-blush-deep/65 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>送出</span>
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {/* Overnight Rework Alert */}
      {overnightRework.length > 0 ? (
        <section className="paper-card space-y-2.5 border-amber-soft-deep/60 bg-amber-soft/35 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">往期待补充作业</h2>
            <span className="text-xs tabular-nums text-ink-muted">{overnightRework.length} 项</span>
          </div>
          {overnightRework.map((task) => (
            <div
              key={task.id}
              data-testid={`parent-task-${task.id}`}
              className="rounded-2xl border border-amber-soft-deep/40 bg-paper p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-ink">{task.title}</span>
                <span className="rounded-full bg-cream-deep px-2 py-0.5 text-[11px] text-ink-muted">
                  {formatShanghaiDateLabel(task.scheduledDate)}
                </span>
                <span className="rounded-full bg-amber-soft px-2 py-0.5 text-[11px] font-medium text-ink">
                  待补充
                </span>
              </div>
              {task.reworkReason ? (
                <p className="mt-1 text-xs text-ink-muted">{task.reworkReason}</p>
              ) : null}
              <CommentThread
                comments={task.comments}
                role="parent"
                targetType="task"
                onSubmit={(content) => api.addParentTaskComment(token, task.id, content)}
              />
            </div>
          ))}
        </section>
      ) : null}

      {/* Today's Tasks Progress List */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold text-ink">今日任务进度</h2>
          <Link to="/parent/tasks" className="text-xs font-medium text-lavender-deep">
            去派发 / 管理
          </Link>
        </div>

        {sortedTodayTasks.length === 0 ? (
          <div className="paper-card p-6 text-center text-sm text-ink-muted">
            今天还没有安排任务，点「任务管理」添加一个吧
          </div>
        ) : (
          <div className="space-y-2.5">
            {sortedTodayTasks.map((task) => {
              const statusInfo = STATUS_META[task.status];
              const canReschedule =
                task.status === 'pending' ||
                task.status === 'buffer_active' ||
                task.status === 'rework_required';
              const canNudge =
                task.status === 'pending' ||
                task.status === 'buffer_active' ||
                task.status === 'focus_paused' ||
                task.status === 'rework_required';
              const isActiveTask =
                task.status === 'focusing' ||
                task.status === 'focus_paused' ||
                task.status === 'buffer_active';
              const canWithdrawDirect = task.status === 'pending';
              const overdue = task.status === 'pending' && isTaskOverdue(task, nowMs);

              return (
                <article
                  key={task.id}
                  data-testid={`parent-task-${task.id}`}
                  className="paper-card space-y-3 p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-semibold text-ink">{task.title}</h3>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${statusInfo.className}`}
                        >
                          {overdue ? '待启动（已到点）' : statusInfo.label}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                        <span className="tabular-nums">
                          {formatShanghaiHhmm(task.plannedStartAt)} -{' '}
                          {formatShanghaiHhmm(task.latestDeadlineAt)}
                        </span>
                        <span>{VERIFICATION_LABELS[task.verificationType]}</span>
                        <span>{task.onTimeBonusEligible ? '准点加成保留' : '仅基础豆'}</span>
                      </div>
                    </div>
                  </div>

                  <TaskAttachmentsView attachments={task.attachments} compact />

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={praiseBusy}
                      onClick={() =>
                        setOpenPraiseTaskId((prev) => (prev === task.id ? null : task.id))
                      }
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-blush-deep/50 bg-blush/25 px-3 text-xs font-medium text-ink"
                    >
                      <Heart className="h-3.5 w-3.5 text-blush-deep" />
                      <span>夸一夸</span>
                    </button>

                    {canNudge ? (
                      <button
                        type="button"
                        disabled={nudgeBusyId === task.id}
                        onClick={() =>
                          setOpenNudgeTaskId((prev) => (prev === task.id ? null : task.id))
                        }
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-lavender-deep/50 bg-lavender/25 px-3 text-xs font-medium text-ink"
                      >
                        <Bell className="h-3.5 w-3.5 text-lavender-deep" />
                        <span>轻戳提醒</span>
                      </button>
                    ) : null}

                    {canReschedule ? (
                      <button
                        type="button"
                        onClick={() => setRescheduleTarget(task)}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-line bg-cream px-3 text-xs font-medium text-ink"
                      >
                        <CalendarClock className="h-3.5 w-3.5 text-ink-muted" />
                        <span>顺延/改时间</span>
                      </button>
                    ) : null}

                    {isActiveTask ? (
                      <button
                        type="button"
                        disabled={controlBusy}
                        onClick={() => setForceStopTarget(task)}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-blush-deep/65 bg-blush/20 px-3 text-xs font-semibold text-ink transition hover:bg-blush/40 disabled:opacity-50"
                      >
                        <OctagonX className="h-3.5 w-3.5 text-blush-deep" />
                        <span>强制停止</span>
                      </button>
                    ) : null}

                    {canWithdrawDirect ? (
                      <button
                        type="button"
                        disabled={controlBusy}
                        onClick={() => setWithdrawTarget(task)}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-line bg-paper px-3 text-xs font-medium text-ink-muted transition hover:bg-blush/35 hover:text-ink disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>撤回</span>
                      </button>
                    ) : null}
                  </div>

                  {openPraiseTaskId === task.id ? (
                    <div className="flex flex-wrap gap-2 rounded-2xl bg-blush/20 p-2.5">
                      {PRAISE_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={praiseBusy}
                          onClick={() => void handlePraise(task.id, preset)}
                          className="inline-flex min-h-[44px] items-center rounded-full border border-blush-deep/40 bg-paper px-3 text-xs text-ink"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {openNudgeTaskId === task.id ? (
                    <div className="flex flex-wrap gap-2 rounded-2xl bg-lavender/20 p-2.5">
                      {NUDGE_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={nudgeBusyId === task.id}
                          onClick={() => void handleNudge(task.id, preset)}
                          className="inline-flex min-h-[44px] items-center rounded-full border border-lavender-deep/40 bg-paper px-3 text-xs text-ink"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <CommentThread
                    comments={task.comments}
                    role="parent"
                    targetType="task"
                    onSubmit={(content) => api.addParentTaskComment(token, task.id, content)}
                  />
                </article>
              );
            })}
          </div>
        )}
      </section>

      {rescheduleTarget ? (
        <ParentRescheduleModal
          task={rescheduleTarget}
          onClose={() => setRescheduleTarget(null)}
          onSave={handleRescheduleSave}
        />
      ) : null}

      {forceStopTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-3 backdrop-blur-[2px] sm:items-center"
          onClick={(e) => {
            if (e.target === e.currentTarget && !controlBusy) {
              setForceStopTarget(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="强制停止当前任务"
            className="paper-card w-full max-w-sm space-y-4 p-5"
          >
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-ink">强制停止当前任务？</h2>
              <p className="text-xs leading-relaxed text-ink-muted">
                「<span className="font-medium text-ink">{forceStopTarget.title}</span>」正在进行中。停止后孩子 iPad 会立刻退出专注页面，本轮不发放拼豆。
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={controlBusy}
                onClick={() => void handleForceStopConfirm(forceStopTarget)}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-full bg-amber-soft px-4 text-sm font-semibold text-ink transition hover:bg-amber-soft-deep/55 disabled:opacity-60"
              >
                {controlBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>停止专注，退回待开始</span>
              </button>
              <button
                type="button"
                disabled={controlBusy}
                onClick={() => void handleWithdrawConfirm(forceStopTarget)}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-full bg-blush px-4 text-sm font-semibold text-ink transition hover:bg-blush-deep/65 disabled:opacity-60"
              >
                <span>停止并撤回任务</span>
              </button>
              <button
                type="button"
                disabled={controlBusy}
                onClick={() => setForceStopTarget(null)}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-full border border-line bg-paper text-sm text-ink-muted"
              >
                取消
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {withdrawTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-3 backdrop-blur-[2px] sm:items-center"
          onClick={(e) => {
            if (e.target === e.currentTarget && !controlBusy) {
              setWithdrawTarget(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="确认撤回任务"
            className="paper-card w-full max-w-sm space-y-4 p-5 text-center"
          >
            <h2 className="text-base font-semibold text-ink">确认撤回任务？</h2>
            <p className="text-xs leading-relaxed text-ink-muted">
              撤回「<span className="font-medium text-ink">{withdrawTarget.title}</span>」后，该任务会立刻从孩子今日计划中移除。
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={controlBusy}
                onClick={() => setWithdrawTarget(null)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full border border-line bg-paper text-sm text-ink-muted"
              >
                取消
              </button>
              <button
                type="button"
                disabled={controlBusy}
                onClick={() => void handleWithdrawConfirm(withdrawTarget)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full bg-blush px-4 text-sm font-semibold text-ink disabled:opacity-60"
              >
                {controlBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>确认撤回</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
