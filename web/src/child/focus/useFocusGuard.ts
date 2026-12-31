import { useEffect, useRef } from 'react';
import type { FocusMode } from '@doudou/shared';
import { api, type FocusStatusResponse } from '../../lib/api';
import { acquireWakeLock } from '../../lib/pwaSupport';

export const FOCUS_LEAVE_GRACE_MS = 15_000;
const LEAVE_TIMER_BUFFER_MS = 100;

type ReportState = 'idle' | 'in_flight' | 'succeeded' | 'failed';

export interface UseFocusGuardOptions {
  taskId: string;
  focusMode: FocusMode;
  active: boolean;
  onInterrupted?: (status: FocusStatusResponse) => void;
}

/**
 * 桌前陪伴模式防离开守卫：
 * - 仅在 active && focusMode === 'desktop_companion' 时启用屏幕常亮与 visibilitychange 监听。
 * - 页面隐藏 <= 15s 切回视为正常查看/瞄一眼，不处罚、不暂停，并重新申请 Screen Wake Lock（应对 iPadOS Safari 隐藏后自动释放常亮锁）。
 * - 隐藏超过 15s（无论是持续隐藏到期还是切回时已超 15s），每次离开周期上报 reportFocusLeave；若后台定时器触发的上报因网络/挂起失败，切回 visible 时允许一次补报重试。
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
    let wakeLockSeq = 0;
    let hiddenAt: number | null = null;
    let leaveTimer: ReturnType<typeof setTimeout> | null = null;
    let reportState: ReportState = 'idle';
    let retryUsed = false;

    const releaseCurrentWakeLock = () => {
      if (releaseWakeLock) {
        const release = releaseWakeLock;
        releaseWakeLock = null;
        release();
      }
    };

    const requestWakeLock = () => {
      if (cancelled) {
        return;
      }
      const seq = wakeLockSeq + 1;
      wakeLockSeq = seq;
      releaseCurrentWakeLock();
      void Promise.resolve(acquireWakeLock())
        .then((release) => {
          if (cancelled || wakeLockSeq !== seq) {
            release();
            return;
          }
          releaseWakeLock = release;
        })
        .catch(() => {
          // 忽略常亮申请异常，避免影响专注计时
        });
    };

    const clearLeaveTimer = () => {
      if (leaveTimer !== null) {
        clearTimeout(leaveTimer);
        leaveTimer = null;
      }
    };

    const reportLeave = (awaySeconds: number, isRetry: boolean) => {
      if (cancelled || reportState === 'in_flight' || reportState === 'succeeded') {
        return;
      }
      if (isRetry) {
        if (reportState !== 'failed' || retryUsed) {
          return;
        }
        retryUsed = true;
      }
      reportState = 'in_flight';
      clearLeaveTimer();
      void api
        .reportFocusLeave(taskId, awaySeconds)
        .then((updated) => {
          if (cancelled) {
            return;
          }
          reportState = 'succeeded';
          hiddenAt = null;
          onInterruptedRef.current?.(updated);
        })
        .catch(() => {
          if (cancelled) {
            return;
          }
          reportState = 'failed';
          // 保留 hiddenAt，以便页面回到 visible 时补报一次
        });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (hiddenAt !== null) {
          return;
        }
        hiddenAt = Date.now();
        reportState = 'idle';
        retryUsed = false;
        clearLeaveTimer();
        leaveTimer = setTimeout(() => {
          leaveTimer = null;
          if (hiddenAt === null) {
            return;
          }
          const elapsedMs = Date.now() - hiddenAt;
          if (elapsedMs > FOCUS_LEAVE_GRACE_MS && reportState === 'idle') {
            reportLeave(Math.ceil(elapsedMs / 1000), false);
          }
        }, FOCUS_LEAVE_GRACE_MS + LEAVE_TIMER_BUFFER_MS);
        return;
      }

      // 页面回到可见状态
      clearLeaveTimer();
      if (hiddenAt !== null) {
        const elapsedMs = Date.now() - hiddenAt;
        if (elapsedMs <= FOCUS_LEAVE_GRACE_MS) {
          hiddenAt = null;
          reportState = 'idle';
          retryUsed = false;
          requestWakeLock();
          return;
        }
        if (reportState === 'idle') {
          reportLeave(Math.ceil(elapsedMs / 1000), false);
        } else if (reportState === 'failed' && !retryUsed) {
          reportLeave(Math.ceil(elapsedMs / 1000), true);
        }
      }
    };

    requestWakeLock();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      wakeLockSeq += 1;
      clearLeaveTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      releaseCurrentWakeLock();
    };
  }, [taskId, focusMode, active]);
}
