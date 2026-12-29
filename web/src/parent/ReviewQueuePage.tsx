import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type TouchEvent,
} from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Heart,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { TaskInstanceDTO } from '@doudou/shared';
import { CommentThread } from '../components/CommentThread';
import { api } from '../lib/api';
import {
  VERIFICATION_LABELS,
  formatShanghaiDateLabel,
  formatShanghaiHhmm,
} from '../child/childTime';
import { useParentAuth } from './ParentAuthGate';
import { useParentRealtime } from './ParentLayout';
import {
  DOUBLE_TAP_ZOOM_SCALE,
  MAX_ZOOM_SCALE,
  MIN_ZOOM_SCALE,
  ZOOM_STEP,
  clampPanOffset,
  clampScale,
  getTouchDistance,
  type Point2D,
} from './photoZoom';

export interface PhotoLightboxProps {
  src?: string;
  images?: string[];
  initialIndex?: number;
  alt: string;
  onClose: () => void;
}

export function PhotoLightbox({
  src,
  images,
  initialIndex = 0,
  alt,
  onClose,
}: PhotoLightboxProps) {
  const photoList = useMemo(() => {
    if (images && images.length > 0) {
      return images;
    }
    return src ? [src] : [];
  }, [images, src]);

  const maxIndex = Math.max(0, photoList.length - 1);
  const clampIndex = useCallback(
    (idx: number) => Math.min(Math.max(0, idx), maxIndex),
    [maxIndex],
  );

  const [currentIndex, setCurrentIndex] = useState(() => clampIndex(initialIndex));

  useEffect(() => {
    setCurrentIndex(clampIndex(initialIndex));
  }, [initialIndex, clampIndex]);

  const safeIndex = clampIndex(currentIndex);
  const activeSrc = photoList[safeIndex] ?? '';
  const hasMultiple = photoList.length > 1;

  const [scale, setScale] = useState(MIN_ZOOM_SCALE);
  const [offset, setOffset] = useState<Point2D>({ x: 0, y: 0 });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pinchRef = useRef<{ startDist: number; startScale: number } | null>(null);
  const panRef = useRef<{
    startX: number;
    startY: number;
    startOffsetX: number;
    startOffsetY: number;
    moved: boolean;
  } | null>(null);
  const lastTapRef = useRef<number>(0);
  const lastTouchToggleAtRef = useRef<number>(0);

  const getStageSize = useCallback(() => {
    const rect = stageRef.current?.getBoundingClientRect();
    return {
      width: rect && rect.width > 0 ? rect.width : 360,
      height: rect && rect.height > 0 ? rect.height : 480,
    };
  }, []);

  const resetZoom = useCallback(() => {
    setScale(MIN_ZOOM_SCALE);
    setOffset({ x: 0, y: 0 });
    pinchRef.current = null;
    panRef.current = null;
  }, []);

  const applyScale = useCallback(
    (nextRawScale: number) => {
      const nextScale = clampScale(nextRawScale);
      setScale(nextScale);
      setOffset((prev) => clampPanOffset(prev, nextScale, getStageSize()));
    },
    [getStageSize],
  );

  useEffect(() => {
    resetZoom();
  }, [safeIndex, activeSrc, resetZoom]);

  const goPrev = useCallback(() => {
    setCurrentIndex((prev) => Math.max(0, clampIndex(prev) - 1));
  }, [clampIndex]);

  const goNext = useCallback(() => {
    setCurrentIndex((prev) => Math.min(maxIndex, clampIndex(prev) + 1));
  }, [clampIndex, maxIndex]);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length >= 2) {
      const dist = getTouchDistance(e.touches[0]!, e.touches[1]!);
      pinchRef.current = {
        startDist: Math.max(1, dist),
        startScale: scale,
      };
      panRef.current = null;
      return;
    }
    if (e.touches.length === 1) {
      const touch = e.touches[0]!;
      panRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startOffsetX: offset.x,
        startOffsetY: offset.y,
        moved: false,
      };
    }
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length >= 2 && pinchRef.current) {
      const dist = getTouchDistance(e.touches[0]!, e.touches[1]!);
      const nextScale = clampScale(
        pinchRef.current.startScale * (dist / pinchRef.current.startDist),
      );
      setScale(nextScale);
      setOffset((prev) => clampPanOffset(prev, nextScale, getStageSize()));
      return;
    }
    if (e.touches.length === 1 && panRef.current && scale > MIN_ZOOM_SCALE) {
      const touch = e.touches[0]!;
      const dx = touch.clientX - panRef.current.startX;
      const dy = touch.clientY - panRef.current.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        panRef.current.moved = true;
      }
      setOffset(
        clampPanOffset(
          {
            x: panRef.current.startOffsetX + dx,
            y: panRef.current.startOffsetY + dy,
          },
          scale,
          getStageSize(),
        ),
      );
    }
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchRef.current = null;
    }
    if (e.touches.length === 1) {
      const touch = e.touches[0]!;
      panRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startOffsetX: offset.x,
        startOffsetY: offset.y,
        moved: true,
      };
      return;
    }
    if (e.touches.length === 0) {
      const now = Date.now();
      if (panRef.current && !panRef.current.moved) {
        if (now - lastTapRef.current > 0 && now - lastTapRef.current < 300) {
          lastTouchToggleAtRef.current = now;
          if (scale > MIN_ZOOM_SCALE) {
            resetZoom();
          } else {
            applyScale(DOUBLE_TAP_ZOOM_SCALE);
          }
          lastTapRef.current = 0;
        } else {
          lastTapRef.current = now;
        }
      }
      panRef.current = null;
    }
  };

  const handleDoubleClick = () => {
    if (Date.now() - lastTouchToggleAtRef.current < 500) {
      return;
    }
    if (scale > MIN_ZOOM_SCALE) {
      resetZoom();
    } else {
      applyScale(DOUBLE_TAP_ZOOM_SCALE);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && hasMultiple) {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight' && hasMultiple) {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, hasMultiple, goPrev, goNext]);

  const zoomPercent = Math.round(scale * 100);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="照片放大查看"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-ink/90 p-3 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="mb-2 flex w-full max-w-2xl flex-wrap items-center justify-between gap-2 text-paper">
        <div className="flex min-w-0 items-center gap-2">
          <p className="truncate text-sm font-medium">{alt}</p>
          {hasMultiple ? (
            <span className="shrink-0 rounded-full bg-paper/15 px-2.5 py-0.5 text-xs font-medium tabular-nums">
              {safeIndex + 1} / {photoList.length}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="缩小"
            disabled={scale <= MIN_ZOOM_SCALE}
            onClick={() => applyScale(scale - ZOOM_STEP)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-paper/15 text-paper transition hover:bg-paper/25 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="重置缩放"
            onClick={resetZoom}
            className="inline-flex min-h-[44px] min-w-[56px] items-center justify-center rounded-full bg-paper/15 px-2.5 text-xs font-semibold tabular-nums text-paper transition hover:bg-paper/25"
          >
            {zoomPercent}%
          </button>
          <button
            type="button"
            aria-label="放大"
            disabled={scale >= MAX_ZOOM_SCALE}
            onClick={() => applyScale(scale + ZOOM_STEP)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-paper/15 text-paper transition hover:bg-paper/25 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="关闭预览"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-paper/15 text-paper transition hover:bg-paper/25"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>
      <div
        ref={stageRef}
        data-testid="lightbox-stage"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onDoubleClick={handleDoubleClick}
        className="flex h-[72vh] w-full max-w-2xl touch-none select-none items-center justify-center overflow-hidden rounded-2xl bg-ink/40"
      >
        {activeSrc ? (
          <img
            src={activeSrc}
            alt={hasMultiple ? `${alt}（第 ${safeIndex + 1} 张）` : alt}
            draggable={false}
            style={{
              transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
            }}
            className="max-h-[70vh] w-auto max-w-full origin-center object-contain will-change-transform"
          />
        ) : null}
      </div>
      <p className="mt-2 text-[11px] text-paper/70">
        双指捏合或双击可放大查看细节，放大后可单指拖动
      </p>
      {hasMultiple ? (
        <div className="mt-3 flex w-full max-w-2xl items-center justify-center gap-4">
          <button
            type="button"
            aria-label="上一张"
            disabled={safeIndex <= 0}
            onClick={goPrev}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-paper/15 px-4 text-sm font-medium text-paper transition hover:bg-paper/25 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>上一张</span>
          </button>
          <button
            type="button"
            aria-label="下一张"
            disabled={safeIndex >= maxIndex}
            onClick={goNext}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-paper/15 px-4 text-sm font-medium text-paper transition hover:bg-paper/25 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <span>下一张</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function getTaskImages(task: TaskInstanceDTO): string[] {
  if (Array.isArray(task.submittedImageUrls) && task.submittedImageUrls.length > 0) {
    return task.submittedImageUrls;
  }
  return task.submittedImageUrl ? [task.submittedImageUrl] : [];
}

function generatePraiseId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `praise-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ReviewQueuePage() {
  const { token } = useParentAuth();
  const { refreshTick, refreshAll } = useParentRealtime();
  const reasonPrefix = useId();

  const [todayDate, setTodayDate] = useState<string>('');
  const [tasks, setTasks] = useState<TaskInstanceDTO[]>([]);
  const [pendingReviewList, setPendingReviewList] = useState<TaskInstanceDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [reworkOpenId, setReworkOpenId] = useState<string | null>(null);
  const [reworkReasons, setReworkReasons] = useState<Record<string, string>>({});
  const [reworkErrors, setReworkErrors] = useState<Record<string, string>>({});

  const [completedOpen, setCompletedOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{
    images: string[];
    initialIndex: number;
    alt: string;
  } | null>(null);
  const praisingRef = useRef(false);
  const pendingPraiseRef = useRef<Map<string, string>>(new Map());

  const loadTasks = useCallback(
    async (isInitial = false) => {
      if (isInitial) {
        setLoading(true);
      }
      setError(null);
      try {
        const [todayRes, pendingRes] = await Promise.all([
          api.getTodayTasks(),
          api.getPendingReviewTasks(token),
        ]);
        setTodayDate(todayRes.date);
        setTasks(todayRes.tasks);
        setPendingReviewList(
          pendingRes && Array.isArray(pendingRes.tasks)
            ? pendingRes.tasks
            : todayRes.tasks
                .filter((t) => t.status === 'submitted_precredited')
                .sort((a, b) =>
                  (a.submittedAt ?? a.updatedAt).localeCompare(b.submittedAt ?? b.updatedAt),
                ),
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载待验收队列失败，请稍后重试');
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    void loadTasks(true);
  }, [loadTasks]);

  useEffect(() => {
    if (refreshTick > 0) {
      void loadTasks(false);
    }
  }, [refreshTick, loadTasks]);

  const pendingReviewTasks = useMemo(
    () =>
      pendingReviewList
        .filter((t) => t.status === 'submitted_precredited')
        .sort((a, b) => (a.submittedAt ?? a.updatedAt).localeCompare(b.submittedAt ?? b.updatedAt)),
    [pendingReviewList],
  );

  const completedTodayTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.status === 'completed')
        .sort((a, b) => (b.approvedAt ?? b.updatedAt).localeCompare(a.approvedAt ?? a.updatedAt)),
    [tasks],
  );

  const handleApprove = async (task: TaskInstanceDTO, praise: boolean) => {
    if (busyTaskId !== null) {
      return;
    }
    setBusyTaskId(task.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.approveTask(
        token,
        task.id,
        praise ? { praise: true, message: '验收通过，写得很认真！' } : { praise: false },
      );
      setTasks((prev) =>
        prev.map((t) =>
          t.id === res.task.id ? { ...res.task, comments: res.task.comments ?? t.comments } : t,
        ),
      );
      setPendingReviewList((prev) => prev.filter((t) => t.id !== res.task.id));
      setFeedback(
        praise && res.praiseGranted
          ? `已通过「${task.title}」并送上 +1 闪光豆赞赏！`
          : `已通过「${task.title}」验收`,
      );
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : '验收操作失败，请稍后重试');
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleConfirmRework = async (task: TaskInstanceDTO) => {
    if (busyTaskId !== null) {
      return;
    }
    const reason = (reworkReasons[task.id] ?? '').trim();
    if (!reason) {
      setReworkErrors((prev) => ({
        ...prev,
        [task.id]: '请先填写具体的退回原因，方便孩子修改哦',
      }));
      return;
    }

    setBusyTaskId(task.id);
    setError(null);
    setFeedback(null);
    setReworkErrors((prev) => {
      const next = { ...prev };
      delete next[task.id];
      return next;
    });
    try {
      const res = await api.reworkTask(token, task.id, reason);
      setTasks((prev) =>
        prev.map((t) =>
          t.id === res.task.id ? { ...res.task, comments: res.task.comments ?? t.comments } : t,
        ),
      );
      setPendingReviewList((prev) => prev.filter((t) => t.id !== res.task.id));
      setReworkOpenId(null);
      setReworkReasons((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
      setFeedback(`已退回「${task.title}」请孩子补充，已温和提示原因`);
      refreshAll();
    } catch (err) {
      setReworkErrors((prev) => ({
        ...prev,
        [task.id]: err instanceof Error ? err.message : '退回失败，请重试',
      }));
    } finally {
      setBusyTaskId(null);
    }
  };

  const handlePraiseCompleted = async (task: TaskInstanceDTO) => {
    if (praisingRef.current) {
      return;
    }
    praisingRef.current = true;
    setBusyTaskId(task.id);
    setError(null);
    setFeedback(null);
    let praiseId = pendingPraiseRef.current.get(task.id);
    if (!praiseId) {
      praiseId = generatePraiseId();
      pendingPraiseRef.current.set(task.id, praiseId);
    }
    try {
      const res = await api.praiseTask(token, task.id, {
        message: '习惯坚持得很棒，给你点赞！',
        praiseId,
      });
      pendingPraiseRef.current.delete(task.id);
      setFeedback(
        res.praiseGranted ? `已为「${task.title}」送出 +1 闪光豆！` : '这份赞赏已经送出啦',
      );
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送点赞失败，请重试');
    } finally {
      praisingRef.current = false;
      setBusyTaskId(null);
    }
  };

  if (loading) {
    return (
      <div className="paper-card flex min-h-[200px] items-center justify-center p-6 text-sm text-ink-muted">
        正在加载待验收照片...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between px-1">
        <div>
          <h1 className="text-lg font-semibold text-ink">待验收队列</h1>
          <p className="text-xs text-ink-muted">点击照片可全屏放大查看细节</p>
        </div>
        <span className="rounded-full bg-blush/70 px-3 py-1 text-xs font-semibold tabular-nums text-ink">
          {pendingReviewTasks.length} 项待看
        </span>
      </div>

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
            onClick={() => void loadTasks(false)}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-line bg-paper px-3 text-xs font-medium text-ink"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>重试</span>
          </button>
        </div>
      ) : null}

      {pendingReviewTasks.length === 0 ? (
        <div className="paper-card flex flex-col items-center gap-2 px-6 py-10 text-center">
          <ClipboardCheck className="h-8 w-8 text-mint-deep" />
          <p className="text-sm font-medium text-ink">全部验收完成啦</p>
          <p className="text-xs text-ink-muted">孩子提交新作业或屏幕时长截图后会自动出现在这里</p>
        </div>
      ) : (
        <div className="space-y-3">
          {pendingReviewTasks.map((task) => {
            const isBusy = busyTaskId === task.id;
            const reworkOpen = reworkOpenId === task.id;
            const reasonInputId = `${reasonPrefix}-${task.id}`;
            const reworkError = reworkErrors[task.id];
            const images = getTaskImages(task);

            return (
              <article
                key={task.id}
                data-testid={`review-card-${task.id}`}
                className="paper-card space-y-3.5 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="text-base font-semibold text-ink">{task.title}</h2>
                      <span className="rounded-full bg-lavender/60 px-2 py-0.5 text-[11px] font-medium text-ink">
                        {VERIFICATION_LABELS[task.verificationType]}
                      </span>
                      {todayDate && task.scheduledDate !== todayDate ? (
                        <span className="rounded-full bg-amber-soft/75 px-2 py-0.5 text-[11px] font-medium text-ink">
                          {formatShanghaiDateLabel(task.scheduledDate)} 提交
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs tabular-nums text-ink-muted">
                      提交于 {task.submittedAt ? formatShanghaiHhmm(task.submittedAt) : '--:--'} ·
                      已预发 {task.precreditedBaseBeads} 基础豆 / {task.precreditedRareBeads} 闪光豆
                    </p>
                  </div>
                </div>

                {task.submittedNote ? (
                  <p className="rounded-xl bg-cream/80 px-3 py-2 text-xs leading-relaxed text-ink">
                    孩子留言：{task.submittedNote}
                  </p>
                ) : null}

                {images.length === 1 ? (
                  <button
                    type="button"
                    aria-label={`放大查看 ${task.title} 照片`}
                    onClick={() =>
                      setLightbox({
                        images,
                        initialIndex: 0,
                        alt: `${task.title} 提交照片`,
                      })
                    }
                    className="group relative block w-full overflow-hidden rounded-2xl border border-line bg-cream-deep"
                  >
                    <img
                      src={images[0]}
                      alt={`${task.title} 提交照片`}
                      className="max-h-72 w-full object-contain"
                    />
                    <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-full bg-ink/65 px-2.5 py-1 text-[11px] text-paper">
                      <ZoomIn className="h-3.5 w-3.5" />
                      <span>点击放大</span>
                    </span>
                  </button>
                ) : images.length > 1 ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-ink-muted">
                      <span>点击任意一张可全屏左右切换查看</span>
                      <span className="rounded-full bg-cream-deep px-2.5 py-0.5 font-medium tabular-nums text-ink">
                        共 {images.length} 张
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {images.map((imgUrl, idx) => (
                        <button
                          key={`${imgUrl}-${idx}`}
                          type="button"
                          aria-label={`放大查看 ${task.title} 第 ${idx + 1} 张照片`}
                          onClick={() =>
                            setLightbox({
                              images,
                              initialIndex: idx,
                              alt: `${task.title} 提交照片`,
                            })
                          }
                          className="group relative aspect-square overflow-hidden rounded-2xl border border-line bg-cream-deep"
                        >
                          <img
                            src={imgUrl}
                            alt={`${task.title} 第 ${idx + 1} 张`}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute right-1.5 bottom-1.5 rounded-full bg-ink/65 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-paper">
                            {idx + 1}/{images.length}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleApprove(task, true)}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-full bg-mint px-4 text-sm font-semibold text-ink transition hover:bg-mint-deep/60 disabled:opacity-50"
                  >
                    {isBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    <span>验收通过并点赞 (+1 闪光豆)</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleApprove(task, false)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-line bg-paper px-3 text-xs font-medium text-ink transition hover:bg-cream-deep disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4 text-mint-deep" />
                      <span>仅验收通过</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setReworkOpenId((prev) => (prev === task.id ? null : task.id));
                        setReworkErrors((prev) => {
                          const next = { ...prev };
                          delete next[task.id];
                          return next;
                        });
                      }}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-amber-soft-deep/60 bg-amber-soft/35 px-3 text-xs font-medium text-ink transition hover:bg-amber-soft/65 disabled:opacity-50"
                    >
                      <RotateCcw className="h-4 w-4 text-amber-soft-deep" />
                      <span>退回重做</span>
                    </button>
                  </div>
                </div>

                {reworkOpen ? (
                  <div className="space-y-2.5 rounded-2xl border border-amber-soft-deep/50 bg-amber-soft/25 p-3">
                    <label htmlFor={reasonInputId} className="block text-xs font-medium text-ink">
                      退回原因
                    </label>
                    <textarea
                      id={reasonInputId}
                      rows={2}
                      maxLength={160}
                      value={reworkReasons[task.id] ?? ''}
                      onChange={(e) => {
                        setReworkReasons((prev) => ({ ...prev, [task.id]: e.target.value }));
                        if (reworkError) {
                          setReworkErrors((prev) => {
                            const next = { ...prev };
                            delete next[task.id];
                            return next;
                          });
                        }
                      }}
                      placeholder="例如：第 3 页还差两道应用题"
                      className="w-full resize-none rounded-xl border border-line bg-paper px-3 py-2 text-xs text-ink placeholder:text-ink-muted/70 focus:border-amber-soft-deep focus:outline-none"
                    />
                    {reworkError ? (
                      <p role="alert" className="text-xs font-medium text-ink">
                        {reworkError}
                      </p>
                    ) : null}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setReworkOpenId(null)}
                        className="inline-flex min-h-[44px] items-center rounded-full border border-line bg-paper px-4 text-xs text-ink-muted"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleConfirmRework(task)}
                        className="inline-flex min-h-[44px] items-center rounded-full bg-amber-soft px-4 text-xs font-semibold text-ink hover:bg-amber-soft-deep/55 disabled:opacity-50"
                      >
                        确认退回
                      </button>
                    </div>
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

      {/* Collapsible Completed / Habit Check-in Records */}
      <section className="paper-card overflow-hidden">
        <button
          type="button"
          aria-expanded={completedOpen}
          onClick={() => setCompletedOpen((prev) => !prev)}
          className="flex min-h-[52px] w-full items-center justify-between px-4 text-left text-sm font-semibold text-ink"
        >
          <span>今日已验收 / 习惯打卡记录（{completedTodayTasks.length}）</span>
          {completedOpen ? (
            <ChevronUp className="h-4 w-4 text-ink-muted" />
          ) : (
            <ChevronDown className="h-4 w-4 text-ink-muted" />
          )}
        </button>

        {completedOpen ? (
          <div className="space-y-3 border-t border-line/70 p-4">
            {completedTodayTasks.length === 0 ? (
              <p className="py-2 text-center text-xs text-ink-muted">今天还没有已完成记录</p>
            ) : (
              completedTodayTasks.map((task) => {
                const completedImages = getTaskImages(task);
                return (
                  <div
                    key={task.id}
                    className="space-y-2 rounded-2xl border border-line/80 bg-cream/55 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-medium text-ink">{task.title}</span>
                          <span className="rounded-full bg-mint/65 px-2 py-0.5 text-[11px] text-ink">
                            {VERIFICATION_LABELS[task.verificationType]}
                          </span>
                          {completedImages.length > 1 ? (
                            <span className="rounded-full bg-cream-deep px-2 py-0.5 text-[11px] tabular-nums text-ink-muted">
                              共 {completedImages.length} 张
                            </span>
                          ) : null}
                        </div>
                        {task.approvedAt ? (
                          <p className="mt-0.5 text-[11px] tabular-nums text-ink-muted">
                            完成于 {formatShanghaiHhmm(task.approvedAt)}
                          </p>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        disabled={busyTaskId === task.id}
                        onClick={() => void handlePraiseCompleted(task)}
                        className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-blush-deep/50 bg-paper px-3 text-xs font-medium text-ink"
                      >
                        <Heart className="h-3.5 w-3.5 text-blush-deep" />
                        <span>赞赏</span>
                      </button>
                    </div>

                    {task.submittedNote ? (
                      <p className="text-xs leading-relaxed text-ink-muted">{task.submittedNote}</p>
                    ) : null}

                    {completedImages.length === 1 ? (
                      <button
                        type="button"
                        aria-label={`放大查看 ${task.title} 记录照片`}
                        onClick={() =>
                          setLightbox({
                            images: completedImages,
                            initialIndex: 0,
                            alt: `${task.title} 记录照片`,
                          })
                        }
                        className="block overflow-hidden rounded-xl border border-line bg-paper"
                      >
                        <img
                          src={completedImages[0]}
                          alt={`${task.title} 记录照片`}
                          className="h-32 w-auto object-cover"
                        />
                      </button>
                    ) : completedImages.length > 1 ? (
                      <div className="grid grid-cols-3 gap-2">
                        {completedImages.map((imgUrl, idx) => (
                          <button
                            key={`${imgUrl}-${idx}`}
                            type="button"
                            aria-label={`放大查看 ${task.title} 第 ${idx + 1} 张记录照片`}
                            onClick={() =>
                              setLightbox({
                                images: completedImages,
                                initialIndex: idx,
                                alt: `${task.title} 记录照片`,
                              })
                            }
                            className="aspect-square overflow-hidden rounded-xl border border-line bg-paper"
                          >
                            <img
                              src={imgUrl}
                              alt={`${task.title} 记录照片 ${idx + 1}`}
                              className="h-full w-full object-cover"
                            />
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
                  </div>
                );
              })
            )}
          </div>
        ) : null}
      </section>

      {lightbox ? (
        <PhotoLightbox
          images={lightbox.images}
          initialIndex={lightbox.initialIndex}
          alt={lightbox.alt}
          onClose={() => setLightbox(null)}
        />
      ) : null}
    </div>
  );
}
