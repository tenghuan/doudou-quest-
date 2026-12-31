export type VerificationType =
  | 'quality_review'
  | 'habit_checkin'
  | 'screen_time_screenshot';

export type FocusMode = 'desktop_companion' | 'offscreen_timer';

export type TimingSemantic = 'deliverable' | 'duration_target';

export type TaskStatus =
  | 'pending'
  | 'buffer_active'
  | 'focusing'
  | 'focus_paused'
  | 'submitted_precredited'
  | 'rework_required'
  | 'completed'
  | 'missed';

export type WishStatus =
  | 'pending_review'
  | 'approved'
  | 'returned'
  | 'redeem_requested'
  | 'fulfilled';

export type RealtimeEventType =
  | 'state_snapshot'
  | 'child_status_changed'
  | 'task_prewarning'
  | 'task_overdue'
  | 'task_buffer_started'
  | 'task_buffer_expired'
  | 'focus_interrupted'
  | 'focus_target_reached'
  | 'task_submitted'
  | 'task_approved'
  | 'task_rework_required'
  | 'wish_created'
  | 'wish_updated'
  | 'wish_redeem_requested'
  | 'parent_praise'
  | 'parent_nudge'
  | 'task_withdrawn'
  | 'task_force_stopped'
  | 'comment_added';

export type CommentTargetType = 'task' | 'wish';
export type CommentAuthorRole = 'parent' | 'child';
export type CommentKind = 'praise' | 'nudge' | 'rework' | 'wish_review' | 'reply';

export interface CommentDTO {
  id: string;
  targetType: CommentTargetType;
  targetId: string;
  authorRole: CommentAuthorRole;
  kind: CommentKind;
  content: string;
  createdAt: string;
}

export type AttachmentKind = 'image' | 'audio' | 'video' | 'document';

export interface TaskAttachmentDTO {
  id: string;
  url: string;
  kind: AttachmentKind;
  name: string;
  mimeType: string;
  sizeBytes: number;
}

export interface TaskConflictDTO {
  id: string;
  title: string;
  plannedStartAt: string;
  estimatedMinutes: number;
}

export interface TaskTemplateDTO {
  id: string;
  title: string;
  verificationType: VerificationType;
  focusMode: FocusMode;
  timingSemantic: TimingSemantic;
  estimatedMinutes: number;
  baseBeads: number;
  graceMinutes: number;
  suggestedStartHhmm: string | null;
  latestDeadlineHhmm: string;
  isDailyRepeat: boolean;
  active: boolean;
  sortOrder: number;
  createdAt: string;
  attachments?: TaskAttachmentDTO[];
}

export interface FocusSessionDTO {
  id: string;
  taskId: string;
  startedAt: string;
  endedAt: string | null;
  pausedAt: string | null;
  accumulatedSeconds: number;
  interruptedCount: number;
}

export interface TaskInstanceDTO {
  id: string;
  templateId: string | null;
  scheduledDate: string;
  title: string;
  verificationType: VerificationType;
  focusMode: FocusMode;
  timingSemantic: TimingSemantic;
  estimatedMinutes: number;
  baseBeads: number;
  graceMinutes: number;
  plannedStartAt: string;
  latestDeadlineAt: string;
  sortOrder: number;
  status: TaskStatus;
  onTimeBonusEligible: boolean;
  onTimeRareBeads: number;
  unbrokenFocus: boolean;
  bufferUsed: boolean;
  bufferExpiresAt: string | null;
  submittedImageUrl: string | null;
  submittedImageUrls: string[];
  submittedNote: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  reworkReason: string | null;
  precreditedBaseBeads: number;
  precreditedRareBeads: number;
  precreditedWishPoints: number;
  rolledBackWishPoints: number;
  createdAt: string;
  updatedAt: string;
  activeFocusSession?: FocusSessionDTO | null;
  comments?: CommentDTO[];
  attachments?: TaskAttachmentDTO[];
}

export interface BeadWalletDTO {
  totalBaseBeadsEarned: number;
  totalRareBeadsEarned: number;
  placedBaseBeads: number;
  placedRareBeads: number;
  availableBaseBeads: number;
  availableRareBeads: number;
  totalWishPointsEarned: number;
  spentWishPoints: number;
  rolledBackWishPoints: number;
  wishPointsBalance: number;
}

export type PatternTier = 1 | 2 | 3 | 4;

export interface PatternPaletteEntryDTO {
  hex: string;
  label: string;
}

export interface PerlerPatternSummaryDTO {
  id: string;
  title: string;
  tier: PatternTier;
  tierLabel: string;
  unlockPoints: number;
  unlocked: boolean;
  width: number;
  height: number;
  palette: Record<string, PatternPaletteEntryDTO>;
  rows: string[];
  totalCells: number;
}

export interface PatternTierSummaryDTO {
  tier: PatternTier;
  label: string;
  unlockPoints: number;
  unlocked: boolean;
  totalCount: number;
  completedCount: number;
  remainingPoints: number;
}

export interface PlacedCellDTO {
  x: number;
  y: number;
  sparkle: boolean;
  customColor?: string;
}

export interface CanvasProgressDTO {
  patternId: string;
  placedCells: PlacedCellDTO[];
  completedAt: string | null;
  isActive: boolean;
  updatedAt: string;
}

export interface WishDTO {
  id: string;
  title: string;
  note: string | null;
  imageUrl: string | null;
  status: WishStatus;
  costPoints: number | null;
  parentNote: string | null;
  isPinned: boolean;
  createdAt: string;
  reviewedAt: string | null;
  redeemedAt: string | null;
  fulfilledAt: string | null;
  comments?: CommentDTO[];
}

export interface LiveStatusDTO {
  updatedAt: string;
  state: 'idle' | 'buffer_active' | 'focusing' | 'focus_paused';
  activeTask: TaskInstanceDTO | null;
  elapsedSeconds: number;
  pendingReviewCount: number;
  reworkCount: number;
  completedTodayCount: number;
  totalTodayCount: number;
  pendingWishCount: number;
  redeemRequestCount: number;
}

export interface RealtimeEvent<T = Record<string, unknown>> {
  type: RealtimeEventType;
  timestamp: string;
  taskId?: string;
  wishId?: string;
  message?: string;
  payload?: T;
}
