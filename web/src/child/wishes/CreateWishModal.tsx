import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ImagePlus, Loader2, Sparkles, Trash2, X } from 'lucide-react';
import type { WishDTO } from '@doudou/shared';
import { api } from '../../lib/api';
import { compressImage } from '../../lib/imageCompress';

export interface CreateWishModalProps {
  onClose: () => void;
  onCreated: (wish: WishDTO) => void;
}

function canCreateObjectUrl(): boolean {
  return (
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    typeof URL.revokeObjectURL === 'function'
  );
}

export function CreateWishModal({ onClose, onCreated }: CreateWishModalProps) {
  const titleId = useId();
  const noteId = useId();
  const fileInputId = useId();

  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const uploadSeqRef = useRef(0);
  const submittingRef = useRef(false);
  const uploadingRef = useRef(false);
  const onCloseRef = useRef(onClose);

  const revokePreview = () => {
    if (previewUrlRef.current && canCreateObjectUrl()) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = null;
  };

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submittingRef.current && !uploadingRef.current) {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    return () => {
      uploadSeqRef.current += 1;
      revokePreview();
    };
  }, []);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    const seq = uploadSeqRef.current + 1;
    uploadSeqRef.current = seq;
    setError(null);
    uploadingRef.current = true;
    setUploading(true);
    setUploadedImageUrl(null);
    revokePreview();

    if (canCreateObjectUrl()) {
      const nextPreview = URL.createObjectURL(file);
      previewUrlRef.current = nextPreview;
      setPreviewUrl(nextPreview);
    } else {
      setPreviewUrl(null);
    }

    try {
      const compressed = await compressImage(file);
      const res = await api.uploadImage(compressed, file.name || 'wish.jpg');
      if (uploadSeqRef.current !== seq) {
        return;
      }
      setUploadedImageUrl(res.imageUrl);
    } catch (err) {
      if (uploadSeqRef.current !== seq) {
        return;
      }
      revokePreview();
      setPreviewUrl(null);
      setUploadedImageUrl(null);
      setError(err instanceof Error ? err.message : '图片上传失败，可以换一张再试试。');
    } finally {
      if (uploadSeqRef.current === seq) {
        uploadingRef.current = false;
        setUploading(false);
      }
    }
  };

  const handleRemoveImage = () => {
    uploadSeqRef.current += 1;
    revokePreview();
    setPreviewUrl(null);
    setUploadedImageUrl(null);
    uploadingRef.current = false;
    setUploading(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || uploading) {
      return;
    }
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('先写下你想要的心愿名称吧～');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const payload: { title: string; note?: string; imageUrl?: string } = {
        title: trimmedTitle,
      };
      const trimmedNote = note.trim();
      if (trimmedNote) {
        payload.note = trimmedNote;
      }
      if (uploadedImageUrl) {
        payload.imageUrl = uploadedImageUrl;
      }
      const created = await api.createWish(payload);
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交心愿失败，请稍后重试。');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const displayPreview = previewUrl ?? uploadedImageUrl;
  const canSubmit = title.trim().length > 0 && !uploading && !submitting;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="许个新心愿"
        className="paper-card max-h-[90vh] w-full max-w-md space-y-5 overflow-y-auto p-5 sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="flex items-center gap-1.5 text-lg font-semibold text-ink">
              <Sparkles className="h-5 w-5 text-lavender-deep" />
              <span>许个新心愿</span>
            </h2>
            <p className="text-xs leading-relaxed text-ink-muted">
              写下最近最想要的东西或小活动，提交后家长会帮忙一起商量需要多少积分。
            </p>
          </div>
          <button
            type="button"
            aria-label="关闭弹窗"
            disabled={submitting}
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-line bg-cream text-ink-muted transition hover:bg-cream-deep"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={titleId} className="block text-sm font-medium text-ink">
              心愿名称 <span className="text-blush-deep">*</span>
            </label>
            <input
              id={titleId}
              type="text"
              maxLength={60}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(null);
              }}
              placeholder="比如：奶油风贴纸套装、周末去猫咖"
              className="min-h-[46px] w-full rounded-2xl border border-line bg-cream/65 px-3.5 text-sm text-ink placeholder:text-ink-muted/70 focus:border-lavender-deep focus:bg-paper focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor={noteId} className="block text-sm font-medium text-ink">
              补充说明（可选）
            </label>
            <textarea
              id={noteId}
              rows={2}
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="想要的色号、品牌、书名或小活动安排"
              className="w-full resize-none rounded-2xl border border-line bg-cream/65 px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 focus:border-lavender-deep focus:bg-paper focus:outline-none"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor={fileInputId} className="block text-sm font-medium text-ink">
              参考图片 / 商品截图（可选）
            </label>
            <input
              ref={fileInputRef}
              id={fileInputId}
              type="file"
              accept="image/*"
              onChange={(e) => void handleFileChange(e)}
              className="sr-only"
            />

            {displayPreview ? (
              <div className="overflow-hidden rounded-2xl border border-line bg-cream/60">
                <div className="relative aspect-[4/3] w-full bg-cream-deep">
                  <img
                    src={displayPreview}
                    alt="心愿参考图片预览"
                    className="h-full w-full object-contain"
                  />
                  {uploading ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-ink/45 text-paper">
                      <Loader2 className="h-6 w-6 animate-spin" />
                      <span className="text-xs">正在上传图片...</span>
                    </div>
                  ) : null}
                </div>
                <div className="flex items-center justify-between px-3 py-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-xs font-medium text-ink hover:bg-cream-deep"
                  >
                    <ImagePlus className="h-4 w-4 text-ink-muted" />
                    <span>换一张</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveImage}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-full px-3 text-xs text-ink-muted hover:bg-cream-deep hover:text-ink"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>移除</span>
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex min-h-[96px] w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-line bg-cream/70 px-4 py-4 text-center transition hover:border-lavender-deep hover:bg-lavender/20"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-lavender/65 text-ink">
                  <ImagePlus className="h-5 w-5" />
                </span>
                <span className="text-xs font-medium text-ink">点这里上传商品截图或照片</span>
              </button>
            )}
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-amber-soft-deep/60 bg-amber-soft/35 px-3 py-2 text-xs text-ink"
            >
              {error}
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="inline-flex min-h-[46px] items-center justify-center rounded-full border border-line bg-paper px-5 text-sm font-medium text-ink-muted transition hover:bg-cream-deep"
            >
              先取消
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-lavender px-6 text-sm font-semibold text-ink transition hover:bg-lavender-deep/60 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>提交中...</span>
                </>
              ) : (
                <span>提交心愿</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
