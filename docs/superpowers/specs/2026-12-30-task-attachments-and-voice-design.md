# 「拼豆计划」家长派发任务多媒体附件与语音录制设计文档（Short Design）

> 文档日期：2026-12-30
> 范围定级：增量体验增强（零数据丢失平滑迁移 SQLite；新增小米端麦克风权限后将通过本机 Docker 重新打包 APK）

---

## 1. 意图与背景（Intent & Why）

家长在给孩子派发学习任务时，经常需要附带老师发的作业截图、电子试卷（PDF/Word）、英语听力或家长语音叮嘱、以及讲解短视频。目前派发任务仅支持纯文字标题，资料只能靠微信/隔空投送传来传去。

本次升级让家长在创建**单次临时任务**或**每日重复模板**时，可直接上传图片、文档、音频、视频，并在 App 内直接录制语音附带给孩子；孩子在 iPad 今日计划与专注页面均可随时点开大图、播放音视频或查阅文档。

---

## 2. 目标、非目标与反目标

- **目标**：
  1. 家长创建单次临时任务与每日重复模板时，最多可附带 **6 个**参考资料（图片、文档、音频、视频），每日模板生成的今日任务自动继承附件。
  2. 家长端支持**两种方式添加语音**：① 直接选择本地音频文件；② 点击**「录制语音」**（基于 `MediaRecorder`，最长 3 分钟，支持试听/重录/删除）；HTTP 过渡环境下优雅提示改用本地音频，HTTPS 下无缝启用。
  3. 同步更新小米安卓家长端 `android-parent`：补充 `RECORD_AUDIO` 权限与同源 `WebChromeClient.onPermissionRequest` 放行，并重新打包 `dist/doudou-parent.apk`。
  4. 孩子端 iPad 在今日计划卡片与专注页都能直观查看：图片点击放大（复用 `PhotoLightbox` 双指缩放）、音视频原生在线播放（支持 HTTP Range 拖动）、PDF/文档一键打开或下载。
- **非目标**：不做服务端视频转码（直接原样存储常见 MP4/MOV/WebM）、不做超大云盘（单文件上限 50 MB）、不做在线 Office 编辑器。
- **反目标**：更新后破坏腾讯云现有 `/data/doudou.db` 数据；或开放未鉴权大文件上传接口被滥用；或允许上传可执行/HTML/SVG 脚本引发 XSS。

---

## 3. 约束（Constraints）

- **零数据丢失迁移**：通过 `PRAGMA table_info` 幂等为 `task_templates` 与 `task_instances` 增加 `attachments_json TEXT` 列，旧任务默认解析为 `[]`。
- **上传安全与鉴权**：多类型附件上传接口 `POST /api/uploads/attachments` 必须经过 `pinAuth.requireParent` 鉴权；按类型校验 MIME、扩展名与文件魔数（图片/PDF/Office ZIP/MP4/MOV/WebM/MP3/WAV/OGG），拒绝 `.html`/`.svg`/`.js`/可执行文件；`Caddyfile.http` 与 `Caddyfile.https` 的 `request_body max_size` 统一调整为 `60MB`。
- **iPad Safari 音视频兼容**：`/uploads` 保持 HTTP `Range`（206 Partial Content）支持，`<video>` 添加 `playsInline` 属性避免强制全屏跳出专注页。

---

## 4. 方案选择（Approaches）

- **方案 B（选定）**：本地多类型文件上传（图片/文档/音频/视频）+ 网页 `MediaRecorder` 直接录音 + 小米安卓 APK 补齐 `RECORD_AUDIO` 权限与同源 `onPermissionRequest` 放行。
  - *权衡*：相比仅支持本地文件上传（方案 A），方案 B 需要重新打包覆盖安装一次小米 APK，但备案切换 HTTPS 后家长即可像微信一样直接在派发任务弹窗里录语音叮嘱，体验一步到位；HTTP 过渡期自动优雅提示不报错。

---

## 5. 具体设计

### 5.1 数据结构与迁移
- `shared/src/types.ts` 新增：
  - `AttachmentKind = 'image' | 'audio' | 'video' | 'document'`
  - `TaskAttachmentDTO = { id, url, kind, name, mimeType, sizeBytes }`
  - `TaskTemplateDTO` 与 `TaskInstanceDTO` 新增 `attachments?: TaskAttachmentDTO[]`（后端始终返回数组）。
- 数据库：
  - `task_templates` 与 `task_instances` 增加 `attachments_json TEXT`（`schema.ts` + `client.ts` 幂等 `ALTER TABLE`）。
  - 每日模板生成任务（`ensureDailyInstances`）时原样继承 `tpl.attachments_json`。

### 5.2 上传与鉴权接口
- 保留 `POST /api/uploads`（单图，兼容孩子提交与心愿配图）。
- 新增 `POST /api/uploads/attachments`（`pinAuth.requireParent`）：
  - 体积上限：图片 ≤ 10 MB（前端先压缩）、音频 ≤ 20 MB、文档 ≤ 30 MB、视频 ≤ 50 MB。
  - 支持格式：
    - 图片：JPG / PNG / WebP
    - 音频：MP3 / M4A / AAC / WAV / OGG / WebM（兼容 Android WebView 与 Safari `MediaRecorder`）
    - 视频：MP4 / MOV / WebM
    - 文档：PDF / DOC / DOCX / XLS / XLSX / PPT / PPTX / TXT
  - 返回 `201 { attachment: TaskAttachmentDTO }`。
- 任务/模板接口：
  - `POST /api/tasks` 与 `POST /api/templates` 接受 `attachments?: TaskAttachmentDTO[]`（最多 6 项，逐项校验 `/uploads/` 路径安全、字段类型与非空名称，防路径穿越）。

### 5.3 家长端上传与录音体验（`TaskManagePage`）
- 在 `CreateTaskModal` 新增「参考资料（可选，最多 6 项）」区域：
  - **添加文件按钮**：`<input type="file" accept="image/*,audio/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt" multiple />`，支持一次多选或连续追加，图片自动压缩，显示每项上传进度与移除按钮。
  - **录制语音按钮**：
    - 在安全上下文且浏览器支持 `MediaRecorder` 时，点击开始录音（显示红色脉冲点 + 实时秒表，到 180 秒自动停止），点击「停止录音」自动上传为语音附件并可立刻试听。
    - 非安全上下文（HTTP）或设备不支持时，展示清晰温和的提示引导改用「添加文件」选择手机本地录音，并在切换 HTTPS 后自动解锁。

### 5.4 孩子端与家长端附件查看（`<TaskAttachmentsView />`）
- 复用组件挂载在：
  - 孩子端：`TodayPlanPage`（任务卡片与待补充卡片）、`FocusModePage`（准备开始卡片 & 专注时钟页可展开「老师/家长参考资料」抽屉）。
  - 家长端：`TaskManagePage`（模板卡片）、`LiveDashboardPage`（今日任务卡片）。
- 渲染形式：
  - 图片：缩略图网格，点击打开 `PhotoLightbox`（双指缩放查看老师截图/题目细节）。
  - 音频：原生 `<audio controls preload="metadata" />` + 文件名。
  - 视频：原生 `<video controls playsInline preload="metadata" />` + 文件名。
  - 文档：柔和卡片展示文件名与体积，点击在新标签页打开（iPad Safari 直接预览 PDF）或下载。

### 5.5 小米安卓家长端 APK 升级（`android-parent/`）
- `AndroidManifest.xml` 新增 `RECORD_AUDIO` 权限声明。
- `MainActivity.kt`：
  - 重写 `WebChromeClient.onPermissionRequest`，验证 `request.origin` 与当前配置的服务器同源且包含 `RESOURCE_AUDIO_CAPTURE` 后，动态申请 `RECORD_AUDIO` 权限并授权给 WebView（拒绝或非同源一律 `deny()`）。
  - 完善 `onShowFileChooser` 兜底 `Intent` 为 `*/*`（优先保留 `fileChooserParams.createIntent()`）。
  - 重新运行 `scripts/build-apk.sh` 输出最新 `dist/doudou-parent.apk` 并验证 Kotlin 单元测试通过。

---

## 6. 留给实施阶段的细节
- 具体 TDD 测试用例拆分（后端附件上传魔数/鉴权/上限/模板继承测试、前端附件上传与 `MediaRecorder` 录音状态/HTTP 降级测试、孩子端附件展示与放大测试、Android `MainActivity` 权限逻辑与 APK Docker 构建验证）。
