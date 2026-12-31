import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Gift,
  Heart,
  MessageCircleHeart,
  Pin,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { WishDTO } from '@doudou/shared';
import { CommentThread } from '../../components/CommentThread';
import { api } from '../../lib/api';
import { useChildRealtime } from '../ChildLayout';
import { SHANGHAI_TIME_ZONE, formatShanghaiDateLabel } from '../childTime';
import { CreateWishModal } from './CreateWishModal';

type WishFilterTab = 'active' | 'review' | 'fulfilled';

const shanghaiDatePartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SHANGHAI_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function formatIsoDate(iso: string | null): string {
  if (!iso) {
    return '';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const parts = shanghaiDatePartsFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (!year || !month || !day) {
    return '';
  }
  return formatShanghaiDateLabel(`${year}-${month}-${day}`);
}

export function ChildWishlistPage() {
  const { refreshTick } = useChildRealtime();

  const [wishes, setWishes] = useState<WishDTO[]>([]);
  const [wishPoints, setWishPoints] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WishFilterTab>('active');
  const [createOpen, setCreateOpen] = useState(false);
  const [pinningId, setPinningId] = useState<string | null>(null);
  const [redeemTarget, setRedeemTarget] = useState<WishDTO | null>(null);
  const [redeeming, setRedeeming] = useState(false);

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
      setError(err instanceof Error ? err.message : '加载心愿清单失败，请稍后重试。');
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

  useEffect(() => {
    if (!redeemTarget) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !redeeming) {
        setRedeemTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [redeemTarget, redeeming]);

  const activeWishes = useMemo(
    () =>
      wishes
        .filter((w) => w.status === 'approved' || w.status === 'redeem_requested')
        .sort((a, b) => {
          if (a.isPinned !== b.isPinned) {
            return a.isPinned ? -1 : 1;
          }
          if (a.status !== b.status) {
            return a.status === 'approved' ? -1 : 1;
          }
          return b.createdAt.localeCompare(a.createdAt);
        }),
    [wishes],
  );

  const reviewWishes = useMemo(
    () => wishes.filter((w) => w.status === 'pending_review' || w.status === 'returned'),
    [wishes],
  );

  const fulfilledWishes = useMemo(
    () => wishes.filter((w) => w.status === 'fulfilled'),
    [wishes],
  );

  const visibleWishes =
    activeTab === 'active'
      ? activeWishes
      : activeTab === 'review'
        ? reviewWishes
        : fulfilledWishes;

  const handleCreatedWish = (created: WishDTO) => {
    setWishes((prev) => [created, ...prev.filter((w) => w.id !== created.id)]);
    setCreateOpen(false);
    setActiveTab('review');
    setNotice('新心愿已经提交啦，等待家长帮忙看看并定积分～');
  };

  const handlePinWish = async (wishId: string) => {
    setPinningId(wishId);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.pinWish(wishId);
      setWishes((prev) =>
        prev.map((w) => ({
          ...w,
          isPinned: w.id === updated.id,
        })),
      );
      setNotice(`已把「${updated.title}」置顶到首页啦～`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '置顶失败，请稍后重试。');
    } finally {
      setPinningId(null);
    }
  };

  const handleConfirmRedeem = async () => {
    if (!redeemTarget || redeeming) {
      return;
    }
    setRedeeming(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.redeemWish(redeemTarget.id);
      setWishes((prev) =>
        prev.map((w) =>
          w.id === res.wish.id ? { ...res.wish, comments: res.wish.comments ?? w.comments } : w,
        ),
      );
      setWishPoints(res.wallet.wishPointsBalance);
      setNotice(`已提交「${res.wish.title}」兑现申请，等待家长帮你完成啦～`);
      setRedeemTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '申请兑现失败，请稍后重试。');
      setRedeemTarget(null);
    } finally {
      setRedeeming(false);
    }
  };

  if (loading) {
    return (
      <div className="paper-card flex min-h-[220px] items-center justify-center p-8 text-sm text-ink-muted">
        正在翻开你的心愿清单...
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-10">
      {/* Header with balance & CTA */}
      <section className="paper-card flex flex-col gap-4 bg-gradient-to-r from-paper via-lavender/20 to-blush/20 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-lavender/80 text-ink shadow-xs">
            <Gift className="h-6 w-6" />
          </span>
          <div>
            <p className="text-xs text-ink-muted">当前心愿积分</p>
            <p className="mt-0.5 flex items-baseline gap-1">
              <span
                data-testid="wish-points-balance"
                className="text-2xl font-bold tabular-nums text-ink"
              >
                {wishPoints}
              </span>
              <span className="text-xs text-ink-muted">分（独立于拼豆豆袋）</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-lavender px-5 text-sm font-semibold text-ink shadow-xs transition hover:bg-lavender-deep/60"
        >
          <span className="inline-flex items-center gap-1">+ 许个新心愿</span>
        </button>
      </section>

      {notice ? (
        <div
          role="status"
          className="paper-card flex items-center justify-between gap-3 border-mint-deep/60 bg-mint/35 px-4 py-3 text-sm text-ink"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-mint-deep" />
            <span>{notice}</span>
          </span>
          <button
            type="button"
            aria-label="收起提示"
            onClick={() => setNotice(null)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-muted hover:bg-paper"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="paper-card flex flex-wrap items-center justify-between gap-3 border-amber-soft-deep/60 bg-amber-soft/35 px-4 py-3 text-sm text-ink"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadWishes(false)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line bg-paper px-4 text-xs font-medium text-ink"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>重新加载</span>
          </button>
        </div>
      ) : null}

      {/* Filter tabs */}
      <div role="tablist" aria-label="心愿状态筛选" className="flex flex-wrap gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'active'}
          onClick={() => setActiveTab('active')}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-sm transition ${
            activeTab === 'active'
              ? 'border-lavender-deep bg-lavender/85 font-semibold text-ink shadow-xs'
              : 'border-line bg-paper text-ink-muted hover:bg-lavender/25'
          }`}
        >
          <span>进行中 ({activeWishes.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'review'}
          onClick={() => setActiveTab('review')}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-sm transition ${
            activeTab === 'review'
              ? 'border-amber-soft-deep bg-amber-soft/80 font-semibold text-ink shadow-xs'
              : 'border-line bg-paper text-ink-muted hover:bg-amber-soft/30'
          }`}
        >
          <span>待审核与退回 ({reviewWishes.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'fulfilled'}
          onClick={() => setActiveTab('fulfilled')}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-sm transition ${
            activeTab === 'fulfilled'
              ? 'border-mint-deep bg-mint/85 font-semibold text-ink shadow-xs'
              : 'border-line bg-paper text-ink-muted hover:bg-mint/25'
          }`}
        >
          <span>已兑现 ({fulfilledWishes.length})</span>
        </button>
      </div>

      {/* Wishes list */}
      <div role="tabpanel" className="space-y-3">
        {visibleWishes.length === 0 ? (
          <div className="paper-card flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
            <Heart className="h-8 w-8 text-blush-deep" />
            <p className="text-sm font-medium text-ink">
              {activeTab === 'active'
                ? '还没有进行中的心愿'
                : activeTab === 'review'
                  ? '暂时没有待审核或退回的心愿'
                  : '还没有已兑现的心愿记录'}
            </p>
            <p className="text-xs text-ink-muted">
              {activeTab === 'active'
                ? '点右上角「+ 许个新心愿」，把想要的小目标加进来吧～'
                : '继续保持好节奏，每一个小心愿都会慢慢实现。'}
            </p>
          </div>
        ) : (
          visibleWishes.map((wish) => {
            const costPoints = wish.costPoints ?? 0;
            const hasCost = costPoints > 0;
            const canRedeem = wish.status === 'approved' && hasCost && wishPoints >= costPoints;
            const remaining = hasCost ? Math.max(0, costPoints - wishPoints) : 0;
            const progressPct = hasCost
              ? Math.min(100, Math.round((Math.min(wishPoints, costPoints) / costPoints) * 100))
              : 0;

            const cardAccentClass =
              wish.status === 'returned'
                ? 'border-amber-soft-deep/55 bg-amber-soft/20'
                : wish.status === 'redeem_requested'
                  ? 'border-lavender-deep/55 bg-lavender/15'
                  : wish.status === 'fulfilled'
                    ? 'border-mint-deep/50 bg-mint/15'
                    : '';

            return (
              <article
                key={wish.id}
                data-testid={`wish-card-${wish.id}`}
                className={`paper-card space-y-3.5 p-4 sm:p-5 ${cardAccentClass}`}
              >
                <div className="flex items-start gap-3.5">
                  {wish.imageUrl ? (
                    <img
                      src={wish.imageUrl}
                      alt={wish.title}
                      className="h-16 w-16 shrink-0 rounded-2xl border border-line object-cover sm:h-20 sm:w-20"
                    />
                  ) : (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-line bg-cream-deep/65 text-ink sm:h-20 sm:w-20">
                      {wish.status === 'fulfilled' ? (
                        <CheckCircle2 className="h-6 w-6 text-mint-deep" />
                      ) : canRedeem ? (
                        <Sparkles className="h-6 w-6 text-amber-soft-deep" />
                      ) : (
                        <Gift className="h-6 w-6 text-lavender-deep" />
                      )}
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-ink">{wish.title}</h2>
                      {wish.status === 'approved' && wish.isPinned ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-lavender/80 px-2.5 py-0.5 text-xs font-semibold text-ink">
                          <Pin className="h-3 w-3" />
                          <span>已置顶</span>
                        </span>
                      ) : null}
                      {wish.status === 'pending_review' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-cream-deep px-2.5 py-0.5 text-xs font-medium text-ink">
                          <Clock className="h-3 w-3" />
                          <span>待审核</span>
                        </span>
                      ) : null}
                      {wish.status === 'returned' ? (
                        <span className="rounded-full bg-amber-soft px-2.5 py-0.5 text-xs font-medium text-ink">
                          需沟通调整
                        </span>
                      ) : null}
                      {wish.status === 'redeem_requested' ? (
                        <span className="rounded-full bg-lavender/75 px-2.5 py-0.5 text-xs font-medium text-ink">
                          等待家长兑现
                        </span>
                      ) : null}
                      {wish.status === 'fulfilled' ? (
                        <span className="rounded-full bg-mint/85 px-2.5 py-0.5 text-xs font-medium text-ink">
                          已兑现
                        </span>
                      ) : null}
                    </div>

                    {wish.note ? (
                      <p className="text-sm leading-relaxed text-ink-muted">{wish.note}</p>
                    ) : null}

                    {wish.status === 'pending_review' ? (
                      <p className="text-xs text-ink-muted">提交于 {formatIsoDate(wish.createdAt)}，等待家长帮忙定积分～</p>
                    ) : null}

                    {wish.status === 'redeem_requested' ? (
                      <p className="text-xs tabular-nums text-ink-muted">
                        已使用 {costPoints} 心愿积分 · 申请于 {formatIsoDate(wish.redeemedAt)}
                      </p>
                    ) : null}

                    {wish.status === 'fulfilled' ? (
                      <p className="text-xs tabular-nums text-ink-muted">
                        消耗 {costPoints} 心愿积分 · 兑现于 {formatIsoDate(wish.fulfilledAt)}
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* Gentle parent note for returned or approved wishes */}
                {wish.parentNote ? (
                  <div
                    className={`flex items-start gap-2 rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed text-ink ${
                      wish.status === 'returned'
                        ? 'border-amber-soft-deep/50 bg-amber-soft/40'
                        : 'border-lavender-deep/35 bg-lavender/25'
                    }`}
                  >
                    <MessageCircleHeart className="mt-0.5 h-4 w-4 shrink-0 text-amber-soft-deep" />
                    <div className="space-y-0.5">
                      <span className="font-semibold">家长留言：</span>
                      <span>{wish.parentNote}</span>
                    </div>
                  </div>
                ) : null}

                <CommentThread
                  comments={wish.comments}
                  role="child"
                  targetType="wish"
                  onSubmit={(content) => api.addChildWishComment(wish.id, content)}
                />

                {/* Approved wish progress & actions */}
                {wish.status === 'approved' && hasCost ? (
                  <div className="space-y-3 border-t border-line/70 pt-3">
                    <div className="space-y-1.5">
                      <div
                        role="progressbar"
                        aria-label={`${wish.title} 积分进度`}
                        aria-valuenow={wishPoints}
                        aria-valuemin={0}
                        aria-valuemax={costPoints}
                        className="h-2.5 w-full overflow-hidden rounded-full bg-cream-deep"
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            canRedeem ? 'bg-amber-soft-deep' : 'bg-lavender-deep'
                          }`}
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                        <span className="font-medium tabular-nums text-ink">
                          {Math.min(wishPoints, costPoints)} / {costPoints} 心愿积分
                        </span>
                        <span>{canRedeem ? '积分攒够啦，可以申请兑现！' : `还差 ${remaining} 分`}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {!wish.isPinned ? (
                        <button
                          type="button"
                          disabled={pinningId === wish.id}
                          onClick={() => void handlePinWish(wish.id)}
                          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-line bg-paper px-4 text-sm font-medium text-ink transition hover:bg-lavender/30 disabled:opacity-50"
                        >
                          <Pin className="h-4 w-4 text-lavender-deep" />
                          <span>置顶到首页</span>
                        </button>
                      ) : null}

                      <button
                        type="button"
                        disabled={!canRedeem}
                        onClick={() => setRedeemTarget(wish)}
                        className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-5 text-sm font-semibold text-ink transition disabled:cursor-not-allowed disabled:opacity-50 ${
                          canRedeem
                            ? 'bg-amber-soft shadow-xs hover:bg-amber-soft-deep/55'
                            : 'bg-cream-deep text-ink-muted'
                        }`}
                      >
                        <Sparkles className="h-4 w-4" />
                        <span>一键申请兑现</span>
                      </button>
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })
        )}
      </div>

      {createOpen ? (
        <CreateWishModal
          onClose={() => setCreateOpen(false)}
          onCreated={handleCreatedWish}
        />
      ) : null}

      {redeemTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget && !redeeming) {
              setRedeemTarget(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="确认申请兑现"
            className="paper-card w-full max-w-sm space-y-4 p-6 text-center"
          >
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-amber-soft text-ink">
              <Gift className="h-6 w-6 text-amber-soft-deep" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-semibold text-ink">确认申请兑现？</h2>
              <p className="text-sm leading-relaxed text-ink-muted">
                将使用 <span className="font-semibold tabular-nums text-ink">{redeemTarget.costPoints}</span>{' '}
                心愿积分兑换「<span className="font-medium text-ink">{redeemTarget.title}</span>」，
                兑现后剩余{' '}
                <span className="font-semibold tabular-nums text-ink">
                  {Math.max(0, wishPoints - (redeemTarget.costPoints ?? 0))}
                </span>{' '}
                分（拼豆豆袋不会减少）。
              </p>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button
                type="button"
                disabled={redeeming}
                onClick={() => setRedeemTarget(null)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full border border-line bg-paper px-4 text-sm font-medium text-ink-muted transition hover:bg-cream-deep"
              >
                再想想
              </button>
              <button
                type="button"
                disabled={redeeming}
                onClick={() => void handleConfirmRedeem()}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full bg-amber-soft px-4 text-sm font-semibold text-ink transition hover:bg-amber-soft-deep/55 disabled:opacity-50"
              >
                {redeeming ? '申请中...' : '确认申请'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
