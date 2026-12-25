import { Link } from 'react-router-dom';
import { Clock, Play } from 'lucide-react';
import type { TaskInstanceDTO } from '@doudou/shared';
import { formatCountdown } from './childTime';

export interface BufferPromptCardProps {
  task: TaskInstanceDTO;
  nowMs: number;
  onActivateBuffer: (taskId: string) => void | Promise<void>;
  isActivating?: boolean;
  error?: string | null;
}

export function BufferPromptCard({
  task,
  nowMs,
  onActivateBuffer,
  isActivating = false,
  error = null,
}: BufferPromptCardProps) {
  const isBufferActive = task.status === 'buffer_active';
  const expiresMs = task.bufferExpiresAt ? Date.parse(task.bufferExpiresAt) : NaN;
  const remainingMs = Number.isNaN(expiresMs) ? 0 : Math.max(0, expiresMs - nowMs);
  const bufferEnded = isBufferActive && remainingMs <= 0;

  return (
    <div className="mt-3 rounded-2xl border border-amber-soft-deep/55 bg-amber-soft/45 p-3.5 sm:p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Clock className="h-4 w-4 text-amber-soft-deep" />
            <span className="text-sm font-medium text-ink">
              {isBufferActive
                ? bufferEnded
                  ? '3 分钟收尾结束啦，现在开始刚刚好～'
                  : '正在收尾中，倒计时结束就出发吧'
                : task.bufferUsed
                  ? '已经用过 3 分钟缓冲啦，现在开启专注刚刚好～'
                  : '到计划开始时间啦，先收一下尾，还是现在就出发？'}
            </span>
          </div>
          {isBufferActive && !bufferEnded ? (
            <div className="flex items-center gap-2 text-xs text-ink-muted">
              <span>收尾缓冲倒计时</span>
              <span className="rounded-full bg-paper px-2.5 py-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
                {formatCountdown(remainingMs)}
              </span>
            </div>
          ) : null}
          {!isBufferActive && task.bufferUsed ? (
            <p className="text-xs text-ink-muted">本次 3 分钟收尾缓冲已使用过。</p>
          ) : null}
          {error ? <p className="text-xs text-ink">{error}</p> : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/child/focus/${task.id}`}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-blush px-5 text-sm font-semibold text-ink transition hover:bg-blush-deep/65"
          >
            <Play className="h-4 w-4" />
            <span>立刻开始</span>
          </Link>

          {!isBufferActive ? (
            <button
              type="button"
              disabled={task.bufferUsed || isActivating}
              onClick={() => void onActivateBuffer(task.id)}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-amber-soft-deep/50 bg-paper px-4 text-sm font-medium text-ink transition hover:bg-amber-soft/70 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {isActivating ? '开启中...' : '再看 3 分钟收尾'}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
