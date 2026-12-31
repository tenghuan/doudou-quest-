# 拼豆计划（Doudou Quest）腾讯云双模式部署指南

本文档提供**中国大陆腾讯云单机**的一站式复制粘贴部署步骤，支持：
- **12 月 31 日 HTTP 过渡部署**（未完成域名 ICP 备案时先用 `http://公网IP:8080` 上线）
- **ICP 备案完成后 5 分钟一键切换 HTTPS**（小米家长端 APK **无需重装**）

---

## 一、12 月 31 日 HTTP 过渡部署（腾讯云）

### 1. 准备服务器与安全组
1. 购买一台腾讯云轻量应用服务器 / CVM（Ubuntu 22.04 或 Debian 12，2C2G 即可流畅运行）。
2. 在腾讯云控制台 → **防火墙 / 安全组** 中放行：
   - **TCP `8080`**（HTTP 过渡期访问端口）
   - 建议同时提前放行 **TCP `80`** 和 **TCP `443`**（方便日后备案通过后直接切 HTTPS）
3. 安装 Docker 与 Docker Compose 插件：

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"
newgrp docker
docker compose version
```

### 2. 拉取代码并启动服务

```bash
git clone <你的仓库地址> doudou-quest
cd doudou-quest/deploy

cp .env.example .env
# 修改 PARENT_PIN 为你自己的家长端登录口令
nano .env

docker compose up -d --build
```

确认 `.env` 中保持如下默认值：

```env
PARENT_PIN=你的口令
CADDYFILE=./Caddyfile.http
HTTP_PORT=8080
DOMAIN=your-domain.com
```

### 3. 健康检查

```bash
curl -sf http://127.0.0.1:8080/api/health
# 预期返回：{"ok":true}

# 从外部电脑浏览器或手机确认：
# http://<腾讯云公网IP>:8080/api/health
# http://<腾讯云公网IP>:8080/child
# http://<腾讯云公网IP>:8080/parent
```

---

## 二、安装小米家长端 APK 与防杀后台设置

### 1. 在开发机打包 APK（需启动 Docker Desktop）

```bash
cd doudou-quest
bash scripts/build-apk.sh
```

脚本会在 Docker 中自动运行 Kotlin 单元测试 `ServerConfigTest` 并编译调试包，最终输出：
`dist/doudou-parent.apk`

### 2. 安装并配置小米手机
1. 将 `dist/doudou-parent.apk` 发送到小米手机（微信 / 局域网传输等）并点击安装，允许「安装未知应用」。
2. 打开「**拼豆计划 · 家长端**」：
   - 首次启动会自动进入「**服务器与提醒设置**」页面；
   - 在输入框填写：`http://<腾讯云公网IP>:8080`；
   - 点击「**保存并连接**」。
3. 点击右上角齿轮图标重新进入「**服务器与提醒设置**」，依次完成小米后台保活两步：
   - 点击「**去关闭小米省电限制**」→ 允许 / 将省电策略设为「**无限制**」；
   - 点击「**打开小米自启动管理**」→ 开启「**拼豆计划 · 家长端**」的**自启动**。
4. 回到系统 **设置 → 通知与控制中心 → 应用通知 → 拼豆计划 · 家长端**：
   - 允许通知、允许**悬浮通知**、允许声音与振动；
   - 「孩子动态提醒」通道保持高优先级。
5. 返回家长端首页，输入 `PARENT_PIN` 登录即可。
   - 通知栏会出现一条低打扰常驻提示「已连接，正在守护孩子动态」；
   - 孩子提交作业照片、超时未开始、开启 3 分钟缓冲、离开专注页、许下或申请兑现心愿时，手机都会立即弹出高优先级悬浮提醒。

---

## 三、iPad 孩子端添加到主屏幕

1. 用 iPad 自带的 **Safari** 打开：`http://<腾讯云公网IP>:8080/child`
2. 点击地址栏右上角的**分享图标** → 选择「**添加到主屏幕**」→ 名称保持「**拼豆计划**」→ 点击「**添加**」。
3. 以后孩子直接从主屏幕图标进入全屏手账体验。

> 说明：在 HTTP 过渡期，iPad Safari 对 Web Push / Service Worker 有安全上下文限制，因此暂时仅支持页面内实时提醒；完成第四步切换 HTTPS 后，即可在孩子端开启完整 iPad 离线推送通知与 PWA 体验。

---

## 四、ICP 备案完成后：5 分钟一键切换 HTTPS

1. **域名解析**：在 DNS 控制台添加一条 `A` 记录，将 `your-domain.com`（或子域名如 `doudou.example.com`）指向腾讯云公网 IP。
2. **放行端口**：确认腾讯云安全组已放行 **TCP `80`** 和 **TCP `443`**（若不再需要 IP 直连，可关闭 `8080`）。
3. **切换 Caddy 配置**：

```bash
cd doudou-quest/deploy
nano .env
```

修改两行（可选：同时填入 `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` 开启 iPad Web Push）：

```env
CADDYFILE=./Caddyfile.https
DOMAIN=doudou.你的域名.com
```

4. **重建 `app` 与 `caddy` 容器（确保 `.env` 中 `DOMAIN`、`VAPID_*` 等配置一并生效，且 `./data` SQLite 数据完全无损）**：

```bash
docker compose up -d --force-recreate app caddy
docker compose logs -f caddy
```

看到证书申请成功后验证：

```bash
curl -sf https://doudou.你的域名.com/api/health
# 预期返回：{"ok":true}
```

5. **小米家长端零重装切换**：
   - 打开小米手机「拼豆计划 · 家长端」→ 点击右上角**齿轮图标**；
   - 将服务器地址改为 `https://doudou.你的域名.com`；
   - 点击「**保存并连接**」——**无需重新安装 APK**，WebView 会自动加载新 HTTPS 域名；
   - 由于 WebView 的 `localStorage` 按源（origin）隔离，在新的 HTTPS 域名下重新输入一次 `PARENT_PIN` 登录即可，登录后会自动将新凭证同步给后台 `RealtimeService` 并切换为 `wss://` 实时连接。
6. **iPad 切换**：
   - 在 iPad Safari 打开 `https://doudou.你的域名.com/child`，重新「添加到主屏幕」即可享受完整 HTTPS PWA 体验。

---

## 五、日常备份与版本升级

### 手动备份（数据库 + 上传照片，保留 14 天）

```bash
cd doudou-quest/deploy
bash backup.sh
```

备份输出在 `deploy/backups/`：`doudou-YYYYMMDD-HHMMSS.db.gz` 与 `uploads-YYYYMMDD-HHMMSS.tar.gz`。

### 配置每日凌晨 3:30 自动备份（crontab）

```bash
crontab -e
# 添加一行（请替换为实际路径）：
30 3 * * * /root/doudou-quest/deploy/backup.sh >> /var/log/doudou-backup.log 2>&1
```

### 日常更新部署

```bash
cd doudou-quest
git pull
cd deploy
bash backup.sh
docker compose up -d --build
```
