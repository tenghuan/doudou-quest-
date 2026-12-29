# 「拼豆计划」亲子留言回复与验收图片双指放大 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add unified parent-child comment threads for both tasks and wishes (with legacy backfill and real-time notifications) and full pinch-to-zoom (`1×–4×`), pan, double-tap, and toolbar zoom controls in `PhotoLightbox`.

**Architecture:** Introduce a dedicated `comments` SQLite table (`target_type: 'task' | 'wish'`) with deterministic-ID idempotent backfill from legacy `interaction_events` and `wishes.parent_note`, explicit role-separated POST endpoints (`child-comments` vs. `parent-comments`), a shared `<CommentThread />` React component, and native touch/button zoom-pan state inside `PhotoLightbox` (requiring no Android APK rebuild).

**Tech Stack:** TypeScript 5, Express 5, `better-sqlite3`, `ws`, React 19, Vite 6, Tailwind CSS 4, Vitest + Testing Library.

**Workspace Root:** `/Users/tenghuan/.gemini/antigravity/scratch/doudou-quest` (branch `feat/phase1-mvp`)

**Spec:** `/Users/tenghuan/.gemini/antigravity/scratch/doudou-quest/docs/superpowers/specs/2026-12-29-comments-and-pinch-zoom-design.md`

## Global Constraints

- **Zero-data-loss migration:** Existing Tencent Cloud SQLite DB (`/data/doudou.db`) MUST upgrade cleanly via `CREATE TABLE IF NOT EXISTS comments` + deterministic-ID `INSERT OR IGNORE` backfill (`legacy-ie-<id>`, `legacy-wish-note-<wish_id>`).
- **Role-separated endpoints:** Child comment routes require no login and always record `author_role = 'child'`; parent comment routes MUST be guarded by `pinAuth.requireParent` and always record `author_role = 'parent'`.
- **Exact pinned behavioral values:**
  - Comment content length: trimmed `1..200` chars (`400` otherwise); missing target returns `404`.
  - Comment kinds: `'praise' | 'nudge' | 'rework' | 'wish_review' | 'reply'`.
  - Lightbox zoom bounds: `scale ∈ [1, 4]`, toolbar step `0.5`, double-tap toggle `1 ↔ 2.5`, viewport `touch-action: none`, reset to `scale = 1, offset = (0, 0)` on photo switch or close.
- **Mobile ergonomics & tone:** Warm, non-punitive Simplified Chinese copy; all interactive controls `min-h-[44px]`.

## Review Focus

1. **Legacy DB backfill idempotency:** Opening an existing DB with historical `interaction_events` (`parent_praise`, `parent_nudge`, `task_rework_required`) and `wishes.parent_note` MUST backfill into `comments` on first `createDb()` and produce zero duplicates on subsequent restarts. *(Pinned in Task 1)*
2. **Role boundary & auth safety:** `POST /api/tasks/:id/parent-comments` and `POST /api/wishes/:id/parent-comments` MUST return `401` without a valid parent Bearer token; `child-comments` MUST ignore any spoofed `authorRole` in the request body. *(Pinned in Task 1)*
3. **Zero orphan comments on task withdraw:** Withdrawing a `pending` task via `DELETE /api/tasks/:id` MUST delete its `comments` rows inside the same transaction. *(Pinned in Task 1)*
4. **No self-toast echo & live cross-role sync:** `ChildLayout` toasts `'comment_added'` ONLY when `authorRole === 'parent'`; `ParentLayout` toasts `'comment_added'` ONLY when `authorRole === 'child'`; both refresh live lists. *(Pinned in Task 2)*
5. **Pinch-to-zoom clamping & image-switch reset:** Pinching above `4×` clamps to `4×`, pinching below `1×` clamps to `1×` and resets pan to `(0, 0)`, dragging while zoomed stays within bounds, and switching to prev/next photo immediately resets zoom to `100%`. *(Pinned in Task 3)*

---

## File Structure

- Modify: `shared/src/types.ts` — add `CommentTargetType`, `CommentAuthorRole`, `CommentKind`, `CommentDTO`, `'comment_added'`, optional `comments?: CommentDTO[]` on `TaskInstanceDTO` & `WishDTO`.
- Modify: `server/src/db/schema.ts`, `server/src/db/client.ts` — add `comments` table + index + idempotent startup backfill.
- Create: `server/src/comments/commentService.ts`, `server/src/comments/commentRoutes.ts` — comment CRUD, batch lookup, validation, event emission.
- Modify: `server/src/tasks/taskService.ts`, `server/src/verification/verificationService.ts`, `server/src/wishes/wishService.ts`, `server/src/app.ts` — attach batch comments, sync-write comments on praise/nudge/rework/wish review, delete task comments on withdraw, mount comment routes, Web Push on parent comment.
- Create: `server/tests/comments.test.ts` — backend unit & integration tests (Review Focus #1, #2, #3).
- Modify: `web/src/lib/api.ts` — add 4 comment POST helpers.
- Create: `web/src/components/CommentThread.tsx` — reusable parent-child comment bubble thread with quick replies & input.
- Modify: `web/src/child/ChildLayout.tsx`, `web/src/child/TodayPlanPage.tsx`, `web/src/child/wishes/ChildWishlistPage.tsx` — child comment display, replies, and toast.
- Modify: `web/src/parent/ParentLayout.tsx`, `web/src/parent/LiveDashboardPage.tsx`, `web/src/parent/ReviewQueuePage.tsx`, `web/src/parent/ParentWishPage.tsx` — parent comment display, replies, toast, and `PhotoLightbox` pinch-to-zoom/pan/double-tap/toolbar zoom.
- Modify Tests: `web/src/child/TodayPlanPage.test.tsx`, `web/src/child/beads-wishes.test.tsx`, `web/src/parent/ParentPages.test.tsx`.

---

### Task 1: Shared Types, SQLite `comments` Table & Migration, Comment Service & Backend Integration

**Files:**
- Modify: `shared/src/types.ts`
- Modify: `server/src/db/schema.ts`, `server/src/db/client.ts`
- Create: `server/src/comments/commentService.ts`, `server/src/comments/commentRoutes.ts`
- Modify: `server/src/tasks/taskService.ts`, `server/src/verification/verificationService.ts`, `server/src/wishes/wishService.ts`, `server/src/app.ts`
- Test: `server/tests/comments.test.ts`

**Interfaces:**
- Produces:
  - `shared/src/types.ts`: `CommentDTO { id, targetType: 'task' | 'wish', targetId, authorRole: 'parent' | 'child', kind: 'praise' | 'nudge' | 'rework' | 'wish_review' | 'reply', content, createdAt }`, `RealtimeEventType` includes `'comment_added'`, `TaskInstanceDTO.comments?: CommentDTO[]`, `WishDTO.comments?: CommentDTO[]`.
  - `CommentService`: `addComment(input: { targetType, targetId, authorRole, kind?, content }, currentNow?: Date): CommentDTO`, `listCommentsByTargets(targetType, targetIds): Map<string, CommentDTO[]>`, `deleteCommentsForTarget(targetType, targetId): void`.
  - Routes:
    - `POST /api/tasks/:id/child-comments` (unauthenticated, `authorRole = 'child'`)
    - `POST /api/tasks/:id/parent-comments` (`pinAuth.requireParent`, `authorRole = 'parent'`)
    - `POST /api/wishes/:id/child-comments` (unauthenticated, `authorRole = 'child'`)
    - `POST /api/wishes/:id/parent-comments` (`pinAuth.requireParent`, `authorRole = 'parent'`)

- [ ] **Step 1: Write failing backend tests in `server/tests/comments.test.ts` (pins Review Focus #1, #2, #3)**

Assert:
- Legacy SQLite DB with pre-existing `interaction_events` (`parent_praise`, `parent_nudge`, `task_rework_required`) and `wishes.parent_note` migrates cleanly on `createDb()`, backfills `comments`, and calling `createDb()` a second time creates zero duplicates.
- Parent praise, approve-with-praise, nudge, rework, and wish review with `parentNote` automatically create `comments` returned in `GET /api/tasks/today`, `GET /api/tasks/pending-review`, and `GET /api/wishes`.
- Child replies via `POST /api/tasks/:id/child-comments` and `POST /api/wishes/:id/child-comments` (ignoring any spoofed `authorRole: 'parent'` in body), emits `comment_added` with `authorRole: 'child'`, rejects empty or >200-char content with `400`, and returns `404` on unknown target ID.
- Parent replies via `POST /api/tasks/:id/parent-comments` and `POST /api/wishes/:id/parent-comments` require valid parent Bearer token (`401` without token), emit `comment_added` with `authorRole: 'parent'`, and trigger child Web Push.
- Withdrawing a `pending` task via `DELETE /api/tasks/:id` removes its `comments` rows in the same transaction.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=server test -- tests/comments.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement shared types, DB schema/backfill, `commentService`, `commentRoutes`, and wire into `taskService`, `verificationService`, `wishService`, `app.ts`**

- In `server/src/db/client.ts`: backfill `interaction_events` (`parent_praise` -> `praise`, `parent_nudge` -> `nudge`, `task_rework_required` -> `rework`) where `task_id` exists in `task_instances`, and backfill `wishes` where `parent_note IS NOT NULL AND TRIM(parent_note) != ''` -> `wish_review`, using deterministic IDs (`legacy-ie-<id>`, `legacy-wish-note-<wish_id>`) with `INSERT OR IGNORE`.
- In `taskService.ts` & `wishService.ts`: batch-attach `comments` using `listCommentsByTargets` (single `IN (...)` query, zero N+1).
- In `app.ts`: mount comment routes and dispatch Web Push to child on `comment_added` when `payload.comment.authorRole === 'parent'`.

- [ ] **Step 4: Run shared/server build & full server test suite**

Run: `npm --workspace=shared run build && npm --workspace=server run build && npm --workspace=server test`
Expected: Build exit 0, all server tests PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/ server/
git commit -m "feat: add unified task and wish comments with legacy backfill and realtime events"
```

---

### Task 2: Reusable `<CommentThread />` & Child + Parent Comment Reply UI

**Files:**
- Modify: `web/src/lib/api.ts`
- Create: `web/src/components/CommentThread.tsx`
- Modify: `web/src/child/ChildLayout.tsx`, `web/src/child/TodayPlanPage.tsx`, `web/src/child/wishes/ChildWishlistPage.tsx`
- Modify: `web/src/parent/ParentLayout.tsx`, `web/src/parent/LiveDashboardPage.tsx`, `web/src/parent/ReviewQueuePage.tsx`, `web/src/parent/ParentWishPage.tsx`
- Test: `web/src/child/TodayPlanPage.test.tsx`, `web/src/child/beads-wishes.test.tsx`, `web/src/parent/ParentPages.test.tsx`

**Interfaces:**
- Consumes: `CommentDTO`, `TaskInstanceDTO.comments`, `WishDTO.comments`, `POST /api/tasks/:id/{child,parent}-comments`, `POST /api/wishes/:id/{child,parent}-comments`, WS `'comment_added'`.
- Produces:
  - `api.addChildTaskComment(taskId, content)`, `api.addParentTaskComment(token, taskId, content)`, `api.addChildWishComment(wishId, content)`, `api.addParentWishComment(token, wishId, content)`.
  - `<CommentThread comments role targetType onSubmit />` supporting default last-2 preview + expand-all, child quick-reply chips, manual reply input (1–200 chars), double-submit lock, and optimistic/callback append.

- [ ] **Step 1: Write failing UI tests in `TodayPlanPage.test.tsx`, `beads-wishes.test.tsx`, and `ParentPages.test.tsx` (pins Review Focus #4)**

Assert:
- `TodayPlanPage`: task card renders parent praise comment bubble; child clicks quick-reply chip (`谢谢爸爸妈妈！`) or types custom reply and calls `api.addChildTaskComment(taskId, ...)`; receiving WS `comment_added` with `authorRole: 'parent'` shows toast in `ChildLayout`, while `authorRole: 'child'` does NOT toast child.
- `ChildWishlistPage`: wish card renders parent review comment bubble; child replies via `api.addChildWishComment(wishId, ...)`.
- `ParentPages`: `LiveDashboardPage` & `ParentWishPage` render child reply bubbles and allow parent reply via `api.addParentTaskComment` / `api.addParentWishComment`; `ParentLayout` toasts WS `comment_added` with `authorRole: 'child'` and ignores `authorRole: 'parent'` for toast.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --workspace=web test -- src/child/TodayPlanPage.test.tsx src/child/beads-wishes.test.tsx src/parent/ParentPages.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `api.ts`, `CommentThread.tsx`, and integrate across child & parent layouts/pages**

- Keep cards uncluttered: if a task/wish has 0 comments, show a compact `留言回复` toggle button (`min-h-[44px]`); if it has comments, show the latest 2 bubbles (with `展开全部 N 条留言` when > 2) plus `回复` toggle.
- Child quick-reply chips:
  - Task: `['收到啦～', '谢谢爸爸妈妈！', '马上改好']`
  - Wish: `['好耶，我会加油攒积分！', '我们一起商量一下～', '收到啦！']`

- [ ] **Step 4: Run web tests & build**

Run: `npm --workspace=web test && npm --workspace=web run build`
Expected: All web tests PASS, build exit 0.

- [ ] **Step 5: Commit**

```bash
git add web/
git commit -m "feat: add parent-child comment thread and quick replies across tasks and wishes"
```

---

### Task 3: Parent `PhotoLightbox` Pinch-to-Zoom (`1×–4×`), Pan, Double-Tap & Toolbar Zoom Controls

**Files:**
- Create: `web/src/parent/photoZoom.ts`
- Modify: `web/src/parent/ReviewQueuePage.tsx` (`PhotoLightbox`)
- Test: `web/src/parent/ParentPages.test.tsx`

**Interfaces:**
- Produces:
  - `MIN_ZOOM_SCALE = 1`, `MAX_ZOOM_SCALE = 4`, `DOUBLE_TAP_ZOOM_SCALE = 2.5`, `ZOOM_STEP = 0.5`.
  - Pure helpers in `photoZoom.ts`: `clampScale(scale)`, `getTouchDistance(t1, t2)`, `clampPanOffset(offset, scale, containerSize)`.
  - Enhanced `PhotoLightbox` (backward-compatible props for `ReviewQueuePage` & `ParentWishPage`) with `touch-action: none` viewport, 2-finger pinch zoom, 1-finger pan when zoomed, double-tap toggle (`1× ↔ 2.5×`), toolbar `缩小` / `{pct}%` (reset) / `放大` buttons (`min-h-[44px]`), and auto-reset to `1× / (0, 0)` on prev/next photo switch.

- [ ] **Step 1: Write failing tests in `web/src/parent/ParentPages.test.tsx` (pins Review Focus #5)**

Assert:
- Opening `PhotoLightbox` starts at `100%` (`scale = 1`).
- Toolbar `放大` button steps `100%` → `150%` → clamped at `400%`; `缩小` steps back and clamps at `100%`; clicking `150%` resets to `100%`.
- Two-finger touch pinch (`touchstart` with 2 touches 100px apart → `touchmove` 200px apart) zooms to `200%`; pinching past `4×` clamps at `400%`; pinching back below `1×` clamps to `100%` and resets pan offset.
- While zoomed (`> 1×`), single-finger touch drag updates image `transform` translation; double-tap toggles between `100%` and `250%`.
- Clicking `下一张` resets zoom immediately back to `100%`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=web test -- src/parent/ParentPages.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `photoZoom.ts` and upgrade `PhotoLightbox` in `ReviewQueuePage.tsx`**

- Use `clampIndex(prev)` inside `goPrev`/`goNext`.
- Apply `style={{ transform: \`translate3d(\${offset.x}px, \${offset.y}px, 0) scale(\${scale})\` }}` with `touch-none select-none` on the image stage so Xiaomi WebView never intercepts two-finger pinch or drags the outer dialog.

- [ ] **Step 4: Run full monorepo tests & build**

Run: `npm test && npm run build`
Expected: All server + web tests PASS, `shared` + `server` + `web` build exit 0.

- [ ] **Step 5: Commit**

```bash
git add web/
git commit -m "feat: add pinch-to-zoom, pan, double-tap, and toolbar zoom controls to PhotoLightbox"
```
