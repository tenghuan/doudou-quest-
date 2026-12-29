import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Gift,
  HeartHandshake,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
  ZoomIn,
} from 'lucide-react';
import type { WishDTO } from '@doudou/shared';
import { CommentThread } from '../components/CommentThread';
import { api } from '../lib/api';
import { SHANGHAI_TIME_ZONE, formatShanghaiDateLabel } from '../child/childTime';
import { useParentAuth } from './ParentAuthGate';
import { useParentRealtime } from './ParentLayout';
import { PhotoLightbox } from './ReviewQueuePage';

const datePartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SHANGHAI_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function formatDate(iso: string | null): string {
  if (!iso) {
    return '';
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso;
  }
  const parts = datePartsFormatter.formatToParts(d);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (!year || !month || !day) {
    return '';
  }
  return formatShanghaiDateLabel(`${year}-${month}-${day}`);
}

interface WishDraft {
  costPoints: string;
  parentNote: string;
  error: string | null;
}

export function ParentWishPage() {
  const { token } = useParentAuth();
  const { refreshTick, refreshAll } = useParentRealtime();
  const fieldPrefix = useId();

  const [wishes, setWishes] = useState<WishDTO[]>([]);
  const [wishPoints, setWishPoints] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, WishDraft>>({});
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);

  const loadWishes = useCallback(async (isInitial = false) => {
    if (isInitial) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await api.getWishes();
      setWishes(res.wishes);
      setWishPoints(res.wishPoints);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载心愿列表失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWishes(true);
  }, [loadWishes]);

  useEffect(() => {
    if (refreshTick > 0) {
      void loadWishes(false);
    }
  }, [refreshTick, loadWishes]);

  const pendingWishes = useMemo(
    () => wishes.filter((w) => w.status === 'pending_review'),
    [wishes],
  );
  const redeemWishes = useMemo(
    () => wishes.filter((w) => w.status === 'redeem_requested'),
    [wishes],
  );
  const historyWishes = useMemo(
    () =>
      wishes.filter(
        (w) => w.status === 'approved' || w.status === 'returned' || w.status === 'fulfilled',
      ),
    [wishes],
  );

  const getDraft = (id: string): WishDraft =>
    drafts[id] ?? { costPoints: '', parentNote: '', error: null };

  const updateDraft = (id: string, patch: Partial<WishDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] ?? { costPoints: '', parentNote: '', error: null }), ...patch },
    }));
  };

  const handleApproveWish = async (wish: WishDTO) => {
    if (busyId !== null) {
      return;
    }
    const draft = getDraft(wish.id);
    const parsedPoints = Number(draft.costPoints);
    if (!Number.isInteger(parsedPoints) || parsedPoints <= 0) {
      updateDraft(wish.id, { error: '请填写正整数心愿积分定价' });
      return;
    }

    setBusyId(wish.id);
    setError(null);
    setFeedback(null);
    updateDraft(wish.id, { error: null });
    try {
      const trimmedNote = draft.parentNote.trim();
      const updated = await api.reviewWish(token, wish.id, {
        action: 'approve',
        costPoints: parsedPoints,
        ...(trimmedNote ? { parentNote: trimmedNote } : {}),
      });
      setWishes((prev) =>
        prev.map((w) =>
          w.id === updated.id ? { ...updated, comments: updated.comments ?? w.comments } : w,
        ),
      );
      setFeedback(`已通过「${wish.title}」并定价 ${parsedPoints} 心愿积分`);
      refreshAll();
    } catch (err) {
      updateDraft(wish.id, { error: err instanceof Error ? err.message : '审核失败，请重试' });
    } finally {
      setBusyId(null);
    }
  };

  const handleReturnWish = async (wish: WishDTO) => {
    if (busyId !== null) {
      return;
    }
    const draft = getDraft(wish.id);
    const trimmedNote = draft.parentNote.trim();
    if (!trimmedNote) {
      updateDraft(wish.id, { error: '退回商量时请先填写家长留言哦' });
      return;
    }

    setBusyId(wish.id);
    setError(null);
    setFeedback(null);
    updateDraft(wish.id, { error: null });
    try {
      const updated = await api.reviewWish(token, wish.id, {
        action: 'return',
        parentNote: trimmedNote,
      });
      setWishes((prev) =>
        prev.map((w) =>
          w.id === updated.id ? { ...updated, comments: updated.comments ?? w.comments } : w,
        ),
      );
      setFeedback(`已退回「${wish.title}」并留言给孩子`);
      refreshAll();
    } catch (err) {
      updateDraft(wish.id, { error: err instanceof Error ? err.message : '退回失败，请重试' });
    } finally {
      setBusyId(null);
    }
  };

  const handleFulfillWish = async (wish: WishDTO) => {
    if (busyId !== null) {
      return;
    }
    setBusyId(wish.id);
    setError(null);
    setFeedback(null);
    try {
      const updated = await api.fulfillWish(token, wish.id);
      setWishes((prev) =>
        prev.map((w) =>
          w.id === updated.id ? { ...updated, comments: updated.comments ?? w.comments } : w,
        ),
      );
      setFeedback(`已确认线下兑现「${wish.title}」！`);
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : '确认兑现失败，请稍后重试');
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="paper-card flex min-h-[200px] items-center justify-center p-6 text-sm text-ink-muted">
        正在加载心愿审批列表...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2 px-1">
        <div>
          <h1 className="text-lg font-semibold text-ink">心愿审批与兑现</h1>
          <p className="text-xs text-ink-muted">孩子当前心愿积分：{wishPoints} 分</p>
        </div>
        <span className="rounded-full bg-amber-soft/75 px-3 py-1 text-xs font-semibold tabular-nums text-ink">
          待处理 {pendingWishes.length + redeemWishes.length}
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
            onClick={() => void loadWishes(false)}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-line bg-paper px-3 text-xs font-medium text-ink"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>重试</span>
          </button>
        </div>
      ) : null}

      {/* Redeem Requested */}
      {redeemWishes.length > 0 ? (
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-1.5 px-1 text-sm font-semibold text-ink">
            <Sparkles className="h-4 w-4 text-amber-soft-deep" />
            <span>申请兑现中（{redeemWishes.length}）</span>
          </h2>
          {redeemWishes.map((wish) => (
            <article
              key={wish.id}
              data-testid={`parent-wish-${wish.id}`}
              className="paper-card space-y-3 border-amber-soft-deep/70 bg-amber-soft/30 p-4"
            >
              <div className="flex items-start gap-3">
                {wish.imageUrl ? (
                  <button
                    type="button"
                    aria-label={`放大查看 ${wish.title} 图片`}
                    onClick={() => setLightbox({ src: wish.imageUrl!, alt: wish.title })}
                    className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-line bg-paper"
                  >
                    <img src={wish.imageUrl} alt={wish.title} className="h-full w-full object-cover" />
                  </button>
                ) : (
                  <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-soft text-ink">
                    <Gift className="h-5 w-5 text-amber-soft-deep" />
                  </span>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-base font-semibold text-ink">{wish.title}</h3>
                  <p className="text-xs tabular-nums text-ink-muted">
                    消耗 {wish.costPoints ?? 0} 心愿积分 · 申请于 {formatDate(wish.redeemedAt)}
                  </p>
                  {wish.note ? <p className="text-xs text-ink-muted">{wish.note}</p> : null}
                </div>
              </div>

              <button
                type="button"
                disabled={busyId === wish.id}
                onClick={() => void handleFulfillWish(wish)}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-full bg-amber-soft px-4 text-sm font-semibold text-ink shadow-xs transition hover:bg-amber-soft-deep/55 disabled:opacity-60"
              >
                {busyId === wish.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                <span>确认已线下兑现</span>
              </button>

              <CommentThread
                comments={wish.comments}
                role="parent"
                targetType="wish"
                onSubmit={(content) => api.addParentWishComment(token, wish.id, content)}
              />
            </article>
          ))}
        </section>
      ) : null}

      {/* Pending Review Wishes */}
      <section className="space-y-2.5">
        <h2 className="flex items-center gap-1.5 px-1 text-sm font-semibold text-ink">
          <Clock className="h-4 w-4 text-lavender-deep" />
          <span>待审核心愿（{pendingWishes.length}）</span>
        </h2>

        {pendingWishes.length === 0 ? (
          <div className="paper-card p-6 text-center text-xs text-ink-muted">
            暂时没有待审核的新心愿
          </div>
        ) : (
          pendingWishes.map((wish) => {
            const draft = getDraft(wish.id);
            const pointsInputId = `${fieldPrefix}-points-${wish.id}`;
            const noteInputId = `${fieldPrefix}-note-${wish.id}`;
            const isBusy = busyId === wish.id;

            return (
              <article
                key={wish.id}
                data-testid={`parent-wish-${wish.id}`}
                className="paper-card space-y-3.5 p-4"
              >
                <div className="flex items-start gap-3">
                  {wish.imageUrl ? (
                    <button
                      type="button"
                      aria-label={`放大查看 ${wish.title} 图片`}
                      onClick={() => setLightbox({ src: wish.imageUrl!, alt: wish.title })}
                      className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-line bg-cream-deep"
                    >
                      <img src={wish.imageUrl} alt={wish.title} className="h-full w-full object-cover" />
                      <span className="absolute right-1 bottom-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-ink/60 text-paper">
                        <ZoomIn className="h-3.5 w-3.5" />
                      </span>
                    </button>
                  ) : (
                    <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-lavender/65 text-ink">
                      <HeartHandshake className="h-5 w-5" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3 className="text-base font-semibold text-ink">{wish.title}</h3>
                    {wish.note ? (
                      <p className="text-xs leading-relaxed text-ink-muted">{wish.note}</p>
                    ) : null}
                    <p className="text-[11px] text-ink-muted">提交于 {formatDate(wish.createdAt)}</p>
                  </div>
                </div>

                <div className="space-y-3 border-t border-line/70 pt-3">
                  <div className="space-y-1">
                    <label htmlFor={pointsInputId} className="block text-xs font-medium text-ink">
                      定价（心愿积分）
                    </label>
                    <input
                      id={pointsInputId}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      step={1}
                      value={draft.costPoints}
                      onChange={(e) => updateDraft(wish.id, { costPoints: e.target.value, error: null })}
                      placeholder="例如：40"
                      className="min-h-[46px] w-full rounded-2xl border border-line bg-cream/70 px-3.5 text-sm tabular-nums text-ink focus:border-lavender-deep focus:bg-paper focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor={noteInputId} className="block text-xs font-medium text-ink">
                      家长留言
                    </label>
                    <textarea
                      id={noteInputId}
                      rows={2}
                      maxLength={160}
                      value={draft.parentNote}
                      onChange={(e) => updateDraft(wish.id, { parentNote: e.target.value, error: null })}
                      placeholder="通过时可选填写鼓励；退回商量时请说明原因"
                      className="w-full resize-none rounded-2xl border border-line bg-cream/70 px-3.5 py-2 text-xs text-ink placeholder:text-ink-muted/70 focus:border-lavender-deep focus:bg-paper focus:outline-none"
                    />
                  </div>

                  {draft.error ? (
                    <p
                      role="alert"
                      className="rounded-xl border border-amber-soft-deep/60 bg-amber-soft/40 px-3 py-2 text-xs text-ink"
                    >
                      {draft.error}
                    </p>
                  ) : null}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleReturnWish(wish)}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-amber-soft-deep/60 bg-amber-soft/30 px-3 text-xs font-medium text-ink disabled:opacity-50"
                    >
                      退回商量
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleApproveWish(wish)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full bg-lavender px-3 text-xs font-semibold text-ink transition hover:bg-lavender-deep/60 disabled:opacity-50"
                    >
                      {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      <span>审核通过并定价</span>
                    </button>
                  </div>
                </div>

                <CommentThread
                  comments={wish.comments}
                  role="parent"
                  targetType="wish"
                  onSubmit={(content) => api.addParentWishComment(token, wish.id, content)}
                />
              </article>
            );
          })
        )}
      </section>

      {/* History List */}
      <section className="space-y-2.5">
        <h2 className="px-1 text-sm font-semibold text-ink">
          已生效 / 已退回 / 已兑现（{historyWishes.length}）
        </h2>

        {historyWishes.length === 0 ? (
          <div className="paper-card p-6 text-center text-xs text-ink-muted">暂无历史记录</div>
        ) : (
          <div className="space-y-2.5">
            {historyWishes.map((wish) => {
              const badge =
                wish.status === 'approved'
                  ? { label: '已生效', className: 'bg-lavender/65 text-ink' }
                  : wish.status === 'returned'
                    ? { label: '已退回', className: 'bg-amber-soft/75 text-ink' }
                    : { label: '已兑现', className: 'bg-mint/75 text-ink' };

              return (
                <article key={wish.id} className="paper-card space-y-2 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-semibold text-ink">{wish.title}</h3>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs tabular-nums text-ink-muted">
                        {wish.costPoints !== null ? `${wish.costPoints} 心愿积分` : '待重新定价'}
                        {wish.status === 'fulfilled' && wish.fulfilledAt
                          ? ` · 兑现于 ${formatDate(wish.fulfilledAt)}`
                          : ''}
                      </p>
                    </div>
                    {wish.imageUrl ? (
                      <button
                        type="button"
                        aria-label={`放大查看 ${wish.title} 图片`}
                        onClick={() => setLightbox({ src: wish.imageUrl!, alt: wish.title })}
                        className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-line"
                      >
                        <img src={wish.imageUrl} alt={wish.title} className="h-full w-full object-cover" />
                      </button>
                    ) : null}
                  </div>
                  {wish.parentNote ? (
                    <p className="rounded-xl bg-cream/80 px-3 py-1.5 text-xs text-ink-muted">
                      家长留言：{wish.parentNote}
                    </p>
                  ) : null}

                  <CommentThread
                    comments={wish.comments}
                    role="parent"
                    targetType="wish"
                    onSubmit={(content) => api.addParentWishComment(token, wish.id, content)}
                  />
                </article>
              );
            })}
          </div>
        )}
      </section>

      {lightbox ? (
        <PhotoLightbox
          src={lightbox.src}
          alt={lightbox.alt}
          onClose={() => setLightbox(null)}
        />
      ) : null}
    </div>
  );
}
