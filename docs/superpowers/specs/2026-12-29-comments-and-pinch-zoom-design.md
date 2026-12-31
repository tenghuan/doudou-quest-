# 「拼豆计划」亲子留言回复与验收图片双指放大设计文档（Short Design）

> 文档日期：2026-12-29
> 范围定级：增量体验增强（在现有已上线版本基础上平滑升级，腾讯云现有 SQLite 数据零丢失，小米家长端 APK 无需重新打包）

---

## 1. 意图与背景（Intent & Why）

在真实家庭使用中，发现两处直接影响日常互动与验收效率的痛点：
1. **单向评价、无法互动**：家长发的夸夸、验收点评、轻戳提醒和心愿审核留言，孩子端只在顶部闪现 6 秒或仅展示静态文字，孩子没法直接回一句“谢谢爸爸妈妈！”或“第 3 题我再算一遍”，亲子之间缺少温和的闭环互动。
2. **手机验收看不清作业细节**：小米手机端通过 WebView 打开家长端，当前放大灯箱（`PhotoLightbox`）只展示固定适配屏幕大小的静态图片，无法双指放大，多行作业或小字算式看不清。

---

## 2. 目标、非目标与反目标

- **目标**：
  1. 任务（今日任务、待补充任务、待验收与已完成任务）和心愿清单统一支持轻量「亲子留言板」：持久展示家长的夸夸、验收点评、轻戳提醒、退回原因及心愿审核留言，孩子与家长均可连续气泡式回复，对方实时收到提醒。
  2. 家长端全屏图片预览（`PhotoLightbox`，涵盖作业验收与心愿配图）支持 **1×～4× 双指捏合放大**、**放大后单指拖拽查看细节**、**双击快速放大/还原**以及 **`− / 100% / +` 快捷按钮**，切图自动复位。
- **非目标**：不做独立全局聊天室、不做语音/图片表情包发送、不修改 Android APK 原生代码（无需重新打包安装）。
- **反目标**：更新部署后破坏腾讯云现有 `/data/doudou.db` 数据或丢失历史评价；或者双指放大时连带把顶部关闭栏、翻页按钮一起撑大变形。

---

## 3. 约束（Constraints）

- **零数据丢失平滑迁移**：通过 `CREATE TABLE IF NOT EXISTS comments` 自动建表，并在启动迁移中用确定性 ID（`INSERT OR IGNORE`）将已有 `interaction_events`（夸夸/提醒/退回原因）和 `wishes.parent_note` 幂等回填至 `comments`，旧数据一条不丢且不重复。
- **明确的角色鉴权边界**：孩子回复接口与家长回复接口路径分离（家长回复必须经过 `pinAuth.requireParent`），防止身份混淆或家长 token 失效时误以孩子身份发消息。
- **移动端触控体验**：灯箱手势区启用 `touch-action: none` 防止 WebView 劫持双指手势；全部操作按钮维持 `min-h-[44px]` 触控热区。

---

## 4. 方案选择（Approaches）

- **留言存储方案**：
  - **方案一（选定）**：新增通用 `comments` 表（`target_type: 'task' | 'wish'`）+ 启动幂等回填历史评价 + 前后端共用 `<CommentThread />` 组件。结构清晰、任务与心愿一套逻辑复用。
  - *被淘汰方案*：扩列复用 `interaction_events` 表（会将系统事件流与亲子对话混杂，且缺少心愿维度）。
- **图片双指放大方案**：
  - **方案一（选定）**：在网页 `PhotoLightbox` 内实现原生双指 Touch/Pointer 捏合缩放 + 单指拖拽平移 + 双击切换 + 缩放快捷按钮。无需重装小米 APK，操作栏保持固定。
  - *被淘汰方案*：开启 Android WebView 全局缩放（需重打 APK 且会把整个页面排版撑乱）。

---

## 5. 具体设计

### 5.1 数据模型与幂等迁移
- 新增表 `comments` 与索引 `idx_comments_target(target_type, target_id, created_at)`：
  - `id TEXT PRIMARY KEY`
  - `target_type TEXT NOT NULL`（`'task' | 'wish'`）
  - `target_id TEXT NOT NULL`
  - `author_role TEXT NOT NULL`（`'parent' | 'child'`）
  - `kind TEXT NOT NULL`（`'praise' | 'nudge' | 'rework' | 'wish_review' | 'reply'`）
  - `content TEXT NOT NULL`（1～200 字）
  - `created_at TEXT NOT NULL`
- 启动幂等回填（`createDb`）：
  - 将 `interaction_events` 中已有 `parent_praise`、`parent_nudge`、`task_rework_required`（且 `task_id` 对应任务仍存在）按确定性 ID `legacy-ie-<id>` `INSERT OR IGNORE` 写入 `comments`。
  - 将 `wishes` 中已有非空 `parent_note` 按确定性 ID `legacy-wish-note-<wish_id>` `INSERT OR IGNORE` 写入 `comments`。
- 同步写入与清理：
  - 家长执行「验收点赞 / 单独夸夸 / 轻戳提醒 / 退回重做 / 审核心愿并填写留言」时，自动在同事务内写入一条 `comments` 记录。
  - 家长撤回未结算任务（`DELETE /api/tasks/:id`）时，同步清理该任务关联的 `comments`。

### 5.2 接口与实时推送
- `shared/src/types.ts`：
  - 新增 `CommentDTO`（`id, targetType, targetId, authorRole, kind, content, createdAt`）。
  - `TaskInstanceDTO` 与 `WishDTO` 各新增 `comments: CommentDTO[]`（按 `createdAt ASC` 排序，读取任务列表与心愿列表时批量查出并挂载，避免 N+1 查询）。
  - `RealtimeEventType` 新增 `'comment_added'`。
- REST 接口：
  - `POST /api/tasks/:id/child-comments`（无鉴权，固定 `authorRole = 'child'`）
  - `POST /api/tasks/:id/parent-comments`（`requireParent`，固定 `authorRole = 'parent'`）
  - `POST /api/wishes/:id/child-comments`（无鉴权，固定 `authorRole = 'child'`）
  - `POST /api/wishes/:id/parent-comments`（`requireParent`，固定 `authorRole = 'parent'`）
  - 请求体 `{ content: string }`（去除首尾空白后须为 1～200 字，否则返回 `400`；目标不存在返回 `404`）。
  - 发送成功后广播 `comment_added` 事件（含 `targetType`、`targetId`、`comment`、`title`）：
    - 孩子回复时：家长端 `ParentLayout` 收到后弹出温和提示（如「孩子回复了「数学练习」：收到啦！」）并自动刷新。
    - 家长回复时：孩子端 `ChildLayout` 收到后弹出温和提示并自动刷新（HTTPS 下同步发 Web Push）。

### 5.3 轻量亲子留言组件（`<CommentThread />`）
- 复用组件挂载在：
  - **孩子端**：今日任务卡片与「待补充」卡片（`TodayPlanPage`）、心愿卡片（`ChildWishlistPage`）。
  - **家长端**：实时看板任务卡片（`LiveDashboardPage`）、待验收与已完成卡片（`ReviewQueuePage`）、心愿卡片（`ParentWishPage`）。
- 交互设计：
  - 有留言时默认展示最近 2 条气泡（超过 2 条可一键展开全部），区分「家长」与「孩子」柔和配色及类型标签（如「夸夸」「退回提示」「心愿留言」），附上海时间 `HH:MM`。
  - 提供一键展开/收起的「回复」输入区：
    - 孩子端内置 3 个常用快捷短语按钮（任务场景：「收到啦～」「谢谢爸爸妈妈！」「马上改好」；心愿场景：「好耶，我会加油攒积分！」「我们一起商量一下～」「收到啦！」），点一下即可直接发送，也可手打最多 200 字。
    - 家长端支持直接手打回复（保持简洁，不喧宾夺主）。

### 5.4 家长端 `PhotoLightbox` 双指缩放与拖拽
- 手势交互：
  - **双指捏合缩放**：追踪两根手指间距比值，连续平滑缩放 `scale ∈ [1, 4]`；容器设 `touch-action: none` 与 `select-none`，避免页面误滚或长按选中。
  - **放大后单指拖拽**：当 `scale > 1` 时单指滑动更新平移偏移 `(offsetX, offsetY)`，并按当前缩放比例和容器尺寸做边界钳位，防止图片被拖出视野。
  - **双击缩放**：双击图片在 `1×` 与 `2.5×` 间快速切换（回到 `1×` 时自动居中复位）。
- 辅助控件：
  - 顶部栏显示缩放控制条：`−`（步进 `-0.5×`）、`100%`（点击一键复位 `1×`）、`+`（步进 `+0.5×`），均满足 `min-h-[44px]`。
  - 切换「上一张 / 下一张」或关闭预览时，自动重置 `scale = 1` 与 `offset = (0, 0)`。

---

## 6. 留给实施阶段的细节
- 具体 TDD 测试用例拆分（后端迁移/回填/权限/并发测试、前端 `<CommentThread />` 气泡与快捷回复测试、`PhotoLightbox` 双指捏合/拖拽/双击/按钮缩放与切图复位测试）。
