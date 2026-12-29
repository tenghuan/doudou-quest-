import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  Bell,
  CheckCircle2,
  Gift,
  Heart,
  ListTodo,
  Share,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import type { RealtimeEvent, RealtimeEventType } from '@doudou/shared';
import { getPwaCapabilities, subscribeChildPush } from '../lib/pwaSupport';
import { createWsClient } from '../lib/wsClient';

export interface ChildRealtimeContextValue {
  refreshTick: number;
  overdueTaskIds: ReadonlySet<string>;
  overdueTasks: ReadonlyMap<string, string | null>;
  clearOverdueTask: (taskId: string) => void;
  subscribeRealtimeEvent: (listener: (event: RealtimeEvent) => void) => () => void;
}

const DEFAULT_CONTEXT: ChildRealtimeContextValue = {
  refreshTick: 0,
  overdueTaskIds: new Set<string>(),
  overdueTasks: new Map<string, string | null>(),
  clearOverdueTask: () => {},
  subscribeRealtimeEvent: () => () => {},
};

const ChildRealtimeContext = createContext<ChildRealtimeContextValue>(DEFAULT_CONTEXT);

export function useChildRealtime(): ChildRealtimeContextValue {
  return useContext(ChildRealtimeContext);
}

type ToastTone = 'praise' | 'nudge' | 'prewarn' | 'overdue' | 'rework';

interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  message: string;
  badge?: string;
}

const REFRESH_EVENT_TYPES = new Set<RealtimeEventType>([
  'state_snapshot',
  'child_status_changed',
  'task_prewarning',
  'task_overdue',
  'task_buffer_started',
  'task_buffer_expired',
  'focus_interrupted',
  'focus_target_reached',
  'task_submitted',
  'task_approved',
  'task_rework_required',
  'task_withdrawn',
  'task_force_stopped',
  'comment_added',
  'wish_updated',
  'wish_redeem_requested',
  'parent_praise',
  'parent_nudge',
]);

const CLEAR_OVERDUE_EVENT_TYPES = new Set<RealtimeEventType>([
  'task_buffer_started',
  'task_submitted',
  'task_approved',
  'task_rework_required',
  'task_withdrawn',
  'task_force_stopped',
]);

const TOAST_TTL_MS = 6000;

function toastStyle(tone: ToastTone): string {
  switch (tone) {
    case 'praise':
      return 'border-blush-deep bg-paper text-ink shadow-md';
    case 'nudge':
      return 'border-lavender-deep bg-paper text-ink shadow-md';
    case 'prewarn':
      return 'border-mint-deep bg-paper text-ink shadow-md';
    case 'overdue':
    case 'rework':
      return 'border-amber-soft-deep bg-paper text-ink shadow-md';
  }
}

function buildToast(event: RealtimeEvent): ToastItem | null {
  const id = `${event.type}-${event.timestamp}-${Math.random().toString(36).slice(2, 7)}`;
  switch (event.type) {
    case 'parent_praise': {
      const granted = event.payload?.praiseGranted !== false;
      return {
        id,
        tone: 'praise',
        title: '收到夸夸啦',
        message: event.message?.trim() || '家长给你点了一个赞，继续保持好节奏！',
        badge: granted ? '+1 闪光豆！' : undefined,
      };
    }
    case 'parent_nudge':
      return {
        id,
        tone: 'nudge',
        title: '家长轻轻提醒',
        message: event.message?.trim() || '有空就准备开始下一项小任务吧～',
      };
    case 'task_prewarning':
      return {
        id,
        tone: 'prewarn',
        title: '任务即将开始',
        message: event.message?.trim() || '再过一会儿就要开始啦，可以先收个尾。',
      };
    case 'task_overdue':
      return {
        id,
        tone: 'overdue',
        title: '准备出发啦',
        message: event.message?.trim() || '已经到计划时间啦，需要的话可以用 3 分钟收尾缓冲。',
      };
    case 'task_rework_required':
      return {
        id,
        tone: 'rework',
        title: '需要补充小细节',
        message: event.message?.trim() || '家长留了小提示，去「待补充」看看吧。',
      };
    case 'task_withdrawn':
      return {
        id,
        tone: 'nudge',
        title: '任务已撤回',
        message: event.message?.trim() || '家长已撤回这项任务，去看看其他安排吧～',
      };
    case 'task_force_stopped':
      return {
        id,
        tone: 'nudge',
        title: '家长已停止当前专注',
        message: event.message?.trim() || '家长已停止本次专注，稍后可重新开始',
      };
    case 'comment_added': {
      const comment = event.payload?.comment as { authorRole?: string } | undefined;
      if (comment?.authorRole !== 'parent') {
        return null;
      }
      return {
        id,
        tone: 'praise',
        title: '家长回复了你',
        message: event.message?.trim() || '家长给你留了新消息，去看看吧～',
      };
    }
    default:
      return null;
  }
}

interface ChildSettingsModalProps {
  onClose: () => void;
}

function ChildSettingsModal({ onClose }: ChildSettingsModalProps) {
  const caps = getPwaCapabilities();
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleEnablePush = async () => {
    setPushBusy(true);
    setPushFeedback(null);
    const result = await subscribeChildPush();
    setPushBusy(false);
    if (result.ok) {
      setPushFeedback({ ok: true, text: 'iPad 提醒通知已开启，任务开始前会轻轻提醒你。' });
    } else {
      setPushFeedback({ ok: false, text: result.reason ?? '暂未开启通知，请稍后再试。' });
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
        aria-label="提醒与安装"
        className="paper-card w-full max-w-md space-y-5 p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-ink">提醒与安装</h2>
            <p className="mt-1 text-xs text-ink-muted">
              把拼豆手账放到 iPad 主屏幕，使用起来更像专属小工具。
            </p>
          </div>
          <button
            type="button"
            aria-label="关闭弹窗"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-line bg-cream text-ink-muted transition hover:bg-cream-deep"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <section className="space-y-3 rounded-2xl border border-line bg-cream/60 p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <Bell className="h-4 w-4 text-lavender-deep" />
            <span>后台提醒通知</span>
          </div>
          <p className="rounded-xl bg-amber-soft/55 px-3 py-2.5 text-xs leading-relaxed text-ink">
            {caps.statusHint}
          </p>
          {caps.canPush ? (
            <button
              type="button"
              disabled={pushBusy}
              onClick={() => void handleEnablePush()}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-mint px-4 py-2.5 text-sm font-medium text-ink transition hover:bg-mint-deep/50 disabled:opacity-60"
            >
              <Bell className="h-4 w-4" />
              {pushBusy ? '正在开启...' : '开启 iPad 提醒通知'}
            </button>
          ) : null}
          {pushFeedback ? (
            <p
              className={`flex items-start gap-1.5 text-xs leading-relaxed ${
                pushFeedback.ok ? 'text-ink' : 'text-ink-muted'
              }`}
            >
              {pushFeedback.ok ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mint-deep" />
              ) : null}
              <span>{pushFeedback.text}</span>
            </p>
          ) : null}
        </section>

        <section className="space-y-3 rounded-2xl border border-line bg-paper p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <Smartphone className="h-4 w-4 text-blush-deep" />
            <span>添加到 iPad 主屏幕</span>
          </div>
          <ol className="space-y-2.5 text-sm leading-relaxed text-ink-muted">
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blush/80 text-xs font-semibold text-ink">
                1
              </span>
              <span>
                点击 Safari 顶部或底部的「分享」按钮
                <Share className="mx-1 inline h-3.5 w-3.5 text-ink" />
                。
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-lavender/80 text-xs font-semibold text-ink">
                2
              </span>
              <span>向下滑动选择「添加到主屏幕」，点右上角「添加」就完成啦。</span>
            </li>
          </ol>
        </section>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-line bg-cream-deep px-5 text-sm font-medium text-ink transition hover:bg-blush/40"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}

export interface ChildLayoutProps {
  children?: ReactNode;
}

export function ChildLayout({ children }: ChildLayoutProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [overdueTasks, setOverdueTasks] = useState<Map<string, string | null>>(() => new Map());
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const eventListenersRef = useRef<Set<(event: RealtimeEvent) => void>>(new Set());

  const subscribeRealtimeEvent = useCallback((listener: (event: RealtimeEvent) => void) => {
    eventListenersRef.current.add(listener);
    return () => {
      eventListenersRef.current.delete(listener);
    };
  }, []);

  const clearOverdueTask = useCallback((taskId: string) => {
    setOverdueTasks((prev) => {
      if (!prev.has(taskId)) {
        return prev;
      }
      const next = new Map(prev);
      next.delete(taskId);
      return next;
    });
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: ToastItem) => {
      setToasts((prev) => [...prev.slice(-2), toast]);
      const timer = setTimeout(() => {
        dismissToast(toast.id);
      }, TOAST_TTL_MS);
      toastTimersRef.current.set(toast.id, timer);
    },
    [dismissToast],
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    const client = createWsClient('child');
    const unsubscribe = client.onAny((event) => {
      if (event.type === 'task_overdue' && event.taskId) {
        const payloadTask = event.payload?.task as { plannedStartAt?: unknown } | undefined;
        const plannedStartAt =
          typeof payloadTask?.plannedStartAt === 'string' ? payloadTask.plannedStartAt : null;
        setOverdueTasks((prev) => {
          const next = new Map(prev);
          next.set(event.taskId!, plannedStartAt);
          return next;
        });
      } else if (event.type === 'child_status_changed' && event.taskId) {
        const payloadTask = event.payload?.task as
          | { status?: unknown; plannedStartAt?: unknown; graceMinutes?: unknown }
          | undefined;
        if (payloadTask) {
          setOverdueTasks((prev) => {
            if (!prev.has(event.taskId!)) {
              return prev;
            }
            const recordedStart = prev.get(event.taskId!);
            const statusNotPending =
              typeof payloadTask.status === 'string' && payloadTask.status !== 'pending';
            const plannedChanged =
              typeof payloadTask.plannedStartAt === 'string' &&
              recordedStart !== null &&
              recordedStart !== payloadTask.plannedStartAt;
            const noLongerOverdueByClock =
              typeof payloadTask.plannedStartAt === 'string' &&
              typeof payloadTask.graceMinutes === 'number' &&
              Date.now() <
                Date.parse(payloadTask.plannedStartAt) + payloadTask.graceMinutes * 60_000;
            if (statusNotPending || plannedChanged || noLongerOverdueByClock) {
              const next = new Map(prev);
              next.delete(event.taskId!);
              return next;
            }
            return prev;
          });
        }
      } else if (event.type === 'state_snapshot') {
        const activeTask = event.payload?.activeTask as
          | { id?: unknown; status?: unknown }
          | null
          | undefined;
        if (
          activeTask &&
          typeof activeTask.id === 'string' &&
          typeof activeTask.status === 'string' &&
          activeTask.status !== 'pending'
        ) {
          clearOverdueTask(activeTask.id);
        }
      } else if (CLEAR_OVERDUE_EVENT_TYPES.has(event.type) && event.taskId) {
        clearOverdueTask(event.taskId);
      }

      if (REFRESH_EVENT_TYPES.has(event.type)) {
        setRefreshTick((tick) => tick + 1);
      }

      const toast = buildToast(event);
      if (toast) {
        pushToast(toast);
      }

      eventListenersRef.current.forEach((listener) => {
        listener(event);
      });
    });

    return () => {
      unsubscribe();
      client.close();
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, [clearOverdueTask, pushToast]);

  const overdueTaskIds = useMemo<ReadonlySet<string>>(
    () => new Set(overdueTasks.keys()),
    [overdueTasks],
  );

  const contextValue = useMemo<ChildRealtimeContextValue>(
    () => ({
      refreshTick,
      overdueTaskIds,
      overdueTasks,
      clearOverdueTask,
      subscribeRealtimeEvent,
    }),
    [refreshTick, overdueTaskIds, overdueTasks, clearOverdueTask, subscribeRealtimeEvent],
  );

  return (
    <ChildRealtimeContext.Provider value={contextValue}>
      <div className="min-h-screen px-4 py-5 sm:px-6 sm:py-6">
        <div className="mx-auto max-w-4xl space-y-5">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs tracking-[0.18em] text-ink-muted">拼豆手账 · 孩子端</p>
              <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-ink">
                我的今日小节奏
              </h1>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line bg-paper px-4 text-sm font-medium text-ink transition hover:bg-cream-deep"
              >
                <Bell className="h-4 w-4 text-lavender-deep" />
                <span>提醒与安装</span>
              </button>
              <Link
                to="/parent"
                className="inline-flex min-h-[44px] items-center rounded-full border border-line bg-paper px-3.5 text-xs text-ink-muted transition hover:bg-cream-deep"
              >
                家长端
              </Link>
            </div>
          </header>

          <nav aria-label="孩子端导航" className="flex flex-wrap gap-2">
            <NavLink
              to="/child"
              end
              className={({ isActive }) =>
                `inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-sm transition ${
                  isActive
                    ? 'border-blush-deep bg-blush/85 font-semibold text-ink shadow-xs'
                    : 'border-line bg-paper/85 text-ink-muted hover:bg-blush/35 hover:text-ink'
                }`
              }
            >
              <ListTodo className="h-4 w-4" />
              <span>今日计划</span>
            </NavLink>
            <NavLink
              to="/child/beads"
              className={({ isActive }) =>
                `inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-sm transition ${
                  isActive
                    ? 'border-mint-deep bg-mint/85 font-semibold text-ink shadow-xs'
                    : 'border-line bg-paper/85 text-ink-muted hover:bg-mint/35 hover:text-ink'
                }`
              }
            >
              <Sparkles className="h-4 w-4" />
              <span>拼豆画板</span>
            </NavLink>
            <NavLink
              to="/child/wishes"
              className={({ isActive }) =>
                `inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-sm transition ${
                  isActive
                    ? 'border-lavender-deep bg-lavender/85 font-semibold text-ink shadow-xs'
                    : 'border-line bg-paper/85 text-ink-muted hover:bg-lavender/35 hover:text-ink'
                }`
              }
            >
              <Gift className="h-4 w-4" />
              <span>心愿清单</span>
            </NavLink>
          </nav>

          {toasts.length > 0 ? (
            <div
              aria-live="polite"
              className="fixed inset-x-4 top-4 z-40 mx-auto flex max-w-md flex-col gap-2"
            >
              {toasts.map((toast) => (
                <div
                  key={toast.id}
                  role="status"
                  className={`flex items-start gap-3 rounded-2xl border px-4 py-3 ${toastStyle(
                    toast.tone,
                  )}`}
                >
                  <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-cream-deep">
                    {toast.tone === 'praise' ? (
                      <Heart className="h-4 w-4 text-blush-deep" />
                    ) : (
                      <Bell className="h-4 w-4 text-lavender-deep" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-ink">{toast.title}</span>
                      {toast.badge ? (
                        <span className="rounded-full bg-amber-soft px-2 py-0.5 text-xs font-semibold text-ink">
                          {toast.badge}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-sm leading-snug text-ink-muted">{toast.message}</p>
                  </div>
                  <button
                    type="button"
                    aria-label="收起提示"
                    onClick={() => dismissToast(toast.id)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-cream-deep"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <main>{children ?? <Outlet />}</main>
        </div>

        {settingsOpen ? <ChildSettingsModal onClose={() => setSettingsOpen(false)} /> : null}
      </div>
    </ChildRealtimeContext.Provider>
  );
}
