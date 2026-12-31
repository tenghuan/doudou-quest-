import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import type { PlacedCellDTO } from '@doudou/shared';
import type { PerlerPatternDTO } from '../../lib/api';
import { expandPatternCells, getPatternCellMap, isLargePattern } from './patternCells';

export interface PixelBoardProps {
  pattern: PerlerPatternDTO;
  placedCells: PlacedCellDTO[];
  selectedBeadType: 'base' | 'rare';
  availableBase: number;
  availableRare: number;
  disabled?: boolean;
  onPlaceCell: (x: number, y: number) => void;
}

const MIN_CANVAS_SCALE = 1;
const MAX_CANVAS_SCALE = 5;
const DRAG_THRESHOLD_PX = 8;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function clampPan(pan: number, scale: number, viewportSize: number): number {
  if (scale <= 1) return 0;
  const maxOffset = ((scale - 1) * viewportSize) / 2;
  return clamp(pan, -maxOffset, maxOffset);
}

function ZoomableCanvasBoard({
  pattern,
  placedCells,
  selectedBeadType,
  availableBase,
  availableRare,
  disabled = false,
  onPlaceCell,
}: PixelBoardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  // Reset zoom/pan whenever pattern switches
  useEffect(() => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  }, [pattern.id]);

  const cellMap = useMemo(() => getPatternCellMap(pattern), [pattern]);
  const placedMap = useMemo(() => {
    const map = new Map<string, PlacedCellDTO>();
    for (const placed of placedCells) {
      map.set(`${placed.x},${placed.y}`, placed);
    }
    return map;
  }, [placedCells]);

  const currentAvailable = selectedBeadType === 'rare' ? availableRare : availableBase;
  const canPlaceMore = !disabled && currentAvailable > 0;

  // Pointer & pinch tracking refs
  const pointerStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    moved: false,
  });

  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    startScale: number;
    startMidX: number;
    startMidY: number;
    startPanX: number;
    startPanY: number;
  }>({
    active: false,
    startDist: 0,
    startScale: 1,
    startMidX: 0,
    startMidY: 0,
    startPanX: 0,
    startPanY: 0,
  });

  const drawBoard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displaySize = 520;
    const targetPx = Math.round(displaySize * dpr);
    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, displaySize, displaySize);

    // Background pegboard surface
    ctx.fillStyle = '#F2EBE1';
    ctx.fillRect(0, 0, displaySize, displaySize);

    // Apply zoom & pan around center
    ctx.translate(displaySize / 2 + pan.x, displaySize / 2 + pan.y);
    ctx.scale(scale, scale);
    ctx.translate(-displaySize / 2, -displaySize / 2);

    const pad = 8;
    const usable = displaySize - pad * 2;
    const cols = Math.max(1, pattern.width);
    const rows = Math.max(1, pattern.height);
    const cellSize = usable / Math.max(cols, rows);
    const offsetX = pad + (usable - cellSize * cols) / 2;
    const offsetY = pad + (usable - cellSize * rows) / 2;
    const radius = cellSize * 0.42;

    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const key = `${x},${y}`;
        const cx = offsetX + (x + 0.5) * cellSize;
        const cy = offsetY + (y + 0.5) * cellSize;
        const target = cellMap.get(key);
        const placed = placedMap.get(key);

        if (!target) {
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(0.8, cellSize * 0.08), 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(58, 52, 56, 0.10)';
          ctx.fill();
          continue;
        }

        if (placed) {
          const fillColor = placed.customColor ?? target.hex;
          if (placed.sparkle) {
            ctx.beginPath();
            ctx.arc(cx, cy, radius * 1.12, 0, Math.PI * 2);
            ctx.strokeStyle = '#D9B16E';
            ctx.lineWidth = Math.max(1, cellSize * 0.12);
            ctx.stroke();
          }

          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.fillStyle = fillColor;
          ctx.fill();

          // Glossy highlight
          ctx.beginPath();
          ctx.arc(cx - radius * 0.28, cy - radius * 0.28, radius * 0.22, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.55)';
          ctx.fill();

          // Bead center hole
          ctx.beginPath();
          ctx.arc(cx, cy, radius * 0.32, 0, Math.PI * 2);
          ctx.fillStyle = '#F2EBE1';
          ctx.fill();
        } else {
          // Unfilled target peg slot with color guide
          ctx.beginPath();
          ctx.arc(cx, cy, radius * 0.92, 0, Math.PI * 2);
          ctx.fillStyle = `${target.hex}38`;
          ctx.fill();
          ctx.strokeStyle = target.hex;
          ctx.lineWidth = Math.max(0.8, cellSize * 0.09);
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(cx, cy, radius * 0.24, 0, Math.PI * 2);
          ctx.fillStyle = `${target.hex}99`;
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }, [pattern, cellMap, placedMap, scale, pan]);

  useEffect(() => {
    drawBoard();
  }, [drawBoard]);

  const adjustScale = (delta: number) => {
    const next = clamp(Math.round((scale + delta) * 100) / 100, MIN_CANVAS_SCALE, MAX_CANVAS_SCALE);
    setScale(next);
    if (next <= 1) {
      setPan({ x: 0, y: 0 });
    } else {
      setPan((p) => ({
        x: clampPan(p.x, next, 520),
        y: clampPan(p.y, next, 520),
      }));
    }
  };

  const resetZoom = () => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  };

  const mapClientToCell = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const displaySize = 520;
    const localX = ((clientX - rect.left) / rect.width) * displaySize;
    const localY = ((clientY - rect.top) / rect.height) * displaySize;

    // Invert zoom & pan
    const worldX = (localX - displaySize / 2 - pan.x) / scale + displaySize / 2;
    const worldY = (localY - displaySize / 2 - pan.y) / scale + displaySize / 2;

    const pad = 8;
    const usable = displaySize - pad * 2;
    const cols = Math.max(1, pattern.width);
    const rows = Math.max(1, pattern.height);
    const cellSize = usable / Math.max(cols, rows);
    const offsetX = pad + (usable - cellSize * cols) / 2;
    const offsetY = pad + (usable - cellSize * rows) / 2;

    const gx = Math.floor((worldX - offsetX) / cellSize);
    const gy = Math.floor((worldY - offsetY) / cellSize);
    if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) {
      return null;
    }
    return { x: gx, y: gy };
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const rect = canvasRef.current?.getBoundingClientRect();
      const midClientX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midClientY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const startMidX =
        rect && rect.width > 0 ? ((midClientX - rect.left) / rect.width) * 520 - 260 : 0;
      const startMidY =
        rect && rect.height > 0 ? ((midClientY - rect.top) / rect.height) * 520 - 260 : 0;
      pinchRef.current = {
        active: true,
        startDist: Math.max(1, Math.hypot(dx, dy)),
        startScale: scale,
        startMidX,
        startMidY,
        startPanX: pan.x,
        startPanY: pan.y,
      };
      pointerStateRef.current.active = false;
      pointerStateRef.current.moved = true;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (pinchRef.current.active && e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const nextScale = clamp(
        pinchRef.current.startScale * (dist / pinchRef.current.startDist),
        MIN_CANVAS_SCALE,
        MAX_CANVAS_SCALE,
      );
      setScale(nextScale);
      if (nextScale <= 1) {
        setPan({ x: 0, y: 0 });
      } else {
        const ratio = nextScale / pinchRef.current.startScale;
        const { startMidX, startMidY, startPanX, startPanY } = pinchRef.current;
        setPan({
          x: clampPan(startMidX - (startMidX - startPanX) * ratio, nextScale, 520),
          y: clampPan(startMidY - (startMidY - startPanY) * ratio, nextScale, 520),
        });
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length < 2) {
      pinchRef.current.active = false;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pinchRef.current.active) return;
    if (e.button !== undefined && e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore synthetic events without active pointerId
    }
    pointerStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = pointerStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId || pinchRef.current.active) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (!st.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
      st.moved = true;
    }
    if (st.moved && scale > 1) {
      const rect = canvasRef.current?.getBoundingClientRect();
      const ratio = rect && rect.width > 0 ? 520 / rect.width : 1;
      setPan({
        x: clampPan(st.startPanX + dx * ratio, scale, 520),
        y: clampPan(st.startPanY + dy * ratio, scale, 520),
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      }
    } catch {
      // ignore synthetic events
    }
    const st = pointerStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    const wasMoved = st.moved || pinchRef.current.active;
    st.active = false;
    st.pointerId = null;
    if (wasMoved || !canPlaceMore) return;

    const coord = mapClientToCell(e.clientX, e.clientY);
    if (!coord) return;
    const key = `${coord.x},${coord.y}`;
    if (!cellMap.has(key) || placedMap.has(key)) return;
    onPlaceCell(coord.x, coord.y);
  };

  return (
    <div className="mx-auto w-full max-w-[540px] space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-cream/80 px-3 py-1.5 text-xs text-ink-muted">
        <span>双指缩放 · 放大后拖动 · 轻点放豆</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="缩小画板"
            disabled={scale <= MIN_CANVAS_SCALE}
            onClick={() => adjustScale(-0.5)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-line bg-paper text-ink transition hover:bg-cream-deep disabled:opacity-45"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="重置画板缩放"
            onClick={resetZoom}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-line bg-paper px-3 font-semibold tabular-nums text-ink transition hover:bg-cream-deep"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{Math.round(scale * 100)}%</span>
          </button>
          <button
            type="button"
            aria-label="放大画板"
            disabled={scale >= MAX_CANVAS_SCALE}
            onClick={() => adjustScale(0.5)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-line bg-paper text-ink transition hover:bg-cream-deep disabled:opacity-45"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-3xl border border-line bg-cream-deep/75 p-2 shadow-inner sm:p-3">
        <canvas
          ref={canvasRef}
          data-testid="pixel-board-canvas"
          role="img"
          aria-label={`${pattern.title} 拼豆底板（${pattern.width}×${pattern.height}）`}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => {
            pointerStateRef.current.active = false;
          }}
          className="block aspect-square w-full touch-none select-none rounded-2xl"
        />
      </div>
    </div>
  );
}

function SmallDomBoard({
  pattern,
  placedCells,
  selectedBeadType,
  availableBase,
  availableRare,
  disabled = false,
  onPlaceCell,
}: PixelBoardProps) {

  const cellMap = useMemo(() => getPatternCellMap(pattern), [pattern]);

  const placedMap = useMemo(() => {
    const map = new Map<string, PlacedCellDTO>();
    for (const placed of placedCells) {
      map.set(`${placed.x},${placed.y}`, placed);
    }
    return map;
  }, [placedCells]);

  const currentAvailable = selectedBeadType === 'rare' ? availableRare : availableBase;
  const canPlaceMore = !disabled && currentAvailable > 0;

  const slots: Array<{ x: number; y: number; key: string }> = [];
  for (let y = 0; y < pattern.height; y += 1) {
    for (let x = 0; x < pattern.width; x += 1) {
      slots.push({ x, y, key: `${x},${y}` });
    }
  }

  return (
    <div className="mx-auto w-full max-w-[500px] rounded-3xl border border-line bg-cream-deep/75 p-3 shadow-inner sm:p-5">
      <div
        role="grid"
        aria-label={`${pattern.title} 拼豆底板`}
        className="grid gap-1 sm:gap-1.5"
        style={{
          gridTemplateColumns: `repeat(${pattern.width}, minmax(0, 1fr))`,
        }}
      >
        {slots.map(({ x, y, key }) => {
          const target = cellMap.get(key);
          const placed = placedMap.get(key);

          if (!target) {
            return (
              <div
                key={key}
                role="gridcell"
                aria-hidden="true"
                className="flex aspect-square items-center justify-center"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-ink/10 sm:h-2 sm:w-2" />
              </div>
            );
          }

          if (placed) {
            const sparkleLabel = placed.sparkle ? '（闪光豆）' : '';
            const fillHex = placed.customColor ?? target.hex;
            return (
              <div
                key={key}
                role="gridcell"
                className="flex aspect-square items-center justify-center p-[2px]"
              >
                <div
                  role="img"
                  data-testid={`peg-placed-${x}-${y}`}
                  data-sparkle={placed.sparkle ? 'true' : 'false'}
                  data-custom-color={placed.customColor ?? ''}
                  aria-label={`已放置${target.label}拼豆${sparkleLabel}（第 ${y + 1} 行第 ${x + 1} 列）`}
                  className={`relative flex h-full w-full items-center justify-center rounded-full transition-transform duration-200 ${
                    placed.sparkle
                      ? 'ring-2 ring-amber-soft-deep shadow-[0_0_10px_rgba(217,177,110,0.72)]'
                      : 'shadow-[inset_0_-2px_4px_rgba(58,52,56,0.16),0_1px_2px_rgba(58,52,56,0.12)]'
                  }`}
                  style={{ backgroundColor: fillHex }}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-[14%] left-[18%] h-[22%] w-[22%] rounded-full bg-white/55"
                  />
                  <span
                    aria-hidden="true"
                    className="h-[34%] w-[34%] rounded-full border border-ink/15 bg-cream-deep/90 shadow-inner"
                  />
                  {placed.sparkle ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-paper bg-amber-soft-deep shadow-xs"
                    />
                  ) : null}
                </div>
              </div>
            );
          }

          return (
            <div
              key={key}
              role="gridcell"
              className="flex aspect-square items-center justify-center p-[2px]"
            >
              <button
                type="button"
                data-testid={`peg-${x}-${y}`}
                disabled={!canPlaceMore}
                aria-label={`放置${target.label}${
                  selectedBeadType === 'rare' ? '闪光豆' : '普通豆'
                }（第 ${y + 1} 行第 ${x + 1} 列）`}
                onClick={() => onPlaceCell(x, y)}
                className="group relative flex h-full w-full cursor-pointer items-center justify-center rounded-full border-2 border-dashed transition duration-150 hover:scale-110 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-lavender-deep disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:scale-100"
                style={{
                  borderColor: target.hex,
                  backgroundColor: `${target.hex}2b`,
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-[22%] w-[22%] rounded-full transition group-hover:scale-125"
                  style={{ backgroundColor: `${target.hex}88` }}
                />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PixelBoard(props: PixelBoardProps) {
  if (isLargePattern(props.pattern)) {
    return <ZoomableCanvasBoard {...props} />;
  }
  return <SmallDomBoard {...props} />;
}

export interface PatternMiniPreviewProps {
  pattern: PerlerPatternDTO;
  placedCells?: PlacedCellDTO[];
  mode: 'switcher' | 'gallery';
  className?: string;
}

function CanvasMiniPreview({
  pattern,
  placedCells = [],
  mode,
  className = '',
}: PatternMiniPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cells = useMemo(() => expandPatternCells(pattern), [pattern]);
  const placedMap = useMemo(() => {
    const map = new Map<string, PlacedCellDTO>();
    for (const cell of placedCells) {
      map.set(`${cell.x},${cell.y}`, cell);
    }
    return map;
  }, [placedCells]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const size = 120;
    if (canvas.width !== size || canvas.height !== size) {
      canvas.width = size;
      canvas.height = size;
    }
    ctx.clearRect(0, 0, size, size);

    const cols = Math.max(1, pattern.width);
    const rows = Math.max(1, pattern.height);
    const step = size / Math.max(cols, rows);
    const ox = (size - step * cols) / 2;
    const oy = (size - step * rows) / 2;
    const r = Math.max(0.9, step * 0.44);

    for (const cell of cells) {
      const placed = placedMap.get(`${cell.x},${cell.y}`);
      if (mode === 'gallery' && !placed) continue;

      const cx = ox + (cell.x + 0.5) * step;
      const cy = oy + (cell.y + 0.5) * step;
      const fill = placed ? (placed.customColor ?? cell.hex) : cell.hex;
      const alpha = placed ? 1 : placedCells.length > 0 ? 0.32 : 0.85;

      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }, [pattern, cells, placedMap, placedCells.length, mode]);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}

function SvgMiniPreview({
  pattern,
  placedCells = [],
  mode,
  className = '',
}: PatternMiniPreviewProps) {
  const cells = useMemo(() => expandPatternCells(pattern), [pattern]);
  const placedMap = useMemo(() => {
    const map = new Map<string, PlacedCellDTO>();
    for (const cell of placedCells) {
      map.set(`${cell.x},${cell.y}`, cell);
    }
    return map;
  }, [placedCells]);

  const cellSize = 10;
  const viewWidth = pattern.width * cellSize;
  const viewHeight = pattern.height * cellSize;

  return (
    <svg
      viewBox={`0 0 ${viewWidth} ${viewHeight}`}
      className={className}
      aria-hidden="true"
    >
      {cells.map((cell) => {
        const key = `${cell.x},${cell.y}`;
        const placed = placedMap.get(key);
        const cx = cell.x * cellSize + cellSize / 2;
        const cy = cell.y * cellSize + cellSize / 2;

        if (mode === 'gallery') {
          if (!placed) {
            return null;
          }
          const fillHex = placed.customColor ?? cell.hex;
          return (
            <g key={key}>
              {placed.sparkle ? (
                <circle
                  cx={cx}
                  cy={cy}
                  r={4.5}
                  fill="none"
                  stroke="#D9B16E"
                  strokeWidth={1.1}
                  opacity={0.9}
                />
              ) : null}
              <circle cx={cx} cy={cy} r={3.9} fill={fillHex} />
              <circle cx={cx - 1.2} cy={cy - 1.2} r={0.85} fill="#FFFFFF" opacity={0.55} />
              <circle cx={cx} cy={cy} r={1.25} fill="#F2EBE1" opacity={0.9} />
            </g>
          );
        }

        if (placed) {
          const fillHex = placed.customColor ?? cell.hex;
          return (
            <g key={key}>
              {placed.sparkle ? (
                <circle
                  cx={cx}
                  cy={cy}
                  r={4.4}
                  fill="none"
                  stroke="#D9B16E"
                  strokeWidth={0.9}
                />
              ) : null}
              <circle cx={cx} cy={cy} r={3.8} fill={fillHex} />
              <circle cx={cx} cy={cy} r={1.2} fill="#F2EBE1" opacity={0.9} />
            </g>
          );
        }

        return (
          <circle
            key={key}
            cx={cx}
            cy={cy}
            r={3.2}
            fill={cell.hex}
            opacity={placedCells.length > 0 ? 0.32 : 0.78}
          />
        );
      })}
    </svg>
  );
}

export function PatternMiniPreview(props: PatternMiniPreviewProps) {
  if (isLargePattern(props.pattern)) {
    return <CanvasMiniPreview {...props} />;
  }
  return <SvgMiniPreview {...props} />;
}
