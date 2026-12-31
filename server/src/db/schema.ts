export const SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS parent_sessions (
  token TEXT PRIMARY KEY,
  device_label TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS task_templates (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  verification_type TEXT NOT NULL,
  focus_mode TEXT NOT NULL,
  timing_semantic TEXT NOT NULL,
  estimated_minutes INTEGER NOT NULL,
  base_beads INTEGER NOT NULL,
  grace_minutes INTEGER NOT NULL DEFAULT 10,
  suggested_start_hhmm TEXT,
  latest_deadline_hhmm TEXT NOT NULL,
  is_daily_repeat INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  attachments_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS task_instances (
  id TEXT PRIMARY KEY,
  template_id TEXT,
  scheduled_date TEXT NOT NULL,
  title TEXT NOT NULL,
  verification_type TEXT NOT NULL,
  focus_mode TEXT NOT NULL,
  timing_semantic TEXT NOT NULL,
  estimated_minutes INTEGER NOT NULL,
  base_beads INTEGER NOT NULL,
  grace_minutes INTEGER NOT NULL DEFAULT 10,
  planned_start_at TEXT NOT NULL,
  latest_deadline_at TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  on_time_bonus_eligible INTEGER NOT NULL DEFAULT 1,
  on_time_rare_beads INTEGER NOT NULL DEFAULT 0,
  unbroken_focus INTEGER NOT NULL DEFAULT 1,
  buffer_used INTEGER NOT NULL DEFAULT 0,
  buffer_expires_at TEXT,
  submitted_image_url TEXT,
  submitted_image_urls_json TEXT,
  attachments_json TEXT,
  submitted_note TEXT,
  submitted_at TEXT,
  approved_at TEXT,
  rework_reason TEXT,
  precredited_base_beads INTEGER NOT NULL DEFAULT 0,
  precredited_rare_beads INTEGER NOT NULL DEFAULT 0,
  precredited_wish_points INTEGER NOT NULL DEFAULT 0,
  rolled_back_wish_points INTEGER NOT NULL DEFAULT 0,
  prewarn_sent_at TEXT,
  overdue_sent_at TEXT,
  buffer_expired_sent_at TEXT,
  offscreen_done_sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS focus_sessions (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES task_instances(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  paused_at TEXT,
  accumulated_seconds INTEGER NOT NULL DEFAULT 0,
  interrupted_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS bead_ledger (
  id TEXT PRIMARY KEY,
  ref_type TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  base_beads_delta INTEGER NOT NULL DEFAULT 0,
  rare_beads_delta INTEGER NOT NULL DEFAULT 0,
  wish_points_delta INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(ref_type, ref_id, reason)
);

CREATE TABLE IF NOT EXISTS canvas_progress (
  pattern_id TEXT PRIMARY KEY,
  placed_cells_json TEXT NOT NULL,
  completed_at TEXT,
  is_active INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wishes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  note TEXT,
  image_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending_review',
  cost_points INTEGER,
  parent_note TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  redeemed_at TEXT,
  fulfilled_at TEXT
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS interaction_events (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  event_type TEXT NOT NULL,
  message TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS withdrawn_template_dates (
  template_id TEXT NOT NULL,
  scheduled_date TEXT NOT NULL,
  withdrawn_at TEXT NOT NULL,
  PRIMARY KEY (template_id, scheduled_date)
);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  author_role TEXT NOT NULL,
  kind TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comments_target
  ON comments(target_type, target_id, created_at);

CREATE INDEX IF NOT EXISTS idx_task_instances_date
  ON task_instances(scheduled_date, sort_order);

CREATE INDEX IF NOT EXISTS idx_task_instances_status
  ON task_instances(status);

CREATE UNIQUE INDEX IF NOT EXISTS idx_task_instances_template_date
  ON task_instances(template_id, scheduled_date)
  WHERE template_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_focus_sessions_task
  ON focus_sessions(task_id);

CREATE INDEX IF NOT EXISTS idx_interaction_events_created
  ON interaction_events(created_at);
`;
