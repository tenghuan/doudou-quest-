import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { TaskInstanceDTO } from '@doudou/shared';
import { api, type SubmitTaskResponse } from '../../lib/api';
import { compressImage } from '../../lib/imageCompress';

export type CheckinMode = 'standard' | 'resubmit' | 'screenshot';

export interface SubmitCheckinFormProps {
  task: TaskInstanceDTO;
  mode?: CheckinMode;
  onSubmitted?: (res: SubmitTaskResponse) => void;
  onCancel?: () => void;
}

export interface SubmitCheckinModalProps {
  task: TaskInstanceDTO;
  mode?: CheckinMode;
  onClose: () => void;
  onSubmitted?: (res: SubmitTaskResponse) => void;
}

function getSubmitLabel(mode: CheckinMode): string {
  switch (mode) {
    case 'resubmit':
      return '重新提交补充照片';
    case 'screenshot':
      return '提交截图打卡';
    default:
      return '提交打卡领拼豆';
  }
}

function getPhotoHint(task: TaskInstanceDTO, mode: CheckinMode): string {
  if (mode === 'resubmit') {
    return '请拍一张清晰的新照片替换原来的提交';
  }
  if (task.verificationType === 'screen_time_screenshot' || mode === 'screenshot') {
    return '请上传今日屏幕使用时间截图（必选）';
  }
  if (task.verificationType === 'quality_review') {
    return '请拍下完成后的作业照片（必选）';
  }
  return '可以拍张打卡照，或者直接写一句话记录（二选一即可）';
}

function canCreateObjectUrl(): boolean {
  return (
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    typeof URL.revokeObjectURL === 'function'
  );
}

const CELEBRATION_DOTS = [
  { color: 'bg-blush', pos: '-top-2 left-6', delay: '0ms' },
  { color: 'bg-mint', pos: 'top-2 right-8', delay: '120ms' },
  { color: 'bg-amber-soft', pos: '-bottom-1 left-12', delay: '220ms' },
  { color: 'bg-lavender', pos: 'bottom-4 right-5', delay: '320ms' },
];

export function SubmitCheckinForm({
  task,
  mode = 'standard',
  onSubmitted,
  onCancel,
}: SubmitCheckinFormProps) {
  const fileInputId = useId();
  const noteInputId = useId();

  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitTaskResponse | null>(null);

  const previewUrlRef = useRef<string | null>(null);
  const submittingRef = useRef(false);
  const uploadSeqRef = useRef(0);

  const revokePreview = () => {
    if (previewUrlRef.current && canCreateObjectUrl()) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = null;
  };

  useEffect(() => {
    return () => {
      revokePreview();
    };
  }, []);

  const requiresPhoto =
    task.verificationType === 'quality_review' ||
    task.verificationType === 'screen_time_screenshot';
  const trimmedNote = note.trim();
  const hasValidPayload = requiresPhoto
    ? Boolean(uploadedImageUrl)
    : Boolean(uploadedImageUrl || trimmedNote);
  const canSubmitNow = hasValidPayload && !uploading && !submitting;

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // 清空 value 以支持重选同一张图片
    event.target.value = '';
    if (!file) {
      return;
    }

    const seq = uploadSeqRef.current + 1;
    uploadSeqRef.current = seq;
    setError(null);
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
      const res = await api.uploadImage(compressed, file.name || 'photo.jpg');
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
      setError(err instanceof Error ? err.message : '照片上传失败，请重新选择试试。');
    } finally {
      if (uploadSeqRef.current === seq) {
        setUploading(false);
      }
    }
  };

  const handleRemovePhoto = () => {
    uploadSeqRef.current += 1;
    revokePreview();
    setPreviewUrl(null);
    setUploadedImageUrl(null);
    setUploading(false);
    setError(null);
  };

  const handleSubmit = async () => {
    if (submittingRef.current || uploading) {
      return;
    }
    if (!hasValidPayload) {
      if (task.verificationType === 'screen_time_screenshot') {
        setError('请上传屏幕使用时间截图');
      } else if (task.verificationType === 'quality_review') {
        setError('请先上传作业完成照片');
      } else {
        setError('请上传打卡照片或填写一句记录');
      }
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const payload: { imageUrl?: string; note?: string } = {};
      if (uploadedImageUrl) {
        payload.imageUrl = uploadedImageUrl;
      }
      if (trimmedNote) {
        payload.note = trimmedNote;
      }
      const res = await api.submitTask(task.id, payload);
      setResult(res);
      onSubmitted?.(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交失败，请稍后再试。');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (result) {
    if (result.isResubmission) {
      return (
        <div className="space-y-5 py-2 text-center">
          <div className="mx-auto inline-flex h-16 w-16 items-center justify-center rounded-full bg-mint/80 text-ink shadow-sm">
            <CheckCircle2 className="h-8 w-8 text-mint-deep" />
          </div>
          <div className="space-y-2">
            <h3 className="text-xl font-semibold text-ink">已补交，等待家长验收恢复心愿分</h3>
            <p className="text-sm leading-relaxed text-ink-muted">
              补充照片已经安心送达，家长看一眼确认后，心愿积分就会恢复到位啦。
            </p>
          </div>
          <Link
            to="/child"
            className="inline-flex min-h-[48px] w-full items-center justify-center rounded-full bg-blush px-6 text-sm font-semibold text-ink transition hover:bg-blush-deep/65"
          >
            回今日计划
          </Link>
        </div>
      );
    }

    const isAutoApproved = result.task.status === 'completed';

    return (
      <div className="relative space-y-5 overflow-hidden py-2 text-center">
        {CELEBRATION_DOTS.map((dot, idx) => (
          <span
            key={idx}
            aria-hidden="true"
            style={{ animationDelay: dot.delay }}
            className={`pointer-events-none absolute h-3.5 w-3.5 animate-bounce rounded-full opacity-85 ${dot.color} ${dot.pos}`}
          />
        ))}

        <div className="relative mx-auto inline-flex h-16 w-16 items-center justify-center rounded-full bg-amber-soft text-ink shadow-sm">
          <Sparkles className="h-8 w-8 text-amber-soft-deep" />
        </div>

        <div className="space-y-1.5">
          <h3 className="text-xl font-semibold text-ink">豆豆叮咚落袋啦！</h3>
          <p className="text-sm text-ink-muted">
            {isAutoApproved
              ? '打卡完成，拼豆和心愿积分已经安心到账～'
              : '拼豆已先落袋，家长点个赞后心愿分稳稳确认～'}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl border border-mint-deep/50 bg-mint/45 px-2.5 py-3.5">
            <p className="text-2xl font-bold tabular-nums text-ink">{result.reward.baseBeads}</p>
            <p className="mt-1 text-xs font-medium text-ink-muted">基础拼豆</p>
          </div>
          <div className="rounded-2xl border border-amber-soft-deep/60 bg-amber-soft/65 px-2.5 py-3.5">
            <p className="text-2xl font-bold tabular-nums text-ink">{result.reward.rareBeads}</p>
            <p className="mt-1 text-xs font-medium text-ink-muted">稀有闪光豆</p>
          </div>
          <div className="rounded-2xl border border-lavender-deep/55 bg-lavender/55 px-2.5 py-3.5">
            <p className="text-2xl font-bold tabular-nums text-ink">+{result.reward.wishPoints}</p>
            <p className="mt-1 text-xs font-medium text-ink-muted">心愿积分</p>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <Link
            to="/child/beads"
            className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-full bg-mint px-5 text-sm font-semibold text-ink transition hover:bg-mint-deep/60"
          >
            去拼豆画板填豆 →
          </Link>
          <Link
            to="/child"
            className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-full border border-line bg-paper px-5 text-sm font-medium text-ink transition hover:bg-cream-deep"
          >
            回今日计划
          </Link>
        </div>
      </div>
    );
  }

  const displayPreview = previewUrl ?? uploadedImageUrl;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-xs leading-relaxed text-ink-muted">{getPhotoHint(task, mode)}</p>

        <input
          id={fileInputId}
          type="file"
          accept="image/*"
          onChange={(e) => void handleFileChange(e)}
          className="sr-only"
        />

        {displayPreview ? (
          <div className="overflow-hidden rounded-2xl border border-line bg-cream/60">
            <div className="relative aspect-[4/3] w-full overflow-hidden bg-cream-deep">
              <img
                src={displayPreview}
                alt="已选照片预览"
                className="h-full w-full object-contain"
              />
              {uploading ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-ink/45 text-paper">
                  <Loader2 className="h-6 w-6 animate-spin" />
                  <span className="text-xs font-medium">正在压缩并上传照片...</span>
                </div>
              ) : null}
            </div>
            <div className="flex items-center justify-between gap-2 px-3 py-2">
              <label
                htmlFor={fileInputId}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium text-ink transition hover:bg-cream-deep"
              >
                <Camera className="h-4 w-4 text-ink-muted" />
                <span>重新选择</span>
              </label>
              <button
                type="button"
                onClick={handleRemovePhoto}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-full px-3 text-xs text-ink-muted transition hover:bg-blush/35 hover:text-ink"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>移除</span>
              </button>
            </div>
          </div>
        ) : (
          <label
            htmlFor={fileInputId}
            className="flex min-h-[120px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line bg-cream/70 px-4 py-6 text-center transition hover:border-blush-deep hover:bg-blush/20"
          >
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-blush/65 text-ink">
              {mode === 'screenshot' ? (
                <ImagePlus className="h-5 w-5" />
              ) : (
                <Camera className="h-5 w-5" />
              )}
            </span>
            <span className="text-sm font-semibold text-ink">
              {mode === 'screenshot' ? '点击选择屏幕截图' : '拍照或选择照片'}
            </span>
            <span className="text-xs text-ink-muted">会自动压缩到合适大小，上传更快</span>
          </label>
        )}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={noteInputId} className="block text-xs font-medium text-ink-muted">
          {task.verificationType === 'habit_checkin'
            ? '记录一句打卡感受（无照片时必填）'
            : '写一句话记录（可选）'}
        </label>
        <textarea
          id={noteInputId}
          rows={2}
          maxLength={200}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            if (error) {
              setError(null);
            }
          }}
          placeholder="写一句话记下来吧，比如“今天挺顺利！”"
          className="w-full resize-none rounded-2xl border border-line bg-cream/65 px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 focus:border-lavender-deep focus:bg-paper focus:outline-none"
        />
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-blush-deep bg-blush/35 px-3 py-2 text-xs text-ink"
        >
          {error}
        </p>
      ) : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="inline-flex min-h-[48px] items-center justify-center rounded-full border border-line bg-paper px-5 text-sm font-medium text-ink-muted transition hover:bg-cream-deep disabled:opacity-50"
          >
            先回去继续
          </button>
        ) : null}
        <button
          type="button"
          disabled={!canSubmitNow}
          onClick={() => void handleSubmit()}
          className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full bg-blush px-6 text-sm font-semibold text-ink transition hover:bg-blush-deep/70 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-initial"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>正在提交...</span>
            </>
          ) : (
            <span>{getSubmitLabel(mode)}</span>
          )}
        </button>
      </div>
    </div>
  );
}

export function SubmitCheckinModal({
  task,
  mode = 'standard',
  onClose,
  onSubmitted,
}: SubmitCheckinModalProps) {
  const [hasCelebration, setHasCelebration] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !hasCelebration) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, hasCelebration]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !hasCelebration) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={hasCelebration ? '打卡完成' : '提交打卡'}
        className="paper-card max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto p-5 sm:p-6"
      >
        {!hasCelebration ? (
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-ink">提交打卡</h2>
              <p className="mt-0.5 text-xs text-ink-muted">{task.title}</p>
            </div>
            <button
              type="button"
              aria-label="关闭弹窗"
              onClick={onClose}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-line bg-cream text-ink-muted transition hover:bg-cream-deep"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        <SubmitCheckinForm
          task={task}
          mode={mode}
          onCancel={!hasCelebration ? onClose : undefined}
          onSubmitted={(res) => {
            setHasCelebration(true);
            onSubmitted?.(res);
          }}
        />
      </div>
    </div>
  );
}
