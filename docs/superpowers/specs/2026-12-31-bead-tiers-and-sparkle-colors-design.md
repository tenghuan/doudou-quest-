# 「拼豆计划」拼豆图鉴分级扩充与闪光豆自定义配色 设计文档

- **日期**：2026-12-31
- **分支**：`feat/phase1-mvp`
- **范围**：扩充拼豆图纸至 4 级共 70 张（含 30×30 与 50×50 大底板）、按累计获得积分分级解锁、闪光豆放置前自定义配色且落子后永久锁定、大图高性能可缩放 Canvas 画板。

---

## 1. 意图与背景

目前孩子端的拼豆画板仅有 8 张较小图纸且全部默认开放，缺乏随着任务积分增长逐步解锁新目标的阶段成就感；同时，家长表扬或按时完成任务获得的「闪光豆」目前放上底板后只能显示图纸固定色，缺少手工拼豆时“自己配亮片色”的创作乐趣。

本次升级旨在：
1. 让孩子看到清晰的成长阶梯（Lv.1 → Lv.2 → Lv.3 → Lv.4），赚取的积分越多，解锁的图纸越精致、画幅越大。
2. 赋予「闪光豆」独特创作价值：落子前可自由换色，落子后永久定型不可再改，在画板与「我的作品墙」中永久保留个人作品配色。

## 2. 目标、非目标与反目标

### 目标（Goals）
- **4 个等级共 70 张图纸**：
  - **Lv.1 萌趣入门**（`unlockPoints: 0`）：**20 张**（`10×10` – `12×12`），含现有 4 张经典图。
  - **Lv.2 手作进阶**（`unlockPoints: 50`）：**20 张**（`12×12` – `16×16`），含现有 4 张经典图。
  - **Lv.3 创意达人**（`unlockPoints: 100`）：**20 张**，严格 **`30×30`**。
  - **Lv.4 大师典藏**（`unlockPoints: 200`）：**10 张**，严格 **`50×50`**。
- **按有效累计获得积分分级解锁**（*工程决策标注*：采用 `effectiveEarnedPoints = Math.max(0, wallet.totalWishPointsEarned - wallet.rolledBackWishPoints)`）：
  - 与心愿兑换消费无关，兑换心愿**绝不会**导致已解锁图纸重新上锁；同时扣除被家长退回返工的预发分，防止靠未完成作业卡点误解锁（返工通过后积分恢复即自动计入）。
  - **老数据零丢失保护**：任何在 `canvas_progress` 中已有记录（已开始或已完成）的图纸（例如老用户此前已经开始拼的 Lv.2 图纸）**始终视为已解锁**，绝不会被锁住。
  - 后端 `POST /api/beads/select-pattern` 与 `POST /api/beads/place` 均强制校验解锁状态，未解锁图纸返回 `403`。
- **闪光豆自定义配色（落子锁定）**：
  - 选中「闪光豆」时，豆袋下方展开颜色选择器：提供「跟随图纸原色」+ **12 种精选马卡龙/星光色盘** + **自由取色器（`<input type="color">`）**。
  - 放置普通豆（`sparkle: false`）不允许传 `customColor`（后端忽略或校验拒绝非闪光豆自定义色）。
  - 放置闪光豆（`sparkle: true`）可携带可选 `customColor`（严格校验 `#RRGGBB` 6 位十六进制色值）；未传时沿用图纸原色。
  - **落子即锁定**：已放置的格子维持既有不可覆盖/不可修改语义（重复落子返回 `409`，不提供改色接口）；`PixelBoard`、`PatternMiniPreview` 与 `GalleryView` 均按 `placed.customColor ?? cell.hex` 渲染。
- **iPad 大画板流畅体验**：
  - 小图（`width <= 16 && height <= 16`，即 Lv.1 & Lv.2）保留现有高可读性 DOM 按钮网格。
  - 大图（`width > 16 || height > 16`，即 Lv.3 `30×30` 与 Lv.4 `50×50`）采用高清 `<canvas>` 渲染，支持 **双指捏合缩放（`1×–5×`）、缩放后单指拖拽平移、单指精准点豆、`-/重置/+` 缩放工具栏**。
  - 保持 **1 格 = 1 颗豆** 与饱满全彩像素画风格：`30×30` 图纸填充量约 **350–550 颗豆**，`50×50` 图纸填充量约 **1,000–1,500 颗豆**，作为寒假与新学期的长线收藏大作。
  - 一键批量填豆：小图（`<=16×16`）保持最多一次 **10 颗**，大图（`>16×16`）放宽至最多一次 **50 颗**，且当选中闪光豆并选定自定义颜色时，批量填充同样使用该颜色。
  - **首页轻量加载**（*工程决策标注*）：`TodayPlanPage` 改调已有的轻量接口 `GET /api/beads/wallet` 获取豆袋与积分，不再在首页拉取 70 张图纸的全量 `GET /api/beads`；`CanvasStateResponse` 保持现有字段契约向后兼容（配合去掉 `cells[]` 与 Caddy `gzip/zstd` 压缩）。

### 非目标（Non-Goals）
- 不支持孩子自由绘制空白自定义图纸（仍在预设 70 张图纸格子范围内填色）。
- 不支持撤回/扣下/重新染色已经放上底板的拼豆。
- 不新增数据库表或破坏性迁移（`canvas_progress.placed_cells_json` 本身是 JSON 数组，新增可选字段 `customColor?: string` 天然向后兼容）。

### 反目标（Anti-Goals）
- **不可破坏现有 8 张图纸**：现有 8 个 `patternId`（`cat-paw`、`strawberry-cake`、`shiba-inu`、`rainbow-cloud`、`bunny`、`matcha-pudding`、`sakura`、`star-whale`）的 ID、宽高、像素行与色板必须原样保留。
- **不可让 `GET /api/beads` 响应膨胀到数 MB**：70 张图纸（含 10 张 50×50）若把展开后的 `cells[]` 全部序列化进 JSON 会高达 ~2.5 MB；必须改为传输紧凑 `rows` + `palette`，由前端按需展开。
- **不可在未缩放的 50×50 上强迫孩子点 8px 按钮**，也不能一次在 DOM 里渲染 2,500 个按钮节点导致 iPad Safari 卡顿。

---

## 3. 架构方案对比（Approaches）

| 维度 | 方案 A（已选定） | 方案 B（弃选） |
| :--- | :--- | :--- |
| **大图渲染引擎** | `>16×16` 使用高清 `<canvas>` + 双指缩放/拖拽 + `+/−/重置` 工具栏；`<=16×16` 保留 DOM 网格 | 全部沿用 DOM `<button>` 网格 + 外层滚动容器 |
| **图鉴浏览方式** | 4 个等级 Tab（Lv.1 / Lv.2 / Lv.3 / Lv.4）分栏展示，每次仅渲染 10–20 张卡片 | 70 张图全部平铺在一个长网格中 |
| **数据传输格式** | 接口传输紧凑 `rows` + `palette`（无冗余 `cells[]`），前端按需展开 | 传输完整 `cells[]` 对象数组（~2.5 MB） |
| **优缺点权衡** | 实现需编写 Canvas 交互与缩放逻辑，但 `50×50` 在 iPad 上丝滑不卡顿、不误触 | 实现快，但 2,500 个 DOM 节点在 iPad 上掉帧严重且无法缩放看全局 |

**选定原因**：方案 A 专门针对用户要求的 `30×30` 和 `50×50` 大画幅优化了触控精度与渲染性能，同时保持接口轻量与老数据完全兼容。

---

## 4. 核心设计细节

### 4.1 共享类型与数据结构（`shared/src/types.ts`）
- `PatternTier = 1 | 2 | 3 | 4`
- `PlacedCellDTO` 扩展：
  ```ts
  export interface PlacedCellDTO {
    x: number;
    y: number;
    sparkle: boolean;
    customColor?: string; // 仅 sparkle === true 时允许，格式 #RRGGBB
  }
  ```
- `PerlerPatternWireDTO`（新增，用于接口传输）：
  ```ts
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
  ```
  - 后端内部仍维护 `PerlerPatternDef`（含预计算的 `cells` 与 `cellMap` 用于 O(1) 校验），但对外序列化的 `GET /api/beads` 与 `GET /api/beads/patterns` 返回 `PerlerPatternSummaryDTO`（去掉 `cells` 数组，体积缩小 ~30 倍）。

### 4.2 70 张图纸分级与生成规范（`server/src/beads/patterns.ts` + `patternCatalog.ts`）
- **4 个等级定义（固定常量）**：
  - Tier 1: `tier: 1`, `tierLabel: 'Lv.1 萌趣入门'`, `unlockPoints: 0`, 共 **20 张**（`10×10` – `12×12`），前 4 张为现有 `cat-paw`、`bunny`、`rainbow-cloud`、`strawberry-cake`，新增 16 张。
  - Tier 2: `tier: 2`, `tierLabel: 'Lv.2 手作进阶'`, `unlockPoints: 50`, 共 **20 张**（`12×12` – `16×16`），前 4 张为现有 `shiba-inu`、`matcha-pudding`、`sakura`、`star-whale`，新增 16 张。
  - Tier 3: `tier: 3`, `tierLabel: 'Lv.3 创意达人'`, `unlockPoints: 100`, 共 **20 张**，严格 **`30×30`**。
  - Tier 4: `tier: 4`, `tierLabel: 'Lv.4 大师典藏'`, `unlockPoints: 200`, 共 **10 张**，严格 **`50×50`**。
- **图案绘制方式**：
  - 8 张老图纸保留原始字符矩阵，一字不改。
  - 新增 62 张图纸采用模块化的确定性像素画绘制引擎（封装 `PixelGridBuilder`：支持对称绘制、圆/椭圆、星形/心形、圆角矩形、贝塞尔弧线、描边、渐变填充与字符导出），每张图纸拥有独立主题色板与清晰可辨的图案轮廓（甜品、萌宠、花草、手作饰品、梦幻建筑、星空海洋等）。
  - 模块加载时自动校验：每行宽度一致、所有非 `.` 字符在 `palette` 中存在、`totalCells > 0`、全局 ID 唯一、各等级数量与尺寸严格符合 `20/20/20(30×30)/10(50×50)`。

### 4.3 解锁规则与后端校验（`server/src/beads/beadCanvasService.ts`）
- **解锁判定函数** `isPatternUnlocked(pattern, wallet, existingProgressSet)`:
  - 若 `existingProgressSet.has(pattern.id)`（老用户已开始或已完成），返回 `true`。
  - 否则计算 `effectiveEarnedPoints = Math.max(0, wallet.totalWishPointsEarned - wallet.rolledBackWishPoints)`，返回 `effectiveEarnedPoints >= pattern.unlockPoints`。
- **`GET /api/beads`**：
  - 返回的每张 `pattern` 均带有实时计算的 `unlocked: boolean`。
  - 同时返回 `tiers` 汇总元数据（每级的 `tier`、`label`、`unlockPoints`、`unlocked`、`totalCount`、`completedCount`、`remainingPoints`），前端可直接渲染等级 Tab 与进度条。
- **`POST /api/beads/select-pattern`**：
  - 若 `!isPatternUnlocked(...)`，抛出 `BeadError(403, '累计获得 XX 积分即可解锁「Lv.X ...」图纸哦')`。
- **`POST /api/beads/place`**：
  - 若目标图纸未解锁，抛出 `BeadError(403, ...)`。
  - `validateCellInputs` 新增 `customColor` 校验：
    - 若 `customColor !== undefined`：
      - 必须为字符串且匹配 `/^#[0-9A-Fa-f]{6}$/`（统一规范为大写 `#RRGGBB`），否则 `400`。
      - 仅当 `sparkle === true` 时允许传入；若 `sparkle !== true` 传了 `customColor`，返回 `400`（「只有闪光豆才能自定义颜色哦」）。
  - 已放置坐标再次提交仍返回 `409`（不可覆盖、不可改色），保证“落子即锁定”。

### 4.4 前端交互设计（`web/src/child/beads/`）

#### 1. 闪光豆选色条（`BeadCanvasPage.tsx`）
- 仅当 `selectedBeadType === 'rare'` 时，在豆袋区域下方平滑展开「闪光豆配色」面板：
  - 第 1 项：**「跟随图纸原色」**（`customColor = null`）。
  - 接着 **12 种精选色按钮**（樱花粉 `#FF85B3`、草莓红 `#FF5C77`、蜜桃橘 `#FFA96B`、星光黄 `#FFD859`、薄荷绿 `#6DD5A6`、天空蓝 `#6EC6FF`、薰衣草紫 `#B794F6`、幻彩青 `#5CE1E6`、奶油白 `#FFF9F0`、焦糖棕 `#C68B59`、宝石蓝 `#4F7DF3`、夜空黑 `#3A3438`），全部 `min-h-[44px]` 触控友好。
  - 末尾：**「自选颜色」**（原生 `<input type="color">` 包装为彩色圆钮），允许任意 `#RRGGBB`。
  - 旁注一行小字提示：「放到画板上后颜色就会定型，不能再改啦～」。
- 切换回普通豆时，选色条收起，落子不带 `customColor`。

#### 2. 高性能可缩放 Canvas 画板（`PixelBoard.tsx`）
- **双引擎自适应**：
  - `pattern.width <= 16 && pattern.height <= 16`：沿用现有 DOM 按钮网格（支持 `placed.customColor ?? target.hex` 渲染）。
  - `pattern.width > 16 || pattern.height > 16`（30×30 / 50×50）：渲染高 DPI `<canvas>`（支持 `devicePixelRatio`），顶部附带紧凑缩放控制条（`缩小 -`、`当前倍率如 100% / 点击重置`、`放大 +`，以及提示「双指缩放 · 放大后拖动 · 轻点放豆」）。
  - **手势与点击消歧**：
    - 双指触摸：计算两指间距比缩放倍率（限制在 `1×–5×`）并保持缩放中心稳定。
    - 单指触摸/鼠标拖拽：仅在移动距离超过 `8px` 时进入平移模式（`scale > 1`），松手时不触发放豆；若移动距离 `<= 8px` 且非双指手势，则按当前缩放与平移偏移反算网格坐标 `(x, y)`：
      - 若该格有效且未放置且当前有可用豆，触发 `onPlaceCell(x, y)`。
      - 若该格已放置，不执行任何改色/覆盖操作。
  - **渲染细节**：空白底板孔洞显示柔和网格引导色，已放置豆子绘制带高光与中孔的立体拼豆圆点；闪光豆使用 `placed.customColor ?? cell.hex` + 金色光环与星点高光。

#### 3. 4 级分 Tab 图鉴与解锁进度（`BeadCanvasPage.tsx`）
- 图鉴区顶部提供 4 个等级标签按钮：`Lv.1 萌趣入门 (20)`、`Lv.2 手作进阶 (20)`、`Lv.3 创意达人 30×30 (20)`、`Lv.4 大师典藏 50×50 (10)`。
- 未解锁的标签带小锁图标；点击未解锁标签**允许预览该等级的精美图纸列表**（激发动力！），顶部展示清晰解锁横幅与进度条（如「当前累计 35 分，再赚 15 分即可解锁 Lv.2 手作进阶（50 分）」），卡片呈微透明锁定态，点击锁定卡片给出温和鼓励提示，不发起切换请求。
- 已解锁的卡片缩略图使用轻量 `<canvas>` 或按当前 Tab 渲染的 `PatternMiniPreview`（同步支持渲染 `placed.customColor ?? cell.hex`），避免一次渲染 70 张大型 SVG。

#### 4. 作品墙（`GalleryView.tsx`）
- 同样通过 `PatternMiniPreview`（对大图自动走轻量化 Canvas 缩略图或单次绘制）原样渲染 `placed.customColor ?? cell.hex`，并显示图纸等级徽章（如 `Lv.3 · 30×30`）与闪光豆数量。

---

## 5. 留给实施计划的决策（Left to the Builder）
- 62 张新图案的具体坐标/绘图指令组织方式（可拆分为 `patternsTier1.ts` / `patternsTier2.ts` / `patternsTier3.ts` / `patternsTier4.ts` 保持单文件可读性）。
- `PatternMiniPreview` 在 30×30 / 50×50 缩略图时采用 `<canvas>` 渲染以进一步降低 SVG DOM 节点数（`<=16×16` 保留 SVG 以兼容既有 DOM 测试）。
- `GET /api/beads/patterns` 可同步返回带 `tier` / `unlockPoints` 的紧凑结构。
