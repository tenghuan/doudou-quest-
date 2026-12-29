import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Loader2, MessageCircle, Send } from 'lucide-react';
import type { CommentAuthorRole, CommentDTO, CommentKind, CommentTargetType } from '@doudou/shared';
import { formatShanghaiHhmm } from '../child/childTime';

const CHILD_QUICK_REPLIES: Record<CommentTargetType, readonly string[]> = {
  task: ['收到啦～', '谢谢爸爸妈妈！', '马上改好'],
  wish: ['好耶，我会加油攒积分！', '我们一起商量一下～', '收到啦！'],
};

const KIND_BADGE: Partial<Record<CommentKind, { label: string; className: string }>> = {
  praise: { label: '夸夸', className: 'bg-blush/70 text-ink' },
  nudge: { label: '轻提醒', className: 'bg-lavender/70 text-ink' },
  rework: { label: '退回提示', className: 'bg-amber-soft/85 text-ink' },
  wish_review: { label: '心愿留言', className: 'bg-lavender/70 text-ink' },
};

export interface CommentThreadProps {
  comments?: CommentDTO[];
  role: CommentAuthorRole;
  targetType: CommentTargetType;
  onSubmit: (content: string) => Promise<CommentDTO>;
}

export function CommentThread({
  comments,
  role,
  targetType,
  onSubmit,
}: CommentThreadProps) {
  const inputId = useId();
  const [localAdded, setLocalAdded] = useState<CommentDTO[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  // Merge server comments + locally appended replies without duplicates
  const allComments = useMemo(() => {
    const map = new Map<string, CommentDTO>();
    for (const item of comments ?? []) {
      map.set(item.id, item);
    }
    for (const item of localAdded) {
      if (!map.has(item.id)) {
        map.set(item.id, item);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [comments, localAdded]);

  // Clear local cache once server prop catches up
  useEffect(() => {
    if (localAdded.length === 0 || !comments || comments.length === 0) {
      return;
    }
    const serverIds = new Set(comments.map((c) => c.id));
    if (localAdded.every((c) => serverIds.has(c.id))) {
      setLocalAdded([]);
    }
  }, [comments, localAdded]);

  const hiddenCount = Math.max(0, allComments.length - 2);
  const visibleComments =
    expanded || allComments.length <= 2 ? allComments : allComments.slice(-2);

  const sendContent = async (rawText: string) => {
    if (submittingRef.current) {
      return;
    }
    const trimmed = rawText.trim();
    if (!trimmed) {
      setError('请先输入回复内容');
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const created = await onSubmit(trimmed);
      setLocalAdded((prev) => [...prev, created]);
      setDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送失败，请稍后重试');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const quickReplies = role === 'child' ? CHILD_QUICK_REPLIES[targetType] : [];

  if (allComments.length === 0 && !composerOpen) {
    return (
      <div className="mt-2.5 flex justify-end border-t border-line/60 pt-2">
        <button
          type="button"
          onClick={() => setComposerOpen(true)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line bg-cream/70 px-3.5 text-xs font-medium text-ink-muted transition hover:bg-cream-deep hover:text-ink"
        >
          <MessageCircle className="h-3.5 w-3.5" />
          <span>留言回复</span>
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-2.5 border-t border-line/70 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
          <MessageCircle className="h-3.5 w-3.5 text-lavender-deep" />
          <span>亲子留言（{allComments.length}）</span>
          {hiddenCount > 0 ? (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="rounded-full px-2 py-0.5 text-[11px] font-medium text-lavender-deep hover:bg-lavender/25"
            >
              {expanded ? '收起部分' : `展开全部 ${allComments.length} 条`}
            </button>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => setComposerOpen((prev) => !prev)}
          className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-line bg-paper px-3 text-xs font-medium text-ink transition hover:bg-cream-deep"
        >
          <MessageCircle className="h-3.5 w-3.5 text-blush-deep" />
          <span>{composerOpen ? '收起' : '回复'}</span>
        </button>
      </div>

      {visibleComments.length > 0 ? (
        <div className="space-y-2">
          {visibleComments.map((item) => {
            const isParent = item.authorRole === 'parent';
            const isSelf = item.authorRole === role;
            const kindInfo = KIND_BADGE[item.kind];

            return (
              <div
                key={item.id}
                className={`rounded-2xl border px-3 py-2 text-xs leading-relaxed ${
                  isParent
                    ? 'border-lavender-deep/35 bg-lavender/20 text-ink'
                    : 'border-mint-deep/35 bg-mint/25 text-ink'
                }`}
              >
                <div className="mb-0.5 flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-ink">
                      {isSelf ? '我' : isParent ? '家长' : '孩子'}
                    </span>
                    {kindInfo ? (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${kindInfo.className}`}
                      >
                        {kindInfo.label}
                      </span>
                    ) : null}
                  </div>
                  <span className="text-[11px] tabular-nums text-ink-muted">
                    {formatShanghaiHhmm(item.createdAt)}
                  </span>
                </div>
                <p className="whitespace-pre-wrap break-words text-ink">{item.content}</p>
              </div>
            );
          })}
        </div>
      ) : null}

      {composerOpen ? (
        <div className="space-y-2 rounded-2xl border border-line bg-cream/60 p-2.5">
          {quickReplies.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {quickReplies.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={submitting}
                  onClick={() => void sendContent(preset)}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-blush-deep/45 bg-paper px-3 text-xs font-medium text-ink transition hover:bg-blush/35 disabled:opacity-50"
                >
                  {preset}
                </button>
              ))}
            </div>
          ) : null}

          <div className="flex gap-2">
            <label htmlFor={inputId} className="sr-only">
              写一句回复
            </label>
            <input
              id={inputId}
              type="text"
              maxLength={200}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (error) setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && draft.trim()) {
                  e.preventDefault();
                  void sendContent(draft);
                }
              }}
              placeholder="写一句回复..."
              className="min-h-[44px] min-w-0 flex-1 rounded-full border border-line bg-paper px-3.5 text-xs text-ink placeholder:text-ink-muted/70 focus:border-lavender-deep focus:outline-none"
            />
            <button
              type="button"
              disabled={submitting || !draft.trim()}
              onClick={() => void sendContent(draft)}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full bg-blush px-4 text-xs font-semibold text-ink transition hover:bg-blush-deep/65 disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>发送</span>
            </button>
          </div>

          {error ? (
            <p role="alert" className="text-xs text-ink">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
