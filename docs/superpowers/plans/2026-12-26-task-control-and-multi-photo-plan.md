# 「拼豆计划」任务管控强化与多图/截图提交 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add parent past-time validation, soft schedule-conflict confirmation, task withdrawal, active-task force-stop, clear iPad background-app focus UX, and multi-photo/screenshot (up to 6) submission & lightbox review with zero-data-loss SQLite migration.

**Architecture:** Extend `shared/src/types.ts` with `submittedImageUrls`, `TaskConflictDTO`, and two real-time events (`task_withdrawn`, `task_force_stopped`). Upgrade SQLite automatically on startup via idempotent `PRAGMA table_info` column migration (`submitted_image_urls_json`) while keeping legacy `submitted_image_url` intact. Reuse the proven `offscreen_timer` focus engine for iPad background-app workflows with clear scenario copy across child and parent UIs.

**Tech Stack:** TypeScript 5, Express 5, `better-sqlite3`, `ws`, React 19, Vite 6, Tailwind CSS 4, Vitest + Testing Library.

**Workspace Root:** `/Users/tenghuan/.gemini/antigravity/scratch/doudou-quest` (branch `feat/phase1-mvp`)

**Spec:** `/Users/tenghuan/.gemini/antigravity/brain/62e796bb-9f9f-4129-9fe5-ba9030bf0822/2026-12-26-task-control-and-multi-photo-design.md`

## Global Constraints

- **Zero-data-loss migration:** Live Tencent Cloud DB (`/data/doudou.db`) already exists; `createDb()` MUST run idempotent `PRAGMA table_info(task_instances)` check and `ALTER TABLE task_instances ADD COLUMN submitted_image_urls_json TEXT` if missing, and `mapTaskRow` must gracefully fall back to `[submitted_image_url]` for pre-upgrade rows.
- **Timezone:** All past-time checks and daily template cutoffs use `Asia/Shanghai` (`UTC+8`) and injected `now()`.
- **Exact pinned behavioral numbers & boundaries:**
  - Past-time validation on ad-hoc task creation (`POST /api/tasks`): reject `latestDeadlineAt <= now` (`400`); reject explicit `plannedStartAt < now - 5 min` (`400`); auto-derived default `plannedStartAt` clamped to `now` if `< now` (still requiring `<= latestDeadlineAt`).
  - Daily repeat templates (`POST /api/templates`, `PATCH /api/templates/:id`): allowed at any time of day; if today's `latestDeadlineAt <= now`, skip instantiating today's task (effective tomorrow).
  - Soft conflict check: overlaps unfinished (`pending | buffer_active | focusing | focus_paused`) non-`screen_time_screenshot` tasks on the same date (`startA < endB && startB < endA`); returns HTTP `409` `{ code: 'SCHEDULE_CONFLICT', error, conflicts: TaskConflictDTO[] }` unless `allowConflict: true`.
  - Withdraw (`DELETE /api/tasks/:id`, `requireParent`): allowed on `pending | buffer_active | focusing | focus_paused | rework_required`; rejects `submitted_precredited | completed | missed` with `409` (protects bead ledger).
  - Force-stop (`POST /api/tasks/:id/force-stop`, `requireParent`): allowed on `focusing | focus_paused | buffer_active`; closes open focus session without granting beads; resets task to `status = 'pending'`, `buffer_used = 0`, `buffer_expires_at = NULL`, `on_time_rare_beads = 0`, `unbroken_focus = 1`, clears `buffer_expired_sent_at` & `offscreen_done_sent_at`.
  - Multi-image submission: up to **6** validated images per submission (`imageUrls?: string[]`, backward compatible with `imageUrl?: string`); rework resubmission replaces old image list.
- **Tone & aesthetic:** Warm, non-punitive Simplified Chinese copy for an 11–12yo girl; `min-h-[44px]` touch targets on iPad and Xiaomi portrait views.

## Review Focus

1. **Zero-data-loss upgrade on pre-existing DB:** Opening a SQLite file created before this change (missing `submitted_image_urls_json` column, having existing rows with `submitted_image_url = '/uploads/old.jpg'`) must migrate cleanly on `createDb()` and serialize `submittedImageUrls: ['/uploads/old.jpg']` without error. *(Pinned in Task 2)*
2. **Conflict false-positive / self-exclusion / screenshot exclusion:** Screen-time screenshot tasks (`screen_time_screenshot`) and already-finished tasks (`completed`, `submitted_precredited`, `missed`) must NOT trigger `SCHEDULE_CONFLICT`; two back-to-back tasks (`16:00–16:30` and `16:30–17:00`) must NOT conflict (strict open interval `startA < endB && startB < endA`). *(Pinned in Task 1)*
3. **Force-stop & withdraw live exit from child FocusModePage:** If the child is actively sitting on `/child/focus/:taskId` when the parent clicks Force Stop or Withdraw on Xiaomi, the iPad must immediately receive `task_force_stopped` / `task_withdrawn` over WebSocket, release Wake Lock / focus guard, navigate back to `/child`, and show a warm toast instead of staying trapped on a dead timer. *(Pinned in Task 3)*
4. **Evening template creation does not spawn already-expired today task:** Creating a daily template at `21:30 Asia/Shanghai` for `08:00–08:30` morning reading must succeed (`201`) without generating an expired today task instance, while next morning's rollover instantiates it normally. *(Pinned in Task 1)*
5. **Multi-photo upload partial failure & limit safety:** Selecting 7 photos (or appending past 6) must cap/warn cleanly at 6 without silently losing already-uploaded photos; removing a photo mid-upload cancels stale response; lightbox navigation handles 1..6 photos cleanly without out-of-bounds index. *(Pinned in Tasks 3 & 4)*

---

## File Structure

- Modify: `shared/src/types.ts` — add `submittedImageUrls`, `TaskConflictDTO`, `'task_withdrawn' | 'task_force_stopped'`
- Modify: `server/src/db/schema.ts`, `server/src/db/client.ts` — add `submitted_image_urls_json` + idempotent startup `ALTER TABLE` migration
- Modify: `server/src/tasks/scheduleRules.ts`, `server/src/tasks/taskService.ts`, `server/src/tasks/taskRoutes.ts` — past-time checks, template today-cutoff skip, soft conflict check (`allowConflict`), `withdrawTask`, `forceStopTask`, `mapTaskRow` multi-image decoding
- Modify: `server/src/verification/verificationService.ts`, `server/src/verification/verificationRoutes.ts` — multi-image (`imageUrls` 1–6) submission & rework replacement
- Modify: `web/src/lib/api.ts` — `ApiError.code/conflicts`, `allowConflict`, `withdrawTask`, `forceStopTask`, `imageUrls`
- Modify: `web/src/child/childTime.ts`, `web/src/child/ChildLayout.tsx`, `web/src/child/focus/FocusModePage.tsx`, `web/src/child/focus/SubmitCheckinModal.tsx` — background-app copy, live stop/withdraw redirect, multi-photo/screenshot uploader
- Modify: `web/src/parent/TaskManagePage.tsx`, `web/src/parent/LiveDashboardPage.tsx`, `web/src/parent/ReviewQueuePage.tsx` — conflict confirmation modal, withdraw & force-stop controls, background-app selector copy, multi-photo thumbnails & lightbox prev/next pagination
- Modify Tests: `server/tests/{tasks,focus,verification-beads,wishes-realtime}.test.ts`, `web/src/child/focus/FocusModePage.test.tsx`, `web/src/parent/ParentPages.test.tsx`

---

### Task 1: Shared Types, SQLite Migration & Backend Time Validation, Soft Conflict, Withdraw & Force-Stop

**Files:**
- Modify: `shared/src/types.ts`
- Modify: `server/src/db/schema.ts`, `server/src/db/client.ts`
- Modify: `server/src/tasks/scheduleRules.ts`, `server/src/tasks/taskService.ts`, `server/src/tasks/taskRoutes.ts`
- Test: `server/tests/tasks.test.ts` (and align existing test fixtures in `server/tests/{focus,verification-beads,wishes-realtime}.test.ts` if any reuse overlapping timestamps)

**Interfaces:**
- Produces:
  - `shared/src/types.ts`: `TaskConflictDTO { id: string; title: string; plannedStartAt: string; estimatedMinutes: number }`, `TaskInstanceDTO.submittedImageUrls: string[]`, `RealtimeEventType` additions `'task_withdrawn' | 'task_force_stopped'`.
  - `TaskError(status, message, extras?: { code?: string; conflicts?: TaskConflictDTO[] })`.
  - `TaskService.withdrawTask(id: string, currentNow?: Date): { withdrawn: true; id: string; title: string }`.
  - `TaskService.forceStopTask(id: string, currentNow?: Date): TaskInstanceDTO`.
  - Routes (all behind `pinAuth.requireParent`): `DELETE /api/tasks/:id`, `POST /api/tasks/:id/force-stop`, and `POST /api/tasks` supporting `allowConflict?: boolean` and returning `409 { code: 'SCHEDULE_CONFLICT', error, conflicts }`.

- [ ] **Step 1: Write failing backend tests in `server/tests/tasks.test.ts` (includes Review Focus #2 & #4)**

Add tests asserting:
- `POST /api/tasks` rejects `latestDeadlineAt <= now` (`400`) and explicit `plannedStartAt < now - 5m` (`400`), while allowing `plannedStartAt` within `now - 4m` and auto-clamping omitted default `plannedStartAt` to `now` when `deadline - duration - 60m < now`.
- `POST /api/templates` at `21:30 Asia/Shanghai` for `08:00–08:30` succeeds (`201`) and does NOT create an expired today task instance.
- `POST /api/tasks` detects overlapping `[start, start + estimatedMinutes]` against unfinished non-screenshot tasks (`409` with `code: 'SCHEDULE_CONFLICT'` & `conflicts`), ignores adjacent back-to-back intervals (`16:00–16:30` + `16:30–17:00`), ignores `screen_time_screenshot` and `completed` tasks, and succeeds (`201`) when `allowConflict: true`.
- `DELETE /api/tasks/:id` withdraws `pending`, `focusing` (closing open focus session), and `rework_required` tasks, emits `task_withdrawn`, and rejects `submitted_precredited` / `completed` with `409`.
- `POST /api/tasks/:id/force-stop` stops `focusing` / `focus_paused` / `buffer_active`, closes open focus session without granting beads, resets task cleanly to `pending`, emits `task_force_stopped`, and rejects `pending` / `completed` with `409`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=server test -- tests/tasks.test.ts`
Expected: FAIL on missing endpoints/validation.

- [ ] **Step 3: Implement shared types, DB startup migration, time/conflict rules, withdraw & force-stop**

- Update `shared/src/types.ts`, `server/src/db/schema.ts`, and `server/src/db/client.ts` (idempotent `PRAGMA table_info(task_instances)` check adding `submitted_image_urls_json TEXT`).
- Update `server/src/tasks/scheduleRules.ts` (`TaskRow` adds `submitted_image_urls_json: string | null`, plus pure `findConflictingTasks(...)` helper).
- Update `server/src/tasks/taskService.ts` & `taskRoutes.ts`: implement past-time guards, template today-cutoff check in `ensureDailyInstances(dateStr, currentNow)`, soft conflict check, transactional `withdrawTask`, transactional `forceStopTask`, and `mapTaskRow` decoding `submittedImageUrls`.
- Check existing fixtures in `server/tests/{focus,verification-beads,wishes-realtime}.test.ts` so multi-task tests pass valid non-past times / `allowConflict: true` where intentional.

- [ ] **Step 4: Run full server tests & build**

Run: `npm --workspace=server test && npm --workspace=shared run build && npm --workspace=server run build`
Expected: All server tests PASS, zero build errors.

- [ ] **Step 5: Commit**

```bash
git add shared/ server/
git commit -m "feat: add task time validation, soft conflict check, withdraw, force-stop, and image-urls migration"
```

---

### Task 2: Backend Multi-Photo/Screenshot Submission (1–6 Images) & Legacy DB Upgrade Test

**Files:**
- Modify: `server/src/verification/verificationService.ts`, `server/src/verification/verificationRoutes.ts`
- Test: `server/tests/verification-beads.test.ts`

**Interfaces:**
- Consumes: `submitted_image_urls_json` column, `TaskInstanceDTO.submittedImageUrls`, `normalizeOptionalImageUrl`.
- Produces: `SubmitTaskInput { note?: unknown; imageUrl?: unknown; imageUrls?: unknown }` (`MAX_SUBMIT_IMAGES = 6`), storing both `submitted_image_urls_json` and `submitted_image_url = urls[0] ?? null`.

- [ ] **Step 1: Write failing tests in `server/tests/verification-beads.test.ts` (includes Review Focus #1)**

Add tests asserting:
- Submitting `quality_review` with `imageUrls: ['/uploads/a.jpg', '/uploads/b.jpg', '/uploads/c.jpg']` succeeds, returns `submittedImageUrls` of length 3 and `submittedImageUrl === '/uploads/a.jpg'`.
- Submitting `> 6` images or an array containing traversal `'/uploads/../x.jpg'` returns `400`.
- Rework resubmission with new `imageUrls: ['/uploads/new1.jpg', '/uploads/new2.jpg']` replaces the old image list cleanly without granting duplicate beads.
- Legacy SQLite upgrade test: create a pre-migration DB table without `submitted_image_urls_json` containing a row with `submitted_image_url = '/uploads/legacy.jpg'`, open via `createDb()`, verify migration adds column without data loss and `GET /api/tasks/pending-review` returns `submittedImageUrls: ['/uploads/legacy.jpg']`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=server test -- tests/verification-beads.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement multi-image validation & persistence in `verificationService.ts` and `verificationRoutes.ts`**

Parse `imageUrls` (array of non-empty strings, deduplicated or preserved in order, length `1..6`, each validated via `normalizeOptionalImageUrl`); fall back to `[normalizeOptionalImageUrl(imageUrl)]` if only `imageUrl` is provided. Persist both `submitted_image_url` (`urls[0] ?? null`) and `submitted_image_urls_json` (`urls.length ? JSON.stringify(urls) : null`) in both initial submit and rework resubmit statements. Forward `body.imageUrls` in `verificationRoutes.ts`.

- [ ] **Step 4: Run full server test suite & build**

Run: `npm --workspace=server test && npm --workspace=server run build`
Expected: All server tests PASS.

- [ ] **Step 5: Commit**

```bash
git add server/
git commit -m "feat: support multi-photo/screenshot submission (up to 6 images) with legacy DB compatibility"
```

---

### Task 3: Child UI — Background-App Focus Clarity, Live Force-Stop/Withdraw Exit & Multi-Photo/Screenshot Uploader

**Files:**
- Modify: `web/src/lib/api.ts`
- Modify: `web/src/child/childTime.ts`, `web/src/child/ChildLayout.tsx`, `web/src/child/focus/FocusModePage.tsx`, `web/src/child/focus/SubmitCheckinModal.tsx`
- Test: `web/src/child/focus/FocusModePage.test.tsx`

**Interfaces:**
- Consumes: `TaskInstanceDTO.submittedImageUrls`, `TaskConflictDTO`, `DELETE /api/tasks/:id`, `POST /api/tasks/:id/force-stop`, WS `task_withdrawn` & `task_force_stopped`, `POST /api/tasks/:id/submit` (`imageUrls`).
- Produces:
  - `ApiError` carrying optional `code?: string` and `conflicts?: TaskConflictDTO[]`.
  - `api.withdrawTask(token, id)`, `api.forceStopTask(token, id)`, updated `api.createAdhocTask` (`allowConflict?`) and `api.submitTask` (`imageUrls?`).
  - `FOCUS_MODE_LABELS` updated to `'防切出（纸质作业/阅读）'` and `'允许切后台/离屏（iPad内App/运动）'`.
  - Multi-image `SubmitCheckinForm` (`MAX_SUBMIT_IMAGES = 6`, `multiple` file input, 「拍照 / 选择相册截图」 copy).

- [ ] **Step 1: Write failing UI tests in `web/src/child/focus/FocusModePage.test.tsx` (includes Review Focus #3 & #5 — child half)**

Add tests asserting:
- `offscreen_timer` focus view displays background-app friendly guidance (`可切去其他 App 完成或锁屏锻炼`) and keeps ignoring page hide.
- Receiving WS `task_force_stopped` or `task_withdrawn` while on `/child/focus/:taskId` releases Wake Lock and navigates child back to `/child` immediately (no trapped timer).
- `SubmitCheckinModal` supports selecting multiple photos/screenshots (`multiple`), appends up to 6 images (warning when exceeding 6), allows removing an individual photo, and calls `api.submitTask` with `imageUrls: [...]`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=web test -- src/child/focus/FocusModePage.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `api.ts`, `childTime.ts`, `ChildLayout.tsx`, `FocusModePage.tsx`, and `SubmitCheckinModal.tsx`**

- Update `ChildLayout.tsx` to handle `task_withdrawn` and `task_force_stopped` (clear overdue, bump `refreshTick`, show warm toast, expose `lastTaskTermination` or subscribe inside `FocusModePage` via `ChildRealtimeContext`!).
- Update `SubmitCheckinForm` to manage `Array<{ localId: string; previewUrl: string | null; uploadedUrl: string | null; uploading: boolean; error: string | null }>`, cleanly revoking each `blob:` URL on individual remove or unmount, capping at 6 images with clear notice, and blocking submit while any image is still uploading.

- [ ] **Step 4: Run web tests & build**

Run: `npm --workspace=web test && npm --workspace=web run build`
Expected: All web tests PASS, `tsc --noEmit && vite build` exit 0.

- [ ] **Step 5: Commit**

```bash
git add web/
git commit -m "feat: add background-app focus guidance, live stop/withdraw exit, and multi-photo/screenshot upload"
```

---

### Task 4: Parent UI — Conflict Confirmation, Withdraw & Force-Stop Controls & Multi-Photo Lightbox Pagination

**Files:**
- Modify: `web/src/parent/TaskManagePage.tsx`, `web/src/parent/LiveDashboardPage.tsx`, `web/src/parent/ReviewQueuePage.tsx`
- Test: `web/src/parent/ParentPages.test.tsx`

**Interfaces:**
- Consumes: `api.createAdhocTask` (`SCHEDULE_CONFLICT` 409), `api.withdrawTask`, `api.forceStopTask`, `TaskInstanceDTO.submittedImageUrls`, `FOCUS_MODE_LABELS`.
- Produces:
  - Conflict warning dialog inside `CreateTaskModal` listing each conflicting task & Shanghai time range with **"回去改时间"** and **"忽略冲突，仍要发布"**.
  - **"强制停止"** (2-option modal: 停止专注退回待开始 / 停止并撤回任务) on active tasks + **"撤回"** on pending/rework tasks in `LiveDashboardPage`.
  - Multi-image thumbnail grid (`共 N 张`) & paginated `PhotoLightbox` (`上一张` / `下一张`, keyboard ArrowLeft/ArrowRight, `2 / 3` counter) in `ReviewQueuePage` (keeping single-image compatibility for `ParentWishPage`).

- [ ] **Step 1: Write failing tests in `web/src/parent/ParentPages.test.tsx` (includes Review Focus #5 — parent half)**

Add tests asserting:
- `TaskManagePage`: when `createAdhocTask` rejects with `ApiError(409, ..., 'SCHEDULE_CONFLICT', conflicts)`, modal renders conflicting task titles/times and clicking **"忽略冲突，仍要发布"** retries with `allowConflict: true`.
- `LiveDashboardPage`: clicking **"强制停止"** on an active focusing task shows both options, calling `api.forceStopTask` for "退回待开始" and `api.withdrawTask` for "停止并撤回任务"; clicking **"撤回"** on a pending task calls `api.withdrawTask`.
- `ReviewQueuePage`: renders multi-photo thumbnails (`共 3 张`) for a task with 3 `submittedImageUrls`, opens `PhotoLightbox` at clicked index, and navigates prev/next (`1 / 3` → `2 / 3`) cleanly without out-of-bounds crash.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=web test -- src/parent/ParentPages.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement updates in `TaskManagePage.tsx`, `LiveDashboardPage.tsx`, and `ReviewQueuePage.tsx`**

Ensure clear focus-mode helper text inside `CreateTaskModal` explains when to choose **允许切后台 / 离屏（iPad 内 App / 运动）** vs **防切出（纸质作业 / 阅读）**, and keep all touch controls `min-h-[44px]` for Xiaomi portrait single-hand use.

- [ ] **Step 4: Run full monorepo tests & build**

Run: `npm test && npm run build`
Expected: ALL server + web tests PASS (0 failures, 0 warnings) and `shared` + `server` + `web` compile cleanly.

- [ ] **Step 5: Commit**

```bash
git add web/
git commit -m "feat: add parent conflict dialog, withdraw/force-stop controls, and multi-photo lightbox review"
```
