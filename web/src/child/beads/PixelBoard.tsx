import { useMemo } from 'react';
import type { PlacedCellDTO } from '@doudou/shared';
import type { PatternCellDTO, PerlerPatternDTO } from '../../lib/api';

export interface PixelBoardProps {
  pattern: PerlerPatternDTO;
  placedCells: PlacedCellDTO[];
  selectedBeadType: 'base' | 'rare';
  availableBase: number;
  availableRare: number;
  disabled?: boolean;
  onPlaceCell: (x: number, y: number) => void;
}

export function PixelBoard({
  pattern,
  placedCells,
  selectedBeadType,
  availableBase,
  availableRare,
  disabled = false,
  onPlaceCell,
}: PixelBoardProps) {
  const cellMap = useMemo(() => {
    const map = new Map<string, PatternCellDTO>();
    for (const cell of pattern.cells) {
      map.set(`${cell.x},${cell.y}`, cell);
    }
    return map;
  }, [pattern.cells]);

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
                  aria-label={`已放置${target.label}拼豆${sparkleLabel}（第 ${y + 1} 行第 ${x + 1} 列）`}
                  className={`relative flex h-full w-full items-center justify-center rounded-full transition-transform duration-200 ${
                    placed.sparkle
                      ? 'ring-2 ring-amber-soft-deep shadow-[0_0_10px_rgba(217,177,110,0.72)]'
                      : 'shadow-[inset_0_-2px_4px_rgba(58,52,56,0.16),0_1px_2px_rgba(58,52,56,0.12)]'
                  }`}
                  style={{ backgroundColor: target.hex }}
                >
                  {/* Glossy bead sheen */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-[14%] left-[18%] h-[22%] w-[22%] rounded-full bg-white/55"
                  />
                  {/* Perler bead center hole */}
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

export interface PatternMiniPreviewProps {
  pattern: PerlerPatternDTO;
  placedCells?: PlacedCellDTO[];
  mode: 'switcher' | 'gallery';
  className?: string;
}

export function PatternMiniPreview({
  pattern,
  placedCells = [],
  mode,
  className = '',
}: PatternMiniPreviewProps) {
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
      {pattern.cells.map((cell) => {
        const key = `${cell.x},${cell.y}`;
        const placed = placedMap.get(key);
        const cx = cell.x * cellSize + cellSize / 2;
        const cy = cell.y * cellSize + cellSize / 2;

        if (mode === 'gallery') {
          if (!placed) {
            return null;
          }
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
              <circle cx={cx} cy={cy} r={3.9} fill={cell.hex} />
              <circle cx={cx - 1.2} cy={cy - 1.2} r={0.85} fill="#FFFFFF" opacity={0.55} />
              <circle cx={cx} cy={cy} r={1.25} fill="#F2EBE1" opacity={0.9} />
            </g>
          );
        }

        // switcher mode
        if (placed) {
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
              <circle cx={cx} cy={cy} r={3.8} fill={cell.hex} />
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
