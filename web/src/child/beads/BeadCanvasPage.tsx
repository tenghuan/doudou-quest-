import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Grid2x2,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { CanvasProgressDTO } from '@doudou/shared';
import { api, type CanvasStateResponse, type PerlerPatternDTO } from '../../lib/api';
import { useChildRealtime } from '../ChildLayout';
import { GalleryView } from './GalleryView';
import { PatternMiniPreview, PixelBoard } from './PixelBoard';

type BeadTab = 'canvas' | 'gallery';
type BeadType = 'base' | 'rare';

const MAX_BATCH_FILL = 10;

function resolveBeadType(preferred: BeadType, base: number, rare: number): BeadType {
  if (preferred === 'base' && base <= 0 && rare > 0) {
    return 'rare';
  }
  if (preferred === 'rare' && rare <= 0 && base > 0) {
    return 'base';
  }
  return preferred;
}

interface CompletedBanner {
  pattern: PerlerPatternDTO;
  progress: CanvasProgressDTO;
}

export function BeadCanvasPage() {
  const { refreshTick } = useChildRealtime();

  const [state, setState] = useState<CanvasStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<BeadTab>('canvas');
  const [selectedBeadType, setSelectedBeadType] = useState<BeadType>('base');
  const [placing, setPlacing] = useState(false);
  const [switchingPatternId, setSwitchingPatternId] = useState<string | null>(null);
  const [completedBanner, setCompletedBanner] = useState<CompletedBanner | null>(null);

  const placingRef = useRef(false);

  const syncBeadType = useCallback((nextState: CanvasStateResponse) => {
    setSelectedBeadType((prev) =>
      resolveBeadType(prev, nextState.wallet.availableBaseBeads, nextState.wallet.availableRareBeads),
    );
  }, []);

  const loadState = useCallback(
    async (isInitial = false) => {
      if (isInitial) {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await api.getBeadState();
        setState(res);
        syncBeadType(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载拼豆画板失败，请稍后重试。');
      } finally {
        setLoading(false);
      }
    },
    [syncBeadType],
  );

  useEffect(() => {
    void loadState(true);
  }, [loadState]);

  useEffect(() => {
    if (refreshTick > 0) {
      void loadState(false);
    }
  }, [refreshTick, loadState]);

  const progressByPatternId = useMemo(() => {
    const map = new Map<string, CanvasProgressDTO>();
    if (!state) {
      return map;
    }
    for (const item of state.progressList) {
      map.set(item.patternId, item);
    }
    return map;
  }, [state]);

  const activePattern = useMemo(() => {
    if (!state || !state.activePatternId) {
      return null;
    }
    return state.patterns.find((p) => p.id === state.activePatternId) ?? null;
  }, [state]);

  const displayedPattern = activePattern ?? completedBanner?.pattern ?? null;
  const displayedProgress = activePattern
    ? (state?.activeProgress ?? progressByPatternId.get(activePattern.id) ?? null)
    : (completedBanner?.progress ?? null);

  const placedCells = useMemo(() => displayedProgress?.placedCells ?? [], [displayedProgress]);

  const unfilledCells = useMemo(() => {
    if (!activePattern) {
      return [];
    }
    const placedCoords = new Set(placedCells.map((c) => `${c.x},${c.y}`));
    return activePattern.cells.filter((cell) => !placedCoords.has(`${cell.x},${cell.y}`));
  }, [activePattern, placedCells]);

  const availableBase = state?.wallet.availableBaseBeads ?? 0;
  const availableRare = state?.wallet.availableRareBeads ?? 0;
  const currentPoolAvailable = selectedBeadType === 'rare' ? availableRare : availableBase;
  const batchCount = activePattern
    ? Math.min(currentPoolAvailable, unfilledCells.length, MAX_BATCH_FILL)
    : 0;

  const unfinishedPatterns = useMemo(() => {
    if (!state) {
      return [];
    }
    return state.patterns.filter((p) => !progressByPatternId.get(p.id)?.completedAt);
  }, [state, progressByPatternId]);

  const submitPlacement = async (cellsToPlace: Array<{ x: number; y: number }>) => {
    if (!activePattern || cellsToPlace.length === 0 || placingRef.current) {
      return;
    }
    placingRef.current = true;
    setPlacing(true);
    setError(null);
    const sparkle = selectedBeadType === 'rare';
    const currentPattern = activePattern;

    try {
      const res = await api.placeBeads(
        cellsToPlace.map((c) => ({ x: c.x, y: c.y, sparkle })),
        currentPattern.id,
      );
      setState(res.state);
      syncBeadType(res.state);
      if (res.completedNow) {
        const finishedProgress: CanvasProgressDTO =
          res.state.gallery.find((g) => g.patternId === currentPattern.id) ?? {
            patternId: currentPattern.id,
            placedCells: res.placedCells,
            completedAt: res.completedAt,
            isActive: false,
            updatedAt: res.completedAt ?? new Date().toISOString(),
          };
        setCompletedBanner({ pattern: currentPattern, progress: finishedProgress });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '放置拼豆失败，请稍后重试。');
    } finally {
      placingRef.current = false;
      setPlacing(false);
    }
  };

  const handleSelectPattern = async (pattern: PerlerPatternDTO) => {
    const existing = progressByPatternId.get(pattern.id);
    if (existing?.completedAt) {
      setActiveTab('gallery');
      return;
    }
    if (state?.activePatternId === pattern.id) {
      setCompletedBanner(null);
      return;
    }
    setSwitchingPatternId(pattern.id);
    setError(null);
    try {
      const nextState = await api.selectPattern(pattern.id);
      setState(nextState);
      setCompletedBanner(null);
      syncBeadType(nextState);
    } catch (err) {
      setError(err instanceof Error ? err.message : '切换图纸失败，请稍后重试。');
    } finally {
      setSwitchingPatternId(null);
    }
  };

  if (loading) {
    return (
      <div className="paper-card flex min-h-[220px] items-center justify-center p-8 text-sm text-ink-muted">
        正在摊开拼豆底板...
      </div>
    );
  }

  if (!state) {
    return (
      <div className="paper-card flex flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm text-ink-muted">{error ?? '暂时无法加载拼豆画板'}</p>
        <button
          type="button"
          onClick={() => void loadState(true)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line bg-paper px-4 text-sm font-medium text-ink"
        >
          <RefreshCw className="h-4 w-4" />
          <span>重新加载</span>
        </button>
      </div>
    );
  }

  const galleryCount = state.gallery.length;
  const placedCount = placedCells.length;
  const totalCount = displayedPattern?.totalCells ?? 0;
  const progressPct = totalCount > 0 ? Math.min(100, Math.round((placedCount / totalCount) * 100)) : 0;

  return (
    <div className="space-y-5 pb-10">
      {error ? (
        <div
          role="alert"
          className="paper-card flex flex-wrap items-center justify-between gap-3 border-amber-soft-deep/60 bg-amber-soft/35 px-4 py-3 text-sm text-ink"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="inline-flex min-h-[44px] items-center rounded-full border border-line bg-paper px-4 text-xs font-medium text-ink"
          >
            知道了
          </button>
        </div>
      ) : null}

      {/* Top Bead Pouch bar */}
      <section aria-label="拼豆豆袋" className="paper-card space-y-3 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center sm:gap-3">
            <button
              type="button"
              aria-pressed={selectedBeadType === 'base'}
              onClick={() => setSelectedBeadType('base')}
              className={`flex min-h-[52px] items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-left transition ${
                selectedBeadType === 'base'
                  ? 'border-mint-deep bg-mint/70 shadow-xs'
                  : 'border-line bg-cream/70 hover:bg-mint/25'
              }`}
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-ink/10 bg-paper shadow-inner">
                <span className="h-3 w-3 rounded-full border border-ink/15 bg-cream-deep" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs text-ink-muted">普通豆</span>
                <span
                  data-testid="pouch-base-count"
                  className="block text-base font-bold tabular-nums text-ink"
                >
                  {availableBase}
                </span>
              </span>
            </button>

            <button
              type="button"
              aria-pressed={selectedBeadType === 'rare'}
              onClick={() => setSelectedBeadType('rare')}
              className={`flex min-h-[52px] items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-left transition ${
                selectedBeadType === 'rare'
                  ? 'border-amber-soft-deep bg-amber-soft/85 shadow-xs'
                  : 'border-line bg-cream/70 hover:bg-amber-soft/35'
              }`}
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-amber-soft-deep/70 bg-amber-soft shadow-[0_0_8px_rgba(217,177,110,0.45)]">
                <Sparkles className="h-4 w-4 text-ink" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs text-ink-muted">闪光豆</span>
                <span
                  data-testid="pouch-rare-count"
                  className="block text-base font-bold tabular-nums text-ink"
                >
                  {availableRare}
                </span>
              </span>
            </button>
          </div>

          <p className="inline-flex items-center gap-1.5 rounded-full bg-lavender/35 px-3.5 py-2 text-xs leading-relaxed text-ink">
            <ShieldCheck className="h-4 w-4 shrink-0 text-lavender-deep" />
            <span>
              拼图只用豆袋里的拼豆，不会扣除心愿积分（当前心愿积分：{state.wallet.wishPointsBalance}）
            </span>
          </p>
        </div>
      </section>

      {/* Canvas vs Gallery Tabs */}
      <div role="tablist" aria-label="拼豆功能切换" className="flex flex-wrap gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'canvas'}
          onClick={() => setActiveTab('canvas')}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-sm transition ${
            activeTab === 'canvas'
              ? 'border-mint-deep bg-mint/85 font-semibold text-ink shadow-xs'
              : 'border-line bg-paper text-ink-muted hover:bg-mint/25'
          }`}
        >
          <Grid2x2 className="h-4 w-4" />
          <span>拼豆画板</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'gallery'}
          onClick={() => setActiveTab('gallery')}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-sm transition ${
            activeTab === 'gallery'
              ? 'border-lavender-deep bg-lavender/85 font-semibold text-ink shadow-xs'
              : 'border-line bg-paper text-ink-muted hover:bg-lavender/25'
          }`}
        >
          <ImageIcon className="h-4 w-4" />
          <span>我的作品墙 ({galleryCount})</span>
        </button>
      </div>

      <div role="tabpanel">
        {activeTab === 'gallery' ? (
          <GalleryView
            gallery={state.gallery}
            patterns={state.patterns}
            onGoToCanvas={() => setActiveTab('canvas')}
          />
        ) : (
          <div className="space-y-5">
            {completedBanner ? (
              <section className="paper-card flex flex-col gap-3 border-amber-soft-deep/65 bg-gradient-to-r from-amber-soft/55 via-paper to-blush/35 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-soft text-ink shadow-xs">
                    <CheckCircle2 className="h-6 w-6 text-amber-soft-deep" />
                  </span>
                  <div className="space-y-0.5">
                    <h2 className="text-base font-semibold text-ink">
                      「{completedBanner.pattern.title}」作品完成啦！
                    </h2>
                    <p className="text-xs leading-relaxed text-ink-muted">
                      已经收入「我的作品墙」（含{' '}
                      {completedBanner.progress.placedCells.filter((c) => c.sparkle).length}{' '}
                      颗闪光豆），快去欣赏或挑下一张图纸吧～
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('gallery')}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-lavender px-4 text-sm font-semibold text-ink transition hover:bg-lavender-deep/50"
                  >
                    去作品墙看看
                  </button>
                  {unfinishedPatterns.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => void handleSelectPattern(unfinishedPatterns[0])}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-mint px-4 text-sm font-semibold text-ink transition hover:bg-mint-deep/55"
                    >
                      拼下一张
                    </button>
                  ) : null}
                </div>
              </section>
            ) : null}

            {displayedPattern ? (
              <section className="paper-card space-y-4 p-4 sm:p-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-xl font-semibold text-ink">{displayedPattern.title}</h2>
                      <span className="rounded-full bg-cream-deep px-2.5 py-0.5 text-xs font-semibold tabular-nums text-ink">
                        {placedCount} / {totalCount}
                      </span>
                      {activePattern ? (
                        <span className="rounded-full bg-cream px-2.5 py-0.5 text-xs text-ink-muted">
                          当前使用：{selectedBeadType === 'rare' ? '闪光豆' : '普通豆'}
                        </span>
                      ) : (
                        <span className="rounded-full bg-mint/80 px-2.5 py-0.5 text-xs font-medium text-ink">
                          已完成
                        </span>
                      )}
                    </div>

                    <div
                      role="progressbar"
                      aria-label={`${displayedPattern.title} 完成进度`}
                      aria-valuenow={placedCount}
                      aria-valuemin={0}
                      aria-valuemax={totalCount}
                      className="h-2 w-full max-w-xs overflow-hidden rounded-full bg-cream-deep"
                    >
                      <div
                        className="h-full rounded-full bg-mint-deep transition-all duration-300"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>

                  {activePattern ? (
                    <button
                      type="button"
                      disabled={batchCount === 0 || placing}
                      onClick={() => void submitPlacement(unfilledCells.slice(0, batchCount))}
                      className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-full bg-mint px-5 text-sm font-semibold text-ink transition hover:bg-mint-deep/65 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {placing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Wand2 className="h-4 w-4" />
                      )}
                      <span>{batchCount > 0 ? `一键填 ${batchCount} 颗` : '当前豆种已用完'}</span>
                    </button>
                  ) : null}
                </div>

                {/* Compact color legend */}
                <div className="flex flex-wrap items-center gap-2">
                  {Object.entries(displayedPattern.palette).map(([key, entry]) => (
                    <span
                      key={key}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-cream/70 px-2.5 py-1 text-xs text-ink-muted"
                    >
                      <span
                        aria-hidden="true"
                        className="h-3 w-3 rounded-full border border-ink/15"
                        style={{ backgroundColor: entry.hex }}
                      />
                      <span>{entry.label}</span>
                    </span>
                  ))}
                </div>

                <PixelBoard
                  pattern={displayedPattern}
                  placedCells={placedCells}
                  selectedBeadType={selectedBeadType}
                  availableBase={availableBase}
                  availableRare={availableRare}
                  disabled={placing || !activePattern}
                  onPlaceCell={(x, y) => void submitPlacement([{ x, y }])}
                />

                {activePattern && availableBase === 0 && availableRare === 0 ? (
                  <p className="text-center text-xs text-ink-muted">
                    豆袋里的拼豆已经拼完啦，去「今日计划」完成小任务就能收集新豆豆～
                  </p>
                ) : null}
              </section>
            ) : (
              <section className="paper-card space-y-2 p-8 text-center">
                <h2 className="text-lg font-semibold text-ink">
                  {unfinishedPatterns.length > 0 ? '选一张喜欢的图纸开始吧' : '全部图纸都完成啦！'}
                </h2>
                <p className="text-sm text-ink-muted">
                  {unfinishedPatterns.length > 0
                    ? '点下面任意一张未完成的图纸，就可以继续往底板上放豆豆啦。'
                    : '太厉害了，8 张图纸都已经在你的作品墙闪闪发光啦！'}
                </p>
              </section>
            )}

            {/* Pattern Switcher */}
            <section aria-label="挑选图纸" className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-base font-semibold text-ink">全部图纸</h3>
                <span className="text-xs text-ink-muted">
                  已完成 {galleryCount} / {state.patterns.length}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {state.patterns.map((pattern) => {
                  const prog = progressByPatternId.get(pattern.id);
                  const placed = prog?.placedCells ?? [];
                  const isCompleted = Boolean(prog?.completedAt);
                  const isActive = state.activePatternId === pattern.id;

                  return (
                    <button
                      key={pattern.id}
                      type="button"
                      disabled={switchingPatternId === pattern.id}
                      aria-label={isCompleted ? `查看作品 ${pattern.title}` : `选择图纸 ${pattern.title}`}
                      onClick={() => void handleSelectPattern(pattern)}
                      className={`paper-card flex flex-col items-center gap-2 p-3 text-center transition ${
                        isActive
                          ? 'border-mint-deep bg-mint/25 ring-2 ring-mint-deep/45'
                          : isCompleted
                            ? 'border-line bg-cream/65 hover:bg-lavender/20'
                            : 'hover:border-blush-deep hover:bg-blush/15'
                      }`}
                    >
                      <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-line bg-cream-deep/55 p-2">
                        <PatternMiniPreview
                          pattern={pattern}
                          placedCells={placed}
                          mode={isCompleted ? 'gallery' : 'switcher'}
                          className="h-full w-full"
                        />
                      </div>
                      <span className="text-sm font-semibold text-ink">{pattern.title}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs tabular-nums ${
                          isCompleted
                            ? 'bg-mint/80 font-medium text-ink'
                            : isActive
                              ? 'bg-lavender/70 font-medium text-ink'
                              : 'bg-cream-deep text-ink-muted'
                        }`}
                      >
                        {isCompleted
                          ? '已完成'
                          : isActive
                            ? `拼图中 ${placed.length}/${pattern.totalCells}`
                            : `${placed.length}/${pattern.totalCells}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
