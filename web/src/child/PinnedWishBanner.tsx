import { Link } from 'react-router-dom';
import { ArrowRight, Gift, Sparkles } from 'lucide-react';
import type { WishDTO } from '@doudou/shared';

export interface PinnedWishBannerProps {
  pinnedWish: WishDTO | null;
  wishPoints: number;
}

export function PinnedWishBanner({ pinnedWish, wishPoints }: PinnedWishBannerProps) {
  if (!pinnedWish) {
    return (
      <section className="paper-card flex flex-wrap items-center justify-between gap-3 bg-lavender/25 px-5 py-3.5">
        <div className="flex items-center gap-2.5 text-sm text-ink-muted">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-lavender/70 text-ink">
            <Gift className="h-4 w-4" />
          </span>
          <span>还没有置顶心愿，去挑一个最近最想要的小目标吧。</span>
        </div>
        <Link
          to="/child/wishes"
          className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-lavender/80 px-4 text-sm font-medium text-ink transition hover:bg-lavender"
        >
          <span>去心愿清单</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      </section>
    );
  }

  const targetPoints = pinnedWish.costPoints ?? 0;
  const hasTarget = targetPoints > 0;
  const reached = hasTarget && wishPoints >= targetPoints;
  const remaining = hasTarget ? Math.max(0, targetPoints - wishPoints) : 0;
  const percent = hasTarget ? Math.min(100, Math.round((wishPoints / targetPoints) * 100)) : 0;

  return (
    <section
      aria-label="置顶心愿"
      className="paper-card flex flex-col gap-3.5 bg-gradient-to-r from-paper via-lavender/25 to-blush/25 p-4 sm:flex-row sm:items-center sm:p-5"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3.5">
        {pinnedWish.imageUrl ? (
          <img
            src={pinnedWish.imageUrl}
            alt={pinnedWish.title}
            className="h-14 w-14 shrink-0 rounded-2xl border border-line object-cover"
          />
        ) : (
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-lavender-deep/30 bg-lavender/60 text-ink">
            {reached ? <Sparkles className="h-6 w-6 text-amber-soft-deep" /> : <Gift className="h-6 w-6" />}
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-lavender/75 px-2.5 py-0.5 text-xs font-medium text-ink">
              置顶心愿
            </span>
            <h2 className="truncate text-base font-semibold text-ink">{pinnedWish.title}</h2>
          </div>

          {hasTarget ? (
            <div className="space-y-1.5">
              <div
                role="progressbar"
                aria-label={`${pinnedWish.title} 积分进度`}
                aria-valuenow={wishPoints}
                aria-valuemin={0}
                aria-valuemax={targetPoints}
                className="h-2.5 w-full overflow-hidden rounded-full bg-cream-deep"
              >
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    reached ? 'bg-amber-soft-deep' : 'bg-lavender-deep'
                  }`}
                  style={{ width: `${percent}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                <span className="tabular-nums font-medium text-ink">
                  {wishPoints} / {targetPoints} 心愿积分
                </span>
                <span>{reached ? '小目标攒够啦！' : `还差 ${remaining} 心愿积分`}</span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-ink-muted">当前拥有 {wishPoints} 心愿积分，等待家长确认目标积分。</p>
          )}
        </div>
      </div>

      <Link
        to="/child/wishes"
        className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-medium transition ${
          reached
            ? 'bg-amber-soft text-ink shadow-xs hover:bg-amber-soft-deep/50'
            : 'border border-line bg-paper text-ink hover:bg-lavender/35'
        }`}
      >
        <span>{reached ? '积分够啦！去兑现 →' : '查看心愿'}</span>
      </Link>
    </section>
  );
}
