import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { BeadWalletDTO, PlacedCellDTO } from '@doudou/shared';

export class BeadError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'BeadError';
    this.status = status;
  }
}

export class InsufficientPointsError extends BeadError {
  constructor(message = '心愿积分不足') {
    super(400, message);
    this.name = 'InsufficientPointsError';
  }
}

export interface CreditRewardResult {
  applied: boolean;
  baseBeads: number;
  rareBeads: number;
  wishPoints: number;
  wallet: BeadWalletDTO;
}

export interface PointsMutationResult {
  applied: boolean;
  wishPoints: number;
  wallet: BeadWalletDTO;
}

export interface BeadWalletDeps {
  now?: () => Date;
}

export interface BeadWallet {
  creditTaskReward(
    taskId: string,
    baseBeads: number,
    rareBeads: number,
    reason?: string,
  ): CreditRewardResult;
  rollbackTaskWishPoints(taskId: string): PointsMutationResult;
  restoreTaskWishPoints(taskId: string): PointsMutationResult;
  creditPraiseBead(taskId: string, praiseId?: string): CreditRewardResult;
  debitWishPoints(wishId: string, points: number): PointsMutationResult;
  getWallet(): BeadWalletDTO;
}

interface LedgerSummaryRow {
  total_base_earned: number | null;
  total_rare_earned: number | null;
  total_wish_earned: number | null;
  spent_wish_points: number | null;
  rollback_sum: number | null;
  restore_sum: number | null;
}

interface CanvasRow {
  placed_cells_json: string;
}

interface TaskPointsRow {
  id: string;
  precredited_wish_points: number;
  rolled_back_wish_points: number;
}

function assertNonNegativeInt(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new BeadError(400, `${label}必须是大于等于 0 的整数`);
  }
}

function parsePlacedCells(json: string): PlacedCellDTO[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? (parsed as PlacedCellDTO[]) : [];
  } catch {
    return [];
  }
}

export function createBeadWallet(
  db: Database.Database,
  deps: BeadWalletDeps = {},
): BeadWallet {
  const now = deps.now ?? (() => new Date());

  const selectLedgerSummaryStmt = db.prepare(`
    SELECT
      SUM(CASE WHEN base_beads_delta > 0 THEN base_beads_delta ELSE 0 END) AS total_base_earned,
      SUM(CASE WHEN rare_beads_delta > 0 THEN rare_beads_delta ELSE 0 END) AS total_rare_earned,
      SUM(CASE WHEN reason != 'rework_restore' AND wish_points_delta > 0 THEN wish_points_delta ELSE 0 END) AS total_wish_earned,
      SUM(CASE WHEN ref_type = 'wish' AND wish_points_delta < 0 THEN -wish_points_delta ELSE 0 END) AS spent_wish_points,
      SUM(CASE WHEN reason = 'rework_rollback' AND wish_points_delta < 0 THEN -wish_points_delta ELSE 0 END) AS rollback_sum,
      SUM(CASE WHEN reason = 'rework_restore' AND wish_points_delta > 0 THEN wish_points_delta ELSE 0 END) AS restore_sum
    FROM bead_ledger
  `);
  const selectCanvasCellsStmt = db.prepare('SELECT placed_cells_json FROM canvas_progress');
  const selectLedgerEntryStmt = db.prepare(
    'SELECT id FROM bead_ledger WHERE ref_type = ? AND ref_id = ? AND reason = ?',
  );
  const insertLedgerIgnoreStmt = db.prepare(`
    INSERT OR IGNORE INTO bead_ledger (
      id, ref_type, ref_id, reason,
      base_beads_delta, rare_beads_delta, wish_points_delta, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const selectTaskPointsStmt = db.prepare(
    'SELECT id, precredited_wish_points, rolled_back_wish_points FROM task_instances WHERE id = ?',
  );
  const updateTaskRolledBackStmt = db.prepare(
    'UPDATE task_instances SET rolled_back_wish_points = ? WHERE id = ?',
  );

  function getWallet(): BeadWalletDTO {
    const summary = selectLedgerSummaryStmt.get() as LedgerSummaryRow;
    const totalBaseBeadsEarned = summary.total_base_earned ?? 0;
    const totalRareBeadsEarned = summary.total_rare_earned ?? 0;
    const totalWishPointsEarned = summary.total_wish_earned ?? 0;
    const spentWishPoints = summary.spent_wish_points ?? 0;
    const rollbackSum = summary.rollback_sum ?? 0;
    const restoreSum = summary.restore_sum ?? 0;
    const rolledBackWishPoints = Math.max(0, rollbackSum - restoreSum);
    const wishPointsBalance = Math.max(
      0,
      totalWishPointsEarned - spentWishPoints - rolledBackWishPoints,
    );

    const canvasRows = selectCanvasCellsStmt.all() as CanvasRow[];
    let placedBaseBeads = 0;
    let placedRareBeads = 0;
    for (const row of canvasRows) {
      for (const cell of parsePlacedCells(row.placed_cells_json)) {
        if (cell.sparkle) {
          placedRareBeads += 1;
        } else {
          placedBaseBeads += 1;
        }
      }
    }

    return {
      totalBaseBeadsEarned,
      totalRareBeadsEarned,
      placedBaseBeads,
      placedRareBeads,
      availableBaseBeads: Math.max(0, totalBaseBeadsEarned - placedBaseBeads),
      availableRareBeads: Math.max(0, totalRareBeadsEarned - placedRareBeads),
      totalWishPointsEarned,
      spentWishPoints,
      rolledBackWishPoints,
      wishPointsBalance,
    };
  }

  const runCreditTaskRewardTx = db.transaction(
    (taskId: string, baseBeads: number, rareBeads: number, reason: string): CreditRewardResult => {
      assertNonNegativeInt(baseBeads, '基础豆数');
      assertNonNegativeInt(rareBeads, '稀有豆数');
      const wishPoints = baseBeads * 1 + rareBeads * 2;
      const info = insertLedgerIgnoreStmt.run(
        crypto.randomUUID(),
        'task',
        taskId,
        reason,
        baseBeads,
        rareBeads,
        wishPoints,
        now().toISOString(),
      );
      return {
        applied: info.changes === 1,
        baseBeads: info.changes === 1 ? baseBeads : 0,
        rareBeads: info.changes === 1 ? rareBeads : 0,
        wishPoints: info.changes === 1 ? wishPoints : 0,
        wallet: getWallet(),
      };
    },
  );

  function creditTaskReward(
    taskId: string,
    baseBeads: number,
    rareBeads: number,
    reason = 'task_reward',
  ): CreditRewardResult {
    return runCreditTaskRewardTx(taskId, baseBeads, rareBeads, reason);
  }

  const runRollbackTaskWishPointsTx = db.transaction((taskId: string): PointsMutationResult => {
    const task = selectTaskPointsStmt.get(taskId) as TaskPointsRow | undefined;
    if (!task) {
      throw new BeadError(404, '任务不存在');
    }
    const existingRollback = selectLedgerEntryStmt.get('task', taskId, 'rework_rollback');
    if (existingRollback) {
      return {
        applied: false,
        wishPoints: 0,
        wallet: getWallet(),
      };
    }

    const currentBalance = getWallet().wishPointsBalance;
    const targetRollback = Math.max(0, task.precredited_wish_points - task.rolled_back_wish_points);
    const actualRollback = Math.min(targetRollback, currentBalance);

    const info = insertLedgerIgnoreStmt.run(
      crypto.randomUUID(),
      'task',
      taskId,
      'rework_rollback',
      0,
      0,
      -actualRollback,
      now().toISOString(),
    );
    if (info.changes === 1) {
      updateTaskRolledBackStmt.run(actualRollback, taskId);
    }

    return {
      applied: info.changes === 1,
      wishPoints: info.changes === 1 ? actualRollback : 0,
      wallet: getWallet(),
    };
  });

  function rollbackTaskWishPoints(taskId: string): PointsMutationResult {
    return runRollbackTaskWishPointsTx(taskId);
  }

  const runRestoreTaskWishPointsTx = db.transaction((taskId: string): PointsMutationResult => {
    const task = selectTaskPointsStmt.get(taskId) as TaskPointsRow | undefined;
    if (!task) {
      throw new BeadError(404, '任务不存在');
    }
    if (task.rolled_back_wish_points <= 0) {
      return {
        applied: false,
        wishPoints: 0,
        wallet: getWallet(),
      };
    }

    const toRestore = task.rolled_back_wish_points;
    const info = insertLedgerIgnoreStmt.run(
      crypto.randomUUID(),
      'task',
      taskId,
      'rework_restore',
      0,
      0,
      toRestore,
      now().toISOString(),
    );
    if (info.changes === 1) {
      updateTaskRolledBackStmt.run(0, taskId);
    }

    return {
      applied: info.changes === 1,
      wishPoints: info.changes === 1 ? toRestore : 0,
      wallet: getWallet(),
    };
  });

  function restoreTaskWishPoints(taskId: string): PointsMutationResult {
    return runRestoreTaskWishPointsTx(taskId);
  }

  function creditPraiseBead(taskId: string, praiseId?: string): CreditRewardResult {
    const reason = praiseId ? `parent_praise:${praiseId}` : 'parent_praise';
    return runCreditTaskRewardTx(taskId, 0, 1, reason);
  }

  const runDebitWishPointsTx = db.transaction(
    (wishId: string, points: number): PointsMutationResult => {
      if (!Number.isInteger(points) || points <= 0) {
        throw new BeadError(400, '兑换所需积分必须是正整数');
      }
      const existing = selectLedgerEntryStmt.get('wish', wishId, 'wish_redeem');
      if (existing) {
        return {
          applied: false,
          wishPoints: 0,
          wallet: getWallet(),
        };
      }

      const currentBalance = getWallet().wishPointsBalance;
      if (currentBalance < points) {
        throw new InsufficientPointsError(
          `心愿积分不足（当前 ${currentBalance}，需要 ${points}）`,
        );
      }

      const info = insertLedgerIgnoreStmt.run(
        crypto.randomUUID(),
        'wish',
        wishId,
        'wish_redeem',
        0,
        0,
        -points,
        now().toISOString(),
      );
      return {
        applied: info.changes === 1,
        wishPoints: info.changes === 1 ? points : 0,
        wallet: getWallet(),
      };
    },
  );

  function debitWishPoints(wishId: string, points: number): PointsMutationResult {
    return runDebitWishPointsTx(wishId, points);
  }

  return {
    creditTaskReward,
    rollbackTaskWishPoints,
    restoreTaskWishPoints,
    creditPraiseBead,
    debitWishPoints,
    getWallet,
  };
}
