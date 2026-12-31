import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Grid2x2,
  Image as ImageIcon,
  Loader2,
  Lock,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { CanvasProgressDTO, PatternTier } from '@doudou/shared';
import { api, type CanvasStateResponse, type PerlerPatternDTO } from '../../lib/api';
import { useChildRealtime } from '../ChildLayout';
import { GalleryView } from './GalleryView';
import { expandPatternCells, isLargePattern } from './patternCells';
import { PatternMiniPreview, PixelBoard } from './PixelBoard';

type BeadTab = 'canvas' | 'gallery';
type BeadType = 'base' | 'rare';

const SMALL_BOARD_MAX_BATCH = 10;
const LARGE_BOARD_MAX_BATCH = 50;

const SPARKLE_COLOR_PRESETS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: '#FF85B3', label: '樱花粉' },
  { hex: '#FF5C77', label: '草莓红' },
  { hex: '#FFA96B', label: '蜜桃橘' },
  { hex: '#FFD859', label: '星光黄' },
  { hex: '#6DD5A6', label: '薄荷绿' },
  { hex: '#6EC6FF', label: '天空蓝' },
  { hex: '#B794F6', label: '薰衣草紫' },
  { hex: '#5CE1E6', label: '幻彩青' },
  { hex: '#FFF9F0', label: '奶油白' },
  { hex: '#C68B59', label: '焦糖棕' },
  { hex: '#4F7DF3', label: '宝石蓝' },
  { hex: '#3A3438', label: '夜空黑' },
];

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
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<BeadTab>('canvas');
  const [selectedBeadType, setSelectedBeadType] = useState<BeadType>('base');
  const [selectedSparkleColor, setSelectedSparkleColor] = useState<string | null>(null);
  const [selectedTier, setSelectedTier] = useState<PatternTier>(1);
  const [placing, setPlacing] = useState(false);
  const [switchingPatternId, setSwitchingPatternId] = useState<string | null>(null);
  const [completedBanner, setCompletedBanner] = useState<CompletedBanner | null>(null);

  const placingRef = useRef(false);
  const tierInitializedRef = useRef(false);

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
        if (!tierInitializedRef.current) {
          tierInitializedRef.current = true;
          const active = res.patterns.find((p) => p.id === res.activePatternId);
          if (active?.tier) {
            setSelectedTier(active.tier);
          }
        }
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
    return expandPatternCells(activePattern).filter(
      (cell) => !placedCoords.has(`${cell.x},${cell.y}`),
    );
  }, [activePattern, placedCells]);

  const availableBase = state?.wallet.availableBaseBeads ?? 0;
  const availableRare = state?.wallet.availableRareBeads ?? 0;
  const currentPoolAvailable = selectedBeadType === 'rare' ? availableRare : availableBase;
  const maxBatchFill = activePattern && isLargePattern(activePattern)
    ? LARGE_BOARD_MAX_BATCH
    : SMALL_BOARD_MAX_BATCH;
  const batchCount = activePattern
    ? Math.min(currentPoolAvailable, unfilledCells.length, maxBatchFill)
    : 0;

  const unfinishedUnlockedPatterns = useMemo(() => {
    if (!state) {
      return [];
    }
    return state.patterns.filter(
      (p) => p.unlocked !== false && !progressByPatternId.get(p.id)?.completedAt,
    );
  }, [state, progressByPatternId]);

  const effectiveEarnedPoints = useMemo(() => {
    if (!state) return 0;
    return Math.max(0, state.wallet.totalWishPointsEarned - state.wallet.rolledBackWishPoints);
  }, [state]);

  const tierList = state?.tiers ?? [];
  const hasTiers = tierList.length > 0;
  const activeTierSummary = useMemo(
    () => tierList.find((t) => t.tier === selectedTier) ?? null,
    [tierList, selectedTier],
  );

  const visiblePatterns = useMemo(() => {
    if (!state) return [];
    if (!hasTiers) return state.patterns;
    return state.patterns.filter((p) => (p.tier ?? 1) === selectedTier);
  }, [state, hasTiers, selectedTier]);

  const submitPlacement = async (cellsToPlace: Array<{ x: number; y: number }>) => {
    if (!activePattern || cellsToPlace.length === 0 || placingRef.current) {
      return;
    }
    placingRef.current = true;
    setPlacing(true);
    setError(null);
    const sparkle = selectedBeadType === 'rare';
    const customColor = sparkle && selectedSparkleColor ? selectedSparkleColor : undefined;
    const currentPattern = activePattern;

    try {
      const res = await api.placeBeads(
        cellsToPlace.map((c) =>
          customColor ? { x: c.x, y: c.y, sparkle, customColor } : { x: c.x, y: c.y, sparkle },
        ),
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
    setLockNotice(null);
    if (pattern.unlocked === false) {
      const need = Math.max(0, (pattern.unlockPoints ?? 0) - effectiveEarnedPoints);
      setLockNotice(
        `「${pattern.title}」属于 ${pattern.tierLabel ?? '高阶'} 图纸，再赚 ${need} 分就能解锁啦，加油！`,
      );
      return;
    }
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
              <span
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-amber-soft-deep/70 shadow-[0_0_8px_rgba(217,177,110,0.45)]"
                style={{ backgroundColor: selectedSparkleColor ?? '#F6E2B3' }}
              >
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

        {/* Sparkle Bead Custom Color Bar */}
        {selectedBeadType === 'rare' ? (
          <div
            aria-label="闪光豆配色选择"
            className="space-y-2.5 rounded-2xl border border-amber-soft-deep/45 bg-amber-soft/20 p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Palette className="h-3.5 w-3.5 text-amber-soft-deep" />
                <span>闪光豆配色</span>
              </span>
              <span className="text-[11px] text-ink-muted">
                放到画板上后颜色就会定型，不能再改啦～
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={selectedSparkleColor === null}
                onClick={() => setSelectedSparkleColor(null)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
                  selectedSparkleColor === null
                    ? 'border-amber-soft-deep bg-paper font-semibold text-ink ring-2 ring-amber-soft-deep/40'
                    : 'border-line bg-cream/70 text-ink-muted hover:bg-paper'
                }`}
              >
                <span>跟随图纸原色</span>
              </button>

              {SPARKLE_COLOR_PRESETS.map((preset) => {
                const isSelected = selectedSparkleColor === preset.hex;
                return (
                  <button
                    key={preset.hex}
                    type="button"
                    aria-label={`配色 ${preset.label}`}
                    aria-pressed={isSelected}
                    title={preset.label}
                    onClick={() => setSelectedSparkleColor(preset.hex)}
                    className={`inline-flex h-11 w-11 items-center justify-center rounded-full border transition ${
                      isSelected
                        ? 'scale-105 border-ink ring-2 ring-amber-soft-deep'
                        : 'border-line bg-paper hover:scale-105'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="h-7 w-7 rounded-full border border-ink/15 shadow-inner"
                      style={{ backgroundColor: preset.hex }}
                    />
                  </button>
                );
              })}

              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-line bg-paper px-3 text-xs font-medium text-ink transition hover:bg-cream">
                <span>自选色</span>
                <input
                  type="color"
                  aria-label="自定义闪光豆颜色"
                  value={selectedSparkleColor ?? '#FF85B3'}
                  onChange={(e) => setSelectedSparkleColor(e.target.value.toUpperCase())}
                  className="h-6 w-6 cursor-pointer rounded-full border-0 bg-transparent p-0"
                />
              </label>
            </div>
          </div>
        ) : null}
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
                  {unfinishedUnlockedPatterns.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => void handleSelectPattern(unfinishedUnlockedPatterns[0])}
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
                      {displayedPattern.tierLabel ? (
                        <span className="rounded-full bg-lavender/45 px-2.5 py-0.5 text-xs font-medium text-ink">
                          {displayedPattern.tierLabel} · {displayedPattern.width}×{displayedPattern.height}
                        </span>
                      ) : null}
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
                  key={displayedPattern.id}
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
                  {unfinishedUnlockedPatterns.length > 0 ? '选一张喜欢的图纸开始吧' : '已解锁的图纸都完成啦！'}
                </h2>
                <p className="text-sm text-ink-muted">
                  {unfinishedUnlockedPatterns.length > 0
                    ? '点下面任意一张未完成的图纸，就可以继续往底板上放豆豆啦。'
                    : '去完成更多任务赚取积分，解锁更高级别的新图纸吧！'}
                </p>
              </section>
            )}

            {/* Pattern Switcher with 4-Tier Tabs */}
            <section aria-label="挑选图纸" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <h3 className="text-base font-semibold text-ink">全部图纸</h3>
                <span className="text-xs text-ink-muted">
                  累计积分 {effectiveEarnedPoints} · 已完成 {galleryCount} / {state.patterns.length}
                </span>
              </div>

              {hasTiers ? (
                <div className="flex flex-wrap gap-2">
                  {tierList.map((tierItem) => {
                    const isCurrent = selectedTier === tierItem.tier;
                    const sizeTag =
                      tierItem.tier === 3 ? '30×30' : tierItem.tier === 4 ? '50×50' : '';
                    return (
                      <button
                        key={tierItem.tier}
                        type="button"
                        aria-pressed={isCurrent}
                        onClick={() => {
                          setSelectedTier(tierItem.tier);
                          setLockNotice(null);
                        }}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition ${
                          isCurrent
                            ? 'border-mint-deep bg-mint/80 font-semibold text-ink shadow-xs'
                            : tierItem.unlocked
                              ? 'border-line bg-paper text-ink hover:bg-cream'
                              : 'border-line bg-cream/70 text-ink-muted hover:bg-cream'
                        }`}
                      >
                        {!tierItem.unlocked ? <Lock className="h-3.5 w-3.5 shrink-0" /> : null}
                        <span>
                          {tierItem.label}
                          {sizeTag ? ` ${sizeTag}` : ''} ({tierItem.totalCount})
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {activeTierSummary && !activeTierSummary.unlocked ? (
                <div className="paper-card space-y-2 border-amber-soft-deep/45 bg-amber-soft/20 px-4 py-3 text-xs text-ink">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Lock className="h-3.5 w-3.5 text-amber-soft-deep" />
                      <span>
                        {activeTierSummary.label}：当前累计 {effectiveEarnedPoints} 分，再赚{' '}
                        {activeTierSummary.remainingPoints} 分解锁（门槛{' '}
                        {activeTierSummary.unlockPoints} 分）
                      </span>
                    </span>
                    <span className="tabular-nums text-ink-muted">
                      {Math.min(100, Math.round((effectiveEarnedPoints / Math.max(1, activeTierSummary.unlockPoints)) * 100))}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-cream-deep">
                    <div
                      className="h-full rounded-full bg-amber-soft-deep transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.round((effectiveEarnedPoints / Math.max(1, activeTierSummary.unlockPoints)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              ) : null}

              {lockNotice ? (
                <p
                  role="status"
                  className="rounded-2xl border border-amber-soft-deep/50 bg-amber-soft/30 px-4 py-2.5 text-xs text-ink"
                >
                  {lockNotice}
                </p>
              ) : null}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {visiblePatterns.map((pattern) => {
                  const prog = progressByPatternId.get(pattern.id);
                  const placed = prog?.placedCells ?? [];
                  const isCompleted = Boolean(prog?.completedAt);
                  const isActive = state.activePatternId === pattern.id;
                  const isLocked = pattern.unlocked === false;

                  return (
                    <button
                      key={pattern.id}
                      type="button"
                      disabled={switchingPatternId === pattern.id}
                      aria-label={
                        isLocked
                          ? `未解锁图纸 ${pattern.title}`
                          : isCompleted
                            ? `查看作品 ${pattern.title}`
                            : `选择图纸 ${pattern.title}`
                      }
                      onClick={() => void handleSelectPattern(pattern)}
                      className={`paper-card relative flex flex-col items-center gap-2 p-3 text-center transition ${
                        isLocked
                          ? 'border-line bg-cream/55 opacity-75 hover:opacity-90'
                          : isActive
                            ? 'border-mint-deep bg-mint/25 ring-2 ring-mint-deep/45'
                            : isCompleted
                              ? 'border-line bg-cream/65 hover:bg-lavender/20'
                              : 'hover:border-blush-deep hover:bg-blush/15'
                      }`}
                    >
                      {isLocked ? (
                        <span className="absolute top-2 right-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-cream-deep text-ink-muted">
                          <Lock className="h-3.5 w-3.5" />
                        </span>
                      ) : null}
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
                          isLocked
                            ? 'bg-amber-soft/50 font-medium text-ink-muted'
                            : isCompleted
                              ? 'bg-mint/80 font-medium text-ink'
                              : isActive
                                ? 'bg-lavender/70 font-medium text-ink'
                                : 'bg-cream-deep text-ink-muted'
                        }`}
                      >
                        {isLocked
                          ? `${pattern.unlockPoints ?? 0} 分解锁`
                          : isCompleted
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
