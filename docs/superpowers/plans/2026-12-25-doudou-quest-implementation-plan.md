# 「拼豆计划」Phase 1 MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and deploy the Phase 1 MVP of 「拼豆计划」— a single-family child task & Perler-bead motivation system (iPadOS 16.4+ PWA for child, direct-install Xiaomi Android APK for parent, single-host Tencent Cloud backend) ready for launch before 2026-12-31.

**Architecture:** A single-origin TypeScript monorepo (`shared/`, `server/`, `web/`) runs on one Tencent Cloud host via Docker Compose + Caddy, persisting state in SQLite (WAL) with real-time WebSocket push and VAPID Web Push. The child uses the responsive React PWA added to her iPad Home Screen (with automatic graceful degradation while running on HTTP prior to ICP filing), while the parent installs a thin native Kotlin Android APK (`android-parent/`) that hosts the Parent Web UI in a WebView, supports runtime Server URL switching (`http://IP:8080` → `https://domain` without reinstalling), and keeps a Foreground Service WebSocket alive to deliver reliable heads-up local notifications on Xiaomi MIUI/HyperOS without Google FCM.

**Tech Stack:** Node.js 22, TypeScript 5, Express 5, `better-sqlite3`, `ws`, `web-push`, `multer`, React 19, Vite 6, Tailwind CSS 4, Vitest + Testing Library, Kotlin (Android SDK 26–34 + OkHttp), Docker + Caddy.

**Workspace Root (to create on execution):** `/Users/tenghuan/.gemini/antigravity/scratch/doudou-quest`

**Spec:** `/Users/tenghuan/.gemini/antigravity/brain/62e796bb-9f9f-4129-9fe5-ba9030bf0822/2026-12-25-kid-task-app-design.md`

## Global Constraints

- **Target child & tone:** 11–12yo upper-elementary/pre-middle-school girl; Simplified Chinese UI copy; fresh low-saturation macaron/journaling aesthetic — never childish baby-talk, never punitive spyware/negative-balance vibes.
- **Devices & OS floors:** Child device is iPad running `iPadOS 16.4+` (Safari Home Screen PWA); parent device is Xiaomi Android phone (`Android 8.0 / API 26+`) installing our self-packaged APK directly (no Google FCM, no app-store MiPush).
- **Network & deployment:** Mainland China Tencent Cloud CVM, zero VPN dependency; Phase 1 launches over non-standard HTTP port prior to ICP filing with automatic graceful degradation on iPad (`!window.isSecureContext` must never throw or block workflows), then upgrades to automatic Let's Encrypt HTTPS by changing one domain config line once ICP filing passes, with zero data migration.
- **Timezone:** All daily schedules, deadlines, and midnight rollovers use `Asia/Shanghai` (`UTC+8`), never UTC.
- **Single-family isolation:** No public registration; child opens iPad app directly with zero login friction; parent actions require Parent PIN verification (supports 1–2 parent devices concurrently).
- **Exact behavioral numbers pinned by spec:**
  - Pre-start warning: `T - 10 min`; grace window before overdue: `T + 10 min` (default, configurable per task); one-time grace buffer: `3 min` (`再看 3 分钟收尾`, max 1 per task).
  - Schedule edit lock: child may freely reorder/edit `plannedStartAt` when `now <= plannedStartAt - 30 min`; within 30 min (or after start), moving earlier preserves bonus while postponing forfeits `onTimeBonusEligible` (parent override always allowed). Default start time when unset: `latestDeadline - estimatedMinutes - 60 min`.
  - On-time bonus decay: start at `<= +5 min` → `+2` rare beads; `> +5 min` and `<= +15 min` → `+1` rare bead; `> +15 min` → `0` bonus; **base beads always preserved**.
  - Unbroken focus bonus: `+1` rare bead; `desktop_companion` tolerates `<= 15 s` leave; `> 15 s` pauses timer, drops unbroken bonus, and notifies parent; `offscreen_timer` never penalizes screen lock.
  - Timing semantics: `deliverable` allows early submit + automatic count-up overtime preserving bonus; `duration_target` unlocks submit once remaining `<= 60 s` (1 min tolerance) and counts up on overtime.
  - Unified bead economy ("一豆两用"): `1` base bead = `1` canvas bead + `1` wish point; `1` rare/sparkle bead = `1` sparkle canvas bead + `2` wish points; placing beads on canvas never deducts wish points; redeeming a wish only deducts wish points and never removes completed gallery art; parent praise adds `+1` rare bead (`+2` wish points).
  - Phase 1 MVP scope (target 2026-12-31): includes 6–8 curated Perler-bead pixel patterns (we ship 8); defers multi-scenario template presets, evening daily summary report, and 15+ extended gallery packs to Phase 2.

## Review Focus

1. **Schedule-lock loophole (30-min rule):** Child tries to postpone `plannedStartAt` within 30 min of start (or after start) to reset on-time rare-bead bonus, or tries to move it past `latestDeadline` → must reject moving past deadline, and postponing within 30 min must set `onTimeBonusEligible = false` (while moving earlier keeps it `true`, and parent reschedule keeps it `true`). *(Pinned in Task 2)*
2. **Idempotent submit & rework point safety:** Double-clicking submit on flaky Wi-Fi or resubmitting after parent clicks "退回重做" must never award duplicate base beads; rejecting a pre-credited homework task rolls back only that task's wish points (clamped `>= 0`), leaves canvas intact without negative bead counts, and resubmission approval only restores the single credit. *(Pinned in Task 4)*
3. **Focus 15-second accidental-leave tolerance vs. off-screen exercise:** Leaving a `desktop_companion` focus page for 10s and returning must NOT pause or forfeit the unbroken bonus; leaving for >15s MUST pause, forfeit bonus, and emit `focus_interrupted`; locking the screen during `offscreen_timer` (exercise) must keep counting smoothly from server timestamp with zero interruption penalty. *(Pinned in Tasks 3 & 8)*
4. **`Asia/Shanghai` midnight rollover & overnight rework carryover:** Crossing `00:00` Beijing time (`16:00 UTC`) archives unfinished regular tasks as `missed` (never snowballing them onto tomorrow), keeps `rework_required` tasks visible at the top of tomorrow's "待补充" section, and is strictly idempotent if triggered twice. *(Pinned in Task 5)*
5. **HTTP transition graceful degradation & Xiaomi APK URL switch:** Opening the iPad PWA over plain `http://` (`isSecureContext === false`) must skip Push/WakeLock cleanly without uncaught errors or disabled buttons; changing the Server URL inside the Xiaomi APK settings (e.g. `http://1.2.3.4:8080` → `https://doudou.example.com`) must normalize the URL, switch both WebView and `RealtimeService` WebSocket immediately without reinstalling the APK. *(Pinned in Tasks 6 & 11)*

---

## File Structure

```text
/Users/tenghuan/.gemini/antigravity/scratch/doudou-quest/
├── package.json                          # npm workspaces (shared, server, web)
├── tsconfig.base.json
├── shared/
│   ├── package.json
│   └── src/
│       └── types.ts                      # Canonical domain enums, DTOs, WS event payloads
├── server/
│   ├── package.json
│   ├── src/
│   │   ├── index.ts                      # HTTP + WS server bootstrap & scheduler startup
│   │   ├── app.ts                        # Express app factory (testable in-memory)
│   │   ├── config.ts                     # Env config (PORT, DATA_DIR, PARENT_PIN, VAPID_*)
│   │   ├── db/
│   │   │   ├── client.ts                 # better-sqlite3 WAL connection & migration runner
│   │   │   └── schema.ts                 # Complete SQLite DDL
│   │   ├── auth/
│   │   │   ├── pinAuth.ts                # Parent PIN verification, token store, Express middleware
│   │   │   └── authRoutes.ts             # POST /api/auth/parent-login, GET /api/auth/me
│   │   ├── tasks/
│   │   │   ├── scheduleRules.ts          # Asia/Shanghai date helpers, default start, 30-min lock
│   │   │   ├── taskService.ts            # Templates, daily task instances, child reorder/reschedule
│   │   │   └── taskRoutes.ts             # /api/tasks/* & /api/templates/*
│   │   ├── focus/
│   │   │   ├── rewardCalc.ts             # On-time decay (5m/15m), unbroken bonus, point calc
│   │   │   ├── focusService.ts           # Start, 3-min buffer, pause/interrupt, finish/overtime
│   │   │   └── focusRoutes.ts            # /api/tasks/:id/buffer, /focus/*
│   │   ├── beads/
│   │   │   ├── patterns.ts               # 8 curated 10x10-14x14 Perler-bead pixel patterns
│   │   │   ├── beadWallet.ts             # Atomic bead + wish-point ledger ("一豆两用")
│   │   │   ├── beadCanvasService.ts      # Pattern selection, bead placement, gallery archival
│   │   │   └── beadRoutes.ts             # /api/beads/*
│   │   ├── verification/
│   │   │   ├── uploadMiddleware.ts       # Multer image storage under DATA_DIR/uploads
│   │   │   ├── verificationService.ts    # Submit pre-credit, parent approve/praise, idempotent rework
│   │   │   └── verificationRoutes.ts     # /api/tasks/:id/submit, /approve, /rework, /praise, /nudge
│   │   ├── wishes/
│   │   │   ├── wishService.ts            # Create, review/price/return, pin, redeem, fulfill
│   │   │   └── wishRoutes.ts             # /api/wishes/*
│   │   └── realtime/
│   │       ├── wsHub.ts                  # WebSocket room hub (child + parent sockets) & live status
│   │       ├── webPush.ts                # VAPID push subscriptions & APNs delivery (safe no-op if unconfigured)
│   │       ├── rollover.ts               # Asia/Shanghai midnight rollover + template instantiation
│   │       └── scheduler.ts              # 15s tick: T-10 prewarn, T+10 overdue, 3m buffer expiry, offscreen done
│   └── tests/                            # Vitest unit & supertest API tests per module
├── web/
│   ├── package.json
│   ├── vite.config.ts
│   ├── public/
│   │   ├── manifest.json                 # Standalone iPadOS PWA manifest
│   │   ├── sw.js                         # Service Worker: push + notificationclick
│   │   └── icons/                        # SVG/PNG app icons
│   └── src/
│       ├── main.tsx & App.tsx            # Router: /child (default), /parent
│       ├── lib/
│       │   ├── api.ts                    # Typed fetch wrapper + parent token header
│       │   ├── wsClient.ts               # Auto-reconnecting WS client
│       │   ├── imageCompress.ts          # Canvas resize <=1280px JPEG 0.78
│       │   └── pwaSupport.ts             # SecureContext check, safe Web Push & WakeLock wrappers
│       ├── child/
│       │   ├── ChildLayout.tsx           # Bottom/side nav (今日/拼豆/心愿) + push/nudge banners
│       │   ├── TodayPlanPage.tsx         # Pinned wish + rework top banner + task list + live decay
│       │   ├── ScheduleEditorModal.tsx   # Adjust plannedStartAt with 30-min lock feedback
│       │   ├── BufferPromptCard.tsx      # Overdue card ("立刻开始" / "再看 3 分钟收尾")
│       │   ├── PinnedWishBanner.tsx      # Active pinned wish progress bar
│       │   ├── focus/
│       │   │   ├── FocusModePage.tsx     # Eye-friendly focus clock + bead animation
│       │   │   ├── useFocusGuard.ts      # 15s visibilitychange grace + WakeLock hook
│       │   │   └── SubmitCheckinModal.tsx# Photo upload / reflection + instant bead drop celebration
│       │   ├── beads/
│       │   │   ├── BeadCanvasPage.tsx    # Bead pouch + pattern switcher + gallery tab
│       │   │   ├── PixelBoard.tsx        # Interactive click/tap Perler bead grid
│       │   │   └── GalleryView.tsx       # Completed artworks wall
│       │   └── wishes/
│       │       ├── ChildWishlistPage.tsx # Wish tabs + pin + 1-tap redeem
│       │       └── CreateWishModal.tsx   # Child submits wish + optional image
│       └── parent/
│           ├── ParentAuthGate.tsx        # PIN gate + AndroidParentBridge handshake
│           ├── ParentLayout.tsx          # Tabs: 实时看板 / 验收与心愿 / 任务管理
│           ├── LiveDashboardPage.tsx     # Live child status card + praise/nudge + quick reschedule
│           ├── ReviewQueuePage.tsx       # Photo lightbox + approve(+praise) / rework with reason
│           ├── TaskManagePage.tsx        # Ad-hoc + daily-repeating task CRUD
│           └── ParentWishPage.tsx        # Review/price/return wishes + confirm redemption
├── android-parent/
│   ├── settings.gradle.kts & build.gradle.kts & gradle/wrapper/*
│   ├── Dockerfile.apk                    # Self-contained JDK17 + Android SDK APK builder
│   └── app/
│       ├── build.gradle.kts
│       └── src/
│           ├── main/
│           │   ├── AndroidManifest.xml
│           │   └── java/com/doudou/parent/
│           │       ├── ServerConfig.kt       # Runtime URL + WS URL normalization + token storage
│           │       ├── NotificationHelper.kt # High-priority heads-up channels + event formatting
│           │       ├── RealtimeService.kt    # ForegroundService + OkHttp WS reconnect + alerts
│           │       ├── ParentJsBridge.kt     # WebView -> native auth token sync
│           │       ├── MainActivity.kt       # Fullscreen WebView + file chooser + toolbar settings
│           │       └── SettingsActivity.kt   # Edit Server URL + Xiaomi battery/autostart shortcut
│           └── test/java/com/doudou/parent/
│               └── ServerConfigTest.kt
├── deploy/
│   ├── Dockerfile                        # Multi-stage Node 22 server + built web/dist
│   ├── docker-compose.yml                # App + Caddy + persistent /data volume
│   ├── Caddyfile.http                    # Dec 31 transition: non-standard :8080 HTTP
│   ├── Caddyfile.https                   # Post-ICP: replace domain -> automatic Let's Encrypt HTTPS
│   ├── backup.sh                         # SQLite online backup + uploads archive
│   └── README-deploy.md                  # Step-by-step Tencent Cloud & Xiaomi install guide
└── scripts/
    └── build-apk.sh                      # Builds android-parent APK via Docker (no Android Studio needed)
```

---

### Task 1: Workspace Scaffold, SQLite Schema & Single-Family PIN Auth

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `shared/package.json`, `shared/src/types.ts`, `server/package.json`, `server/tsconfig.json`, `server/src/config.ts`, `server/src/db/schema.ts`, `server/src/db/client.ts`, `server/src/auth/pinAuth.ts`, `server/src/auth/authRoutes.ts`, `server/src/app.ts`
- Test: `server/tests/auth.test.ts`

**Interfaces:**
- Consumes: none (foundation task).
- Produces:
  - `shared/src/types.ts`: canonical union types (`VerificationType`, `FocusMode`, `TimingSemantic`, `TaskStatus`, `WishStatus`, `RealtimeEventType`) and DTO interfaces (`TaskInstanceDTO`, `TaskTemplateDTO`, `FocusSessionDTO`, `BeadWalletDTO`, `CanvasProgressDTO`, `WishDTO`, `LiveStatusDTO`, `RealtimeEvent`).
  - `createDb(dbPath: string): Database.Database` (applies WAL mode + full DDL for `app_settings`, `parent_sessions`, `task_templates`, `task_instances`, `focus_sessions`, `bead_ledger`, `canvas_progress`, `wishes`, `push_subscriptions`, `interaction_events`).
  - `createPinAuth(db: Database.Database, defaultPin: string)` returning `{ verifyPin(pin: string, deviceLabel: string): { token: string } | null, validateToken(token: string): boolean, requireParent(req, res, next): void }`.
  - `createApp(deps: AppDeps): Express` (injectable DB & clock for deterministic testing).

- [ ] **Step 1: Initialize monorepo workspace & install backend/shared dependencies**

Create `/Users/tenghuan/.gemini/antigravity/scratch/doudou-quest` with git initialized (`git init`), `package.json` workspaces (`shared`, `server`, `web`), `tsconfig.base.json`, `shared/src/types.ts` containing all canonical enums & DTOs, and `server/package.json` (`express`, `better-sqlite3`, `ws`, `web-push`, `multer`, `vitest`, `supertest`, `typescript`, `tsx`, `@types/*`). Run `npm install`.

- [ ] **Step 2: Write the failing auth & schema test in `server/tests/auth.test.ts`**

```ts
describe('Single-family PIN auth & DB schema', () => {
  it('allows child endpoints without login and rejects parent routes without valid token', async () => {
    const res = await request(app).get('/api/auth/parent-check');
    expect(res.status).toBe(401);
  });

  it('issues distinct session tokens for two parent devices with correct PIN and rejects wrong PIN', async () => {
    const bad = await request(app).post('/api/auth/parent-login').send({ pin: '0000', deviceLabel: '妈妈小米' });
    expect(bad.status).toBe(401);
    const mom = await request(app).post('/api/auth/parent-login').send({ pin: '2026', deviceLabel: '妈妈小米' });
    const dad = await request(app).post('/api/auth/parent-login').send({ pin: '2026', deviceLabel: '爸爸手机' });
    expect(mom.status).toBe(200);
    expect(dad.status).toBe(200);
    expect(mom.body.token).not.toBe(dad.body.token);
    const ok = await request(app).get('/api/auth/parent-check').set('Authorization', `Bearer ${mom.body.token}`);
    expect(ok.status).toBe(200);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm --workspace=server test -- tests/auth.test.ts`
Expected: FAIL (modules not created yet).

- [ ] **Step 4: Implement `config.ts`, `db/schema.ts`, `db/client.ts`, `auth/pinAuth.ts`, `auth/authRoutes.ts`, and `app.ts`**

Implement SQLite DDL with WAL mode and foreign keys enabled; hash stored PIN with Node `crypto.scryptSync` (default from `PARENT_PIN` env or `'2026'`); generate 32-byte hex bearer tokens persisted in `parent_sessions`; expose `POST /api/auth/parent-login`, `GET /api/auth/parent-check` (guarded by `requireParent`), and `GET /api/health`.

- [ ] **Step 5: Run test to verify it passes**

Run: `npm --workspace=server test -- tests/auth.test.ts`
Expected: PASS (all tests green).

- [ ] **Step 6: Commit**

```bash
git add .
git commit -m "feat: scaffold monorepo, sqlite schema, and single-family parent PIN auth"
```

---

### Task 2: Task Templates, Ad-hoc Dispatch & Child Self-Scheduling (30-Min Lock)

**Files:**
- Create: `server/src/tasks/scheduleRules.ts`, `server/src/tasks/taskService.ts`, `server/src/tasks/taskRoutes.ts`
- Modify: `server/src/app.ts` (mount `/api/tasks` & `/api/templates`)
- Test: `server/tests/tasks.test.ts`

**Interfaces:**
- Consumes: `createDb`, `requireParent`, canonical types in `shared/src/types.ts`.
- Produces:
  - `getShanghaiDateStr(now: Date): string` (`YYYY-MM-DD` in `Asia/Shanghai`) and `parseShanghaiDateTime(dateStr: string, hhmm: string): Date`.
  - `computeDefaultPlannedStart(latestDeadlineIso: string, estimatedMinutes: number): string` (`latestDeadline - estimatedMinutes - 60 min`).
  - `evaluateChildReschedule(task: TaskRow, newPlannedStartIso: string, now: Date): { allowed: boolean; reason?: string; onTimeBonusEligible: boolean }`.
  - `TaskService`: `createTemplate(input)`, `listTemplates()`, `toggleTemplate(id, active)`, `deleteTemplate(id)`, `createAdhocTask(input, now)`, `listTodayTasks(dateStr)`, `childRescheduleTask(id, newPlannedStartIso, sortOrder, now)`, `parentRescheduleTask(id, newPlannedStartIso, newDeadlineIso)`, `ensureDailyInstances(dateStr)`.

- [ ] **Step 1: Write failing tests in `server/tests/tasks.test.ts` (includes Review Focus #1)**

```ts
describe('Task creation & child 30-min reschedule lock', () => {
  it('derives default plannedStartAt as latestDeadline - estimatedMinutes - 60min when omitted', () => { ... });

  it('allows child to freely move plannedStartAt earlier or later when > 30 min before start, keeping bonus', () => { ... });

  it('blocks child from moving plannedStartAt past latestDeadline (400)', () => { ... });

  it('within 30 min of plannedStartAt: moving earlier keeps onTimeBonusEligible=true, postponing sets onTimeBonusEligible=false', () => { ... });

  it('allows parent reschedule override within 30 min while preserving onTimeBonusEligible=true', () => { ... });

  it('creates daily repeating template and instantiates today task immediately without duplicates', () => { ... });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=server test -- tests/tasks.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `scheduleRules.ts`, `taskService.ts`, `taskRoutes.ts` and mount in `app.ts`**

Pin exact 30-minute boundary (`LOCK_WINDOW_MS = 30 * 60 * 1000`):
- Reject if `newStart > latestDeadline`.
- If `now >= currentPlannedStart - LOCK_WINDOW_MS` and `newStart > currentPlannedStart`: allow time update so the child isn't trapped, **but** set `on_time_bonus_eligible = 0`.
- If `newStart <= currentPlannedStart`: keep existing `on_time_bonus_eligible`.
- Expose parent routes (`POST /api/tasks`, `PATCH /api/tasks/:id/parent-reschedule`, `POST/GET/PATCH/DELETE /api/templates`) behind `requireParent`, and child routes (`GET /api/tasks/today`, `PATCH /api/tasks/:id/child-schedule`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --workspace=server test -- tests/tasks.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/tasks server/src/app.ts server/tests/tasks.test.ts
git commit -m "feat: add task templates, ad-hoc dispatch, and 30-min schedule lock"
```

---

### Task 3: Anti-Procrastination Decay, 3-Min Buffer & Dual Focus Session Engine

**Files:**
- Create: `server/src/focus/rewardCalc.ts`, `server/src/focus/focusService.ts`, `server/src/focus/focusRoutes.ts`
- Modify: `server/src/app.ts` (mount focus routes)
- Test: `server/tests/focus.test.ts`

**Interfaces:**
- Consumes: `TaskService`, `Database`, `RealtimeEventEmitter` (optional hook callback for emitting WS events).
- Produces:
  - `calculateOnTimeRareBeads(plannedStartIso: string, actualStartIso: string, eligible: boolean): number` (`<=5m` → `2`; `>5m && <=15m` → `1`; `>15m` or `!eligible` → `0`).
  - `calculateTaskReward(baseBeads: number, onTimeRare: number, unbrokenFocus: boolean): { baseBeads: number; rareBeads: number; wishPoints: number }` (`wishPoints = baseBeads * 1 + rareBeads * 2`, unbroken adds `+1` rare bead).
  - `FocusService`: `activateBuffer(taskId, now)` (enforces max 1 use, sets `buffer_expires_at = now + 3min`, status `'buffer_active'`), `startFocus(taskId, now)` (computes & locks `on_time_rare_beads`, status `'focusing'`), `reportLeave(taskId, awaySeconds, now)` (for `desktop_companion`: `<=15s` is no-op; `>15s` pauses timer, sets `unbroken_focus = 0`, status `'focus_paused'`; for `offscreen_timer`: strictly no-op!), `resumeFocus(taskId, now)`, `getFocusElapsedSeconds(taskId, now)`, `canSubmitFocus(taskId, now)` (`deliverable`: always `true` once started; `duration_target`: `elapsedSeconds >= estimatedMinutes * 60 - 60`).

- [ ] **Step 1: Write failing tests in `server/tests/focus.test.ts` (includes Review Focus #3)**

```ts
describe('Anti-procrastination decay, 3-min buffer, and dual focus engine', () => {
  it('awards +2 rare beads within +5m, +1 within +15m, 0 after +15m, and always keeps base beads', () => { ... });

  it('allows activating "再看 3 分钟收尾" buffer exactly once per task and rejects a second attempt with 409', () => { ... });

  it('desktop_companion: leaving for 10s keeps focusing & unbroken bonus; leaving for 16s pauses, drops bonus, and emits focus_interrupted', () => { ... });

  it('offscreen_timer: reporting screen lock / leave never pauses timer or drops unbroken bonus', () => { ... });

  it('deliverable allows early submit & overtime count-up; duration_target blocks submit until within 60s of target', () => { ... });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=server test -- tests/focus.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `rewardCalc.ts`, `focusService.ts`, `focusRoutes.ts` and mount in `app.ts`**

Expose `POST /api/tasks/:id/buffer`, `POST /api/tasks/:id/focus/start`, `POST /api/tasks/:id/focus/leave`, `POST /api/tasks/:id/focus/resume`. Track active focus segments in `focus_sessions` so total elapsed time excludes paused intervals in `desktop_companion` mode while running continuously from start timestamp in `offscreen_timer` mode.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --workspace=server test -- tests/focus.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/focus server/src/app.ts server/tests/focus.test.ts
git commit -m "feat: implement anti-procrastination decay, 3-min buffer, and dual focus engine"
```

---

### Task 4: Unified Bead Economy, Perler-Bead Canvas (8 Patterns) & Tiered Verification / Idempotent Rework

**Files:**
- Create: `server/src/beads/patterns.ts`, `server/src/beads/beadWallet.ts`, `server/src/beads/beadCanvasService.ts`, `server/src/beads/beadRoutes.ts`, `server/src/verification/uploadMiddleware.ts`, `server/src/verification/verificationService.ts`, `server/src/verification/verificationRoutes.ts`
- Modify: `server/src/app.ts` (mount `/api/beads`, verification routes, and `/uploads` static serving)
- Test: `server/tests/verification-beads.test.ts`

**Interfaces:**
- Consumes: `FocusService`, `calculateTaskReward`, `requireParent`, `Database`.
- Produces:
  - `CURATED_PATTERNS`: 8 distinct 10×10–14×14 pixel-art definitions (`cat-paw`, `strawberry-cake`, `shiba-inu`, `rainbow-cloud`, `bunny`, `matcha-pudding`, `sakura`, `star-whale`) with low-saturation macaron color palettes and exact total cell counts.
  - `BeadWallet`: `creditTaskReward(taskId, baseBeads, rareBeads, reason)` (idempotent per `taskId + reason`!), `rollbackTaskWishPoints(taskId)` (subtracts only that task's pre-credited wish points, clamped `>= 0`, never negative, leaves unplaced/placed canvas beads untouched), `restoreTaskWishPoints(taskId)` (restores exact rolled-back points on rework resubmission without granting duplicate canvas beads), `creditPraiseBead(taskId)` (`+1` rare bead = `+1` sparkle canvas bead + `+2` wish points), `debitWishPoints(wishId, points)`, `getWallet(): BeadWalletDTO`.
  - `BeadCanvasService`: `getCanvasState()`, `selectPattern(patternId)`, `placeBeads(cells: Array<{ x: number; y: number; sparkle?: boolean }>)` (consumes unplaced pouch beads, marks pattern completed into gallery when all non-empty cells filled, never touches `wishPoints`).
  - `VerificationService`: `submitTask(taskId, { note?, imageUrl? }, now)` (idempotent; enforces `canSubmitFocus` for focus tasks; `quality_review` requires photo, sets `'submitted_precredited'`, immediately pre-credits beads; `habit_checkin` sets `'completed'` immediately; `screen_time_screenshot` requires screenshot, sets `'submitted_precredited'` or `'completed'` per task config), `parentApproveTask(taskId, { praise?, message? })`, `parentReworkTask(taskId, reason)` (sets `'rework_required'`, rolls back wish points), `parentPraise(taskId, message)` / `parentNudge(taskId, message)`.

- [ ] **Step 1: Write failing tests in `server/tests/verification-beads.test.ts` (includes Review Focus #2)**

```ts
describe('Unified bead wallet, Perler canvas, and idempotent verification/rework', () => {
  it('credits 1 base bead = 1 wish point and 1 rare bead = 2 wish points, and placing beads on canvas does not deduct wish points', () => { ... });

  it('quality_review submit immediately pre-credits beads; double-submit is idempotent and does not double-credit', () => { ... });

  it('parent rework rolls back wish points (never < 0), keeps canvas beads safe, and resubmission approval restores credit without granting duplicate beads', () => { ... });

  it('habit_checkin auto-completes immediately after target duration; screen_time_screenshot accepts evening screenshot', () => { ... });

  it('completing all pixels of a pattern moves artwork into gallery and allows starting the next pattern', () => { ... });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=server test -- tests/verification-beads.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `patterns.ts`, `beadWallet.ts`, `beadCanvasService.ts`, `beadRoutes.ts`, `uploadMiddleware.ts`, `verificationService.ts`, `verificationRoutes.ts`**

Ensure `multer` restricts uploads to `image/jpeg`, `image/png`, `image/webp` (`<= 5 MB`), generates UUID filenames under `${DATA_DIR}/uploads`. Use SQLite transactions (`db.transaction(...)`) around every wallet + task status mutation so partial failures cannot corrupt points.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --workspace=server test -- tests/verification-beads.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/beads server/src/verification server/src/app.ts server/tests/verification-beads.test.ts
git commit -m "feat: add Perler-bead wallet/canvas and tiered verification with idempotent rework"
```

---

### Task 5: Child Wishlist Lifecycle, Real-Time WebSocket Hub, Web Push & `Asia/Shanghai` Midnight Rollover

**Files:**
- Create: `server/src/wishes/wishService.ts`, `server/src/wishes/wishRoutes.ts`, `server/src/realtime/wsHub.ts`, `server/src/realtime/webPush.ts`, `server/src/realtime/rollover.ts`, `server/src/realtime/scheduler.ts`, `server/src/index.ts`
- Modify: `server/src/app.ts` (wire `wsHub`, `wishRoutes`, push subscription route `/api/push/subscribe`, live status route `/api/status/live`)
- Test: `server/tests/wishes-realtime.test.ts`

**Interfaces:**
- Consumes: `BeadWallet`, `TaskService`, `FocusService`, `requireParent`, `getShanghaiDateStr`.
- Produces:
  - `WishService`: `createWish(input)` (child submits title, note, optional imageUrl -> `'pending_review'`), `parentReviewWish(id, { action: 'approve' | 'return', costPoints?, parentNote? })`, `childPinWish(id)` (pins one `'approved'` wish), `childRequestRedeem(id)` (checks balance, calls `debitWishPoints`, sets `'redeem_requested'`), `parentFulfillWish(id)` (sets `'fulfilled'`), `listWishes()`.
  - `WsHub`: `attach(httpServer)`, `broadcast(event: RealtimeEvent)` (pushes to child & authenticated parent WebSockets), `getLiveStatus(now): LiveStatusDTO`.
  - `WebPushService`: `saveSubscription(role, sub)`, `sendToChild(payload)` (safe no-op when no subscriptions or VAPID not configured; auto-prunes 410 Gone endpoints).
  - `runMidnightRollover(db, now)` (idempotent for `getShanghaiDateStr(now)`: archives prior-day unfinished regular tasks as `'missed'`, leaves `'rework_required'` tasks intact as carryover items for child's top "待补充" banner, instantiates active daily-repeating templates for the new date).
  - `Scheduler`: `tick(now)` (emits idempotent `task_prewarning` at `T-10m`, `task_overdue` at `T+grace`, `task_buffer_expired` when 3m buffer ends, `focus_target_reached` for completed `offscreen_timer` tasks, and invokes `runMidnightRollover`).

- [ ] **Step 1: Write failing tests in `server/tests/wishes-realtime.test.ts` (includes Review Focus #4)**

```ts
describe('Wishlist lifecycle, scheduler, and Asia/Shanghai midnight rollover', () => {
  it('completes full wishlist flow: child creates -> parent approves & prices -> child pins -> child redeems (deducts points) -> parent fulfills', () => { ... });

  it('blocks redemption when wish points are insufficient', () => { ... });

  it('midnight rollover at 00:01 Asia/Shanghai archives unfinished regular tasks as missed, preserves rework_required tasks, and is idempotent on repeat run', () => { ... });

  it('scheduler fires T-10 prewarning, T+10 overdue, and 3-min buffer expiry each exactly once and broadcasts live events', () => { ... });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=server test -- tests/wishes-realtime.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `wishService.ts`, `wishRoutes.ts`, `wsHub.ts`, `webPush.ts`, `rollover.ts`, `scheduler.ts`, and `index.ts`**

Track fired alert flags per task (`prewarn_sent_at`, `overdue_sent_at`, `buffer_expired_sent_at`, `offscreen_done_sent_at`) so the 15s tick loop never double-notifies across restarts. Validate parent WebSocket connections against `validateToken`. Auto-generate & persist VAPID keys in `app_settings` on first boot if not provided via env.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --workspace=server test`
Expected: PASS (entire backend test suite green).

- [ ] **Step 5: Commit**

```bash
git add server/src/wishes server/src/realtime server/src/index.ts server/src/app.ts server/tests/wishes-realtime.test.ts
git commit -m "feat: add wishlist lifecycle, WebSocket hub, Web Push, and Asia/Shanghai rollover"
```

---

### Task 6: Web PWA Foundation, Image Compression & HTTP Transition Graceful Degradation

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, `web/public/manifest.json`, `web/public/sw.js`, `web/public/icons/icon-192.png`, `web/public/icons/icon-512.png`, `web/src/index.css`, `web/src/lib/api.ts`, `web/src/lib/wsClient.ts`, `web/src/lib/imageCompress.ts`, `web/src/lib/pwaSupport.ts`, `web/src/main.tsx`, `web/src/App.tsx`
- Test: `web/src/lib/pwaSupport.test.ts`

**Interfaces:**
- Consumes: backend REST `/api/*`, WebSocket `/ws`, `shared/src/types.ts`.
- Produces:
  - `api` typed client (`getTodayTasks`, `rescheduleChildTask`, `startFocus`, `activateBuffer`, `reportFocusLeave`, `resumeFocus`, `submitTask`, `getBeadState`, `placeBeads`, `selectPattern`, `getWishes`, `createWish`, `pinWish`, `redeemWish`, plus parent endpoints with `Authorization: Bearer <token>`).
  - `createWsClient(role: 'child' | 'parent', token?: string)` with automatic exponential-backoff reconnect & typed listeners.
  - `compressImage(file: File, maxDim = 1280, quality = 0.78): Promise<Blob>`.
  - `getPwaCapabilities(win?: WindowLike): { isSecureContext: boolean; canPush: boolean; canWakeLock: boolean; isStandalone: boolean; statusHint: string }`, `subscribeChildPush(): Promise<{ ok: boolean; reason?: string }>`, `acquireWakeLock(): Promise<() => void>` (returns safe no-op release function when unsupported or HTTP!).

- [ ] **Step 1: Scaffold `web/` with Vite + React 19 + Tailwind CSS 4 + Vitest (`jsdom`, `@testing-library/react`)**

Configure Vite dev proxy (`/api`, `/uploads`, `/ws` → `http://localhost:3000`) and Tailwind custom low-saturation macaron palette tokens (`cream`, `blush`, `mint`, `lavender`, `ink`, `amber-soft`).

- [ ] **Step 2: Write failing graceful-degradation test in `web/src/lib/pwaSupport.test.ts` (includes Review Focus #5 — iPad HTTP half)**

```ts
describe('PWA graceful degradation under HTTP transition', () => {
  it('reports push/wakeLock unavailable without throwing when isSecureContext is false (HTTP)', async () => {
    const caps = getPwaCapabilities({ isSecureContext: false, navigator: {} } as any);
    expect(caps.canPush).toBe(false);
    expect(caps.canWakeLock).toBe(false);
    expect(caps.statusHint).toContain('HTTPS');
    const release = await acquireWakeLock({ isSecureContext: false, navigator: {} } as any);
    expect(() => release()).not.toThrow();
  });

  it('reports push & wakeLock available when isSecureContext is true with PushManager and wakeLock', () => { ... });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm --workspace=web test -- src/lib/pwaSupport.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement `manifest.json`, `sw.js`, `api.ts`, `wsClient.ts`, `imageCompress.ts`, `pwaSupport.ts`, and router shell in `App.tsx`**

Ensure `manifest.json` sets `"display": "standalone"`, `"start_url": "/child"`, `"name": "拼豆计划"`. Implement `sw.js` `push` event (displays notification with title/body/tag) and `notificationclick` (focuses or opens `/child`). Ensure `subscribeChildPush()` is only invoked from a user button click (iPadOS user-gesture requirement).

- [ ] **Step 5: Run test to verify it passes**

Run: `npm --workspace=web test -- src/lib/pwaSupport.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add web/
git commit -m "feat: scaffold React PWA shell, SW push handler, and HTTP graceful degradation"
```

---

### Task 7: Child UI — Today's Plan, Self-Scheduling & Anti-Procrastination Buffer

**Files:**
- Create: `web/src/child/ChildLayout.tsx`, `web/src/child/PinnedWishBanner.tsx`, `web/src/child/TodayPlanPage.tsx`, `web/src/child/ScheduleEditorModal.tsx`, `web/src/child/BufferPromptCard.tsx`
- Modify: `web/src/App.tsx` (wire `/child` route)
- Test: `web/src/child/TodayPlanPage.test.tsx`

**Interfaces:**
- Consumes: `api`, `createWsClient`, `getPwaCapabilities`, `subscribeChildPush`, `TaskInstanceDTO`, `WishDTO`.
- Produces: Complete Child Today screen with live updates on `task_prewarning`, `task_overdue`, `parent_nudge`, `parent_praise`, `task_rework_required`.

- [ ] **Step 1: Write failing UI tests in `web/src/child/TodayPlanPage.test.tsx`**

```tsx
describe('Child TodayPlanPage', () => {
  it('renders pinned wish progress bar and places overnight rework_required task in top 待补充 section', async () => { ... });

  it('shows live rare-bead decay badge and opens BufferPromptCard with "立刻开始" and one-time "再看 3 分钟收尾" when overdue', async () => { ... });

  it('warns inside ScheduleEditorModal when postponing within 30 min that on-time bonus will be forfeited', async () => { ... });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=web test -- src/child/TodayPlanPage.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `ChildLayout.tsx`, `PinnedWishBanner.tsx`, `TodayPlanPage.tsx`, `ScheduleEditorModal.tsx`, `BufferPromptCard.tsx`**

Design for iPad landscape & portrait (`max-w-4xl mx-auto`, generous touch targets, soft macaron card accents, warm non-patronizing Chinese copy). Include a subtle top-right settings button for enabling iPad Push (or viewing HTTP transition notice) and "添加到主屏幕" 2-step guide. Show warm toast banners when parent sends praise (`+1 闪光豆`) or gentle nudge.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --workspace=web test -- src/child/TodayPlanPage.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/child web/src/App.tsx
git commit -m "feat: build child Today plan, self-scheduling modal, and anti-procrastination buffer UI"
```

---

### Task 8: Child UI — Dual Focus Timer, 15s Leave Guard & Instant Bead-Drop Check-In

**Files:**
- Create: `web/src/child/focus/useFocusGuard.ts`, `web/src/child/focus/FocusModePage.tsx`, `web/src/child/focus/SubmitCheckinModal.tsx`
- Modify: `web/src/App.tsx` (wire `/child/focus/:taskId`)
- Test: `web/src/child/focus/FocusModePage.test.tsx`

**Interfaces:**
- Consumes: `api.startFocus`, `api.reportFocusLeave`, `api.resumeFocus`, `api.submitTask`, `acquireWakeLock`, `compressImage`.
- Produces:
  - `useFocusGuard({ taskId, focusMode, active, onInterrupted })`: manages `acquireWakeLock()` for `desktop_companion`, tracks `document.visibilityState === 'hidden'` duration, ignores `<= 15s` leaves, calls `reportFocusLeave` when `> 15s`, and is completely inactive for `offscreen_timer`.
  - Full-screen eye-friendly focus page & check-in/photo submit modal with immediate bead-drop feedback.

- [ ] **Step 1: Write failing tests in `web/src/child/focus/FocusModePage.test.tsx` (includes Review Focus #3 — UI half)**

```tsx
describe('FocusModePage & useFocusGuard', () => {
  it('desktop_companion: ignores <15s visibility hidden and calls reportFocusLeave when hidden >15s', async () => { ... });

  it('offscreen_timer: displays "可锁屏去锻炼" hint and does not call reportFocusLeave when page hides', async () => { ... });

  it('deliverable task enables "写完了去拍照提交" immediately; duration_target disables submit until within 60s of goal', async () => { ... });

  it('shows immediate bead-drop reward celebration and link to Perler bead canvas upon photo submission', async () => { ... });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=web test -- src/child/focus/FocusModePage.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `useFocusGuard.ts`, `FocusModePage.tsx`, and `SubmitCheckinModal.tsx`**

Use calm warm dark/slate desk-clock aesthetics so leaving the iPad upright on the desk during homework feels stylish, not glaring. Display overtime count-up cleanly (`已超预计时长 +03:12，继续保持专注`). For `screen_time_screenshot` tasks, provide a direct 1-tap evening screenshot upload flow without forcing a focus countdown.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --workspace=web test -- src/child/focus/FocusModePage.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/child/focus web/src/App.tsx
git commit -m "feat: build child dual focus timer, 15s leave guard, and instant bead-drop submission"
```

---

### Task 9: Child UI — Interactive Perler-Bead Pixel Canvas, Gallery & Child Wishlist

**Files:**
- Create: `web/src/child/beads/PixelBoard.tsx`, `web/src/child/beads/GalleryView.tsx`, `web/src/child/beads/BeadCanvasPage.tsx`, `web/src/child/wishes/CreateWishModal.tsx`, `web/src/child/wishes/ChildWishlistPage.tsx`
- Modify: `web/src/App.tsx` (wire `/child/beads` and `/child/wishes`)
- Test: `web/src/child/beads-wishes.test.tsx`

**Interfaces:**
- Consumes: `api.getBeadState`, `api.selectPattern`, `api.placeBeads`, `api.getWishes`, `api.createWish`, `api.pinWish`, `api.redeemWish`, `compressImage`.
- Produces: Interactive Perler-bead crafting board (with hollow-peg aesthetic, subtle sparkle ring for rare beads, 1-tap "一键帮我填 N 颗" convenience option so placing 6 beads takes ~10 seconds and never traps screen time), completed gallery wall, and child-initiated wishlist screen.

- [ ] **Step 1: Write failing tests in `web/src/child/beads-wishes.test.tsx`**

```tsx
describe('Perler-bead canvas and child wishlist UI', () => {
  it('renders pegboard cells, places available beads on click, and updates remaining pouch count without changing wish points', async () => { ... });

  it('lets child create a new wish with title/note and shows it in 待审核 list', async () => { ... });

  it('lets child pin an approved wish and request redemption once wishPoints >= costPoints', async () => { ... });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=web test -- src/child/beads-wishes.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `PixelBoard.tsx`, `GalleryView.tsx`, `BeadCanvasPage.tsx`, `CreateWishModal.tsx`, `ChildWishlistPage.tsx`**

Render realistic Perler-bead pegboard circles (unfilled pegs show faint target color ring; placed beads show glossy bead center hole; rare/sparkle beads show subtle shimmer badge). Keep interactions crisp and 10–30s friendly.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --workspace=web test -- src/child/beads-wishes.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/child/beads web/src/child/wishes web/src/App.tsx web/src/child/beads-wishes.test.tsx
git commit -m "feat: add interactive Perler-bead pixel canvas, gallery, and child wishlist UI"
```

---

### Task 10: Parent UI — Live Status Dashboard, Tiered Photo Review, Task Dispatch & Wish Approval

**Files:**
- Create: `web/src/parent/ParentAuthGate.tsx`, `web/src/parent/ParentLayout.tsx`, `web/src/parent/LiveDashboardPage.tsx`, `web/src/parent/ReviewQueuePage.tsx`, `web/src/parent/TaskManagePage.tsx`, `web/src/parent/ParentWishPage.tsx`
- Modify: `web/src/App.tsx` (wire `/parent/*` routes)
- Test: `web/src/parent/ParentPages.test.tsx`

**Interfaces:**
- Consumes: `api` parent endpoints, `createWsClient('parent', token)`, optional `window.AndroidParentBridge?.onAuthToken(token: string)`.
- Produces: Complete Xiaomi-portrait-optimized Parent UI (PIN auth gate -> Live Dashboard with 1-tap praise/nudge/reschedule -> Photo Review Queue with full-screen lightbox Approve/Rework -> Task CRUD -> Wishlist pricing/approval/fulfillment).

- [ ] **Step 1: Write failing tests in `web/src/parent/ParentPages.test.tsx`**

```tsx
describe('Parent UI workflows', () => {
  it('blocks parent routes behind PIN gate, persists token, and notifies AndroidParentBridge on login', async () => { ... });

  it('LiveDashboardPage displays real-time child focusing/buffer status and sends 1-tap praise and gentle nudge', async () => { ... });

  it('ReviewQueuePage lets parent approve with bonus praise bead or reject to rework with required reason', async () => { ... });

  it('ParentWishPage lets parent price & approve a child wish and mark a redeem request fulfilled', async () => { ... });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=web test -- src/parent/ParentPages.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement all 6 parent UI files and mount under `/parent` in `App.tsx`**

Design for single-hand portrait Xiaomi phone usage (`min-h-[44px]` touch buttons, instant live status header, clean photo modal zoom, preset warm encouragement chips like `"准点开动太棒了！"` / `"专注力在线👍"`).

- [ ] **Step 4: Run test & full web build to verify everything passes**

Run: `npm --workspace=web test && npm --workspace=web run build`
Expected: All Vitest tests PASS and `web/dist/` builds with zero TypeScript errors.

- [ ] **Step 5: Commit**

```bash
git add web/src/parent web/src/App.tsx
git commit -m "feat: implement parent live dashboard, photo review, task management, and wish approval UI"
```

---

### Task 11: Xiaomi Parent Android APK Shell (`android-parent/`) & Tencent Cloud Dual-Mode Deployment (`deploy/`)

**Files:**
- Create: `android-parent/settings.gradle.kts`, `android-parent/build.gradle.kts`, `android-parent/app/build.gradle.kts`, `android-parent/app/src/main/AndroidManifest.xml`, `android-parent/app/src/main/java/com/doudou/parent/ServerConfig.kt`, `android-parent/app/src/main/java/com/doudou/parent/NotificationHelper.kt`, `android-parent/app/src/main/java/com/doudou/parent/RealtimeService.kt`, `android-parent/app/src/main/java/com/doudou/parent/ParentJsBridge.kt`, `android-parent/app/src/main/java/com/doudou/parent/MainActivity.kt`, `android-parent/app/src/main/java/com/doudou/parent/SettingsActivity.kt`, `android-parent/app/src/test/java/com/doudou/parent/ServerConfigTest.kt`, `android-parent/Dockerfile.apk`, `scripts/build-apk.sh`, `deploy/Dockerfile`, `deploy/docker-compose.yml`, `deploy/Caddyfile.http`, `deploy/Caddyfile.https`, `deploy/backup.sh`, `deploy/README-deploy.md`
- Test: `android-parent/app/src/test/java/com/doudou/parent/ServerConfigTest.kt` + Docker APK build + Docker server smoke test

**Interfaces:**
- Consumes: Backend `/parent` Web UI, `/ws?role=parent&token=...`, `RealtimeEvent` JSON schema, `window.AndroidParentBridge.onAuthToken(token)`.
- Produces:
  - Installable signed debug/release Xiaomi APK (`dist/doudou-parent.apk`) with runtime Server URL switch (`http://IP:8080` → `https://domain` with zero reinstall!), Foreground Service WebSocket keep-alive, high-priority heads-up notifications for `task_submitted`, `task_overdue`, `task_buffer_started`, `focus_interrupted`, `wish_created`, `wish_redeem_requested`, and 1-tap Xiaomi battery-optimization / autostart settings shortcut.
  - Tencent Cloud single-host Docker Compose bundle with `Caddyfile.http` (Dec 31 transition) and `Caddyfile.https` (post-ICP 5-min HTTPS upgrade) + `backup.sh`.

- [ ] **Step 1: Write Kotlin unit tests in `android-parent/app/src/test/java/com/doudou/parent/ServerConfigTest.kt` (includes Review Focus #5 — Xiaomi APK half)**

Test `ServerConfig.normalizeBaseUrl()` and `ServerConfig.toWebSocketUrl(baseUrl, token)`:
- `"1.2.3.4:8080"` → `"http://1.2.3.4:8080"` and `"ws://1.2.3.4:8080/ws?role=parent&token=abc"`
- `"https://doudou.example.com/"` → `"https://doudou.example.com"` and `"wss://doudou.example.com/ws?role=parent&token=abc"`
- Rejects blank/invalid URLs.

- [ ] **Step 2: Implement the 6 Kotlin files, `AndroidManifest.xml` (with `usesCleartextTraffic="true"` so HTTP transition works seamlessly on Xiaomi!), `Dockerfile.apk`, and `scripts/build-apk.sh`**

Key Android details:
- `RealtimeService`: `START_STICKY` foreground service (`foregroundServiceType="dataSync"`), OkHttp WebSocket with 3s→30s exponential backoff reconnect, restarts immediately when `SettingsActivity` saves a new Server URL.
- `MainActivity`: WebView with DOM storage, file chooser (`onShowFileChooser`), JS interface `"AndroidParentBridge"`, and top gear button opening `SettingsActivity`.
- `SettingsActivity`: Server URL input + "去关闭小米省电限制" button (`Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`) + "小米自启动设置" intent with graceful fallback to App Details.

- [ ] **Step 3: Build & test the Android APK inside Docker (`scripts/build-apk.sh`)**

Run: `bash scripts/build-apk.sh`
Expected: Gradle Kotlin unit tests (`ServerConfigTest`) PASS and output APK is written to `dist/doudou-parent.apk` (non-empty `.apk`).

- [ ] **Step 4: Create `deploy/` files (`Dockerfile`, `docker-compose.yml`, `Caddyfile.http`, `Caddyfile.https`, `backup.sh`, `README-deploy.md`)**

`deploy/Dockerfile` compiles `shared`, `web` (`web/dist`), and `server` into a slim `node:22-bookworm-slim` image exposing port `3000` with persistent `/data` volume. `deploy/README-deploy.md` gives exact copy-paste steps for: (1) Dec 31 HTTP deploy on Mainland Tencent Cloud, (2) installing `doudou-parent.apk` on Xiaomi & disabling battery killer, (3) adding to iPad Home Screen, and (4) 5-minute swap to `Caddyfile.https` once ICP filing completes.

- [ ] **Step 5: Verify full Docker build & end-to-end health smoke test**

Run: `docker build -f deploy/Dockerfile -t doudou-quest:local . && docker run --rm -d -p 18080:3000 -e PARENT_PIN=2026 --name dq-smoke doudou-quest:local && sleep 2 && curl -sf http://localhost:18080/api/health && docker stop dq-smoke`
Expected: HTTP 200 `{"ok":true}` from built container serving both API and built `web/dist`.

- [ ] **Step 6: Commit**

```bash
git add android-parent/ deploy/ scripts/
git commit -m "feat: add Xiaomi parent Android APK shell and Tencent Cloud dual-mode deployment"
```
