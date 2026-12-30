# 「拼豆计划」家长派发任务多媒体附件与语音录制 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable parents to attach up to 6 images, documents, audio files, videos, or directly recorded voice memos when creating ad-hoc tasks or daily templates, render them cleanly across child/parent views, and upgrade the Xiaomi Android APK with `RECORD_AUDIO` permission support.

**Architecture:** Extend `shared/src/types.ts` with `TaskAttachmentDTO` and optional `attachments` on `TaskTemplateDTO` & `TaskInstanceDTO`. Add idempotent `attachments_json` columns to both SQLite tables, add an authenticated `POST /api/uploads/attachments` endpoint with per-kind size limits and magic-byte verification, raise Caddy `request_body max_size` to `60MB`, build a reusable `<TaskAttachmentsView />` and parent uploader/voice-recorder inside `TaskManagePage`, and add same-origin `RECORD_AUDIO` handling to `android-parent` + rebuild `dist/doudou-parent.apk`.

**Tech Stack:** TypeScript 5, Express 5, Multer, `better-sqlite3`, React 19, Vite 6, Tailwind CSS 4, Vitest + Testing Library, Kotlin (Android WebView) + Docker APK build.

**Workspace Root:** `/Users/tenghuan/.gemini/antigravity/scratch/doudou-quest` (branch `feat/phase1-mvp`)

**Spec:** `/Users/tenghuan/.gemini/antigravity/scratch/doudou-quest/docs/superpowers/specs/2026-12-30-task-attachments-and-voice-design.md`

## Global Constraints

- **Zero-data-loss migration:** Existing Tencent Cloud DB (`/data/doudou.db`) MUST upgrade cleanly via idempotent `PRAGMA table_info` + `ALTER TABLE ADD COLUMN attachments_json TEXT` on both `task_templates` and `task_instances`.
- **Auth & upload security:** `POST /api/uploads/attachments` MUST require `pinAuth.requireParent`. Reject executable/script/HTML/SVG files; validate magic bytes for image/PDF/ZIP-Office/MP4-MOV-M4A/WebM/MP3/WAV/OGG; keep `POST /api/uploads` untouched for child photos and wishes.
- **Exact pinned limits:**
  - Max attachments per task/template: **6**.
  - Per-file max size: image **10 MB**, audio **20 MB**, document **30 MB**, video **50 MB**; Caddy `max_size 60MB`.
  - Voice recording max duration: **180 seconds** (3 minutes); graceful HTTP non-secure-context fallback message.
- **Mobile ergonomics:** All interactive buttons `min-h-[44px]`; `<video>` uses `playsInline`; `/uploads` keeps `X-Content-Type-Options: nosniff` and HTTP Range support.

## Review Focus

1. **Unauthenticated & malicious upload rejection:** `POST /api/uploads/attachments` MUST return `401` without a valid parent Bearer token, and MUST reject spoofed/executable files (e.g. HTML/JS disguised as `.pdf` or `.mp4`, or unsupported `.html`/`.svg`) while deleting the temp file from disk. *(Pinned in Task 1)*
2. **Legacy DB migration & daily template inheritance:** Opening a pre-migration DB without `attachments_json` on `task_templates` / `task_instances` upgrades cleanly; creating a daily template with attachments automatically copies those attachments to generated daily `task_instances`. *(Pinned in Task 1)*
3. **Attachment validation on task/template creation:** Passing `> 6` attachments or a path-traversal URL (`/uploads/../secret`) to `POST /api/tasks` or `POST /api/templates` MUST return `400`. *(Pinned in Task 1)*
4. **Voice recorder HTTP fallback & cleanup:** In non-secure HTTP or when `MediaRecorder` is unavailable, tapping「录制语音」shows a calm fallback guide instead of throwing; unmounting `CreateTaskModal` while recording stops media tracks cleanly. *(Pinned in Task 2)*
5. **Android same-origin microphone permission safety:** `MainActivity` MUST only grant `RESOURCE_AUDIO_CAPTURE` when `PermissionRequest.origin` matches the configured server origin; foreign origins MUST be denied immediately. *(Pinned in Task 3)*

---

## File Structure

- Modify: `shared/src/types.ts` — add `AttachmentKind`, `TaskAttachmentDTO`, `attachments?: TaskAttachmentDTO[]` on `TaskTemplateDTO` & `TaskInstanceDTO`.
- Modify: `server/src/db/schema.ts`, `server/src/db/client.ts` — add `attachments_json` to `task_templates` & `task_instances` + idempotent `ALTER TABLE` migration.
- Create: `server/src/verification/attachmentValidation.ts` — MIME/extension registry, per-kind size caps, magic-byte checks, `parseTaskAttachments` (`0..6`).
- Modify: `server/src/verification/uploadMiddleware.ts`, `server/src/app.ts` — add `POST /api/uploads/attachments` behind `pinAuth.requireParent` and safe static headers on `/uploads`.
- Modify: `server/src/tasks/scheduleRules.ts`, `server/src/tasks/taskService.ts`, `server/src/tasks/taskRoutes.ts` — persist, decode, and inherit `attachments`.
- Modify: `deploy/Caddyfile.http`, `deploy/Caddyfile.https` — bump `request_body max_size` to `60MB`.
- Create: `server/tests/attachments.test.ts` — backend tests (Review Focus #1, #2, #3).
- Modify: `web/src/lib/api.ts` — add `api.uploadAttachment(token, blob, filename)` & `attachments?` on template/adhoc payloads.
- Create: `web/src/components/TaskAttachmentsView.tsx` — shared viewer for image (with `PhotoLightbox` zoom), audio, video (`playsInline`), and document cards.
- Modify: `web/src/parent/TaskManagePage.tsx`, `web/src/parent/LiveDashboardPage.tsx` — parent file picker, voice recorder with HTTP fallback, and attachment preview.
- Modify: `web/src/child/TodayPlanPage.tsx`, `web/src/child/focus/FocusModePage.tsx` — child attachment viewing on task cards & focus screen.
- Modify Tests: `web/src/parent/ParentPages.test.tsx`, `web/src/child/TodayPlanPage.test.tsx`, `web/src/child/focus/FocusModePage.test.tsx`.
- Modify: `android-parent/app/src/main/AndroidManifest.xml`, `android-parent/app/src/main/java/com/doudou/parent/MainActivity.kt`, `android-parent/app/src/test/java/com/doudou/parent/ServerConfigTest.kt` — `RECORD_AUDIO` permission, same-origin `onPermissionRequest`, `*/*` fallback file chooser, rebuild `dist/doudou-parent.apk`.

---

### Task 1: Shared Types, SQLite Migration, Authenticated Multi-Type Upload & Task/Template Attachments

**Files:**
- Modify: `shared/src/types.ts`
- Modify: `server/src/db/schema.ts`, `server/src/db/client.ts`
- Create: `server/src/verification/attachmentValidation.ts`
- Modify: `server/src/verification/uploadMiddleware.ts`, `server/src/app.ts`
- Modify: `server/src/tasks/scheduleRules.ts`, `server/src/tasks/taskService.ts`, `server/src/tasks/taskRoutes.ts`
- Modify: `deploy/Caddyfile.http`, `deploy/Caddyfile.https`
- Test: `server/tests/attachments.test.ts`

**Interfaces:**
- Produces:
  - `shared/src/types.ts`: `AttachmentKind`, `TaskAttachmentDTO`, `TaskTemplateDTO.attachments?: TaskAttachmentDTO[]`, `TaskInstanceDTO.attachments?: TaskAttachmentDTO[]`.
  - `POST /api/uploads/attachments` (`pinAuth.requireParent`, multipart `file`) → `201 { attachment: TaskAttachmentDTO }`.
  - `POST /api/tasks` & `POST /api/templates` accept `attachments?: TaskAttachmentDTO[]` (`0..6`).

- [ ] **Step 1: Write failing backend tests in `server/tests/attachments.test.ts` (pins Review Focus #1, #2, #3)**

Assert:
- `POST /api/uploads/attachments` returns `401` without parent token; accepts valid PNG, PDF (`%PDF-1.4`), MP3 (`ID3`), MP4 (`ftyp`) and returns `{ attachment: { id, url, kind, name, mimeType, sizeBytes } }`; rejects `.html` and fake PDF (wrong magic bytes) with `400` and removes temp file from `uploadsDir`.
- Creating an ad-hoc task with attachments persists and returns them in `GET /api/tasks/today`; passing `> 6` attachments or `/uploads/../evil.pdf` returns `400`.
- Creating a daily template with attachments persists them and `ensureDailyInstances` copies them to today's generated task instance.
- Legacy SQLite DB missing `attachments_json` on both `task_templates` and `task_instances` migrates cleanly on `createDb()` without data loss.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=server test -- tests/attachments.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement shared types, DB migration, `attachmentValidation.ts`, `uploadMiddleware.ts`, task/template wiring, and Caddy `60MB`**

- Normalize browser `MediaRecorder` MIME parameters (e.g. `audio/webm;codecs=opus` → `audio/webm`, `audio/mp4;codecs=mp4a.40.2` → `audio/mp4`) before lookup!
- On `/uploads` static route: set `X-Content-Type-Options: nosniff`; for non-media document extensions like `.doc`, `.docx`, `.xls`, `.xlsx`, `.ppt`, `.pptx`, `.txt`, set `Content-Disposition: attachment` (keeping `.pdf` inline so iPad Safari previews PDFs directly!).

- [ ] **Step 4: Run shared/server build & full server test suite**

Run: `npm --workspace=shared run build && npm --workspace=server run build && npm --workspace=server test`
Expected: Build exit 0, all server tests PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/ server/ deploy/
git commit -m "feat: add authenticated multi-type task attachment uploads and template inheritance"
```

---

### Task 2: Parent Multi-File Upload & Voice Recorder + Shared `<TaskAttachmentsView />` Across Parent & Child UIs

**Files:**
- Modify: `web/src/lib/api.ts`
- Create: `web/src/components/TaskAttachmentsView.tsx`
- Modify: `web/src/parent/TaskManagePage.tsx`, `web/src/parent/LiveDashboardPage.tsx`
- Modify: `web/src/child/TodayPlanPage.tsx`, `web/src/child/focus/FocusModePage.tsx`
- Test: `web/src/parent/ParentPages.test.tsx`, `web/src/child/TodayPlanPage.test.tsx`, `web/src/child/focus/FocusModePage.test.tsx`

**Interfaces:**
- Consumes: `TaskAttachmentDTO`, `POST /api/uploads/attachments`, `TaskInstanceDTO.attachments`, `TaskTemplateDTO.attachments`, `PhotoLightbox`.
- Produces:
  - `api.uploadAttachment(token, blob, filename)` → `Promise<{ attachment: TaskAttachmentDTO }>`.
  - `<TaskAttachmentsView attachments compact? />` rendering images (with `PhotoLightbox` zoom), audio (`<audio controls>`), video (`<video controls playsInline>`), and document links.
  - Parent `CreateTaskModal` attachment uploader (`MAX_TASK_ATTACHMENTS = 6`) + voice recorder (`MediaRecorder`, max 180s, HTTP fallback guide, stream cleanup on unmount).

- [ ] **Step 1: Write failing UI tests in `ParentPages.test.tsx`, `TodayPlanPage.test.tsx`, and `FocusModePage.test.tsx` (pins Review Focus #4)**

Assert:
- `TaskManagePage`: parent uploads a PDF and an image in `CreateTaskModal`, caps at 6 attachments with warning, submits `attachments` in `api.createAdhocTask`; when `MediaRecorder` / secure context is unavailable, tapping「录制语音」displays a calm HTTP/unsupported guide; when `MediaRecorder` is mocked in secure context, start → stop records & uploads via `api.uploadAttachment` and appends an audio attachment.
- `TodayPlanPage` & `FocusModePage`: render task attachments (image opens `PhotoLightbox`, audio renders `<audio controls>`, video renders `<video controls playsinline>`, document renders link with filename).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --workspace=web test -- src/parent/ParentPages.test.tsx src/child/TodayPlanPage.test.tsx src/child/focus/FocusModePage.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `api.ts`, `TaskAttachmentsView.tsx`, `TaskManagePage.tsx`, `LiveDashboardPage.tsx`, `TodayPlanPage.tsx`, and `FocusModePage.tsx`**

- In `CreateTaskModal`: compress images with `compressImage` before calling `api.uploadAttachment`; pass audio/video/document files directly. Disable submit while any attachment is uploading.
- In `FocusModePage`: render a collapsible「参考资料（N）」section on both the pending start card and the active dark focus screen so the child can glance at teacher screenshots or play listening audio without leaving focus mode.

- [ ] **Step 4: Run full monorepo tests & build**

Run: `npm test && npm run build`
Expected: All server + web tests PASS, `shared` + `server` + `web` build exit 0.

- [ ] **Step 5: Commit**

```bash
git add web/
git commit -m "feat: add parent attachment uploader, voice recorder, and cross-end attachment viewer"
```

---

### Task 3: Xiaomi Android Parent APK — Same-Origin Microphone Permission & APK Rebuild

**Files:**
- Modify: `android-parent/app/src/main/AndroidManifest.xml`
- Modify: `android-parent/app/src/main/java/com/doudou/parent/MainActivity.kt`
- Modify: `android-parent/app/src/main/java/com/doudou/parent/ServerConfig.kt` (if adding a pure testable `isAudioCaptureOriginAllowed` helper)
- Test: `android-parent/app/src/test/java/com/doudou/parent/ServerConfigTest.kt`

**Interfaces:**
- Produces:
  - `RECORD_AUDIO` manifest permission + `MainActivity` `onPermissionRequest` handling same-origin `RESOURCE_AUDIO_CAPTURE` with runtime permission prompt and foreign-origin denial.
  - Updated `dist/doudou-parent.apk` built via `scripts/build-apk.sh`.

- [ ] **Step 1: Add failing Kotlin unit tests in `ServerConfigTest.kt` (pins Review Focus #5)**

Assert `ServerConfig.isAudioCaptureOriginAllowed(originUrl, configuredBaseUrl)` returns `true` for exact same origin (`https://tenghuan724.com.cn` vs `https://tenghuan724.com.cn/parent`) and `false` for different host/scheme/null/blank.

- [ ] **Step 2: Implement `AndroidManifest.xml`, `ServerConfig.kt`, and `MainActivity.kt`**

- Add `<uses-permission android:name="android.permission.RECORD_AUDIO" />` to `AndroidManifest.xml`.
- In `MainActivity.kt`:
  - Add `audioPermissionLauncher` (`RequestPermission`) + `pendingWebPermissionRequest: PermissionRequest?`.
  - Override `WebChromeClient.onPermissionRequest`: check `ServerConfig.isAudioCaptureOriginAllowed(request.origin?.toString(), serverConfig.getBaseUrl())` AND `PermissionRequest.RESOURCE_AUDIO_CAPTURE in request.resources`; if granted locally, call `request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))`; otherwise request runtime permission and grant/deny in callback; deny all other origins/resources immediately.
  - Deny & clear `pendingWebPermissionRequest` in `onDestroy()`.
  - Update `onShowFileChooser` fallback intent `type = "*/*"` with `Intent.EXTRA_ALLOW_MULTIPLE = true`.

- [ ] **Step 3: Run `scripts/build-apk.sh` via Docker to run Kotlin unit tests & rebuild `dist/doudou-parent.apk`**

Run: `bash scripts/build-apk.sh`
Expected: Kotlin unit tests PASS, `dist/doudou-parent.apk` rebuilt cleanly.

- [ ] **Step 4: Commit**

```bash
git add android-parent/
git commit -m "feat(android): add same-origin microphone permission and multi-file chooser support"
```
