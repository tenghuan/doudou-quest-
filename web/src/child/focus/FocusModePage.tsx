import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Lock,
  Paperclip,
  PauseCircle,
  Play,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import type { TaskInstanceDTO } from '@doudou/shared';
import { TaskAttachmentsView } from '../../components/TaskAttachmentsView';
import { ApiError, api, type FocusStatusResponse } from '../../lib/api';
import {
  FOCUS_MODE_LABELS,
  VERIFICATION_LABELS,
  computeLiveRareBeadDecay,
  formatShanghaiHhmm,
} from '../childTime';
import { useChildRealtime } from '../ChildLayout';
import { SubmitCheckinForm, SubmitCheckinModal } from './SubmitCheckinModal';
import { useFocusGuard } from './useFocusGuard';

const DURATION_SUBMIT_TOLERANCE_SECONDS = 60;
const RING_RADIUS = 108;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function formatMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

interface TimerAnchor {
  syncedElapsedSeconds: number;
  syncedAtMs: number;
}

export function FocusModePage() {
  const { taskId = '' } = useParams();
  const navigate = useNavigate();
  const { subscribeRealtimeEvent } = useChildRealtime();

  const [focusStatus, setFocusStatus] = useState<FocusStatusResponse | null>(null);
  const [timerAnchor, setTimerAnchor] = useState<TimerAnchor>({
    syncedElapsedSeconds: 0,
    syncedAtMs: Date.now(),
  });
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);

  const taskRef = useRef<TaskInstanceDTO | null>(null);
  const wasHiddenRef = useRef(false);
  const syncInFlightRef = useRef(false);

  const applyStatus = useCallback((next: FocusStatusResponse) => {
    const now = Date.now();
    taskRef.current = next.task;
    setFocusStatus(next);
    setTimerAnchor({ syncedElapsedSeconds: next.elapsedSeconds, syncedAtMs: now });
    setNowMs(now);
  }, []);

  const loadStatus = useCallback(async () => {
    if (!taskId) {
      setError('未找到任务编号');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const next = await api.getFocusStatus(taskId);
      applyStatus(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载任务状态失败，请稍后重试。');
    } finally {
      setLoading(false);
    }
  }, [taskId, applyStatus]);

  useEffect(() => {
    let active = true;
    if (!taskId) {
      setError('未找到任务编号');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setSubmitModalOpen(false);
    void api
      .getFocusStatus(taskId)
      .then((next) => {
        if (!active) {
          return;
        }
        applyStatus(next);
      })
      .catch((err) => {
        if (!active) {
          return;
        }
        setError(err instanceof Error ? err.message : '加载任务状态失败，请稍后重试。');
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [taskId, applyStatus]);

  const task = focusStatus?.task ?? null;
  const isTimerScreen =
    task !== null &&
    task.verificationType !== 'screen_time_screenshot' &&
    (task.status === 'focusing' || task.status === 'focus_paused');

  const resyncTaskStatus = useCallback(
    async (source: 'visibility' | 'snapshot') => {
      const current = taskRef.current;
      if (!taskId || !current || syncInFlightRef.current) {
        return;
      }
      if (
        current.status === 'completed' ||
        current.status === 'submitted_precredited' ||
        current.status === 'missed'
      ) {
        return;
      }
      const wasActive =
        current.status === 'focusing' ||
        current.status === 'focus_paused' ||
        current.status === 'buffer_active';

      syncInFlightRef.current = true;
      try {
        const next = await api.getFocusStatus(taskId);
        if (wasActive && next.task.status === 'pending') {
          setSubmitModalOpen(false);
          navigate('/child', { replace: true });
          return;
        }
        if (source === 'snapshot' || current.focusMode === 'offscreen_timer') {
          if (
            !(
              source === 'visibility' &&
              current.status === 'focus_paused' &&
              next.task.status === 'focusing'
            )
          ) {
            applyStatus(next);
          }
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setSubmitModalOpen(false);
          navigate('/child', { replace: true });
        }
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [taskId, navigate, applyStatus],
  );

  // 家长强制停止或撤回当前任务时，立刻关闭弹窗并返回今日计划（卸载后自动释放 Wake Lock）；
  // 若 iPad 切后台挂起期间错失瞬时事件，WS 重连 state_snapshot 或切回前台时也会重新复核状态
  useEffect(() => {
    if (!taskId) {
      return;
    }
    return subscribeRealtimeEvent((event) => {
      if (
        (event.type === 'task_force_stopped' || event.type === 'task_withdrawn') &&
        event.taskId === taskId
      ) {
        setSubmitModalOpen(false);
        navigate('/child', { replace: true });
        return;
      }
      if (event.type === 'state_snapshot') {
        void resyncTaskStatus('snapshot');
      }
    });
  }, [taskId, subscribeRealtimeEvent, navigate, resyncTaskStatus]);

  useEffect(() => {
    if (!taskId) {
      return;
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        wasHiddenRef.current = true;
        return;
      }
      if (wasHiddenRef.current) {
        wasHiddenRef.current = false;
        void resyncTaskStatus('visibility');
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [taskId, resyncTaskStatus]);

  // 正在倒计时且未打开拍照提交弹窗时，启用防离开守卫（避免拍照调用系统相机时误判离开）
  useFocusGuard({
    taskId: task?.id ?? '',
    focusMode: task?.focusMode ?? 'offscreen_timer',
    active: Boolean(isTimerScreen && task?.status === 'focusing' && !submitModalOpen),
    onInterrupted: useCallback(
      (updated: FocusStatusResponse) => {
        applyStatus(updated);
      },
      [applyStatus],
    ),
  });

  useEffect(() => {
    if (!task) {
      return;
    }
    if (
      task.status !== 'focusing' &&
      task.status !== 'pending' &&
      task.status !== 'buffer_active'
    ) {
      return;
    }
    const intervalMs = task.status === 'focusing' ? 1000 : 15_000;
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, intervalMs);
    return () => clearInterval(id);
  }, [task]);

  const handleStartFocus = async () => {
    if (!task || actionBusy) {
      return;
    }
    setActionBusy(true);
    setActionError(null);
    try {
      const next = await api.startFocus(task.id);
      applyStatus(next);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '开始专注失败，请稍后再试。');
    } finally {
      setActionBusy(false);
    }
  };

  const handleResumeFocus = async () => {
    if (!task || actionBusy) {
      return;
    }
    setActionBusy(true);
    setActionError(null);
    try {
      const next = await api.resumeFocus(task.id);
      applyStatus(next);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '恢复专注失败，请稍后再试。');
    } finally {
      setActionBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="paper-card flex min-h-[260px] items-center justify-center p-8 text-sm text-ink-muted">
        正在准备专注小角落...
      </div>
    );
  }

  if (error || !task || !focusStatus) {
    return (
      <div className="paper-card space-y-4 p-6 text-center sm:p-8">
        <p className="text-sm text-ink">{error ?? '未找到这个任务啦'}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => void loadStatus()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line bg-cream px-5 text-sm font-medium text-ink transition hover:bg-cream-deep"
          >
            <RefreshCw className="h-4 w-4" />
            <span>重试</span>
          </button>
          <Link
            to="/child"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-blush px-5 text-sm font-semibold text-ink transition hover:bg-blush-deep/65"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>返回今日计划</span>
          </Link>
        </div>
      </div>
    );
  }

  // 场景 1：晚间屏幕使用时间截图直传（无需强制倒计时）
  if (
    task.verificationType === 'screen_time_screenshot' &&
    task.status !== 'completed' &&
    task.status !== 'submitted_precredited' &&
    task.status !== 'missed'
  ) {
    const isRework = task.status === 'rework_required';
    return (
      <div className="space-y-4 pb-10">
        <Link
          to="/child"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line bg-paper px-4 text-sm text-ink-muted transition hover:bg-cream-deep hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>返回今日计划</span>
        </Link>

        <section className="paper-card space-y-5 p-5 sm:p-6">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-lavender/75 text-ink">
                <Smartphone className="h-4 w-4" />
              </span>
              <h2 className="text-xl font-semibold text-ink">晚间屏幕使用时间截图打卡</h2>
            </div>
            <p className="text-sm text-ink-muted">{task.title}</p>
          </div>

          {isRework ? (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-soft-deep/60 bg-amber-soft/55 p-4 text-sm text-ink">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-soft-deep" />
              <div className="space-y-0.5">
                <p className="font-semibold">家长小提示</p>
                <p className="leading-relaxed text-ink-muted">
                  {task.reworkReason?.trim() || '请重新上传清晰一点的屏幕使用时间截图～'}
                </p>
              </div>
            </div>
          ) : null}

          <ol className="grid grid-cols-1 gap-2.5 rounded-2xl border border-line bg-cream/70 p-4 text-sm text-ink sm:grid-cols-3">
            <li className="flex items-center gap-2.5">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blush/85 text-xs font-semibold">
                1
              </span>
              <span>打开 iPad 设置</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-lavender/85 text-xs font-semibold">
                2
              </span>
              <span>点击「屏幕使用时间」</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-mint/85 text-xs font-semibold">
                3
              </span>
              <span>截图后在下方上传</span>
            </li>
          </ol>

          <SubmitCheckinForm
            task={task}
            mode={isRework ? 'resubmit' : 'screenshot'}
          />
        </section>
      </div>
    );
  }

  // 场景 2：打回补充任务直传（无需重新走专注计时）
  if (task.status === 'rework_required') {
    return (
      <div className="space-y-4 pb-10">
        <Link
          to="/child"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line bg-paper px-4 text-sm text-ink-muted transition hover:bg-cream-deep hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>返回今日计划</span>
        </Link>

        <section className="paper-card space-y-5 p-5 sm:p-6">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-amber-soft text-ink">
                <Camera className="h-4 w-4" />
              </span>
              <h2 className="text-xl font-semibold text-ink">补充照片 · {task.title}</h2>
            </div>
            <p className="text-xs text-ink-muted">不用重新计时，拍好补充照片直接重交就可以啦。</p>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-soft-deep/60 bg-amber-soft/55 p-4 text-sm text-ink">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-soft-deep" />
            <div className="space-y-0.5">
              <p className="font-semibold">需要补充的地方</p>
              <p className="leading-relaxed text-ink">
                {task.reworkReason?.trim() || '家长希望你补拍一张更清晰的照片～'}
              </p>
            </div>
          </div>

          <SubmitCheckinForm task={task} mode="resubmit" />
        </section>
      </div>
    );
  }

  // 已提交 / 已完成 / 已归档
  if (
    task.status === 'completed' ||
    task.status === 'submitted_precredited' ||
    task.status === 'missed'
  ) {
    const isMissed = task.status === 'missed';
    return (
      <div className="paper-card space-y-5 p-6 text-center sm:p-8">
        <div
          className={`mx-auto inline-flex h-16 w-16 items-center justify-center rounded-full ${
            isMissed ? 'bg-cream-deep text-ink-muted' : 'bg-mint/75 text-ink'
          }`}
        >
          <CheckCircle2 className="h-8 w-8 text-mint-deep" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-xl font-semibold text-ink">{task.title}</h2>
          <p className="text-sm text-ink-muted">
            {isMissed
              ? '这项任务今天已经归档啦，明天继续加油～'
              : task.status === 'completed'
                ? '已经完成验收啦，拼豆和积分都已到账！'
                : '已经提交啦，拼豆已先落袋，等待家长验收确认。'}
          </p>
        </div>
        {!isMissed ? (
          <div className="mx-auto grid max-w-sm grid-cols-3 gap-2">
            <div className="rounded-2xl bg-mint/40 px-2 py-3">
              <p className="text-lg font-bold tabular-nums text-ink">
                {task.precreditedBaseBeads}
              </p>
              <p className="text-xs text-ink-muted">基础拼豆</p>
            </div>
            <div className="rounded-2xl bg-amber-soft/55 px-2 py-3">
              <p className="text-lg font-bold tabular-nums text-ink">
                {task.precreditedRareBeads}
              </p>
              <p className="text-xs text-ink-muted">稀有闪光豆</p>
            </div>
            <div className="rounded-2xl bg-lavender/45 px-2 py-3">
              <p className="text-lg font-bold tabular-nums text-ink">
                +{task.precreditedWishPoints}
              </p>
              <p className="text-xs text-ink-muted">心愿积分</p>
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/child/beads"
            className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-mint px-5 text-sm font-semibold text-ink transition hover:bg-mint-deep/60"
          >
            去拼豆画板填豆 →
          </Link>
          <Link
            to="/child"
            className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-line bg-paper px-5 text-sm font-medium text-ink transition hover:bg-cream-deep"
          >
            回今日计划
          </Link>
        </div>
      </div>
    );
  }

  // 场景 3：pending / buffer_active 准备开始卡片
  if (task.status === 'pending' || task.status === 'buffer_active') {
    const decay = computeLiveRareBeadDecay(task, nowMs);
    const isDesktop = task.focusMode === 'desktop_companion';

    return (
      <div className="space-y-4 pb-10">
        <Link
          to="/child"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line bg-paper px-4 text-sm text-ink-muted transition hover:bg-cream-deep hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>返回今日计划</span>
        </Link>

        <section className="overflow-hidden rounded-[1.75rem] border border-[#3d3741] bg-[#242026] p-6 text-[#f6f1eb] shadow-xl sm:p-8">
          <div className="mx-auto max-w-lg space-y-6 text-center">
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
              <span className="rounded-full bg-white/10 px-3 py-1 text-[#dfd8ee]">
                {VERIFICATION_LABELS[task.verificationType]}
              </span>
              <span className="rounded-full bg-white/10 px-3 py-1 text-[#d3e7df]">
                {FOCUS_MODE_LABELS[task.focusMode]}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1 tabular-nums text-[#f6e3bf]">
                <Clock className="h-3.5 w-3.5" />
                计划 {formatShanghaiHhmm(task.plannedStartAt)}
              </span>
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight text-[#fffaf5] sm:text-3xl">
                {task.title}
              </h2>
              <p className="text-sm text-[#c7bfc4]">预计时长 {task.estimatedMinutes} 分钟</p>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-2xl border border-white/10 bg-white/5 px-2.5 py-3">
                <p className="text-xl font-bold tabular-nums text-[#d3e7df]">{task.baseBeads}</p>
                <p className="mt-1 text-xs text-[#c7bfc4]">基础拼豆</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 px-2.5 py-3">
                <p className="text-sm font-semibold text-[#f6e3bf]">{decay.label}</p>
                <p className="mt-1 text-xs text-[#c7bfc4]">准点闪光豆</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 px-2.5 py-3">
                <p className="text-sm font-semibold text-[#f3d6dc]">+1 闪光豆</p>
                <p className="mt-1 text-xs text-[#c7bfc4]">零中断加成</p>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3.5 text-sm leading-relaxed text-[#e4dce0]">
              {isDesktop ? (
                <p className="flex items-center justify-center gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#d3e7df]" />
                  <span>桌前保持亮屏 · 离开超过 15 秒会暂停并取消零中断闪光豆</span>
                </p>
              ) : (
                <p className="flex items-center justify-center gap-2">
                  <Lock className="h-4 w-4 shrink-0 text-[#f6e3bf]" />
                  <span>可切去其他 App 完成或锁屏锻炼，时间照常走，完成后切回本页上传照片/截图即可</span>
                </p>
              )}
            </div>

            {task.attachments && task.attachments.length > 0 ? (
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 text-left">
                <TaskAttachmentsView attachments={task.attachments} dark compact />
              </div>
            ) : null}

            {actionError ? (
              <p
                role="alert"
                className="rounded-xl border border-[#e2aab6]/50 bg-[#e2aab6]/15 px-3 py-2 text-xs text-[#f9e1e6]"
              >
                {actionError}
              </p>
            ) : null}

            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleStartFocus()}
              className="inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-[#f6e3bf] px-8 text-base font-semibold text-[#2a2427] shadow-md transition hover:bg-[#fae9c8] disabled:opacity-60"
            >
              <Play className="h-5 w-5" />
              <span>{actionBusy ? '正在开启...' : '开始专注'}</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  // 场景 4：focusing / focus_paused 护眼深色桌前时钟
  const elapsedSeconds =
    task.status === 'focusing'
      ? timerAnchor.syncedElapsedSeconds +
        Math.max(0, Math.floor((nowMs - timerAnchor.syncedAtMs) / 1000))
      : timerAnchor.syncedElapsedSeconds;

  const goalSeconds = task.estimatedMinutes * 60;
  const remainingSeconds = goalSeconds - elapsedSeconds;
  const isOvertime = remainingSeconds <= 0;
  const overtimeSeconds = isOvertime ? Math.abs(remainingSeconds) : 0;
  const progressRatio = goalSeconds > 0 ? Math.min(1, elapsedSeconds / goalSeconds) : 1;
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progressRatio);

  const isOffscreen = task.focusMode === 'offscreen_timer';
  const isPaused = task.status === 'focus_paused';

  const unlockSeconds = Math.max(0, goalSeconds - DURATION_SUBMIT_TOLERANCE_SECONDS);
  const secondsUntilUnlock = Math.max(0, unlockSeconds - elapsedSeconds);
  const isDeliverable = task.timingSemantic === 'deliverable';
  const canOpenSubmit = isDeliverable || elapsedSeconds >= unlockSeconds;

  return (
    <div className="fixed inset-0 z-30 flex flex-col overflow-y-auto bg-[#1f1c21] px-4 py-5 text-[#f6f1eb] sm:px-8 sm:py-7">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-between gap-6">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/child"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 text-sm text-[#ddd5d9] transition hover:bg-white/10"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>返回今日计划</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {isOffscreen ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d3e7df]/35 bg-[#d3e7df]/15 px-3.5 py-1.5 text-xs font-medium text-[#d3e7df]">
                <Lock className="h-3.5 w-3.5" />
                <span>可切去其他 App 完成或锁屏锻炼，时间照常走，完成后切回本页上传照片/截图即可</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs text-[#dfd8ee]">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>桌前保持亮屏 · 15秒内切回不中断</span>
              </span>
            )}
          </div>
        </header>

        {/* Main desk-clock focus card */}
        <main className="mx-auto flex w-full max-w-xl flex-col items-center space-y-6 text-center">
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight text-[#fffaf5] sm:text-3xl">
              {task.title}
            </h1>
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-[#c7bfc4]">
              <span className="rounded-full bg-white/8 px-3 py-1 tabular-nums">
                预计 {task.estimatedMinutes} 分钟
              </span>
              <span className="rounded-full bg-white/8 px-3 py-1 tabular-nums text-[#d3e7df]">
                基础 {task.baseBeads} 豆
              </span>
              {task.unbrokenFocus ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#f6e3bf]/15 px-3 py-1 text-[#f6e3bf]">
                  <Sparkles className="h-3 w-3" />
                  <span>零中断闪光豆守护中</span>
                </span>
              ) : (
                <span className="rounded-full bg-white/8 px-3 py-1 text-[#c7bfc4]">
                  本轮基础拼豆保留
                </span>
              )}
            </div>
          </div>

          {isPaused ? (
            <div
              role="status"
              className="w-full space-y-3 rounded-2xl border border-[#f6e3bf]/40 bg-[#f6e3bf]/12 px-5 py-4 text-left sm:flex sm:items-center sm:justify-between sm:gap-4 sm:space-y-0"
            >
              <div className="flex items-start gap-2.5">
                <PauseCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#f6e3bf]" />
                <p className="text-sm leading-relaxed text-[#f7eedc]">
                  刚刚离开了专注页，本轮零中断闪光豆已取消，但基础拼豆仍在
                </p>
              </div>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleResumeFocus()}
                className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#f6e3bf] px-5 text-sm font-semibold text-[#2a2427] transition hover:bg-[#fae9c8] disabled:opacity-60 sm:w-auto"
              >
                <Play className="h-4 w-4" />
                <span>{actionBusy ? '恢复中...' : '继续专注'}</span>
              </button>
            </div>
          ) : null}

          {actionError ? (
            <p
              role="alert"
              className="w-full rounded-xl border border-[#e2aab6]/50 bg-[#e2aab6]/15 px-3 py-2 text-xs text-[#f9e1e6]"
            >
              {actionError}
            </p>
          ) : null}

          {/* Perler-bead ring timer */}
          <div className="relative flex h-64 w-64 items-center justify-center sm:h-72 sm:w-72">
            <svg
              viewBox="0 0 248 248"
              className="h-full w-full -rotate-90"
              aria-hidden="true"
            >
              {/* Soft outer bead track */}
              <circle
                cx="124"
                cy="124"
                r={RING_RADIUS}
                fill="none"
                stroke="rgba(255,255,255,0.1)"
                strokeWidth="12"
                strokeDasharray="3 11"
                strokeLinecap="round"
              />
              {/* Progress ring */}
              <circle
                cx="124"
                cy="124"
                r={RING_RADIUS}
                fill="none"
                stroke={isOvertime ? '#d3e7df' : isPaused ? '#d9b16e' : '#f6e3bf'}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={strokeDashoffset}
                className={`transition-[stroke-dashoffset] duration-700 ${
                  !isPaused ? 'animate-pulse' : ''
                }`}
                style={{ animationDuration: '3.6s' }}
              />
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center px-6">
              {isOvertime ? (
                <>
                  <span className="text-xs tracking-widest text-[#d3e7df]">继续专注中</span>
                  <span className="mt-1 text-5xl font-semibold tracking-tight tabular-nums text-[#fffaf5] sm:text-6xl">
                    +{formatMmSs(overtimeSeconds)}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-xs tracking-widest text-[#c7bfc4]">
                    {isPaused ? '已暂停' : '剩余时间'}
                  </span>
                  <span className="mt-1 text-5xl font-semibold tracking-tight tabular-nums text-[#fffaf5] sm:text-6xl">
                    {formatMmSs(remainingSeconds)}
                  </span>
                  <span className="mt-2 text-xs tabular-nums text-[#b3aab0]">
                    已专注 {formatMmSs(elapsedSeconds)}
                  </span>
                </>
              )}
            </div>
          </div>

          {isOvertime ? (
            <p className="rounded-full border border-[#d3e7df]/30 bg-[#d3e7df]/10 px-4 py-1.5 text-sm text-[#d3e7df]">
              已超预计时长 +{formatMmSs(overtimeSeconds)}，继续保持专注
            </p>
          ) : null}

          {task.attachments && task.attachments.length > 0 ? (
            <div className="w-full rounded-2xl border border-white/15 bg-white/5 px-4 py-2 text-left">
              <button
                type="button"
                aria-expanded={attachmentsOpen}
                onClick={() => setAttachmentsOpen((prev) => !prev)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 text-xs font-medium text-[#f6f1eb]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Paperclip className="h-3.5 w-3.5 text-[#f6e3bf]" />
                  <span>参考资料（{task.attachments.length}）</span>
                </span>
                {attachmentsOpen ? (
                  <ChevronUp className="h-4 w-4 text-[#c7bfc4]" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[#c7bfc4]" />
                )}
              </button>
              {attachmentsOpen ? (
                <div className="pb-2">
                  <TaskAttachmentsView attachments={task.attachments} dark compact />
                </div>
              ) : null}
            </div>
          ) : null}
        </main>

        {/* Bottom submit control */}
        <footer className="mx-auto w-full max-w-md space-y-2 pb-2 text-center">
          <button
            type="button"
            disabled={!canOpenSubmit}
            onClick={() => setSubmitModalOpen(true)}
            className="inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-[#d3e7df] px-8 text-base font-semibold text-[#232024] shadow-md transition hover:bg-[#e1f1eb] disabled:cursor-not-allowed disabled:bg-white/12 disabled:text-[#a8a0a5]"
          >
            <Camera className="h-5 w-5" />
            <span>
              {isDeliverable
                ? '写完了去拍照提交'
                : canOpenSubmit
                  ? '时间到了，去打卡'
                  : `还差 ${formatMmSs(secondsUntilUnlock)} 可打卡`}
            </span>
          </button>

          {!isDeliverable && !canOpenSubmit ? (
            <p className="text-xs text-[#a8a0a5]">到达预计时长前 1 分钟即可解锁打卡</p>
          ) : (
            <p className="text-xs text-[#a8a0a5]">点击提交后，拍照时离开页面不会扣掉闪光豆</p>
          )}
        </footer>
      </div>

      {submitModalOpen ? (
        <SubmitCheckinModal
          task={task}
          mode="standard"
          onClose={() => setSubmitModalOpen(false)}
        />
      ) : null}
    </div>
  );
}
