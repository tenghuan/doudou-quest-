import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createAppContext } from './app';
import { loadConfig } from './config';
import { createDb } from './db/client';

const config = loadConfig();
const db = createDb(config.dbPath);

const ctx = createAppContext({
  db,
  defaultPin: config.parentPin,
  dataDir: config.dataDir,
  vapidPublicKey: config.vapidPublicKey,
  vapidPrivateKey: config.vapidPrivateKey,
  vapidSubject: config.vapidSubject,
});

const webDistDir = path.resolve(__dirname, '../../web/dist');
const webIndexHtml = path.join(webDistDir, 'index.html');
if (fs.existsSync(webIndexHtml)) {
  ctx.app.use(express.static(webDistDir));
  ctx.app.get(/^\/(child|parent)(\/.*)?$/, (_req, res) => {
    res.sendFile('index.html', { root: webDistDir });
  });
}

const server = http.createServer(ctx.app);
ctx.wsHub.attach(server);
ctx.scheduler.start();

server.listen(config.port, () => {
  console.log(`[doudou-quest] 服务已启动: http://localhost:${config.port}`);
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`[doudou-quest] 收到 ${signal}，正在优雅关闭...`);
  ctx.scheduler.stop();

  const forceTimer = setTimeout(() => {
    console.error('[doudou-quest] 关闭超时，强制退出');
    process.exit(1);
  }, 5000);
  forceTimer.unref();

  try {
    await ctx.wsHub.close();
  } catch (err) {
    console.error('[doudou-quest] 关闭 WebSocket 失败:', err);
  }

  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  db.close();
  clearTimeout(forceTimer);
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
