import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Camera,
  CheckCircle2,
  Clock,
  Gift,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Timer,
} from 'lucide-react';
import type { BeadWalletDTO, TaskInstanceDTO, WishDTO } from '@doudou/shared';
import { CommentThread } from '../components/CommentThread';
import { TaskAttachmentsView } from '../components/TaskAttachmentsView';
import { api } from '../lib/api';
import { BufferPromptCard } from './BufferPromptCard';
import { useChildRealtime } from './ChildLayout';
import {
  FOCUS_MODE_LABELS,
  VERIFICATION_LABELS,
  computeLiveRareBeadDecay,
  computeReorderUpdates,
  formatShanghaiDateLabel,
  formatShanghaiHhmm,
  isTaskOverdue,
} from './childTime';
import { PinnedWishBanner } from './PinnedWishBanner';
import { ScheduleEditorModal } from './ScheduleEditorModal';

function sortTasks(tasks: TaskInstanceDTO[]): TaskInstanceDTO[] {
  return [...tasks].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    return a.createdAt.localeCompare(b.createdAt);
  });
}

function decayBadgeClass(tone: 'gold' | 'amber' | 'muted'): string {
  switch (tone) {
    case 'gold':
      return 'border-amber-soft-deep/60 bg-amber-soft/80 text-ink';
    case 'amber':
      return 'border-blush-deep/50 bg-blush/65 text-ink';
    case 'muted':
      return 'border-line bg-cream-deep/80 text-ink-muted';
  }
}

export function TodayPlanPage() {
  const { refreshTick, overdueTasks, clearOverdueTask } = useChildRealtime();

  const [todayDate, setTodayDate] = useState<string>('');
  const [tasks, setTasks] = useState<TaskInstanceDTO[]>([]);
  const [reworkTasks, setReworkTasks] = useState<TaskInstanceDTO[]>([]);
  const [pinnedWish, setPinnedWish] = useState<WishDTO | null>(null);
  const [wishPoints, setWishPoints] = useState(0);
  const [wallet, setWallet] = useState<BeadWalletDTO | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [editingTask, setEditingTask] = useState<TaskInstanceDTO | null>(null);
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [activatingBufferId, setActivatingBufferId] = useState<string | null>(null);
  const [bufferErrors, setBufferErrors] = useState<Record<string, string>>({});

  const loadData = useCallback(async (isInitial = false, preserveError = false) => {
    if (isInitial) {
      setLoading(true);
    }
    if (!preserveError) {
      setError(null);
    }
    try {
      const [todayRes, wishesRes, beadRes] = await Promise.all([
        api.getTodayTasks(),
        api.getWishes(),
        api.getBeadState(),
      ]);
      setTodayDate(todayRes.date);
      setTasks(todayRes.tasks);
      setReworkTasks(todayRes.reworkTasks);
      setPinnedWish(wishesRes.pinnedWish);
      setWishPoints(wishesRes.wishPoints);
      setWallet(beadRes.wallet);
      setNowMs(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载今日计划失败，请稍后重试。');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(true);
  }, [loadData]);

  useEffect(() => {
    if (refreshTick > 0) {
      void loadData(false);
    }
  }, [refreshTick, loadData]);

  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (overdueTasks.size === 0 || tasks.length === 0) {
      return;
    }
    for (const task of tasks) {
      if (!overdueTasks.has(task.id)) {
        continue;
      }
      const recordedStart = overdueTasks.get(task.id);
      if (
        task.status !== 'pending' ||
        (recordedStart !== null && recordedStart !== task.plannedStartAt)
      ) {
        clearOverdueTask(task.id);
      }
    }
  }, [tasks, overdueTasks, clearOverdueTask]);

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
    return Array.from(map.values()).sort((a, b) => {
      if (a.scheduledDate !== b.scheduledDate) {
        return a.scheduledDate.localeCompare(b.scheduledDate);
      }
      return a.sortOrder - b.sortOrder;
    });
  }, [reworkTasks, tasks]);

  const regularTasks = useMemo(() => {
    const reworkIds = new Set(combinedReworkTasks.map((t) => t.id));
    return sortTasks(tasks.filter((t) => !reworkIds.has(t.id)));
  }, [tasks, combinedReworkTasks]);

  const pendingIdsInOrder = useMemo(
    () => regularTasks.filter((t) => t.status === 'pending').map((t) => t.id),
    [regularTasks],
  );

  const completedCount = useMemo(
    () =>
      tasks.filter((t) => t.status === 'completed' || t.status === 'submitted_precredited').length,
    [tasks],
  );

  const handleActivateBuffer = async (taskId: string) => {
    setActivatingBufferId(taskId);
    setBufferErrors((prev) => {
      if (!(taskId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
    try {
      const updated = await api.activateBuffer(taskId);
      setTasks((prev) =>
        prev.map((t) =>
          t.id === updated.id ? { ...updated, comments: updated.comments ?? t.comments } : t,
        ),
      );
      setNowMs(Date.now());
    } catch (err) {
      const msg = err instanceof Error ? err.message : '开启收尾缓冲失败，请稍后重试。';
      setBufferErrors((prev) => ({ ...prev, [taskId]: msg }));
    } finally {
      setActivatingBufferId(null);
    }
  };

  const handleSaveSchedule = async (taskId: string, plannedStartIso: string) => {
    const updated = await api.rescheduleChildTask(taskId, { plannedStartAt: plannedStartIso });
    clearOverdueTask(taskId);
    setTasks((prev) =>
      prev.map((t) =>
        t.id === updated.id ? { ...updated, comments: updated.comments ?? t.comments } : t,
      ),
    );
    setNowMs(Date.now());
  };

  const handleMoveTask = async (taskId: string, direction: 'up' | 'down') => {
    const updates = computeReorderUpdates(regularTasks, taskId, direction);
    if (updates.length === 0) {
      return;
    }

    const orderMap = new Map(updates.map((u) => [u.id, u.sortOrder]));
    setReorderingId(taskId);
    try {
      await Promise.all(
        updates.map((u) => api.rescheduleChildTask(u.id, { sortOrder: u.sortOrder })),
      );
      setTasks((prev) =>
        prev.map((task) => {
          const nextOrder = orderMap.get(task.id);
          return nextOrder !== undefined ? { ...task, sortOrder: nextOrder } : task;
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '调整顺序失败，请稍后再试。');
      void loadData(false, true);
    } finally {
      setReorderingId(null);
    }
  };

  if (loading) {
    return (
      <div className="paper-card flex min-h-[220px] items-center justify-center p-8 text-sm text-ink-muted">
        正在打开今天的小手账...
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-10">
      {error ? (
        <div
          role="alert"
          className="paper-card flex flex-wrap items-center justify-between gap-3 border-blush-deep bg-blush/35 px-4 py-3 text-sm text-ink"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadData(false)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line bg-paper px-4 text-xs font-medium text-ink"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>重新加载</span>
          </button>
        </div>
      ) : null}

      {/* Top compact wallet & date strip */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="paper-card flex items-center justify-between px-4 py-3.5">
          <div>
            <p className="text-xs text-ink-muted">今日日期</p>
            <p className="mt-0.5 text-base font-semibold text-ink">
              {todayDate ? formatShanghaiDateLabel(todayDate) : '今天'}
            </p>
          </div>
          <span className="rounded-full bg-cream-deep px-3 py-1 text-xs font-medium tabular-nums text-ink-muted">
            {completedCount} / {tasks.length} 已完成
          </span>
        </div>

        <Link
          to="/child/beads"
          className="paper-card flex min-h-[44px] items-center justify-between px-4 py-3.5 transition hover:bg-mint/25"
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-2xl bg-mint/70 text-ink">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs text-ink-muted">待拼豆袋</p>
              <p className="text-sm font-semibold tabular-nums text-ink">
                普通 {wallet?.availableBaseBeads ?? 0} · 闪光 {wallet?.availableRareBeads ?? 0}
              </p>
            </div>
          </div>
        </Link>

        <Link
          to="/child/wishes"
          className="paper-card flex min-h-[44px] items-center justify-between px-4 py-3.5 transition hover:bg-lavender/25"
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-2xl bg-lavender/75 text-ink">
              <Gift className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs text-ink-muted">心愿积分</p>
              <p className="text-sm font-semibold tabular-nums text-ink">{wishPoints} 分</p>
            </div>
          </div>
        </Link>
      </section>

      <PinnedWishBanner pinnedWish={pinnedWish} wishPoints={wishPoints} />

      {/* Top 待补充 Rework Section */}
      {combinedReworkTasks.length > 0 ? (
        <section
          aria-label="待补充"
          className="paper-card space-y-3 border-amber-soft-deep/60 bg-amber-soft/40 p-4 sm:p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-amber-soft text-ink">
                <Camera className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-ink">待补充</h2>
                <p className="text-xs text-ink-muted">把这几处小细节补齐，豆豆就稳稳到位啦</p>
              </div>
            </div>
            <span className="rounded-full bg-paper px-2.5 py-0.5 text-xs font-semibold tabular-nums text-ink">
              {combinedReworkTasks.length} 项
            </span>
          </div>

          <div className="space-y-2.5">
            {combinedReworkTasks.map((task) => {
              const isPriorDay = todayDate !== '' && task.scheduledDate !== todayDate;
              return (
                <div
                  key={task.id}
                  className="rounded-2xl border border-amber-soft-deep/40 bg-paper p-3.5"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-ink">{task.title}</h3>
                      {isPriorDay ? (
                        <span className="rounded-full bg-cream-deep px-2 py-0.5 text-xs text-ink-muted">
                          {formatShanghaiDateLabel(task.scheduledDate)}
                        </span>
                      ) : null}
                      <span className="rounded-full bg-amber-soft/75 px-2 py-0.5 text-xs text-ink">
                        {VERIFICATION_LABELS[task.verificationType]}
                      </span>
                    </div>
                    <p className="flex items-start gap-1.5 text-xs leading-relaxed text-ink-muted">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-soft-deep" />
                      <span>{task.reworkReason?.trim() || '家长希望你再补充一下照片细节～'}</span>
                    </p>
                  </div>

                  <Link
                    to={`/child/focus/${task.id}`}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-amber-soft px-4 text-sm font-semibold text-ink transition hover:bg-amber-soft-deep/50"
                  >
                    <Camera className="h-4 w-4" />
                    <span>去补交照片</span>
                  </Link>
                </div>
                <TaskAttachmentsView attachments={task.attachments} compact />
                <CommentThread
                  comments={task.comments}
                  role="child"
                  targetType="task"
                  onSubmit={(content) => api.addChildTaskComment(task.id, content)}
                />
              </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Today's Task List */}
      <section aria-label="今天的任务" className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base font-semibold text-ink">今天的任务</h2>
          <span className="text-xs text-ink-muted">按自己舒服的顺序慢慢完成</span>
        </div>

        {regularTasks.length === 0 ? (
          <div className="paper-card p-8 text-center text-sm text-ink-muted">
            今天暂时没有新任务啦，可以去拼豆画板放松一下～
          </div>
        ) : (
          <div className="space-y-3">
            {regularTasks.map((task) => {
              const decay = computeLiveRareBeadDecay(task, nowMs);
              const overdue = isTaskOverdue(task, nowMs, overdueTasks);
              const pendingPos = pendingIdsInOrder.indexOf(task.id);
              const canMoveUp = task.status === 'pending' && pendingPos > 0;
              const canMoveDown =
                task.status === 'pending' &&
                pendingPos !== -1 &&
                pendingPos < pendingIdsInOrder.length - 1;
              const isStartable = task.status === 'pending' || task.status === 'buffer_active';
              const isFocusing = task.status === 'focusing' || task.status === 'focus_paused';
              const isScreenShot = task.verificationType === 'screen_time_screenshot';

              return (
                <article
                  key={task.id}
                  data-testid={`task-card-${task.id}`}
                  className="paper-card p-4 transition sm:p-5"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-ink">{task.title}</h3>
                        <span className="rounded-full bg-cream-deep px-2.5 py-0.5 text-xs text-ink-muted">
                          {VERIFICATION_LABELS[task.verificationType]}
                        </span>
                        <span className="rounded-full bg-lavender/45 px-2.5 py-0.5 text-xs text-ink-muted">
                          {FOCUS_MODE_LABELS[task.focusMode]}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-muted">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="h-3.5 w-3.5" />
                          计划 {formatShanghaiHhmm(task.plannedStartAt)}
                        </span>
                        <span className="tabular-nums">
                          最晚 {formatShanghaiHhmm(task.latestDeadlineAt)}
                        </span>
                        <span className="tabular-nums">约 {task.estimatedMinutes} 分钟</span>
                        <span className="font-medium text-ink">{task.baseBeads} 颗基础豆</span>

                        {isStartable ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${decayBadgeClass(
                              decay.tone,
                            )}`}
                          >
                            <Sparkles className="h-3 w-3" />
                            <span>{decay.label}</span>
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
                      {task.status === 'pending' ? (
                        <>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`上移 ${task.title}`}
                              disabled={!canMoveUp || reorderingId !== null}
                              onClick={() => void handleMoveTask(task.id, 'up')}
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-line bg-cream text-ink transition hover:bg-cream-deep disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <ArrowUp className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={`下移 ${task.title}`}
                              disabled={!canMoveDown || reorderingId !== null}
                              onClick={() => void handleMoveTask(task.id, 'down')}
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-line bg-cream text-ink transition hover:bg-cream-deep disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <ArrowDown className="h-4 w-4" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => setEditingTask(task)}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line bg-paper px-3.5 text-sm text-ink transition hover:bg-cream-deep"
                          >
                            <SlidersHorizontal className="h-4 w-4 text-ink-muted" />
                            <span>调时间</span>
                          </button>

                          {!overdue ? (
                            <Link
                              to={`/child/focus/${task.id}`}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-blush px-4 text-sm font-semibold text-ink transition hover:bg-blush-deep/65"
                            >
                              <Play className="h-4 w-4" />
                              <span>{isScreenShot ? '去传截图' : '开始专注'}</span>
                            </Link>
                          ) : null}
                        </>
                      ) : null}

                      {isFocusing ? (
                        <Link
                          to={`/child/focus/${task.id}`}
                          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-mint px-4 text-sm font-semibold text-ink transition hover:bg-mint-deep/60"
                        >
                          <Timer className="h-4 w-4" />
                          <span>继续专注</span>
                        </Link>
                      ) : null}

                      {task.status === 'submitted_precredited' ? (
                        <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-lavender/65 px-4 text-sm font-medium text-ink">
                          <CheckCircle2 className="h-4 w-4 text-lavender-deep" />
                          <span>已提交待赞</span>
                        </span>
                      ) : null}

                      {task.status === 'completed' ? (
                        <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-mint/80 px-4 text-sm font-medium text-ink">
                          <CheckCircle2 className="h-4 w-4 text-mint-deep" />
                          <span>已完成</span>
                        </span>
                      ) : null}

                      {task.status === 'missed' ? (
                        <span className="inline-flex min-h-[44px] items-center rounded-full bg-cream-deep px-4 text-sm text-ink-muted">
                          今日已过
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {overdue ? (
                    <BufferPromptCard
                      task={task}
                      nowMs={nowMs}
                      onActivateBuffer={handleActivateBuffer}
                      isActivating={activatingBufferId === task.id}
                      error={bufferErrors[task.id] ?? null}
                    />
                  ) : null}

                  <TaskAttachmentsView attachments={task.attachments} />

                  <CommentThread
                    comments={task.comments}
                    role="child"
                    targetType="task"
                    onSubmit={(content) => api.addChildTaskComment(task.id, content)}
                  />
                </article>
              );
            })}
          </div>
        )}
      </section>

      {editingTask ? (
        <ScheduleEditorModal
          task={editingTask}
          nowMs={nowMs}
          onClose={() => setEditingTask(null)}
          onSave={handleSaveSchedule}
        />
      ) : null}
    </div>
  );
}
