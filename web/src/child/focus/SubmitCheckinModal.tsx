import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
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

export const MAX_SUBMIT_IMAGES = 6;

interface UploadImageItem {
  localId: string;
  previewUrl: string | null;
  uploadedUrl: string | null;
  uploading: boolean;
  error: string | null;
}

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
    return `请拍照或从相册选择清晰的新图片替换原来的提交（最多 ${MAX_SUBMIT_IMAGES} 张）`;
  }
  if (task.verificationType === 'screen_time_screenshot' || mode === 'screenshot') {
    return `请从相册上传今日屏幕使用时间截图（必选，最多 ${MAX_SUBMIT_IMAGES} 张）`;
  }
  if (task.verificationType === 'quality_review') {
    return `请拍下完成后的作业照片，或从相册选择截图（必选，最多 ${MAX_SUBMIT_IMAGES} 张）`;
  }
  return `可以拍照 / 选择相册截图（最多 ${MAX_SUBMIT_IMAGES} 张），或直接写一句话记录（二选一即可）`;
}

function canCreateObjectUrl(): boolean {
  return (
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    typeof URL.revokeObjectURL === 'function'
  );
}

function safeRevokeObjectUrl(url: string | null): void {
  if (url && url.startsWith('blob:') && canCreateObjectUrl()) {
    URL.revokeObjectURL(url);
  }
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

  const [items, setItems] = useState<UploadImageItem[]>([]);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [limitWarning, setLimitWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitTaskResponse | null>(null);

  const itemsRef = useRef<UploadImageItem[]>([]);
  const mountedRef = useRef(true);
  const submittingRef = useRef(false);
  const localIdSeqRef = useRef(0);

  const updateItems = (updater: (prev: UploadImageItem[]) => UploadImageItem[]) => {
    const next = updater(itemsRef.current);
    itemsRef.current = next;
    if (mountedRef.current) {
      setItems(next);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const item of itemsRef.current) {
        safeRevokeObjectUrl(item.previewUrl);
      }
      itemsRef.current = [];
    };
  }, []);

  const uploadedUrls = items
    .filter((item) => Boolean(item.uploadedUrl) && !item.uploading && !item.error)
    .map((item) => item.uploadedUrl!);
  const hasUploading = items.some((item) => item.uploading);
  const hasFailed = items.some((item) => Boolean(item.error));
  const requiresPhoto =
    task.verificationType === 'quality_review' ||
    task.verificationType === 'screen_time_screenshot';
  const trimmedNote = note.trim();
  const hasValidPayload = requiresPhoto
    ? uploadedUrls.length > 0
    : uploadedUrls.length > 0 || Boolean(trimmedNote);
  const canSubmitNow = hasValidPayload && !hasUploading && !hasFailed && !submitting;

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? []);
    // 清空 value 以支持重选同一张图片
    event.target.value = '';
    if (selected.length === 0) {
      return;
    }

    setError(null);
    const remainingSlots = Math.max(0, MAX_SUBMIT_IMAGES - itemsRef.current.length);
    if (remainingSlots === 0) {
      setLimitWarning(`最多只能上传 ${MAX_SUBMIT_IMAGES} 张照片/截图，请先移除不需要的图片`);
      return;
    }

    let accepted = selected;
    if (selected.length > remainingSlots) {
      accepted = selected.slice(0, remainingSlots);
      setLimitWarning(
        `最多只能上传 ${MAX_SUBMIT_IMAGES} 张照片/截图，已自动保留前 ${MAX_SUBMIT_IMAGES} 张`,
      );
    } else {
      setLimitWarning(null);
    }

    const newEntries: Array<{ file: File; item: UploadImageItem }> = accepted.map((file) => {
      localIdSeqRef.current += 1;
      const localId = `img-${localIdSeqRef.current}`;
      const previewUrl = canCreateObjectUrl() ? URL.createObjectURL(file) : null;
      return {
        file,
        item: {
          localId,
          previewUrl,
          uploadedUrl: null,
          uploading: true,
          error: null,
        },
      };
    });

    updateItems((prev) => [...prev, ...newEntries.map((entry) => entry.item)]);

    for (const { file, item } of newEntries) {
      void (async () => {
        try {
          const compressed = await compressImage(file);
          const res = await api.uploadImage(compressed, file.name || 'photo.jpg');
          updateItems((prev) =>
            prev.map((curr) =>
              curr.localId === item.localId
                ? { ...curr, uploadedUrl: res.imageUrl, uploading: false, error: null }
                : curr,
            ),
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : '上传失败，请移除后重试';
          updateItems((prev) =>
            prev.map((curr) =>
              curr.localId === item.localId
                ? { ...curr, uploading: false, error: msg }
                : curr,
            ),
          );
        }
      })();
    }
  };

  const handleRemovePhoto = (localId: string) => {
    const target = itemsRef.current.find((item) => item.localId === localId);
    if (target) {
      safeRevokeObjectUrl(target.previewUrl);
    }
    updateItems((prev) => prev.filter((item) => item.localId !== localId));
    setLimitWarning(null);
    setError(null);
  };

  const handleSubmit = async () => {
    if (submittingRef.current || hasUploading || hasFailed) {
      return;
    }
    if (!hasValidPayload) {
      if (task.verificationType === 'screen_time_screenshot') {
        setError('请上传屏幕使用时间截图');
      } else if (task.verificationType === 'quality_review') {
        setError('请先上传作业完成照片或截图');
      } else {
        setError('请上传照片/截图或填写一句记录');
      }
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const payload: { imageUrls?: string[]; note?: string } = {};
      if (uploadedUrls.length > 0) {
        payload.imageUrls = uploadedUrls;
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

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs leading-relaxed text-ink-muted">{getPhotoHint(task, mode)}</p>
          <span className="shrink-0 rounded-full bg-cream-deep px-2.5 py-0.5 text-xs font-medium tabular-nums text-ink-muted">
            {items.length} / {MAX_SUBMIT_IMAGES}
          </span>
        </div>

        <input
          id={fileInputId}
          type="file"
          accept="image/*"
          multiple
          onChange={handleFileChange}
          className="sr-only"
        />

        {items.length > 0 ? (
          <div className="grid grid-cols-3 gap-2.5">
            {items.map((item, idx) => {
              const displaySrc = item.previewUrl ?? item.uploadedUrl;
              return (
                <div
                  key={item.localId}
                  className="group relative aspect-square overflow-hidden rounded-2xl border border-line bg-cream-deep"
                >
                  {displaySrc ? (
                    <img
                      src={displaySrc}
                      alt={`已选图片 ${idx + 1}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-ink-muted">
                      图片 {idx + 1}
                    </div>
                  )}

                  {item.uploading ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-ink/50 text-paper">
                      <Loader2 className="h-5 w-5 animate-spin" />
                      <span className="text-[11px]">上传中</span>
                    </div>
                  ) : null}

                  {item.error ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-ink/70 p-2 text-center text-paper">
                      <AlertCircle className="h-4 w-4 text-blush" />
                      <span className="text-[11px] leading-tight">上传失败</span>
                    </div>
                  ) : null}

                  <button
                    type="button"
                    aria-label={`移除第 ${idx + 1} 张图片`}
                    onClick={() => handleRemovePhoto(item.localId)}
                    className="absolute top-1.5 right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full bg-ink/70 text-paper shadow transition hover:bg-ink"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}

            {items.length < MAX_SUBMIT_IMAGES ? (
              <label
                htmlFor={fileInputId}
                className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-line bg-cream/70 p-2 text-center transition hover:border-blush-deep hover:bg-blush/20"
              >
                <ImagePlus className="h-5 w-5 text-ink-muted" />
                <span className="text-xs font-medium text-ink">继续添加</span>
                <span className="text-[11px] text-ink-muted">拍照/截图</span>
              </label>
            ) : null}
          </div>
        ) : (
          <label
            htmlFor={fileInputId}
            className="flex min-h-[124px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line bg-cream/70 px-4 py-6 text-center transition hover:border-blush-deep hover:bg-blush/20"
          >
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-blush/65 text-ink">
              {mode === 'screenshot' ? (
                <ImagePlus className="h-5 w-5" />
              ) : (
                <Camera className="h-5 w-5" />
              )}
            </span>
            <span className="text-sm font-semibold text-ink">拍照 / 选择相册截图</span>
            <span className="text-xs text-ink-muted">
              iPad 点击后可选「拍照」或「照片图库」上传截图，支持多选（最多 {MAX_SUBMIT_IMAGES} 张）
            </span>
          </label>
        )}

        {limitWarning ? (
          <p
            role="status"
            className="rounded-xl border border-amber-soft-deep/50 bg-amber-soft/45 px-3 py-2 text-xs text-ink"
          >
            {limitWarning}
          </p>
        ) : null}

        {hasFailed ? (
          <p
            role="alert"
            className="rounded-xl border border-blush-deep bg-blush/35 px-3 py-2 text-xs text-ink"
          >
            有图片上传失败，请移除失败的图片或重新选择后再提交。
          </p>
        ) : null}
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
