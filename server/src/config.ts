import path from 'node:path';

export interface AppConfig {
  port: number;
  dataDir: string;
  dbPath: string;
  parentPin: string;
  vapidPublicKey?: string;
  vapidPrivateKey?: string;
  vapidSubject: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsedPort = Number(env.PORT);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
  const dataDir = env.DATA_DIR
    ? path.resolve(env.DATA_DIR)
    : path.resolve(process.cwd(), 'data');
  const dbPath = env.DB_PATH
    ? path.resolve(env.DB_PATH)
    : path.join(dataDir, 'doudou.db');

  return {
    port,
    dataDir,
    dbPath,
    parentPin: env.PARENT_PIN || '2026',
    vapidPublicKey: env.VAPID_PUBLIC_KEY || undefined,
    vapidPrivateKey: env.VAPID_PRIVATE_KEY || undefined,
    vapidSubject: env.VAPID_SUBJECT || 'mailto:parent@doudou.local',
  };
}
