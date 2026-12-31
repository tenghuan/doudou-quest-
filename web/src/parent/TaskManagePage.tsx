import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Mic,
  Music,
  Paperclip,
  RefreshCw,
  Repeat,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  FocusMode,
  TaskAttachmentDTO,
  TaskConflictDTO,
  TaskTemplateDTO,
  TimingSemantic,
  VerificationType,
} from '@doudou/shared';
import { TaskAttachmentsView } from '../components/TaskAttachmentsView';
import { ApiError, api, type CreateAdhocTaskPayload } from '../lib/api';
import { compressImage } from '../lib/imageCompress';
import {
  FOCUS_MODE_LABELS,
  VERIFICATION_LABELS,
  formatShanghaiHhmm,
  isValidHhmm,
} from '../child/childTime';
import { useParentAuth } from './ParentAuthGate';
import { useParentRealtime } from './ParentLayout';

const MAX_TASK_ATTACHMENTS = 6;
const MAX_VOICE_SECONDS = 180;

interface PendingAttachmentItem {
  localId: string;
  name: string;
  uploading: boolean;
  error: string | null;
  attachment: TaskAttachmentDTO | null;
}

function pickSupportedRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime));
}

function extFromAudioMime(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a')) return '.m4a';
  if (lower.includes('ogg')) return '.ogg';
  if (lower.includes('wav')) return '.wav';
  return '.webm';
}

function formatConflictRange(conflict: TaskConflictDTO): string {
  const startHhmm = formatShanghaiHhmm(conflict.plannedStartAt);
  const startMs = Date.parse(conflict.plannedStartAt);
  if (Number.isNaN(startMs)) {
    return `${startHhmm}（约 ${conflict.estimatedMinutes} 分钟）`;
  }
  const endHhmm = formatShanghaiHhmm(
    new Date(startMs + conflict.estimatedMinutes * 60_000).toISOString(),
  );
  return `${startHhmm} - ${endHhmm}（约 ${conflict.estimatedMinutes} 分钟）`;
}

const TIMING_LABELS: Record<TimingSemantic, string> = {
  deliverable: '交付型',
  duration_target: '时长型',
};

function defaultByVerification(type: VerificationType): {
  focusMode: FocusMode;
  timingSemantic: TimingSemantic;
} {
  switch (type) {
    case 'quality_review':
      return { focusMode: 'desktop_companion', timingSemantic: 'deliverable' };
    case 'habit_checkin':
      return { focusMode: 'offscreen_timer', timingSemantic: 'duration_target' };
    case 'screen_time_screenshot':
      return { focusMode: 'offscreen_timer', timingSemantic: 'deliverable' };
  }
}

interface CreateTaskModalProps {
  onClose: () => void;
  onCreated: (kind: 'adhoc' | 'template', title: string) => void;
}

function CreateTaskModal({ onClose, onCreated }: CreateTaskModalProps) {
  const { token } = useParentAuth();
  const titleId = useId();
  const verifyId = useId();
  const focusId = useId();
  const timingId = useId();
  const minutesId = useId();
  const beadsId = useId();
  const startId = useId();
  const deadlineId = useId();
  const attachmentInputId = useId();

  const [mode, setMode] = useState<'adhoc' | 'template'>('adhoc');
  const [title, setTitle] = useState('');
  const [verificationType, setVerificationType] = useState<VerificationType>('quality_review');
  const [focusMode, setFocusMode] = useState<FocusMode>('desktop_companion');
  const [timingSemantic, setTimingSemantic] = useState<TimingSemantic>('deliverable');
  const [estimatedMinutes, setEstimatedMinutes] = useState('20');
  const [baseBeads, setBaseBeads] = useState('3');
  const [startHhmm, setStartHhmm] = useState('');
  const [latestDeadlineHhmm, setLatestDeadlineHhmm] = useState('20:30');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<TaskConflictDTO[] | null>(null);

  const [attachmentItems, setAttachmentItems] = useState<PendingAttachmentItem[]>([]);
  const [attachmentNotice, setAttachmentNotice] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [startingRecording, setStartingRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  const attachmentItemsRef = useRef<PendingAttachmentItem[]>([]);
  const localAttSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordElapsedRef = useRef(0);
  const startingRecordingRef = useRef(false);
  const recordChunksRef = useRef<Blob[]>([]);

  const updateAttachmentItems = (
    updater: (prev: PendingAttachmentItem[]) => PendingAttachmentItem[],
  ) => {
    const next = updater(attachmentItemsRef.current);
    attachmentItemsRef.current = next;
    if (mountedRef.current) {
      setAttachmentItems(next);
    }
  };

  const stopMediaResources = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore cleanup stop errors
        }
      }
      recorderRef.current = null;
      stopMediaResources();
    };
  }, []);

  const hasUploadingAttachment = attachmentItems.some((item) => item.uploading);
  const uploadedAttachments = attachmentItems
    .filter((item) => item.attachment !== null && !item.uploading && !item.error)
    .map((item) => item.attachment!);

  const uploadSingleFile = async (fileOrBlob: Blob, filename: string, isImage: boolean) => {
    localAttSeqRef.current += 1;
    const localId = `att-local-${localAttSeqRef.current}`;
    updateAttachmentItems((prev) => [
      ...prev,
      { localId, name: filename, uploading: true, error: null, attachment: null },
    ]);

    try {
      const payloadBlob = isImage && fileOrBlob instanceof File ? await compressImage(fileOrBlob) : fileOrBlob;
      const res = await api.uploadAttachment(token, payloadBlob, filename);
      updateAttachmentItems((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? {
                ...item,
                name: res.attachment.name,
                uploading: false,
                error: null,
                attachment: res.attachment,
              }
            : item,
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '附件上传失败';
      updateAttachmentItems((prev) =>
        prev.map((item) =>
          item.localId === localId ? { ...item, uploading: false, error: msg } : item,
        ),
      );
    }
  };

  const handleAttachmentFilesChange = (e: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (selected.length === 0) {
      return;
    }
    setVoiceNotice(null);
    const remaining = Math.max(0, MAX_TASK_ATTACHMENTS - attachmentItemsRef.current.length);
    if (remaining === 0) {
      setAttachmentNotice(`最多可附带 ${MAX_TASK_ATTACHMENTS} 个资料，请先移除不需要的附件`);
      return;
    }
    let accepted = selected;
    if (selected.length > remaining) {
      accepted = selected.slice(0, remaining);
      setAttachmentNotice(`最多可附带 ${MAX_TASK_ATTACHMENTS} 个资料，已自动保留前 ${MAX_TASK_ATTACHMENTS} 个`);
    } else {
      setAttachmentNotice(null);
    }
    for (const file of accepted) {
      void uploadSingleFile(file, file.name || '附件', file.type.startsWith('image/'));
    }
  };

  const handleRemoveAttachment = (localId: string) => {
    updateAttachmentItems((prev) => prev.filter((item) => item.localId !== localId));
    setAttachmentNotice(null);
  };

  const handleStopRecording = () => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
  };

  const handleStartRecording = async () => {
    if (startingRecordingRef.current || recording) return;
    setVoiceNotice(null);
    if (attachmentItemsRef.current.length >= MAX_TASK_ATTACHMENTS) {
      setAttachmentNotice(`最多可附带 ${MAX_TASK_ATTACHMENTS} 个资料，请先移除后再录音`);
      return;
    }
    const canRecord =
      typeof window !== 'undefined' &&
      window.isSecureContext &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined';

    if (!canRecord) {
      setVoiceNotice(
        '当前为 HTTP 连接或设备暂不支持网页直接录音；可先用手机录音机录好后点「添加资料」上传本地音频，域名备案切换 HTTPS 后即可直接录音。',
      );
      return;
    }

    startingRecordingRef.current = true;
    setStartingRecording(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      startingRecordingRef.current = false;
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      setStartingRecording(false);
      streamRef.current = stream;
      const preferredMime = pickSupportedRecorderMime();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recordChunksRef.current = [];
      recordElapsedRef.current = 0;

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          recordChunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        recorderRef.current = null;
        stopMediaResources();
        if (mountedRef.current) {
          setRecording(false);
          setRecordingSeconds(0);
          setVoiceNotice('录音意外中断，请重试或改用「添加资料」上传本地音频。');
        }
      };

      recorder.onstop = () => {
        const chunks = recordChunksRef.current;
        const finalMime = recorder.mimeType || preferredMime || 'audio/webm';
        recorderRef.current = null;
        stopMediaResources();
        if (mountedRef.current) {
          setRecording(false);
          setRecordingSeconds(0);
        }
        if (mountedRef.current && chunks.length > 0) {
          const blob = new Blob(chunks, { type: finalMime });
          const ext = extFromAudioMime(finalMime);
          void uploadSingleFile(blob, `家长语音叮嘱${ext}`, false);
        }
      };

      recorder.start();
      setRecording(true);
      setRecordingSeconds(0);
      recordTimerRef.current = setInterval(() => {
        recordElapsedRef.current += 1;
        const next = recordElapsedRef.current;
        if (mountedRef.current) {
          setRecordingSeconds(next);
        }
        if (next >= MAX_VOICE_SECONDS) {
          handleStopRecording();
        }
      }, 1000);
    } catch {
      startingRecordingRef.current = false;
      stopMediaResources();
      if (mountedRef.current) {
        setStartingRecording(false);
        setRecording(false);
        setVoiceNotice('无法访问麦克风，请检查 App 麦克风权限，或改用「添加资料」上传本地音频。');
      }
    }
  };

  const clearConflictState = () => {
    if (conflicts) {
      setConflicts(null);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  const handleVerificationChange = (next: VerificationType) => {
    setVerificationType(next);
    const defaults = defaultByVerification(next);
    setFocusMode(defaults.focusMode);
    setTimingSemantic(defaults.timingSemantic);
    clearConflictState();
  };

  const buildValidatedPayload = ():
    | {
        title: string;
        verificationType: VerificationType;
        focusMode: FocusMode;
        timingSemantic: TimingSemantic;
        estimatedMinutes: number;
        baseBeads: number;
        trimmedStart: string;
        latestDeadlineHhmm: string;
      }
    | null => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('请填写任务标题');
      return null;
    }
    const mins = Number(estimatedMinutes);
    if (!Number.isInteger(mins) || mins < 1) {
      setError('预计时长必须是大于等于 1 的整数分钟');
      return null;
    }
    const beads = Number(baseBeads);
    if (!Number.isInteger(beads) || beads < 0) {
      setError('基础豆数必须是大于等于 0 的整数');
      return null;
    }
    if (!isValidHhmm(latestDeadlineHhmm)) {
      setError('请填写有效的最晚截止时间');
      return null;
    }
    const trimmedStart = startHhmm.trim();
    if (trimmedStart) {
      if (!isValidHhmm(trimmedStart)) {
        setError('开始时间格式应为 HH:MM');
        return null;
      }
      if (trimmedStart > latestDeadlineHhmm) {
        setError('开始时间不能晚于最晚截止时间');
        return null;
      }
    }
    return {
      title: trimmedTitle,
      verificationType,
      focusMode,
      timingSemantic,
      estimatedMinutes: mins,
      baseBeads: beads,
      trimmedStart,
      latestDeadlineHhmm,
    };
  };

  const submitAdhocTask = async (payload: CreateAdhocTaskPayload) => {
    setSubmitting(true);
    setError(null);
    try {
      await api.createAdhocTask(token, payload);
      setConflicts(null);
      onCreated('adhoc', payload.title);
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        err.code === 'SCHEDULE_CONFLICT' &&
        err.conflicts &&
        err.conflicts.length > 0
      ) {
        setConflicts(err.conflicts);
        setError(null);
      } else {
        setConflicts(null);
        setError(err instanceof Error ? err.message : '保存任务失败，请稍后重试');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) {
      return;
    }
    const validated = buildValidatedPayload();
    if (!validated) {
      return;
    }

    if (mode === 'adhoc') {
      await submitAdhocTask({
        title: validated.title,
        verificationType: validated.verificationType,
        focusMode: validated.focusMode,
        timingSemantic: validated.timingSemantic,
        estimatedMinutes: validated.estimatedMinutes,
        baseBeads: validated.baseBeads,
        latestDeadlineHhmm: validated.latestDeadlineHhmm,
        ...(validated.trimmedStart ? { plannedStartHhmm: validated.trimmedStart } : {}),
        ...(uploadedAttachments.length > 0 ? { attachments: uploadedAttachments } : {}),
      });
      return;
    }

    setSubmitting(true);
    setError(null);
    setConflicts(null);
    try {
      await api.createTemplate(token, {
        title: validated.title,
        verificationType: validated.verificationType,
        focusMode: validated.focusMode,
        timingSemantic: validated.timingSemantic,
        estimatedMinutes: validated.estimatedMinutes,
        baseBeads: validated.baseBeads,
        suggestedStartHhmm: validated.trimmedStart || null,
        latestDeadlineHhmm: validated.latestDeadlineHhmm,
        isDailyRepeat: true,
        active: true,
        ...(uploadedAttachments.length > 0 ? { attachments: uploadedAttachments } : {}),
      });
      onCreated('template', validated.title);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存任务失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  const handleIgnoreConflictPublish = async () => {
    if (submitting) {
      return;
    }
    const validated = buildValidatedPayload();
    if (!validated) {
      return;
    }
    await submitAdhocTask({
      title: validated.title,
      verificationType: validated.verificationType,
      focusMode: validated.focusMode,
      timingSemantic: validated.timingSemantic,
      estimatedMinutes: validated.estimatedMinutes,
      baseBeads: validated.baseBeads,
      latestDeadlineHhmm: validated.latestDeadlineHhmm,
      ...(validated.trimmedStart ? { plannedStartHhmm: validated.trimmedStart } : {}),
      ...(uploadedAttachments.length > 0 ? { attachments: uploadedAttachments } : {}),
      allowConflict: true,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-2 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="派发任务"
        className="paper-card max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto p-5"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-ink">派发任务</h2>
            <p className="text-xs text-ink-muted">可发今日临时任务，也可设为每日重复模板</p>
          </div>
          <button
            type="button"
            aria-label="关闭弹窗"
            disabled={submitting}
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-line bg-cream text-ink-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-cream-deep/70 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('adhoc');
              clearConflictState();
            }}
            className={`min-h-[44px] rounded-xl text-xs font-semibold transition ${
              mode === 'adhoc' ? 'bg-paper text-ink shadow-xs' : 'text-ink-muted'
            }`}
          >
            单次临时任务
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('template');
              clearConflictState();
            }}
            className={`min-h-[44px] rounded-xl text-xs font-semibold transition ${
              mode === 'template' ? 'bg-paper text-ink shadow-xs' : 'text-ink-muted'
            }`}
          >
            每日重复模板
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          <div className="space-y-1">
            <label htmlFor={titleId} className="block text-xs font-medium text-ink">
              任务标题
            </label>
            <input
              id={titleId}
              type="text"
              maxLength={60}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(null);
                clearConflictState();
              }}
              placeholder="例如：数学计算 2 页、整理书桌"
              className="min-h-[46px] w-full rounded-2xl border border-line bg-cream/70 px-3.5 text-sm text-ink focus:border-mint-deep focus:bg-paper focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={verifyId} className="block text-xs font-medium text-ink">
              验收方式
            </label>
            <select
              id={verifyId}
              value={verificationType}
              onChange={(e) => handleVerificationChange(e.target.value as VerificationType)}
              className="min-h-[46px] w-full rounded-2xl border border-line bg-cream/70 px-3 text-sm text-ink focus:border-mint-deep focus:bg-paper focus:outline-none"
            >
              <option value="quality_review">拍照抽检</option>
              <option value="habit_checkin">习惯打卡</option>
              <option value="screen_time_screenshot">屏幕时长截图</option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor={focusId} className="block text-xs font-medium text-ink">
                专注模式
              </label>
              <select
                id={focusId}
                value={focusMode}
                onChange={(e) => {
                  setFocusMode(e.target.value as FocusMode);
                  clearConflictState();
                }}
                className="min-h-[46px] w-full rounded-2xl border border-line bg-cream/70 px-3 text-xs text-ink focus:border-mint-deep focus:bg-paper focus:outline-none"
              >
                <option value="desktop_companion">{FOCUS_MODE_LABELS.desktop_companion}</option>
                <option value="offscreen_timer">{FOCUS_MODE_LABELS.offscreen_timer}</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor={timingId} className="block text-xs font-medium text-ink">
                计时语义
              </label>
              <select
                id={timingId}
                value={timingSemantic}
                onChange={(e) => {
                  setTimingSemantic(e.target.value as TimingSemantic);
                  clearConflictState();
                }}
                className="min-h-[46px] w-full rounded-2xl border border-line bg-cream/70 px-3 text-xs text-ink focus:border-mint-deep focus:bg-paper focus:outline-none"
              >
                <option value="deliverable">交付型</option>
                <option value="duration_target">时长型</option>
              </select>
            </div>
          </div>

          <p className="rounded-xl bg-cream/80 px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
            {focusMode === 'desktop_companion'
              ? '防切出模式适合纸质作业/阅读：iPad 屏幕常亮，切出超 15 秒会暂停计时并提醒家长。'
              : '允许切后台/离屏适合需要在 iPad 上用其他 App（背单词/网课/画画）或运动的任务：切出不中断计时，完成后回来传照片或截图即可。'}
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor={minutesId} className="block text-xs font-medium text-ink">
                预计时长（分钟）
              </label>
              <input
                id={minutesId}
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={estimatedMinutes}
                onChange={(e) => {
                  setEstimatedMinutes(e.target.value);
                  clearConflictState();
                }}
                className="min-h-[46px] w-full rounded-2xl border border-line bg-cream/70 px-3 text-sm tabular-nums text-ink focus:border-mint-deep focus:bg-paper focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={beadsId} className="block text-xs font-medium text-ink">
                基础豆数
              </label>
              <input
                id={beadsId}
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={baseBeads}
                onChange={(e) => {
                  setBaseBeads(e.target.value);
                  clearConflictState();
                }}
                className="min-h-[46px] w-full rounded-2xl border border-line bg-cream/70 px-3 text-sm tabular-nums text-ink focus:border-mint-deep focus:bg-paper focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor={startId} className="block text-xs font-medium text-ink">
                {mode === 'adhoc' ? '计划开始时间（可选）' : '建议开始时间（可选）'}
              </label>
              <input
                id={startId}
                type="time"
                value={startHhmm}
                onChange={(e) => {
                  setStartHhmm(e.target.value);
                  clearConflictState();
                }}
                className="min-h-[46px] w-full rounded-2xl border border-line bg-cream/70 px-3 text-sm tabular-nums text-ink focus:border-mint-deep focus:bg-paper focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={deadlineId} className="block text-xs font-medium text-ink">
                最晚截止时间
              </label>
              <input
                id={deadlineId}
                type="time"
                value={latestDeadlineHhmm}
                onChange={(e) => {
                  setLatestDeadlineHhmm(e.target.value);
                  clearConflictState();
                }}
                className="min-h-[46px] w-full rounded-2xl border border-line bg-cream/70 px-3 text-sm tabular-nums text-ink focus:border-mint-deep focus:bg-paper focus:outline-none"
              />
            </div>
          </div>

          {conflicts && conflicts.length > 0 ? (
            <div
              role="alert"
              className="space-y-3 rounded-2xl border border-amber-soft-deep/70 bg-amber-soft/40 p-3.5 text-xs text-ink"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-soft-deep" />
                <div className="space-y-1">
                  <p className="font-semibold">该时间段与已有任务重叠，请确认：</p>
                  <ul className="space-y-1 text-ink-muted">
                    {conflicts.map((item) => (
                      <li key={item.id} className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-ink">{item.title}</span>
                        <span className="tabular-nums">{formatConflictRange(item)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={clearConflictState}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-line bg-paper px-3 text-xs font-medium text-ink"
                >
                  回去改时间
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleIgnoreConflictPublish()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full bg-amber-soft px-3 text-xs font-semibold text-ink transition hover:bg-amber-soft-deep/60 disabled:opacity-60"
                >
                  {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  <span>忽略冲突，仍要发布</span>
                </button>
              </div>
            </div>
          ) : null}

          {/* Optional reference attachments & voice memo */}
          <div className="space-y-2 rounded-2xl border border-line bg-cream/55 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
                <Paperclip className="h-3.5 w-3.5 text-lavender-deep" />
                <span>参考资料（可选，图片/文档/音频/视频）</span>
              </span>
              <span className="text-[11px] tabular-nums text-ink-muted">
                {attachmentItems.length} / {MAX_TASK_ATTACHMENTS}
              </span>
            </div>

            <input
              id={attachmentInputId}
              type="file"
              accept="image/*,audio/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt"
              multiple
              onChange={handleAttachmentFilesChange}
              className="sr-only"
            />

            <div className="grid grid-cols-2 gap-2">
              <label
                htmlFor={attachmentInputId}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-line bg-paper px-3 text-xs font-medium text-ink transition hover:bg-cream-deep"
              >
                <Paperclip className="h-3.5 w-3.5 text-mint-deep" />
                <span>添加资料</span>
              </label>

              {recording ? (
                <button
                  type="button"
                  onClick={handleStopRecording}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-blush px-3 text-xs font-semibold text-ink transition hover:bg-blush-deep/65"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span className="tabular-nums">停止录音 ({recordingSeconds}s)</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={startingRecording || attachmentItems.length >= MAX_TASK_ATTACHMENTS}
                  onClick={() => void handleStartRecording()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-blush-deep/50 bg-blush/25 px-3 text-xs font-medium text-ink transition hover:bg-blush/45 disabled:opacity-50"
                >
                  <Mic className="h-3.5 w-3.5 text-blush-deep" />
                  <span>{startingRecording ? '请求麦克风…' : '录制语音'}</span>
                </button>
              )}
            </div>

            {attachmentNotice ? (
              <p role="status" className="text-[11px] text-ink-muted">
                {attachmentNotice}
              </p>
            ) : null}

            {voiceNotice ? (
              <p
                role="status"
                className="rounded-xl border border-amber-soft-deep/50 bg-amber-soft/40 px-2.5 py-2 text-[11px] leading-relaxed text-ink"
              >
                {voiceNotice}
              </p>
            ) : null}

            {attachmentItems.length > 0 ? (
              <ul className="space-y-1.5">
                {attachmentItems.map((item) => {
                  const kind = item.attachment?.kind;
                  return (
                    <li
                      key={item.localId}
                      className="space-y-1.5 rounded-xl border border-line bg-paper px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          {item.uploading ? (
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-mint-deep" />
                          ) : kind === 'image' ? (
                            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-blush-deep" />
                          ) : kind === 'audio' ? (
                            <Music className="h-3.5 w-3.5 shrink-0 text-lavender-deep" />
                          ) : kind === 'video' ? (
                            <Film className="h-3.5 w-3.5 shrink-0 text-amber-soft-deep" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 shrink-0 text-mint-deep" />
                          )}
                          <span className="truncate text-ink">{item.name}</span>
                          {item.error ? (
                            <span className="shrink-0 text-[11px] text-blush-deep">
                              ({item.error})
                            </span>
                          ) : null}
                        </span>
                        <button
                          type="button"
                          aria-label={`移除附件 ${item.name}`}
                          onClick={() => handleRemoveAttachment(item.localId)}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-blush/35 hover:text-ink"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {!item.uploading && !item.error && kind === 'audio' && item.attachment ? (
                        <audio
                          controls
                          preload="metadata"
                          src={item.attachment.url}
                          className="h-9 w-full"
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-amber-soft-deep/60 bg-amber-soft/45 px-3 py-2 text-xs text-ink"
            >
              {error}
            </p>
          ) : null}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="inline-flex min-h-[46px] flex-1 items-center justify-center rounded-full border border-line bg-paper text-sm text-ink-muted"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting || hasUploadingAttachment || recording}
              className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-full bg-mint text-sm font-semibold text-ink transition hover:bg-mint-deep/60 disabled:opacity-60"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>{mode === 'adhoc' ? '确认派发' : '保存每日模板'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function TaskManagePage() {
  const { token } = useParentAuth();
  const { refreshTick, refreshAll } = useParentRealtime();

  const [templates, setTemplates] = useState<TaskTemplateDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TaskTemplateDTO | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadTemplates = useCallback(
    async (isInitial = false) => {
      if (isInitial) {
        setLoading(true);
      }
      setError(null);
      try {
        const list = await api.listTemplates(token);
        setTemplates(list);
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载任务模板失败，请稍后重试');
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    void loadTemplates(true);
  }, [loadTemplates]);

  useEffect(() => {
    if (refreshTick > 0) {
      void loadTemplates(false);
    }
  }, [refreshTick, loadTemplates]);

  useEffect(() => {
    if (!deleteTarget) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) {
        setDeleteTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteTarget, deleting]);

  const handleToggle = async (tpl: TaskTemplateDTO) => {
    if (togglingId !== null) {
      return;
    }
    setTogglingId(tpl.id);
    setError(null);
    setFeedback(null);
    try {
      const updated = await api.toggleTemplate(token, tpl.id, !tpl.active);
      setTemplates((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setFeedback(updated.active ? `已启用「${updated.title}」` : `已暂停「${updated.title}」`);
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : '切换模板状态失败');
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) {
      return;
    }
    setDeleting(true);
    setError(null);
    setFeedback(null);
    try {
      await api.deleteTemplate(token, deleteTarget.id);
      setTemplates((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      setFeedback(`已删除模板「${deleteTarget.title}」`);
      setDeleteTarget(null);
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除模板失败，请稍后重试');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-ink">任务与模板管理</h1>
          <p className="text-xs text-ink-muted">日常模板会自动生成今日计划</p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex min-h-[48px] shrink-0 items-center gap-1 rounded-full bg-mint px-4 text-sm font-semibold text-ink shadow-xs transition hover:bg-mint-deep/60"
        >
          <span>+ 派发任务</span>
        </button>
      </div>

      {feedback ? (
        <div
          role="status"
          className="paper-card flex items-center justify-between gap-2 border-mint-deep/60 bg-mint/35 px-4 py-3 text-xs text-ink"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-mint-deep" />
            <span>{feedback}</span>
          </span>
          <button
            type="button"
            aria-label="关闭提示"
            onClick={() => setFeedback(null)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-ink-muted"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="paper-card flex items-center justify-between gap-3 border-amber-soft-deep/70 bg-amber-soft/45 px-4 py-3 text-xs text-ink"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadTemplates(false)}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-line bg-paper px-3 text-xs font-medium text-ink"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>重试</span>
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="paper-card flex min-h-[160px] items-center justify-center text-sm text-ink-muted">
          正在加载任务模板...
        </div>
      ) : templates.length === 0 ? (
        <div className="paper-card space-y-2 p-8 text-center">
          <Repeat className="mx-auto h-7 w-7 text-mint-deep" />
          <p className="text-sm font-medium text-ink">还没有每日重复模板</p>
          <p className="text-xs text-ink-muted">点右上角「+ 派发任务」添加日常打卡或临时作业吧</p>
        </div>
      ) : (
        <div className="space-y-3">
          {templates.map((tpl) => (
            <article
              key={tpl.id}
              data-testid={`template-card-${tpl.id}`}
              className={`paper-card space-y-3 p-4 ${tpl.active ? '' : 'opacity-70'}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="text-sm font-semibold text-ink">{tpl.title}</h2>
                    {tpl.isDailyRepeat ? (
                      <span className="rounded-full bg-mint/60 px-2 py-0.5 text-[11px] font-medium text-ink">
                        每日重复
                      </span>
                    ) : null}
                    <span className="rounded-full bg-cream-deep px-2 py-0.5 text-[11px] text-ink-muted">
                      {tpl.active ? '已启用' : '已暂停'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                    <span>{VERIFICATION_LABELS[tpl.verificationType]}</span>
                    <span>{FOCUS_MODE_LABELS[tpl.focusMode]}</span>
                    <span>{TIMING_LABELS[tpl.timingSemantic]}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-ink-muted">
                    {tpl.suggestedStartHhmm ? <span>建议 {tpl.suggestedStartHhmm}</span> : null}
                    <span>截止 {tpl.latestDeadlineHhmm}</span>
                    <span>约 {tpl.estimatedMinutes} 分钟</span>
                    <span className="font-medium text-ink">{tpl.baseBeads} 颗基础豆</span>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={tpl.active}
                  aria-label={`${tpl.active ? '暂停' : '启用'}模板 ${tpl.title}`}
                  disabled={togglingId === tpl.id}
                  onClick={() => void handleToggle(tpl)}
                  className={`relative inline-flex h-[44px] w-[60px] shrink-0 items-center rounded-full px-1 transition ${
                    tpl.active ? 'bg-mint-deep' : 'bg-cream-deep'
                  }`}
                >
                  <span
                    className={`inline-block h-7 w-7 rounded-full bg-paper shadow-xs transition-transform ${
                      tpl.active ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <TaskAttachmentsView attachments={tpl.attachments} compact />

              <div className="flex justify-end border-t border-line/70 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(tpl)}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-full px-3 text-xs text-ink-muted transition hover:bg-blush/35 hover:text-ink"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>删除</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {createOpen ? (
        <CreateTaskModal
          onClose={() => setCreateOpen(false)}
          onCreated={(kind, createdTitle) => {
            setCreateOpen(false);
            setFeedback(
              kind === 'adhoc'
                ? `已派发临时任务「${createdTitle}」`
                : `已保存每日模板「${createdTitle}」并生成今日计划`,
            );
            void loadTemplates(false);
            refreshAll();
          }}
        />
      ) : null}

      {deleteTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) {
              setDeleteTarget(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="确认删除模板"
            className="paper-card w-full max-w-sm space-y-4 p-5 text-center"
          >
            <h2 className="text-base font-semibold text-ink">确认删除模板？</h2>
            <p className="text-xs leading-relaxed text-ink-muted">
              删除「<span className="font-medium text-ink">{deleteTarget.title}</span>」后，明天起将不再自动生成该任务（已生成的今日任务不受影响）。
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full border border-line bg-paper text-sm text-ink-muted"
              >
                取消
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full bg-blush px-4 text-sm font-semibold text-ink disabled:opacity-60"
              >
                {deleting ? '删除中...' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
