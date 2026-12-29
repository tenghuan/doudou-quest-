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
import { NavLink, Outlet } from 'react-router-dom';
import {
  Bell,
  CheckSquare,
  ClipboardCheck,
  HeartHandshake,
  LayoutDashboard,
  LogOut,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { LiveStatusDTO, RealtimeEvent, RealtimeEventType } from '@doudou/shared';
import { api } from '../lib/api';
import { createWsClient, type WsConnectionState } from '../lib/wsClient';
import { useParentAuth } from './ParentAuthGate';

export interface ParentRealtimeContextValue {
  refreshTick: number;
  liveStatus: LiveStatusDTO | null;
  connectionState: WsConnectionState;
  refreshAll: () => void;
}

const DEFAULT_CONTEXT: ParentRealtimeContextValue = {
  refreshTick: 0,
  liveStatus: null,
  connectionState: 'connecting',
  refreshAll: () => {},
};

const ParentRealtimeContext = createContext<ParentRealtimeContextValue>(DEFAULT_CONTEXT);

export function useParentRealtime(): ParentRealtimeContextValue {
  return useContext(ParentRealtimeContext);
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
  'wish_created',
  'wish_updated',
  'wish_redeem_requested',
  'parent_praise',
  'parent_nudge',
]);

interface ToastItem {
  id: string;
  title: string;
  message: string;
}

function isLiveStatusPayload(value: unknown): value is LiveStatusDTO {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.state === 'string' &&
    typeof obj.pendingReviewCount === 'number' &&
    typeof obj.completedTodayCount === 'number'
  );
}

function buildParentToast(event: RealtimeEvent): ToastItem | null {
  const id = `${event.type}-${event.timestamp}-${Math.random().toString(36).slice(2, 6)}`;
  switch (event.type) {
    case 'task_submitted':
      return {
        id,
        title: '孩子提交了新任务',
        message: event.message?.trim() || '快去「待验收」看看并点个赞吧',
      };
    case 'wish_created':
      return {
        id,
        title: '收到新心愿',
        message: event.message?.trim() || '孩子许下了新的小心愿',
      };
    case 'wish_redeem_requested':
      return {
        id,
        title: '收到心愿兑现申请',
        message: event.message?.trim() || '孩子攒够积分啦，去心愿审批看看吧',
      };
    case 'focus_interrupted':
      return {
        id,
        title: '孩子暂时离开了专注页',
        message: event.message?.trim() || '可以稍后留意状态或发一条轻提醒',
      };
    case 'task_overdue':
      return {
        id,
        title: '有任务到时间未开动',
        message: event.message?.trim() || '可发一条温和提醒或帮忙顺延时间',
      };
    case 'task_buffer_started':
      return {
        id,
        title: '孩子启用了 3 分钟缓冲',
        message: event.message?.trim() || '正在收尾准备开始任务',
      };
    case 'comment_added': {
      const comment = event.payload?.comment as { authorRole?: string } | undefined;
      if (comment?.authorRole !== 'child') {
        return null;
      }
      return {
        id,
        title: '孩子发来新回复',
        message: event.message?.trim() || '孩子回复了你的留言',
      };
    }
    default:
      return null;
  }
}

function connectionBadge(state: WsConnectionState): { label: string; className: string } {
  switch (state) {
    case 'open':
      return { label: '实时在线', className: 'bg-mint/75 text-ink' };
    case 'reconnecting':
      return { label: '重连中', className: 'bg-amber-soft/80 text-ink' };
    case 'connecting':
      return { label: '连接中', className: 'bg-cream-deep text-ink-muted' };
    case 'closed':
      return { label: '已断开', className: 'bg-blush/65 text-ink' };
  }
}

export interface ParentLayoutProps {
  children?: ReactNode;
}

export function ParentLayout({ children }: ParentLayoutProps) {
  const { token, deviceLabel, logout } = useParentAuth();

  const [refreshTick, setRefreshTick] = useState(0);
  const [liveStatus, setLiveStatus] = useState<LiveStatusDTO | null>(null);
  const [connectionState, setConnectionState] = useState<WsConnectionState>('connecting');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const statusSeqRef = useRef(0);

  const fetchLiveStatus = useCallback(async () => {
    const seq = ++statusSeqRef.current;
    try {
      const next = await api.getLiveStatus();
      if (seq !== statusSeqRef.current) {
        return;
      }
      setLiveStatus(next);
    } catch {
      // 网络波动时保留上一次快照，等待重连刷新
    }
  }, []);

  const refreshAll = useCallback(() => {
    void fetchLiveStatus();
    setRefreshTick((tick) => tick + 1);
  }, [fetchLiveStatus]);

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
      setToasts((prev) => [...prev.slice(-1), toast]);
      const timer = setTimeout(() => dismissToast(toast.id), 5000);
      toastTimersRef.current.set(toast.id, timer);
    },
    [dismissToast],
  );

  useEffect(() => {
    void fetchLiveStatus();
  }, [fetchLiveStatus]);

  useEffect(() => {
    const timers = toastTimersRef.current;
    const client = createWsClient('parent', token);
    setConnectionState(client.getState());

    const unsubscribeState = client.onStateChange((nextState) => {
      setConnectionState(nextState);
    });

    const unsubscribeAny = client.onAny((event) => {
      if (event.type === 'state_snapshot' && isLiveStatusPayload(event.payload)) {
        statusSeqRef.current += 1;
        setLiveStatus(event.payload);
        setRefreshTick((tick) => tick + 1);
      } else if (REFRESH_EVENT_TYPES.has(event.type)) {
        setRefreshTick((tick) => tick + 1);
        void fetchLiveStatus();
      }

      const toast = buildParentToast(event);
      if (toast) {
        pushToast(toast);
      }
    });

    return () => {
      unsubscribeState();
      unsubscribeAny();
      client.close();
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, [token, fetchLiveStatus, pushToast]);

  const reviewBadgeCount = liveStatus?.pendingReviewCount ?? 0;
  const wishBadgeCount =
    (liveStatus?.pendingWishCount ?? 0) + (liveStatus?.redeemRequestCount ?? 0);
  const connInfo = connectionBadge(connectionState);

  const contextValue = useMemo<ParentRealtimeContextValue>(
    () => ({ refreshTick, liveStatus, connectionState, refreshAll }),
    [refreshTick, liveStatus, connectionState, refreshAll],
  );

  return (
    <ParentRealtimeContext.Provider value={contextValue}>
      <div className="min-h-screen pb-24">
        <header className="sticky top-0 z-30 border-b border-line/80 bg-cream/90 backdrop-blur-md">
          <div className="mx-auto flex max-w-lg items-center justify-between gap-2 px-4 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-semibold text-ink">拼豆计划 · 家长端</p>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${connInfo.className}`}
                >
                  {connectionState === 'open' ? (
                    <Wifi className="h-3 w-3" />
                  ) : (
                    <WifiOff className="h-3 w-3" />
                  )}
                  <span>{connInfo.label}</span>
                </span>
              </div>
              <p className="truncate text-[11px] text-ink-muted">{deviceLabel}</p>
            </div>

            <button
              type="button"
              onClick={logout}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-line bg-paper px-3.5 text-xs font-medium text-ink-muted transition hover:bg-cream-deep hover:text-ink"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>退出</span>
            </button>
          </div>
        </header>

        {toasts.length > 0 ? (
          <div
            aria-live="polite"
            className="fixed inset-x-3 top-16 z-40 mx-auto flex max-w-md flex-col gap-2"
          >
            {toasts.map((toast) => (
              <div
                key={toast.id}
                role="status"
                className="flex items-start gap-2.5 rounded-2xl border border-lavender-deep/70 bg-paper px-3.5 py-2.5 shadow-md"
              >
                <Bell className="mt-0.5 h-4 w-4 shrink-0 text-lavender-deep" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-ink">{toast.title}</p>
                  <p className="text-xs text-ink-muted">{toast.message}</p>
                </div>
                <button
                  type="button"
                  aria-label="收起提醒"
                  onClick={() => dismissToast(toast.id)}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-cream-deep"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        ) : null}

        <main className="mx-auto max-w-lg px-4 py-4">{children ?? <Outlet />}</main>

        <nav
          aria-label="家长端导航"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
        >
          <div className="mx-auto grid max-w-lg grid-cols-4 gap-1 px-2 py-1.5">
            <NavLink
              to="/parent"
              end
              className={({ isActive }) =>
                `relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-medium transition ${
                  isActive
                    ? 'bg-lavender/55 font-semibold text-ink'
                    : 'text-ink-muted hover:bg-cream-deep/70'
                }`
              }
            >
              <LayoutDashboard className="h-5 w-5" />
              <span>实时看板</span>
            </NavLink>

            <NavLink
              to="/parent/review"
              aria-label={reviewBadgeCount > 0 ? `待验收（${reviewBadgeCount}）` : '待验收'}
              className={({ isActive }) =>
                `relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-medium transition ${
                  isActive
                    ? 'bg-blush/55 font-semibold text-ink'
                    : 'text-ink-muted hover:bg-cream-deep/70'
                }`
              }
            >
              <div className="relative inline-flex">
                <ClipboardCheck className="h-5 w-5" />
                {reviewBadgeCount > 0 ? (
                  <span className="absolute -top-1.5 -right-3 inline-flex min-w-[18px] items-center justify-center rounded-full bg-blush-deep px-1 text-[10px] font-bold leading-4 text-ink tabular-nums">
                    {reviewBadgeCount}
                  </span>
                ) : null}
              </div>
              <span>待验收</span>
            </NavLink>

            <NavLink
              to="/parent/tasks"
              className={({ isActive }) =>
                `relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-medium transition ${
                  isActive
                    ? 'bg-mint/60 font-semibold text-ink'
                    : 'text-ink-muted hover:bg-cream-deep/70'
                }`
              }
            >
              <CheckSquare className="h-5 w-5" />
              <span>任务管理</span>
            </NavLink>

            <NavLink
              to="/parent/wishes"
              aria-label={wishBadgeCount > 0 ? `心愿审批（${wishBadgeCount}）` : '心愿审批'}
              className={({ isActive }) =>
                `relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-medium transition ${
                  isActive
                    ? 'bg-amber-soft/75 font-semibold text-ink'
                    : 'text-ink-muted hover:bg-cream-deep/70'
                }`
              }
            >
              <div className="relative inline-flex">
                <HeartHandshake className="h-5 w-5" />
                {wishBadgeCount > 0 ? (
                  <span className="absolute -top-1.5 -right-3 inline-flex min-w-[18px] items-center justify-center rounded-full bg-amber-soft-deep px-1 text-[10px] font-bold leading-4 text-paper tabular-nums">
                    {wishBadgeCount}
                  </span>
                ) : null}
              </div>
              <span>心愿审批</span>
            </NavLink>
          </div>
        </nav>
      </div>
    </ParentRealtimeContext.Provider>
  );
}
