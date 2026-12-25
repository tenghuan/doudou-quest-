import { useEffect, useRef } from 'react';
import type { FocusMode } from '@doudou/shared';
import { api, type FocusStatusResponse } from '../../lib/api';
import { acquireWakeLock } from '../../lib/pwaSupport';

export const FOCUS_LEAVE_GRACE_MS = 15_000;
const LEAVE_TIMER_BUFFER_MS = 100;

export interface UseFocusGuardOptions {
  taskId: string;
  focusMode: FocusMode;
  active: boolean;
  onInterrupted?: (status: FocusStatusResponse) => void;
}

/**
 * 桌前陪伴模式防离开守卫：
 * - 仅在 active && focusMode === 'desktop_companion' 时启用屏幕常亮与 visibilitychange 监听。
 * - 页面隐藏 <= 15s 切回视为正常查看/瞄一眼，不处罚、不暂停。
 * - 隐藏超过 15s（无论是持续隐藏到期还是切回时已超 15s），每次离开周期仅上报一次 reportFocusLeave。
 * - offscreen_timer 模式下完全不申请常亮、不上报离开。
 */
export function useFocusGuard({
  taskId,
  focusMode,
  active,
  onInterrupted,
}: UseFocusGuardOptions): void {
  const onInterruptedRef = useRef(onInterrupted);
  useEffect(() => {
    onInterruptedRef.current = onInterrupted;
  }, [onInterrupted]);

  useEffect(() => {
    if (!active || focusMode !== 'desktop_companion' || !taskId) {
      return;
    }

    let cancelled = false;
    let releaseWakeLock: (() => void) | null = null;
    let hiddenAt: number | null = null;
    let leaveTimer: ReturnType<typeof setTimeout> | null = null;
    let reportedThisEpisode = false;

    const clearLeaveTimer = () => {
      if (leaveTimer !== null) {
        clearTimeout(leaveTimer);
        leaveTimer = null;
      }
    };

    const reportLeaveOnce = (awaySeconds: number) => {
      if (cancelled || reportedThisEpisode) {
        return;
      }
      reportedThisEpisode = true;
      clearLeaveTimer();
      void api
        .reportFocusLeave(taskId, awaySeconds)
        .then((updated) => {
          if (!cancelled) {
            onInterruptedRef.current?.(updated);
          }
        })
        .catch(() => {
          // 保持本次离开周期防抖，避免后台异常时重复请求
        });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (hiddenAt !== null) {
          return;
        }
        hiddenAt = Date.now();
        reportedThisEpisode = false;
        clearLeaveTimer();
        leaveTimer = setTimeout(() => {
          leaveTimer = null;
          if (hiddenAt === null) {
            return;
          }
          const elapsedMs = Date.now() - hiddenAt;
          if (elapsedMs > FOCUS_LEAVE_GRACE_MS) {
            reportLeaveOnce(Math.ceil(elapsedMs / 1000));
          }
        }, FOCUS_LEAVE_GRACE_MS + LEAVE_TIMER_BUFFER_MS);
        return;
      }

      // 页面回到可见状态
      clearLeaveTimer();
      if (hiddenAt !== null) {
        const elapsedMs = Date.now() - hiddenAt;
        hiddenAt = null;
        if (elapsedMs > FOCUS_LEAVE_GRACE_MS) {
          reportLeaveOnce(Math.ceil(elapsedMs / 1000));
        }
      }
    };

    void acquireWakeLock().then((release) => {
      if (cancelled) {
        release();
        return;
      }
      releaseWakeLock = release;
    });

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      clearLeaveTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (releaseWakeLock) {
        releaseWakeLock();
        releaseWakeLock = null;
      }
    };
  }, [taskId, focusMode, active]);
}
