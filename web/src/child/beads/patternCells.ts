import type { PatternCellDTO, PerlerPatternDTO } from '../../lib/api';

const cellsCache = new WeakMap<PerlerPatternDTO, PatternCellDTO[]>();
const cellMapCache = new WeakMap<PerlerPatternDTO, Map<string, PatternCellDTO>>();

export function expandPatternCells(pattern: PerlerPatternDTO): PatternCellDTO[] {
  if (Array.isArray(pattern.cells) && pattern.cells.length > 0) {
    return pattern.cells;
  }
  const cached = cellsCache.get(pattern);
  if (cached) {
    return cached;
  }
  const cells: PatternCellDTO[] = [];
  for (let y = 0; y < pattern.rows.length; y += 1) {
    const row = pattern.rows[y];
    for (let x = 0; x < row.length; x += 1) {
      const ch = row[x];
      if (ch === '.') continue;
      const entry = pattern.palette[ch];
      if (!entry) continue;
      cells.push({
        x,
        y,
        colorKey: ch,
        hex: entry.hex,
        label: entry.label,
      });
    }
  }
  cellsCache.set(pattern, cells);
  return cells;
}

export function getPatternCellMap(pattern: PerlerPatternDTO): Map<string, PatternCellDTO> {
  const cached = cellMapCache.get(pattern);
  if (cached) {
    return cached;
  }
  const map = new Map<string, PatternCellDTO>();
  for (const cell of expandPatternCells(pattern)) {
    map.set(`${cell.x},${cell.y}`, cell);
  }
  cellMapCache.set(pattern, map);
  return map;
}

export function isLargePattern(pattern: Pick<PerlerPatternDTO, 'width' | 'height'>): boolean {
  return pattern.width > 16 || pattern.height > 16;
}
