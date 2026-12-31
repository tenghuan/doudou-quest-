import type Database from 'better-sqlite3';
import type {
  BeadWalletDTO,
  CanvasProgressDTO,
  PatternTierSummaryDTO,
  PerlerPatternSummaryDTO,
  PlacedCellDTO,
} from '@doudou/shared';
import { BeadError, type BeadWallet } from './beadWallet';
import {
  CURATED_PATTERNS,
  PATTERN_TIERS,
  getPatternById,
  getPatternCellMap,
  toPatternSummary,
  type PerlerPatternDef,
} from './patterns';

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

function getEffectiveEarnedPoints(wallet: BeadWalletDTO): number {
  return Math.max(0, wallet.totalWishPointsEarned - wallet.rolledBackWishPoints);
}

function isPatternUnlocked(
  pattern: PerlerPatternDef,
  effectivePoints: number,
  existingProgressIds: Set<string>,
): boolean {
  if (existingProgressIds.has(pattern.id)) {
    return true;
  }
  return effectivePoints >= pattern.unlockPoints;
}

interface CanvasProgressRow {
  pattern_id: string;
  placed_cells_json: string;
  completed_at: string | null;
  is_active: number;
  updated_at: string;
}

export interface PlaceCellInput {
  x: number;
  y: number;
  sparkle?: boolean;
  customColor?: string;
}

export interface CanvasStateResult {
  wallet: BeadWalletDTO;
  patterns: PerlerPatternSummaryDTO[];
  tiers: PatternTierSummaryDTO[];
  activePatternId: string | null;
  activeProgress: CanvasProgressDTO | null;
  progressList: CanvasProgressDTO[];
  gallery: CanvasProgressDTO[];
}

export interface PlaceBeadsResult {
  patternId: string;
  placedCells: PlacedCellDTO[];
  completedAt: string | null;
  completedNow: boolean;
  state: CanvasStateResult;
}

export interface BeadCanvasServiceDeps {
  now?: () => Date;
}

export interface BeadCanvasService {
  getCanvasState(): CanvasStateResult;
  selectPattern(patternId: unknown): CanvasStateResult;
  placeBeads(cells: unknown, patternId?: unknown): PlaceBeadsResult;
}

function mapProgressRow(row: CanvasProgressRow): CanvasProgressDTO {
  let placedCells: PlacedCellDTO[] = [];
  try {
    const parsed = JSON.parse(row.placed_cells_json) as unknown;
    placedCells = Array.isArray(parsed) ? (parsed as PlacedCellDTO[]) : [];
  } catch {
    placedCells = [];
  }
  return {
    patternId: row.pattern_id,
    placedCells,
    completedAt: row.completed_at,
    isActive: Boolean(row.is_active),
    updatedAt: row.updated_at,
  };
}

function validateCellInputs(rawCells: unknown): PlacedCellDTO[] {
  if (!Array.isArray(rawCells) || rawCells.length === 0) {
    throw new BeadError(400, '请至少选择 1 颗要放置的拼豆');
  }
  const seen = new Set<string>();
  const validated: PlacedCellDTO[] = [];
  for (const item of rawCells) {
    if (!item || typeof item !== 'object') {
      throw new BeadError(400, '拼豆坐标格式无效');
    }
    const { x, y, sparkle, customColor } = item as Record<string, unknown>;
    if (
      typeof x !== 'number' ||
      !Number.isInteger(x) ||
      typeof y !== 'number' ||
      !Number.isInteger(y)
    ) {
      throw new BeadError(400, '拼豆坐标必须是整数');
    }
    if (sparkle !== undefined && typeof sparkle !== 'boolean') {
      throw new BeadError(400, 'sparkle 必须是布尔值');
    }
    const isSparkle = Boolean(sparkle);
    let normalizedColor: string | undefined;
    if (customColor !== undefined && customColor !== null) {
      if (typeof customColor !== 'string' || !HEX_COLOR_RE.test(customColor.trim())) {
        throw new BeadError(400, '自定义颜色格式无效，应为 #RRGGBB');
      }
      if (!isSparkle) {
        throw new BeadError(400, '只有闪光豆才能自定义颜色哦');
      }
      normalizedColor = customColor.trim().toUpperCase();
    }
    const key = `${x},${y}`;
    if (seen.has(key)) {
      throw new BeadError(400, `同一批次包含重复坐标 (${x}, ${y})`);
    }
    seen.add(key);
    if (normalizedColor) {
      validated.push({ x, y, sparkle: true, customColor: normalizedColor });
    } else {
      validated.push({ x, y, sparkle: isSparkle });
    }
  }
  return validated;
}

export function createBeadCanvasService(
  db: Database.Database,
  beadWallet: BeadWallet,
  deps: BeadCanvasServiceDeps = {},
): BeadCanvasService {
  const now = deps.now ?? (() => new Date());

  const selectAllProgressStmt = db.prepare(
    'SELECT * FROM canvas_progress ORDER BY updated_at DESC, rowid ASC',
  );
  const selectProgressByIdStmt = db.prepare('SELECT * FROM canvas_progress WHERE pattern_id = ?');
  const selectActiveProgressStmt = db.prepare(
    'SELECT * FROM canvas_progress WHERE is_active = 1 LIMIT 1',
  );
  const deactivateAllStmt = db.prepare('UPDATE canvas_progress SET is_active = 0 WHERE is_active = 1');
  const insertProgressStmt = db.prepare(`
    INSERT INTO canvas_progress (pattern_id, placed_cells_json, completed_at, is_active, updated_at)
    VALUES (?, '[]', NULL, 1, ?)
  `);
  const activateProgressStmt = db.prepare(`
    UPDATE canvas_progress SET is_active = 1, updated_at = ? WHERE pattern_id = ?
  `);
  const updateProgressCellsStmt = db.prepare(`
    UPDATE canvas_progress
    SET placed_cells_json = ?, completed_at = ?, is_active = ?, updated_at = ?
    WHERE pattern_id = ?
  `);

  function ensureInitialActivePattern(): void {
    const existingRows = selectAllProgressStmt.all() as CanvasProgressRow[];
    if (existingRows.length === 0 && CURATED_PATTERNS.length > 0) {
      insertProgressStmt.run(CURATED_PATTERNS[0].id, now().toISOString());
    }
  }

  function buildCanvasState(): CanvasStateResult {
    const wallet = beadWallet.getWallet();
    const effectivePoints = getEffectiveEarnedPoints(wallet);
    const rows = selectAllProgressStmt.all() as CanvasProgressRow[];
    const progressList = rows.map(mapProgressRow);
    const activeProgress = progressList.find((row) => row.isActive) ?? null;
    const gallery = progressList.filter((row) => row.completedAt !== null);
    const existingProgressIds = new Set(progressList.map((row) => row.patternId));
    const completedIds = new Set(gallery.map((row) => row.patternId));

    const patterns = CURATED_PATTERNS.map((pattern) =>
      toPatternSummary(pattern, isPatternUnlocked(pattern, effectivePoints, existingProgressIds)),
    );

    const tiers: PatternTierSummaryDTO[] = PATTERN_TIERS.map((meta) => {
      const tierPatterns = CURATED_PATTERNS.filter((p) => p.tier === meta.tier);
      const completedCount = tierPatterns.filter((p) => completedIds.has(p.id)).length;
      const unlocked = effectivePoints >= meta.unlockPoints;
      return {
        tier: meta.tier,
        label: meta.label,
        unlockPoints: meta.unlockPoints,
        unlocked,
        totalCount: tierPatterns.length,
        completedCount,
        remainingPoints: Math.max(0, meta.unlockPoints - effectivePoints),
      };
    });

    return {
      wallet,
      patterns,
      tiers,
      activePatternId: activeProgress?.patternId ?? null,
      activeProgress,
      progressList,
      gallery,
    };
  }

  const runGetCanvasStateTx = db.transaction((): CanvasStateResult => {
    ensureInitialActivePattern();
    return buildCanvasState();
  });

  function getCanvasState(): CanvasStateResult {
    return runGetCanvasStateTx();
  }

  const runSelectPatternTx = db.transaction((patternId: string): CanvasStateResult => {
    const pattern = getPatternById(patternId);
    if (!pattern) {
      throw new BeadError(404, '未找到指定的拼豆图纸');
    }

    const existing = selectProgressByIdStmt.get(patternId) as CanvasProgressRow | undefined;
    if (existing?.completed_at) {
      throw new BeadError(409, '该图案已完成并收入作品墙啦');
    }

    const wallet = beadWallet.getWallet();
    const effectivePoints = getEffectiveEarnedPoints(wallet);
    const existingIds = existing ? new Set([patternId]) : new Set<string>();
    if (!isPatternUnlocked(pattern, effectivePoints, existingIds)) {
      throw new BeadError(
        403,
        `累计获得 ${pattern.unlockPoints} 积分即可解锁「${pattern.tierLabel}」图纸哦`,
      );
    }

    const timestamp = now().toISOString();
    deactivateAllStmt.run();
    if (existing) {
      activateProgressStmt.run(timestamp, patternId);
    } else {
      insertProgressStmt.run(patternId, timestamp);
    }
    return buildCanvasState();
  });

  function selectPattern(patternId: unknown): CanvasStateResult {
    if (typeof patternId !== 'string' || !patternId.trim()) {
      throw new BeadError(400, '请提供有效的图纸 ID');
    }
    return runSelectPatternTx(patternId.trim());
  }

  const runPlaceBeadsTx = db.transaction(
    (cells: PlacedCellDTO[], explicitPatternId?: string): PlaceBeadsResult => {
      let targetRow: CanvasProgressRow | undefined;
      if (explicitPatternId !== undefined) {
        const explicitPattern = getPatternById(explicitPatternId);
        if (!explicitPattern) {
          throw new BeadError(404, '未找到指定的拼豆图纸');
        }
        targetRow = selectProgressByIdStmt.get(explicitPatternId) as CanvasProgressRow | undefined;
        if (!targetRow) {
          const walletCheck = beadWallet.getWallet();
          const effectivePoints = getEffectiveEarnedPoints(walletCheck);
          if (!isPatternUnlocked(explicitPattern, effectivePoints, new Set())) {
            throw new BeadError(
              403,
              `累计获得 ${explicitPattern.unlockPoints} 积分即可解锁「${explicitPattern.tierLabel}」图纸哦`,
            );
          }
          const timestamp = now().toISOString();
          deactivateAllStmt.run();
          insertProgressStmt.run(explicitPatternId, timestamp);
          targetRow = selectProgressByIdStmt.get(explicitPatternId) as CanvasProgressRow;
        }
      } else {
        ensureInitialActivePattern();
        targetRow = selectActiveProgressStmt.get() as CanvasProgressRow | undefined;
        if (!targetRow) {
          throw new BeadError(409, '请先选择下一张拼豆图纸');
        }
      }

      if (targetRow.completed_at) {
        throw new BeadError(409, '该图案已完成并收入作品墙啦');
      }

      const pattern = getPatternById(targetRow.pattern_id);
      if (!pattern) {
        throw new BeadError(500, '当前拼豆图纸数据异常');
      }
      const validCellMap = getPatternCellMap(pattern);
      const currentProgress = mapProgressRow(targetRow);
      const existingCoords = new Set(currentProgress.placedCells.map((cell) => `${cell.x},${cell.y}`));

      let neededBase = 0;
      let neededRare = 0;
      for (const cell of cells) {
        const key = `${cell.x},${cell.y}`;
        if (!validCellMap.has(key)) {
          throw new BeadError(400, `坐标 (${cell.x}, ${cell.y}) 不在图纸填色范围内`);
        }
        if (existingCoords.has(key)) {
          throw new BeadError(409, `坐标 (${cell.x}, ${cell.y}) 已经放好拼豆啦`);
        }
        if (cell.sparkle) {
          neededRare += 1;
        } else {
          neededBase += 1;
        }
      }

      const wallet = beadWallet.getWallet();
      if (wallet.availableBaseBeads < neededBase) {
        throw new BeadError(
          400,
          `普通拼豆数量不足（当前 ${wallet.availableBaseBeads}，需要 ${neededBase}）`,
        );
      }
      if (wallet.availableRareBeads < neededRare) {
        throw new BeadError(
          400,
          `闪光稀有豆数量不足（当前 ${wallet.availableRareBeads}，需要 ${neededRare}）`,
        );
      }

      const nextCells = [...currentProgress.placedCells, ...cells];
      const completedNow = nextCells.length === pattern.totalCells;
      const timestamp = now().toISOString();
      const nextCompletedAt = completedNow ? timestamp : null;
      const nextIsActive = completedNow ? 0 : targetRow.is_active;

      updateProgressCellsStmt.run(
        JSON.stringify(nextCells),
        nextCompletedAt,
        nextIsActive,
        timestamp,
        pattern.id,
      );

      return {
        patternId: pattern.id,
        placedCells: nextCells,
        completedAt: nextCompletedAt,
        completedNow,
        state: buildCanvasState(),
      };
    },
  );

  function placeBeads(cells: unknown, patternId?: unknown): PlaceBeadsResult {
    const validatedCells = validateCellInputs(cells);
    let explicitPatternId: string | undefined;
    if (patternId !== undefined && patternId !== null) {
      if (typeof patternId !== 'string' || !patternId.trim()) {
        throw new BeadError(400, '图纸 ID 无效');
      }
      explicitPatternId = patternId.trim();
    }
    return runPlaceBeadsTx(validatedCells, explicitPatternId);
  }

  return {
    getCanvasState,
    selectPattern,
    placeBeads,
  };
}
