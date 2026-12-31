import type {
  BeadWalletDTO,
  CanvasProgressDTO,
  CommentDTO,
  FocusMode,
  FocusSessionDTO,
  LiveStatusDTO,
  PatternPaletteEntryDTO,
  PatternTier,
  PatternTierSummaryDTO,
  PlacedCellDTO,
  TaskAttachmentDTO,
  TaskConflictDTO,
  TaskInstanceDTO,
  TaskTemplateDTO,
  TimingSemantic,
  VerificationType,
  WishDTO,
} from '@doudou/shared';

export interface TaskRewardDTO {
  baseBeads: number;
  rareBeads: number;
  wishPoints: number;
}

export interface TodayTasksResponse {
  date: string;
  tasks: TaskInstanceDTO[];
  reworkTasks: TaskInstanceDTO[];
}

export interface FocusStatusResponse {
  task: TaskInstanceDTO;
  session: FocusSessionDTO | null;
  elapsedSeconds: number;
  canSubmit: boolean;
  previewReward: TaskRewardDTO;
}

export interface SubmitTaskResponse {
  task: TaskInstanceDTO;
  reward: TaskRewardDTO;
  idempotent: boolean;
  isResubmission?: boolean;
  wallet: BeadWalletDTO;
}

export interface ApproveTaskResponse {
  task: TaskInstanceDTO;
  restoredWishPoints: number;
  praiseGranted: boolean;
  wallet: BeadWalletDTO;
}

export interface ReworkTaskResponse {
  task: TaskInstanceDTO;
  rolledBackWishPoints: number;
  wallet: BeadWalletDTO;
}

export interface PraiseTaskResponse {
  task: TaskInstanceDTO;
  praiseGranted: boolean;
  message: string;
  wallet: BeadWalletDTO;
}

export interface NudgeTaskResponse {
  task: TaskInstanceDTO;
  message: string;
}

export type { PatternPaletteEntryDTO };

export interface PatternCellDTO {
  x: number;
  y: number;
  colorKey: string;
  hex: string;
  label: string;
}

export interface PerlerPatternDTO {
  id: string;
  title: string;
  tier?: PatternTier;
  tierLabel?: string;
  unlockPoints?: number;
  unlocked?: boolean;
  width: number;
  height: number;
  palette: Record<string, PatternPaletteEntryDTO>;
  rows: string[];
  totalCells: number;
  cells?: PatternCellDTO[];
}

export interface CanvasStateResponse {
  wallet: BeadWalletDTO;
  patterns: PerlerPatternDTO[];
  tiers?: PatternTierSummaryDTO[];
  activePatternId: string | null;
  activeProgress: CanvasProgressDTO | null;
  progressList: CanvasProgressDTO[];
  gallery: CanvasProgressDTO[];
}

export interface PlaceBeadsResponse {
  patternId: string;
  placedCells: PlacedCellDTO[];
  completedAt: string | null;
  completedNow: boolean;
  state: CanvasStateResponse;
}

export interface ListWishesResponse {
  wishes: WishDTO[];
  pinnedWish: WishDTO | null;
  wishPoints: number;
}

export interface RedeemWishResponse {
  wish: WishDTO;
  wallet: BeadWalletDTO;
}

export interface CreateTemplatePayload {
  title: string;
  verificationType: VerificationType;
  focusMode: FocusMode;
  timingSemantic: TimingSemantic;
  estimatedMinutes: number;
  baseBeads: number;
  graceMinutes?: number;
  suggestedStartHhmm?: string | null;
  latestDeadlineHhmm: string;
  isDailyRepeat?: boolean;
  active?: boolean;
  sortOrder?: number;
  attachments?: TaskAttachmentDTO[];
}

export interface CreateAdhocTaskPayload {
  title: string;
  verificationType: VerificationType;
  focusMode: FocusMode;
  timingSemantic: TimingSemantic;
  estimatedMinutes: number;
  baseBeads: number;
  graceMinutes?: number;
  scheduledDate?: string;
  plannedStartAt?: string;
  plannedStartHhmm?: string;
  latestDeadlineAt?: string;
  latestDeadlineHhmm?: string;
  sortOrder?: number;
  allowConflict?: boolean;
  attachments?: TaskAttachmentDTO[];
}

export interface ParentLoginResponse {
  token: string;
  deviceLabel: string;
}

export const PARENT_TOKEN_STORAGE_KEY = 'doudou_parent_token';

export function getParentToken(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(PARENT_TOKEN_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const trimmed = raw.trim();
    return trimmed ? trimmed : null;
  } catch {
    return null;
  }
}

export function setParentToken(token: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, token);
  } catch {
    // ignore storage quota or private mode errors
  }
}

export function clearParentToken(): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.removeItem(PARENT_TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly conflicts?: TaskConflictDTO[];

  constructor(
    status: number,
    message: string,
    code?: string,
    conflicts?: TaskConflictDTO[],
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.conflicts = conflicts;
  }
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  token?: string,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let message = `请求失败（${res.status}）`;
    let code: string | undefined;
    let conflicts: TaskConflictDTO[] | undefined;
    try {
      const errBody = (await res.json()) as {
        error?: unknown;
        code?: unknown;
        conflicts?: unknown;
      };
      if (typeof errBody.error === 'string' && errBody.error.trim()) {
        message = errBody.error;
      }
      if (typeof errBody.code === 'string' && errBody.code.trim()) {
        code = errBody.code;
      }
      if (Array.isArray(errBody.conflicts)) {
        conflicts = errBody.conflicts as TaskConflictDTO[];
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiError(res.status, message, code, conflicts);
  }

  return (await res.json()) as T;
}

export const api = {
  // Health & Live
  getHealth: () => requestJson<{ ok: boolean }>('/api/health'),
  getLiveStatus: () => requestJson<LiveStatusDTO>('/api/status/live'),

  // Push
  getVapidPublicKey: () => requestJson<{ publicKey: string }>('/api/push/vapid-public-key'),
  subscribePush: (role: 'child' | 'parent', subscription: unknown, token?: string) =>
    requestJson<{ ok: true; id: string; role: 'child' | 'parent'; endpoint: string }>(
      '/api/push/subscribe',
      { method: 'POST', body: JSON.stringify({ role, subscription }) },
      token,
    ),

  // Upload
  uploadImage: (blob: Blob, filename = 'photo.jpg') => {
    const form = new FormData();
    form.append('file', blob, filename);
    return requestJson<{ imageUrl: string }>('/api/uploads', {
      method: 'POST',
      body: form,
    });
  },
  uploadAttachment: (token: string, blob: Blob, filename: string) => {
    const form = new FormData();
    form.append('file', blob, filename);
    return requestJson<{ attachment: TaskAttachmentDTO }>(
      '/api/uploads/attachments',
      {
        method: 'POST',
        body: form,
      },
      token,
    );
  },

  // Child Tasks & Focus
  getTodayTasks: (date?: string) => {
    const query = date ? `?date=${encodeURIComponent(date)}` : '';
    return requestJson<TodayTasksResponse>(`/api/tasks/today${query}`);
  },
  rescheduleChildTask: (
    taskId: string,
    payload: { plannedStartAt?: string; sortOrder?: number },
  ) =>
    requestJson<TaskInstanceDTO>(`/api/tasks/${encodeURIComponent(taskId)}/child-schedule`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getFocusStatus: (taskId: string) =>
    requestJson<FocusStatusResponse>(`/api/tasks/${encodeURIComponent(taskId)}/focus/status`),
  activateBuffer: (taskId: string) =>
    requestJson<TaskInstanceDTO>(`/api/tasks/${encodeURIComponent(taskId)}/buffer`, {
      method: 'POST',
    }),
  startFocus: (taskId: string) =>
    requestJson<FocusStatusResponse>(`/api/tasks/${encodeURIComponent(taskId)}/focus/start`, {
      method: 'POST',
    }),
  reportFocusLeave: (taskId: string, awaySeconds: number) =>
    requestJson<FocusStatusResponse>(`/api/tasks/${encodeURIComponent(taskId)}/focus/leave`, {
      method: 'POST',
      body: JSON.stringify({ awaySeconds }),
    }),
  resumeFocus: (taskId: string) =>
    requestJson<FocusStatusResponse>(`/api/tasks/${encodeURIComponent(taskId)}/focus/resume`, {
      method: 'POST',
    }),
  submitTask: (
    taskId: string,
    payload: { note?: string; imageUrl?: string; imageUrls?: string[] },
  ) =>
    requestJson<SubmitTaskResponse>(`/api/tasks/${encodeURIComponent(taskId)}/submit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Perler Beads
  getBeadState: () => requestJson<CanvasStateResponse>('/api/beads'),
  getBeadWallet: () => requestJson<BeadWalletDTO>('/api/beads/wallet'),
  getBeadPatterns: () => requestJson<{ patterns: PerlerPatternDTO[] }>('/api/beads/patterns'),
  selectPattern: (patternId: string) =>
    requestJson<CanvasStateResponse>('/api/beads/select-pattern', {
      method: 'POST',
      body: JSON.stringify({ patternId }),
    }),
  placeBeads: (
    cells: Array<{ x: number; y: number; sparkle?: boolean; customColor?: string }>,
    patternId?: string,
  ) =>
    requestJson<PlaceBeadsResponse>('/api/beads/place', {
      method: 'POST',
      body: JSON.stringify({ cells, patternId }),
    }),

  // Child Wishes
  getWishes: () => requestJson<ListWishesResponse>('/api/wishes'),
  createWish: (payload: { title: string; note?: string; imageUrl?: string }) =>
    requestJson<WishDTO>('/api/wishes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  pinWish: (wishId: string) =>
    requestJson<WishDTO>(`/api/wishes/${encodeURIComponent(wishId)}/pin`, {
      method: 'POST',
    }),
  redeemWish: (wishId: string) =>
    requestJson<RedeemWishResponse>(`/api/wishes/${encodeURIComponent(wishId)}/redeem`, {
      method: 'POST',
    }),

  // Parent Auth
  parentLogin: (pin: string, deviceLabel?: string) =>
    requestJson<ParentLoginResponse>('/api/auth/parent-login', {
      method: 'POST',
      body: JSON.stringify({ pin, deviceLabel }),
    }),
  parentCheck: (token: string) =>
    requestJson<{ ok: true; deviceLabel: string }>('/api/auth/parent-check', {}, token),
  checkParentAuth: (token?: string) => {
    const resolved = token ?? getParentToken();
    if (!resolved) {
      return Promise.reject(new ApiError(401, '需要家长口令验证'));
    }
    return api.parentCheck(resolved);
  },
  getAuthMe: (token?: string) =>
    requestJson<{ authenticated: boolean; deviceLabel?: string }>('/api/auth/me', {}, token),

  // Parent Templates & Tasks
  listTemplates: (token: string) => requestJson<TaskTemplateDTO[]>('/api/templates', {}, token),
  createTemplate: (token: string, payload: CreateTemplatePayload) =>
    requestJson<TaskTemplateDTO>(
      '/api/templates',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),
  toggleTemplate: (token: string, templateId: string, active: boolean) =>
    requestJson<TaskTemplateDTO>(
      `/api/templates/${encodeURIComponent(templateId)}`,
      { method: 'PATCH', body: JSON.stringify({ active }) },
      token,
    ),
  deleteTemplate: (token: string, templateId: string) =>
    requestJson<{ deleted: true; id: string }>(
      `/api/templates/${encodeURIComponent(templateId)}`,
      { method: 'DELETE' },
      token,
    ),
  createAdhocTask: (token: string, payload: CreateAdhocTaskPayload) =>
    requestJson<TaskInstanceDTO>(
      '/api/tasks',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),
  parentRescheduleTask: (
    token: string,
    taskId: string,
    payload: {
      plannedStartAt?: string;
      latestDeadlineAt?: string;
      resetBonusEligible?: boolean;
    },
  ) =>
    requestJson<TaskInstanceDTO>(
      `/api/tasks/${encodeURIComponent(taskId)}/parent-reschedule`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      token,
    ),
  withdrawTask: (token: string, taskId: string) =>
    requestJson<{ withdrawn: true; id: string; title: string }>(
      `/api/tasks/${encodeURIComponent(taskId)}`,
      { method: 'DELETE' },
      token,
    ),
  forceStopTask: (token: string, taskId: string) =>
    requestJson<TaskInstanceDTO>(
      `/api/tasks/${encodeURIComponent(taskId)}/force-stop`,
      { method: 'POST' },
      token,
    ),

  // Parent Verification & Encouragement
  getPendingReviewTasks: (token: string) =>
    requestJson<{ tasks: TaskInstanceDTO[] }>('/api/tasks/pending-review', {}, token),
  approveTask: (
    token: string,
    taskId: string,
    payload: { praise?: boolean; message?: string } = {},
  ) =>
    requestJson<ApproveTaskResponse>(
      `/api/tasks/${encodeURIComponent(taskId)}/approve`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),
  reworkTask: (token: string, taskId: string, reason: string) =>
    requestJson<ReworkTaskResponse>(
      `/api/tasks/${encodeURIComponent(taskId)}/rework`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      token,
    ),
  praiseTask: (
    token: string,
    taskId: string,
    payload: { message?: string; praiseId?: string } = {},
  ) =>
    requestJson<PraiseTaskResponse>(
      `/api/tasks/${encodeURIComponent(taskId)}/praise`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),
  nudgeTask: (token: string, taskId: string, message?: string) =>
    requestJson<NudgeTaskResponse>(
      `/api/tasks/${encodeURIComponent(taskId)}/nudge`,
      { method: 'POST', body: JSON.stringify({ message }) },
      token,
    ),

  // Parent Wishes
  reviewWish: (
    token: string,
    wishId: string,
    payload: { action: 'approve' | 'return'; costPoints?: number; parentNote?: string },
  ) =>
    requestJson<WishDTO>(
      `/api/wishes/${encodeURIComponent(wishId)}/review`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),
  fulfillWish: (token: string, wishId: string) =>
    requestJson<WishDTO>(
      `/api/wishes/${encodeURIComponent(wishId)}/fulfill`,
      { method: 'POST' },
      token,
    ),

  // Parent-Child Comments
  addChildTaskComment: (taskId: string, content: string) =>
    requestJson<CommentDTO>(
      `/api/tasks/${encodeURIComponent(taskId)}/child-comments`,
      { method: 'POST', body: JSON.stringify({ content }) },
    ),
  addParentTaskComment: (token: string, taskId: string, content: string) =>
    requestJson<CommentDTO>(
      `/api/tasks/${encodeURIComponent(taskId)}/parent-comments`,
      { method: 'POST', body: JSON.stringify({ content }) },
      token,
    ),
  addChildWishComment: (wishId: string, content: string) =>
    requestJson<CommentDTO>(
      `/api/wishes/${encodeURIComponent(wishId)}/child-comments`,
      { method: 'POST', body: JSON.stringify({ content }) },
    ),
  addParentWishComment: (token: string, wishId: string, content: string) =>
    requestJson<CommentDTO>(
      `/api/wishes/${encodeURIComponent(wishId)}/parent-comments`,
      { method: 'POST', body: JSON.stringify({ content }) },
      token,
    ),
};
