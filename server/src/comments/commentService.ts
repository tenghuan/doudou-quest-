import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  CommentAuthorRole,
  CommentDTO,
  CommentKind,
  CommentTargetType,
  RealtimeEvent,
} from '@doudou/shared';

export const MAX_COMMENT_LENGTH = 200;

export class CommentError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'CommentError';
    this.status = status;
  }
}

interface CommentRow {
  id: string;
  target_type: CommentTargetType;
  target_id: string;
  author_role: CommentAuthorRole;
  kind: CommentKind;
  content: string;
  created_at: string;
}

export interface AddCommentInput {
  targetType: CommentTargetType;
  targetId: string;
  authorRole: CommentAuthorRole;
  kind?: CommentKind;
  content: unknown;
}

export interface CommentServiceDeps {
  now?: () => Date;
  onEvent?: (event: RealtimeEvent) => void;
}

export interface CommentService {
  addComment(input: AddCommentInput, currentNow?: Date): CommentDTO;
  listCommentsByTargets(
    targetType: CommentTargetType,
    targetIds: string[],
  ): Map<string, CommentDTO[]>;
  deleteCommentsForTarget(targetType: CommentTargetType, targetId: string): void;
}

function mapCommentRow(row: CommentRow): CommentDTO {
  return {
    id: row.id,
    targetType: row.target_type,
    targetId: row.target_id,
    authorRole: row.author_role,
    kind: row.kind,
    content: row.content,
    createdAt: row.created_at,
  };
}

export function listCommentsByTargetsFromDb(
  db: Database.Database,
  targetType: CommentTargetType,
  targetIds: string[],
): Map<string, CommentDTO[]> {
  const result = new Map<string, CommentDTO[]>();
  const uniqueIds = Array.from(new Set(targetIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return result;
  }
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT id, target_type, target_id, author_role, kind, content, created_at
       FROM comments
       WHERE target_type = ? AND target_id IN (${placeholders})
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(targetType, ...uniqueIds) as CommentRow[];

  for (const row of rows) {
    const dto = mapCommentRow(row);
    const list = result.get(dto.targetId);
    if (list) {
      list.push(dto);
    } else {
      result.set(dto.targetId, [dto]);
    }
  }
  return result;
}

export function createCommentService(
  db: Database.Database,
  deps: CommentServiceDeps = {},
): CommentService {
  const now = deps.now ?? (() => new Date());
  const emit = (event: RealtimeEvent) => {
    deps.onEvent?.(event);
  };

  const selectTaskTitleStmt = db.prepare('SELECT title FROM task_instances WHERE id = ?');
  const selectWishTitleStmt = db.prepare('SELECT title FROM wishes WHERE id = ?');
  const insertCommentStmt = db.prepare(`
    INSERT INTO comments (id, target_type, target_id, author_role, kind, content, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const deleteByTargetStmt = db.prepare(
    'DELETE FROM comments WHERE target_type = ? AND target_id = ?',
  );

  function addComment(input: AddCommentInput, currentNow: Date = now()): CommentDTO {
    if (typeof input.content !== 'string') {
      throw new CommentError(400, '留言内容必须是字符串');
    }
    const content = input.content.trim();
    if (!content) {
      throw new CommentError(400, '留言内容不能为空');
    }
    if (content.length > MAX_COMMENT_LENGTH) {
      throw new CommentError(400, `留言内容不能超过 ${MAX_COMMENT_LENGTH} 字`);
    }

    const targetRow =
      input.targetType === 'task'
        ? (selectTaskTitleStmt.get(input.targetId) as { title: string } | undefined)
        : (selectWishTitleStmt.get(input.targetId) as { title: string } | undefined);

    if (!targetRow) {
      throw new CommentError(404, input.targetType === 'task' ? '任务不存在' : '心愿不存在');
    }

    const id = crypto.randomUUID();
    const createdAt = currentNow.toISOString();
    const kind: CommentKind = input.kind ?? 'reply';

    insertCommentStmt.run(
      id,
      input.targetType,
      input.targetId,
      input.authorRole,
      kind,
      content,
      createdAt,
    );

    const dto: CommentDTO = {
      id,
      targetType: input.targetType,
      targetId: input.targetId,
      authorRole: input.authorRole,
      kind,
      content,
      createdAt,
    };

    const senderLabel = input.authorRole === 'child' ? '孩子' : '家长';
    emit({
      type: 'comment_added',
      timestamp: createdAt,
      ...(input.targetType === 'task'
        ? { taskId: input.targetId }
        : { wishId: input.targetId }),
      message: `${senderLabel}回复了「${targetRow.title}」：${content}`,
      payload: {
        targetType: input.targetType,
        targetId: input.targetId,
        title: targetRow.title,
        comment: dto,
      },
    });

    return dto;
  }

  function listCommentsByTargets(
    targetType: CommentTargetType,
    targetIds: string[],
  ): Map<string, CommentDTO[]> {
    return listCommentsByTargetsFromDb(db, targetType, targetIds);
  }

  function deleteCommentsForTarget(targetType: CommentTargetType, targetId: string): void {
    deleteByTargetStmt.run(targetType, targetId);
  }

  return {
    addComment,
    listCommentsByTargets,
    deleteCommentsForTarget,
  };
}
