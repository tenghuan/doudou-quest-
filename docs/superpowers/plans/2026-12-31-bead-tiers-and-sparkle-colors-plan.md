# 「拼豆计划」拼豆图鉴分级扩充与闪光豆自定义配色 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expand the Perler bead catalog to 70 patterns across 4 unlockable tiers (20 Lv.1, 20 Lv.2, 20 Lv.3 `30×30`, 10 Lv.4 `50×50`), unlock tiers by net cumulative earned points (`0 / 50 / 100 / 200`), allow customizable colors on sparkle beads that lock permanently once placed, and render large boards (`30×30` & `50×50`) with a high-DPI zoomable Canvas.

**Architecture:** Extend `shared/src/types.ts` with tier metadata and optional `PlacedCellDTO.customColor`. Build a deterministic `PixelGridBuilder` in `server/src/beads/` to author 62 new full-color patterns alongside the 8 untouched legacy patterns, serialize compact `rows` + `palette` (without `cells[]`) plus `tiers` summaries in `beadCanvasService.ts`, enforce `403` unlock checks and `customColor` validation on the server, and upgrade `web/src/child/beads/` with a sparkle color picker, 4-tier tabbed switcher, zoomable `<canvas>` `PixelBoard` for `>16×16` patterns, and lightweight `GET /api/beads/wallet` on `TodayPlanPage`.

**Tech Stack:** TypeScript 5, Express 5, `better-sqlite3`, React 19, Vite 6, Tailwind CSS 4, HTML5 Canvas 2D, Vitest + Testing Library.

**Workspace Root:** `/Users/tenghuan/.gemini/antigravity/scratch/doudou-quest` (branch `feat/phase1-mvp`)

**Spec:** `/Users/tenghuan/.gemini/antigravity/scratch/doudou-quest/docs/superpowers/specs/2026-12-31-bead-tiers-and-sparkle-colors-design.md`

## Global Constraints

- **Exact catalog counts & dimensions:** 70 total patterns — Lv.1 (`0` pts): 20 patterns (`10×10`–`12×12`); Lv.2 (`50` pts): 20 patterns (`12×12`–`16×16`); Lv.3 (`100` pts): 20 patterns strictly `30×30` (~350–550 cells each); Lv.4 (`200` pts): 10 patterns strictly `50×50` (~1,000–1,500 cells each).
- **Zero-data-loss backward compatibility:** Preserve all 8 existing pattern IDs (`cat-paw`, `strawberry-cake`, `shiba-inu`, `rainbow-cloud`, `bunny`, `matcha-pudding`, `sakura`, `star-whale`) with identical dimensions, rows, and palettes; any pattern with an existing `canvas_progress` row MUST remain unlocked regardless of points.
- **Unlock score semantics:** `effectiveEarnedPoints = Math.max(0, wallet.totalWishPointsEarned - wallet.rolledBackWishPoints)`. Redeeming wishes NEVER re-locks patterns; rejected rework tasks deduct rolled-back points until re-approved.
- **Sparkle color immutability:** `customColor` (`#RRGGBB`) is allowed ONLY when `sparkle === true`; once placed, a cell cannot be overwritten or recolored (`409`).
- **Mobile/iPad ergonomics:** All interactive buttons `min-h-[44px]`; `>16×16` boards use `<canvas>` with pinch-zoom (`1×–5×`), drag-pan (`>8px` threshold), tap-to-place, and `-`/`reset`/`+` controls; batch-fill cap is `10` for `<=16×16` and `50` for `>16×16`.

## Review Focus

1. **Rework rollback & wish redemption unlock integrity:** Redeeming wishes MUST NOT re-lock an unlocked tier; rolling back precredited points via rework MUST reduce `effectiveEarnedPoints` so unverified work cannot prematurely unlock tiers; legacy `canvas_progress` rows MUST stay unlocked. *(Pinned in Task 2)*
2. **Sparkle `customColor` validation & immutability:** Sending `customColor` with `sparkle: false` or an invalid hex (`"red"`, `"#12345"`) MUST return `400`; re-placing an already-placed cell with a different `customColor` MUST return `409` without mutating stored color. *(Pinned in Task 2)*
3. **Compact wire payload & 70-pattern catalog invariants:** `GET /api/beads` MUST omit `cells[]` from serialized patterns and include accurate `tiers` summary; all 70 patterns MUST have unique IDs, exact tier counts (`20/20/20/10`), exact dimensions (`30×30` / `50×50`), and valid palette keys. *(Pinned in Task 1 & Task 2)*
4. **Switching bead types never leaks `customColor` to base beads:** Selecting a custom sparkle color, then switching back to「普通豆」and placing (or batch-filling) MUST NOT send `customColor` in `POST /api/beads/place`. *(Pinned in Task 3)*
5. **Large Canvas board touch disambiguation & scale safety:** On `30×30` / `50×50` `<canvas>`, dragging (`>8px`) pans when zoomed without accidentally placing a bead, tapping a valid empty cell maps accurately to `(x, y)` at any zoom `1×–5×`, and tapping an already-placed cell is a no-op. *(Pinned in Task 3)*

---

## File Structure

- Modify: `shared/src/types.ts` — add `PatternTier`, `PatternPaletteEntryDTO`, `PerlerPatternSummaryDTO`, `PatternTierSummaryDTO`, `PlacedCellDTO.customColor?`.
- Create: `server/src/beads/pixelGridBuilder.ts` — deterministic pixel-art grid builder (`set`, `fillRect`, `fillRoundedRect`, `fillCircle`, `fillEllipse`, `fillTriangle`, `drawLine`, `mirrorX`, `outline`, `toRows`).
- Create: `server/src/beads/patternsTier1.ts`, `server/src/beads/patternsTier2.ts`, `server/src/beads/patternsTier3.ts`, `server/src/beads/patternsTier4.ts` — 62 new full-color curated patterns split cleanly by tier.
- Modify: `server/src/beads/patterns.ts` — export `PATTERN_TIERS`, `CURATED_PATTERNS` (70 total, 8 legacy preserved + 62 new), `toPatternSummary()`.
- Create: `server/tests/patterns-catalog.test.ts` — catalog invariants & legacy preservation tests.
- Modify: `server/src/beads/beadCanvasService.ts`, `server/src/beads/beadRoutes.ts` — unlock checks (`403`), `customColor` validation (`400`), compact wire response + `tiers` summary.
- Create: `server/tests/bead-tiers-sparkle.test.ts` — backend unlock, rollback, wish-redeem, `customColor`, and compact payload tests.
- Modify: `web/src/lib/api.ts` — update `PerlerPatternDTO`, `CanvasStateResponse`, `api.getBeadWallet()`, `api.placeBeads` (`customColor?`).
- Create: `web/src/child/beads/patternCells.ts` — memoized `expandPatternCells()` & `getPatternCellMap()`.
- Modify: `web/src/child/beads/PixelBoard.tsx` — dual-mode DOM (`<=16×16`) + zoomable high-DPI `<canvas>` (`>16×16`), custom sparkle color rendering, Canvas mini preview for large patterns.
- Modify: `web/src/child/beads/BeadCanvasPage.tsx`, `web/src/child/beads/GalleryView.tsx`, `web/src/child/TodayPlanPage.tsx` — sparkle color picker, 4-tier tabbed switcher, batch-fill cap `50` on large boards, tier badge in gallery, lightweight `getBeadWallet()` on home page.
- Modify Tests: `web/src/child/beads-wishes.test.tsx`, `web/src/child/TodayPlanPage.test.tsx`.

---

### Task 1: Shared Types & 70-Pattern Deterministic Catalog (4 Tiers)

**Files:**
- Modify: `shared/src/types.ts`
- Create: `server/src/beads/pixelGridBuilder.ts`
- Create: `server/src/beads/patternsTier1.ts`
- Create: `server/src/beads/patternsTier2.ts`
- Create: `server/src/beads/patternsTier3.ts`
- Create: `server/src/beads/patternsTier4.ts`
- Modify: `server/src/beads/patterns.ts`
- Test: `server/tests/patterns-catalog.test.ts`

**Interfaces:**
- Produces:
  - `shared/src/types.ts`: `PatternTier = 1 | 2 | 3 | 4`, `PatternPaletteEntryDTO`, `PerlerPatternSummaryDTO`, `PatternTierSummaryDTO`, `PlacedCellDTO.customColor?: string`.
  - `server/src/beads/patterns.ts`: `PATTERN_TIERS`, `CURATED_PATTERNS` (70 entries), `PerlerPatternDef` (with `tier`, `tierLabel`, `unlockPoints`), `toPatternSummary(pattern, unlocked): PerlerPatternSummaryDTO`.

- [ ] **Step 1: Write failing catalog invariant tests in `server/tests/patterns-catalog.test.ts` (pins Review Focus #3)**

Assert:
- `CURATED_PATTERNS.length === 70` and all `id`s are unique.
- Tier counts & thresholds: Tier 1 (`0` pts) has 20 (`10–12`), Tier 2 (`50` pts) has 20 (`12–16`), Tier 3 (`100` pts) has 20 strictly `30×30` with `totalCells` in `[350, 550]`, Tier 4 (`200` pts) has 10 strictly `50×50` with `totalCells` in `[1000, 1500]`.
- All 8 legacy pattern IDs exist in their assigned tiers (`cat-paw`, `bunny`, `rainbow-cloud`, `strawberry-cake` in Tier 1; `shiba-inu`, `matcha-pudding`, `sakura`, `star-whale` in Tier 2) with unchanged dimensions & `totalCells`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=server test -- tests/patterns-catalog.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement shared types, `pixelGridBuilder.ts`, 4 tier catalog modules, and updated `patterns.ts`**

- Keep the 8 legacy patterns verbatim in `patterns.ts`.
- Author 16 Tier 1 (`10×10`–`12×12`), 16 Tier 2 (`12×12`–`16×16`), 20 Tier 3 (`30×30`, ~350–550 cells), and 10 Tier 4 (`50×50`, ~1,000–1,500 cells) cute, recognizable, full-color motifs using `PixelGridBuilder`.

- [ ] **Step 4: Run shared/server build & catalog tests**

Run: `npm --workspace=shared run build && npm --workspace=server run build && npm --workspace=server test -- tests/patterns-catalog.test.ts`
Expected: Build exit 0, all catalog tests PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/ server/src/beads/ server/tests/patterns-catalog.test.ts
git commit -m "feat(beads): expand pattern catalog to 70 curated patterns across 4 tiers"
```

---

### Task 2: Backend Tier Unlocking, `customColor` Validation & Compact Wire API

**Files:**
- Modify: `server/src/beads/beadCanvasService.ts`
- Modify: `server/src/beads/beadRoutes.ts`
- Test: `server/tests/bead-tiers-sparkle.test.ts`

**Interfaces:**
- Consumes: `PATTERN_TIERS`, `CURATED_PATTERNS`, `toPatternSummary` from Task 1; `PerlerPatternSummaryDTO`, `PatternTierSummaryDTO`, `PlacedCellDTO.customColor` from `shared/src/types.ts`.
- Produces:
  - `GET /api/beads` → `{ wallet, patterns: PerlerPatternSummaryDTO[], tiers: PatternTierSummaryDTO[], activePatternId, activeProgress, progressList, gallery }`.
  - `GET /api/beads/patterns` → `{ patterns: PerlerPatternSummaryDTO[], tiers: PatternTierSummaryDTO[] }`.
  - `POST /api/beads/select-pattern` → `403` when locked.
  - `POST /api/beads/place` → `403` when locked, `400` on invalid `customColor` or `customColor` with `sparkle: false`, `409` on already-placed cell (immutable).

- [ ] **Step 1: Write failing backend tests in `server/tests/bead-tiers-sparkle.test.ts` (pins Review Focus #1, #2, #3)**

Assert:
- At 0 pts, Lv.1 is unlocked (`200` on `select-pattern`), while Lv.2/3/4 return `403` on both `select-pattern` and `place`.
- Earning 50+ pts unlocks Lv.2; redeeming a 40-pt wish leaves Lv.2 unlocked; rolling back precredited points via rework drops `effectiveEarnedPoints` below 50 and blocks selecting an untouched Lv.2 pattern (`403`).
- A legacy DB row in `canvas_progress` for a Lv.2 pattern (e.g. `shiba-inu`) remains `unlocked: true` and selectable/placeable even at 0 pts.
- `POST /api/beads/place` accepts `{ x, y, sparkle: true, customColor: '#ff85b3' }`, normalizes to `#FF85B3`, persists it, rejects `customColor` with `sparkle: false` (`400`), rejects invalid hex (`400`), and rejects re-placing the same coordinate with a new color (`409`) leaving original `#FF85B3` intact.
- `GET /api/beads` omits `cells` property from every returned pattern and returns accurate `tiers` (`0 / 50 / 100 / 200`, counts `20/20/20/10`, `remainingPoints`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --workspace=server test -- tests/bead-tiers-sparkle.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement unlock logic, `customColor` validation, and compact serialization in `beadCanvasService.ts` and `beadRoutes.ts`**

- Compute `effectiveEarnedPoints = Math.max(0, wallet.totalWishPointsEarned - wallet.rolledBackWishPoints)`.
- Map `patterns` via `toPatternSummary(pattern, unlocked)` and build `tiers` summary.
- Update `validateCellInputs` for `customColor` (`/^#[0-9A-Fa-f]{6}$/`, uppercase normalization, `sparkle === true` guard).

- [ ] **Step 4: Run full server build & test suite**

Run: `npm --workspace=server run build && npm --workspace=server test`
Expected: Build exit 0, all server tests PASS (existing + new).

- [ ] **Step 5: Commit**

```bash
git add server/src/beads/ server/tests/bead-tiers-sparkle.test.ts
git commit -m "feat(beads): enforce score-based tier unlocks, immutable sparkle customColor, and compact state payload"
```

---

### Task 3: Frontend Sparkle Color Picker, 4-Tier Tabbed Switcher, Zoomable Canvas `PixelBoard` & Lightweight Home Wallet

**Files:**
- Modify: `web/src/lib/api.ts`
- Create: `web/src/child/beads/patternCells.ts`
- Modify: `web/src/child/beads/PixelBoard.tsx`
- Modify: `web/src/child/beads/BeadCanvasPage.tsx`
- Modify: `web/src/child/beads/GalleryView.tsx`
- Modify: `web/src/child/TodayPlanPage.tsx`
- Test: `web/src/child/beads-wishes.test.tsx`, `web/src/child/TodayPlanPage.test.tsx`

**Interfaces:**
- Consumes: `PerlerPatternSummaryDTO`, `PatternTierSummaryDTO`, `PlacedCellDTO.customColor`, `GET /api/beads`, `GET /api/beads/wallet`, `POST /api/beads/place`.
- Produces:
  - `api.getBeadWallet(): Promise<BeadWalletDTO>`.
  - `expandPatternCells(pattern)` & `getPatternCellMap(pattern)` in `web/src/child/beads/patternCells.ts`.
  - Dual-engine `<PixelBoard />`: DOM grid for `<=16×16` (preserving `peg-x-y` / `peg-placed-x-y` + `data-custom-color`) and zoomable `<canvas>` (`1×–5×`, drag-pan `>8px`, tap-to-place, `-/reset/+` buttons) for `>16×16`.
  - Sparkle color picker (`跟随图纸原色` + 12 swatches + `<input type="color">` + lock-on-place hint), 4-tier tabbed pattern switcher with lock progress banner, batch-fill cap `50` on large boards, and tier badge in `GalleryView`.

- [ ] **Step 1: Write failing frontend tests in `web/src/child/beads-wishes.test.tsx` and update `TodayPlanPage.test.tsx` (pins Review Focus #4, #5)**

Assert:
- Selecting「闪光豆」reveals color swatches + free color picker + lock hint; picking `#FF85B3` and placing a bead sends `{ x, y, sparkle: true, customColor: '#FF85B3' }` and renders `data-custom-color="#FF85B3"` on `PixelBoard` & custom color in `GalleryView`.
- Switching back to「普通豆」hides the color bar and placing sends `{ x, y, sparkle: false }` with NO `customColor`.
- 4-tier tabs render (`Lv.1`–`Lv.4`); switching to a locked tier displays unlock progress ("还差 XX 分解锁") and clicking a locked card shows an encouragement notice without calling `api.selectPattern`.
- Rendering a `30×30` pattern switches `PixelBoard` to `<canvas>` mode with zoom controls (`100%`, `+`, `-`), supports tap-to-place coordinate mapping, ignores drag-pan (`>8px`) without placing, and shows batch-fill up to `50` beads.
- `TodayPlanPage` calls `api.getBeadWallet()` instead of `api.getBeadState()`.

- [ ] **Step 2: Run web tests to verify failure**

Run: `npm --workspace=web test -- src/child/beads-wishes.test.tsx src/child/TodayPlanPage.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `api.ts`, `patternCells.ts`, `PixelBoard.tsx`, `BeadCanvasPage.tsx`, `GalleryView.tsx`, and `TodayPlanPage.tsx`**

- Keep `<PatternMiniPreview />` backward-compatible: SVG for `<=16×16`, lightweight `<canvas>` for `>16×16`, both honoring `placed.customColor ?? cell.hex`.
- Ensure all interactive controls have `min-h-[44px]`.

- [ ] **Step 4: Run full workspace build & full test suites**

Run: `npm run build && npm test`
Expected: All builds exit 0; all server and web tests PASS.

- [ ] **Step 5: Commit**

```bash
git add web/
git commit -m "feat(web): add sparkle bead color picker, 4-tier pattern tabs, zoomable canvas board, and lightweight home wallet"
```
