# 「拼豆计划」4 项真机体验增强设计文档（Short Design）

> 文档日期：2026-12-26
> 范围定级：增量体验增强（在现有已上线 Phase 1 MVP 基础上平滑升级，腾讯云现有 SQLite 数据零丢失）

---

## 1. 意图与背景（Intent & Why）

在真实投入使用（iPad 孩子端 + 小米家长端 + 腾讯云主机）后，发现 4 处高频痛点需要补齐：
1. 家长派发任务时，如果填错了已过去的时间或和已有任务撞车，系统目前会直接建出来，且无法撤回。
2. 孩子已经点进专注但家庭计划临时有变（或误派任务）时，家长没法远程强制停止。
3. 不少学习/创作任务本身就要在 iPad 上切到其他 App（如背单词、网课、画画软件）完成，现有文案把允许切后台的专注模式写成了“离屏去锻炼”，容易误导。
4. 作业常有多页或需要多张截图，需要明确提示支持相册截图，并支持一次上传多张图供家长验收。

---

## 2. 目标、非目标与反目标

- **目标**：
  1. 派发临时任务时硬拦过期时间、软提示时间段冲突（列出冲突项，可选择改时间或“仍要发布”），并支持家长撤回未结算任务。
  2. 家长可一键强制停止正在专注/缓冲中的任务，并在弹窗中二选一：**退回待开始** 或 **彻底撤回取消**，孩子 iPad 实时退出专注页并收到温和提示。
  3. 明确区分「防切出」与「允许切后台 / 离屏」两种专注模式，让 iPad 内使用其他 App 完成任务顺畅自然。
  4. 任务提交支持拍照或选相册截图、一次最多上传 **6 张图**，家长端支持多图缩略预览与全屏大图左右切换验收。
- **非目标**：不对已验收/已预发豆子的任务做强制删单回滚（保护现有拼豆账本一致性）；不新增复杂的多人排班日历视图。
- **反目标**：更新部署后破坏腾讯云主机现有 `/data/doudou.db` 数据；或者因为冲突校验过死导致家长无法快速发几个弹性截止的任务。

---

## 3. 约束（Constraints）

- **零数据丢失平滑迁移**：腾讯云主机已运行并存有真实数据，数据库新增列必须通过幂等启动迁移（检测 `PRAGMA table_info` 后 `ALTER TABLE ADD COLUMN`）自动生效，不删表、不丢旧记录，且完全兼容旧单图字段 `submitted_image_url`。
- **保持原有全部契约**：继续遵守 `Asia/Shanghai` 时区、单家庭家长 PIN 鉴权、温和不带监控惩罚感的简体中文文案以及现有 106 项测试全绿。

---

## 4. 方案选择（Approaches）

针对这 4 项增强，唯一涉及数据结构选型的是**多图存储与向后兼容**：

- **方案 A（选定 — 增量列 + 幂等迁移 + 复用双专注引擎）**：
  - 在 `task_instances` 表通过启动自动检测增加 `submitted_image_urls_json TEXT`，同时继续把第一张图写入旧字段 `submitted_image_url`，读取时优先解析 `submitted_image_urls_json`、旧记录自动回退为 `[submitted_image_url]`。
  - 时间冲突通过后端检测返回 `409 { code: 'SCHEDULE_CONFLICT', conflicts: [...] }`，前端展示冲突清单，家长点“仍要发布”时带 `allowConflict: true` 二次提交。
  - “允许切后台用其他 App”直接复用现有 `offscreen_timer` 专注引擎（零枚举变更、零迁移风险），重塑前后端提示文案。
- **被淘汰方案**：
  - *独立拆 `task_attachments` 关联表*：仅为单任务 1–6 张图引入额外表、外键和联表查询，对单家庭轻应用属过度设计。
  - *新增第三种 `focusMode` 枚举（如 `in_app_background`）*：与 `offscreen_timer` 在计时与离开守卫上行为 100% 相同，额外枚举只会增加各层分支与旧数据兼容负担。

---

## 5. 具体交互与规则设计

### 5.1 过期时间校验、冲突软提示与家长撤回
1. **过期时间硬拦截**：
   - 创建**单次临时任务**（`POST /api/tasks`）：
     - 若 `latestDeadlineAt <= now`：拒绝（400，“最晚截止时间已过，请选择之后的时间”）。
     - 若 `plannedStartAt < now - 5分钟`（预留 5 分钟容错方便填当前整点分钟）：拒绝（400，“计划开始时间已过，请调整到当前或之后的时间”）；若手动未填计划开始时间、自动倒推早于 `now`，则自动钳位为 `now`（只要未晚于 `latestDeadlineAt`），避免一发布就变超时！`[建议决定]`
   - 创建/启用**每日重复模板**（`POST /api/templates`、`PATCH /api/templates/:id`）：允许任意时间创建（例如晚上 21:30 建明早 08:00 的模板）；若今天已过该模板的截止时间，则**今天不自动生成**，明天起自动生效！`[建议决定]`
2. **时间段冲突软提示**：
   - 检测范围：同一天内其他**未完成且非屏幕时长截图类**任务（状态在 `pending` / `buffer_active` / `focusing` / `focus_paused`），以 `[plannedStartAt, plannedStartAt + estimatedMinutes]` 判定开区间重叠（`startA < endB && startB < endA`）。
   - 未传 `allowConflict: true` 且存在重叠时，返回 HTTP `409`：
     `{ code: 'SCHEDULE_CONFLICT', error: '...', conflicts: [{ id, title, plannedStartAt, estimatedMinutes }] }`。
   - 家长端弹窗收到 `SCHEDULE_CONFLICT` 后，清晰列出冲突的任务名称和时间段，提供 **「回去改时间」** 与 **「忽略冲突，仍要发布」** 两个按钮。
3. **家长撤回任务（`DELETE /api/tasks/:id`）**：
   - 允许撤回尚未发豆结算的任务：`pending`、`buffer_active`、`focusing`、`focus_paused`、`rework_required`（拒绝 `submitted_precredited` 与 `completed` 返回 `409`，保护拼豆账本）。
   - 删除前自动关闭打开的专注会话（不发豆），向孩子端与家长端广播 `task_withdrawn`（含 `taskId` 和 `title`），孩子 iPad 若正停留在被撤回任务的专注页，自动返回 `/child` 并弹出温和提示“家长已撤回任务「xxx」”。

### 5.2 家长强制停止进行中的任务（`POST /api/tasks/:id/force-stop`）
- 家长端实时看板的活跃任务卡片上，当任务处于 `focusing`、`focus_paused` 或 `buffer_active` 时显示 **「强制停止」** 按钮。
- 点击打开二次确认弹窗，提供两个动作：
  1. **停止专注，退回待开始**（调用 `POST /api/tasks/:id/force-stop`）：关闭当前专注会话（不发豆），将任务重置为 `pending`（清空 `buffer_used`、`buffer_expires_at`、`on_time_rare_beads`、恢复 `unbroken_focus = 1`），广播 `task_force_stopped`；孩子 iPad 实时退出专注页返回 `/child` 并提示“家长已停止本次专注，稍后可重新开始”。
  2. **停止并撤回任务**（调用 `DELETE /api/tasks/:id`）：直接终止并删除该任务。

### 5.3 允许切后台使用 iPad 其他 App（文案与引导升级）
- `FOCUS_MODE_LABELS` 及派发弹窗全面更新为清晰场景语义：
  - `desktop_companion`：**防切出（纸质作业 / 纸质书）** — 屏幕常亮，离开超 15 秒暂停并通知家长。
  - `offscreen_timer`：**允许切后台 / 离屏（iPad 内 App / 运动）** — 可放心切去其他学习/画画 App 或锁屏锻炼，后台照常计时，做完切回上传照片或截图即可。
- 孩子端 `FocusModePage` 在 `offscreen_timer` 模式下更新提示条为：**“可切去其他 App 完成或锁屏锻炼，时间照常走，完成后切回本页上传照片/截图即可”**。

### 5.4 多图拍照 & 相册截图上传与翻页验收
- **后端**：
  - `TaskInstanceDTO` 新增 `submittedImageUrls: string[]`（保留 `submittedImageUrl: string | null` 指向首图）。
  - `POST /api/tasks/:id/submit` 接受 `imageUrls?: string[]`（最多 **6 张** `[建议决定]`，每张均经过 `normalizeOptionalImageUrl` 严格校验）并兼容单图 `imageUrl?: string`；重交（`rework_required`）时用新上传的多图列表替换旧图。
- **孩子端（`SubmitCheckinModal`）**：
  - `<input type="file" accept="image/*" multiple />` 支持一次多选或连续追加，最多 6 张；文案统一为 **「拍照 / 选择相册截图」**，清晰提示 iPad 点击后可选“照片图库”上传刚截好的屏或直接拍照。
  - 展示紧凑多图缩略图网格，每张支持单独删除、显示上传进度、失败单独提示，且仍自动压缩至 1280px JPEG。
- **家长端（`ReviewQueuePage` & `PhotoLightbox`）**：
  - 待验收卡片和已完成习惯记录展示多图缩略图网格及张数角标（如“共 3 张”）。
  - 点击任意一张打开全屏大图 `PhotoLightbox`，支持**上一张 / 下一张按钮、键盘左右方向键**以及页码指示（`2 / 3`），方便在小米手机上逐页清晰检查作业与截图。

---

## 6. 留给实施阶段的细节
- 具体的 Vitest 单元测试与前后端集成测试用例拆分、现有测试兼容更新、以及更新推送到 GitHub 后在腾讯云主机一键拉取重建部署的命令。
