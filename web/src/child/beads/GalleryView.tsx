import { Award, Sparkles } from 'lucide-react';
import type { CanvasProgressDTO } from '@doudou/shared';
import type { PerlerPatternDTO } from '../../lib/api';
import { SHANGHAI_TIME_ZONE, formatShanghaiDateLabel } from '../childTime';
import { PatternMiniPreview } from './PixelBoard';

const shanghaiDatePartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SHANGHAI_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function formatCompletedDate(iso: string | null): string {
  if (!iso) {
    return '刚刚完成';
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
    return formatShanghaiDateLabel(iso);
  }
  return `${formatShanghaiDateLabel(`${year}-${month}-${day}`)}`;
}

export interface GalleryViewProps {
  gallery: CanvasProgressDTO[];
  patterns: PerlerPatternDTO[];
  onGoToCanvas?: () => void;
}

export function GalleryView({ gallery, patterns, onGoToCanvas }: GalleryViewProps) {
  const patternById = new Map(patterns.map((p) => [p.id, p]));

  if (gallery.length === 0) {
    return (
      <section className="paper-card flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-cream-deep text-ink-muted">
          <Award className="h-7 w-7 text-lavender-deep" />
        </span>
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-ink">作品墙还是空空的</h2>
          <p className="text-sm leading-relaxed text-ink-muted">
            填满一张拼豆图纸后，它就会自动裱进这里，变成属于你的小展览～
          </p>
        </div>
        {onGoToCanvas ? (
          <button
            type="button"
            onClick={onGoToCanvas}
            className="mt-1 inline-flex min-h-[44px] items-center justify-center rounded-full bg-mint px-5 text-sm font-semibold text-ink transition hover:bg-mint-deep/60"
          >
            回拼豆画板继续拼
          </button>
        ) : null}
      </section>
    );
  }

  return (
    <section aria-label="我的作品墙" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {gallery.map((item) => {
        const pattern = patternById.get(item.patternId);
        if (!pattern) {
          return null;
        }
        const sparkleCount = item.placedCells.filter((cell) => cell.sparkle).length;

        return (
          <article
            key={item.patternId}
            className="paper-card flex flex-col gap-3 p-4 transition hover:-translate-y-0.5"
          >
            <div className="rounded-2xl border-2 border-line bg-cream-deep/65 p-3 shadow-inner">
              <div className="flex aspect-square items-center justify-center rounded-xl border border-line/70 bg-paper p-3">
                <PatternMiniPreview
                  pattern={pattern}
                  placedCells={item.placedCells}
                  mode="gallery"
                  className="h-full w-full"
                />
              </div>
            </div>

            <div className="space-y-2 px-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="truncate text-base font-semibold text-ink">{pattern.title}</h3>
                <span className="shrink-0 text-xs text-ink-muted">
                  {formatCompletedDate(item.completedAt)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {pattern.tierLabel ? (
                  <span className="rounded-full bg-lavender/45 px-2.5 py-0.5 font-medium text-ink">
                    {pattern.tierLabel} · {pattern.width}×{pattern.height}
                  </span>
                ) : null}
                <span className="rounded-full bg-cream-deep px-2.5 py-0.5 font-medium tabular-nums text-ink-muted">
                  共 {item.placedCells.length} 颗豆
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium tabular-nums ${
                    sparkleCount > 0
                      ? 'border border-amber-soft-deep/55 bg-amber-soft/75 text-ink'
                      : 'bg-cream-deep/80 text-ink-muted'
                  }`}
                >
                  <Sparkles className="h-3 w-3 text-amber-soft-deep" />
                  <span>{sparkleCount} 颗闪光豆</span>
                </span>
              </div>
            </div>
          </article>
        );
      })}
    </section>
  );
}
