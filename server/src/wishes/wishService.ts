import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { BeadWalletDTO, RealtimeEvent, WishDTO, WishStatus } from '@doudou/shared';
import type { BeadWallet } from '../beads/beadWallet';
import { listCommentsByTargetsFromDb } from '../comments/commentService';
import { InvalidImageUrlError, normalizeOptionalImageUrl } from '../verification/imageValidation';

export class WishError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'WishError';
    this.status = status;
  }
}

interface WishRow {
  id: string;
  title: string;
  note: string | null;
  image_url: string | null;
  status: WishStatus;
  cost_points: number | null;
  parent_note: string | null;
  is_pinned: number;
  created_at: string;
  reviewed_at: string | null;
  redeemed_at: string | null;
  fulfilled_at: string | null;
}

export interface CreateWishInput {
  title?: unknown;
  note?: unknown;
  imageUrl?: unknown;
}

export interface ReviewWishInput {
  action?: unknown;
  costPoints?: unknown;
  parentNote?: unknown;
}

export interface ListWishesResult {
  wishes: WishDTO[];
  pinnedWish: WishDTO | null;
  wishPoints: number;
}

export interface RedeemWishResult {
  wish: WishDTO;
  wallet: BeadWalletDTO;
}

export interface WishServiceDeps {
  beadWallet: BeadWallet;
  now?: () => Date;
  onEvent?: (event: RealtimeEvent) => void;
}

export interface WishService {
  listWishes(): ListWishesResult;
  createWish(input: CreateWishInput, currentNow?: Date): WishDTO;
  parentReviewWish(id: string, input: ReviewWishInput, currentNow?: Date): WishDTO;
  childPinWish(id: string): WishDTO;
  childRequestRedeem(id: string, currentNow?: Date): RedeemWishResult;
  parentFulfillWish(id: string, currentNow?: Date): WishDTO;
}

function mapWishRow(row: WishRow): WishDTO {
  return {
    id: row.id,
    title: row.title,
    note: row.note,
    imageUrl: row.image_url,
    status: row.status,
    costPoints: row.cost_points,
    parentNote: row.parent_note,
    isPinned: Boolean(row.is_pinned),
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
    redeemedAt: row.redeemed_at,
    fulfilledAt: row.fulfilled_at,
  };
}

function requireTitle(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new WishError(400, '心愿名称不能为空');
  }
  return value.trim();
}

function normalizeOptionalText(value: unknown, label: string): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new WishError(400, `${label}必须是字符串`);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseWishImageUrl(value: unknown): string | null {
  try {
    return normalizeOptionalImageUrl(value, '图片地址');
  } catch (err) {
    if (err instanceof InvalidImageUrlError) {
      throw new WishError(400, err.message);
    }
    throw err;
  }
}

export function createWishService(
  db: Database.Database,
  deps: WishServiceDeps,
): WishService {
  const now = deps.now ?? (() => new Date());
  const emit = (event: RealtimeEvent) => {
    deps.onEvent?.(event);
  };

  const selectAllWishesStmt = db.prepare(
    'SELECT * FROM wishes ORDER BY is_pinned DESC, created_at DESC',
  );
  const selectWishByIdStmt = db.prepare('SELECT * FROM wishes WHERE id = ?');
  const insertWishStmt = db.prepare(`
    INSERT INTO wishes (
      id, title, note, image_url, status, cost_points, parent_note, is_pinned,
      created_at, reviewed_at, redeemed_at, fulfilled_at
    ) VALUES (?, ?, ?, ?, 'pending_review', NULL, NULL, 0, ?, NULL, NULL, NULL)
  `);
  const updateApproveWishStmt = db.prepare(`
    UPDATE wishes
    SET status = 'approved', cost_points = ?, parent_note = ?, reviewed_at = ?
    WHERE id = ?
  `);
  const updateReturnWishStmt = db.prepare(`
    UPDATE wishes
    SET status = 'returned', parent_note = ?, reviewed_at = ?
    WHERE id = ?
  `);
  const unpinAllWishesStmt = db.prepare('UPDATE wishes SET is_pinned = 0 WHERE is_pinned = 1');
  const pinWishStmt = db.prepare('UPDATE wishes SET is_pinned = 1 WHERE id = ?');
  const updateRedeemWishStmt = db.prepare(`
    UPDATE wishes
    SET status = 'redeem_requested', is_pinned = 0, redeemed_at = ?
    WHERE id = ?
  `);
  const updateFulfillWishStmt = db.prepare(`
    UPDATE wishes
    SET status = 'fulfilled', fulfilled_at = ?
    WHERE id = ?
  `);
  const insertWishCommentStmt = db.prepare(`
    INSERT INTO comments (id, target_type, target_id, author_role, kind, content, created_at)
    VALUES (?, 'wish', ?, 'parent', 'wish_review', ?, ?)
  `);

  function requireWish(id: string): WishRow {
    const row = selectWishByIdStmt.get(id) as WishRow | undefined;
    if (!row) {
      throw new WishError(404, '心愿不存在');
    }
    return row;
  }

  function listWishes(): ListWishesResult {
    const rows = selectAllWishesStmt.all() as WishRow[];
    const baseWishes = rows.map(mapWishRow);
    const commentsMap = listCommentsByTargetsFromDb(
      db,
      'wish',
      baseWishes.map((w) => w.id),
    );
    const wishes = baseWishes.map((w) => ({
      ...w,
      comments: commentsMap.get(w.id) ?? [],
    }));
    const pinnedWish = wishes.find((w) => w.isPinned) ?? null;
    const wishPoints = deps.beadWallet.getWallet().wishPointsBalance;
    return { wishes, pinnedWish, wishPoints };
  }

  function createWish(input: CreateWishInput, currentNow: Date = now()): WishDTO {
    const title = requireTitle(input.title);
    const note = normalizeOptionalText(input.note, '心愿备注');
    const imageUrl = parseWishImageUrl(input.imageUrl);
    const id = crypto.randomUUID();
    const timestamp = currentNow.toISOString();

    insertWishStmt.run(id, title, note, imageUrl, timestamp);
    const wish = mapWishRow(requireWish(id));
    emit({
      type: 'wish_created',
      timestamp,
      wishId: wish.id,
      message: `孩子许下了一个新心愿：${wish.title}`,
      payload: { wish },
    });
    return wish;
  }

  const runParentReviewWishTx = db.transaction(
    (id: string, input: ReviewWishInput, currentNow: Date): WishDTO => {
      const row = requireWish(id);
      const action = input.action;
      const parentNote = normalizeOptionalText(input.parentNote, '家长留言');
      const timestamp = currentNow.toISOString();

      if (action === 'approve') {
        if (row.status !== 'pending_review' && row.status !== 'returned') {
          throw new WishError(409, '仅待审核或已退回的心愿可以审核通过');
        }
        if (
          typeof input.costPoints !== 'number' ||
          !Number.isInteger(input.costPoints) ||
          input.costPoints <= 0
        ) {
          throw new WishError(400, '所需积分必须是正整数');
        }
        updateApproveWishStmt.run(input.costPoints, parentNote, timestamp, id);
      } else if (action === 'return') {
        if (row.status !== 'pending_review') {
          throw new WishError(409, '仅待审核的心愿可以退回沟通');
        }
        if (!parentNote) {
          throw new WishError(400, '退回心愿时请填写家长留言');
        }
        updateReturnWishStmt.run(parentNote, timestamp, id);
      } else {
        throw new WishError(400, '审核动作无效，仅支持 approve 或 return');
      }

      if (parentNote) {
        insertWishCommentStmt.run(crypto.randomUUID(), id, parentNote, timestamp);
      }

      return mapWishRow(requireWish(id));
    },
  );

  function parentReviewWish(
    id: string,
    input: ReviewWishInput,
    currentNow: Date = now(),
  ): WishDTO {
    const wish = runParentReviewWishTx(id, input, currentNow);
    const timestamp = currentNow.toISOString();
    emit({
      type: 'wish_updated',
      timestamp,
      wishId: wish.id,
      message:
        input.action === 'approve'
          ? `心愿已通过审核：${wish.title}（${wish.costPoints} 积分）`
          : `家长回复了心愿：${wish.title}`,
      payload: { wish },
    });
    return wish;
  }

  const runPinWishTx = db.transaction((id: string): WishDTO => {
    const row = requireWish(id);
    if (row.status !== 'approved') {
      throw new WishError(409, '仅已通过审核的心愿可以置顶');
    }
    unpinAllWishesStmt.run();
    pinWishStmt.run(id);
    return mapWishRow(requireWish(id));
  });

  function childPinWish(id: string): WishDTO {
    const wish = runPinWishTx(id);
    emit({
      type: 'wish_updated',
      timestamp: now().toISOString(),
      wishId: wish.id,
      message: `孩子置顶了心愿：${wish.title}`,
      payload: { wish },
    });
    return wish;
  }

  const runRedeemWishTx = db.transaction((id: string, currentNow: Date): RedeemWishResult => {
    const row = requireWish(id);
    if (row.status !== 'approved') {
      throw new WishError(409, '仅已通过审核的心愿可以申请兑换');
    }
    if (row.cost_points === null || !Number.isInteger(row.cost_points) || row.cost_points <= 0) {
      throw new WishError(400, '该心愿尚未设置有效兑换积分');
    }

    const debit = deps.beadWallet.debitWishPoints(id, row.cost_points);
    const timestamp = currentNow.toISOString();
    updateRedeemWishStmt.run(timestamp, id);

    return {
      wish: mapWishRow(requireWish(id)),
      wallet: debit.wallet,
    };
  });

  function childRequestRedeem(id: string, currentNow: Date = now()): RedeemWishResult {
    const result = runRedeemWishTx(id, currentNow);
    emit({
      type: 'wish_redeem_requested',
      timestamp: currentNow.toISOString(),
      wishId: result.wish.id,
      message: `孩子申请兑换心愿：${result.wish.title}`,
      payload: { wish: result.wish, wallet: result.wallet },
    });
    return result;
  }

  function parentFulfillWish(id: string, currentNow: Date = now()): WishDTO {
    const row = requireWish(id);
    if (row.status !== 'redeem_requested') {
      throw new WishError(409, '仅已申请兑换的心愿可以标记为已兑现');
    }
    const timestamp = currentNow.toISOString();
    updateFulfillWishStmt.run(timestamp, id);
    const wish = mapWishRow(requireWish(id));
    emit({
      type: 'wish_updated',
      timestamp,
      wishId: wish.id,
      message: `心愿已兑现：${wish.title}`,
      payload: { wish },
    });
    return wish;
  }

  return {
    listWishes,
    createWish,
    parentReviewWish,
    childPinWish,
    childRequestRedeem,
    parentFulfillWish,
  };
}
