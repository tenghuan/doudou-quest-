import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import webPushLib, { type PushSubscription } from 'web-push';

const VAPID_PUBLIC_KEY_SETTING = 'vapid_public_key';
const VAPID_PRIVATE_KEY_SETTING = 'vapid_private_key';

export type PushRole = 'child' | 'parent';

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  data?: Record<string, unknown>;
}

export interface PushSendArgs {
  subscription: PushSubscription;
  payload: string;
}

export type PushSender = (subscription: PushSubscription, payload: string) => Promise<unknown>;

export interface SaveSubscriptionResult {
  ok: true;
  id: string;
  role: PushRole;
  endpoint: string;
}

export interface SendPushResult {
  sent: number;
  pruned: number;
  failed: number;
}

export class PushValidationError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'PushValidationError';
    this.status = status;
  }
}

export const DEFAULT_PUSH_TIMEOUT_MS = 10_000;

export interface WebPushServiceDeps {
  vapidPublicKey?: string;
  vapidPrivateKey?: string;
  vapidSubject?: string;
  now?: () => Date;
  sender?: PushSender;
  sendTimeoutMs?: number;
}

export interface WebPushService {
  getPublicKey(): string;
  saveSubscription(role: unknown, subscription: unknown): SaveSubscriptionResult;
  sendToChild(payload: PushPayload): Promise<SendPushResult>;
}

interface SubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

function getOrCreateVapidKeys(
  db: Database.Database,
  envPublicKey?: string,
  envPrivateKey?: string,
): { publicKey: string; privateKey: string } {
  if (envPublicKey && envPrivateKey) {
    return { publicKey: envPublicKey, privateKey: envPrivateKey };
  }

  const readSetting = db.prepare('SELECT value FROM app_settings WHERE key = ?');
  const existingPublic = readSetting.get(VAPID_PUBLIC_KEY_SETTING) as { value: string } | undefined;
  const existingPrivate = readSetting.get(VAPID_PRIVATE_KEY_SETTING) as
    | { value: string }
    | undefined;

  if (existingPublic?.value && existingPrivate?.value) {
    return { publicKey: existingPublic.value, privateKey: existingPrivate.value };
  }

  const generated = webPushLib.generateVAPIDKeys();
  const persistTx = db.transaction(() => {
    const insertIgnore = db.prepare(
      'INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)',
    );
    insertIgnore.run(VAPID_PUBLIC_KEY_SETTING, generated.publicKey);
    insertIgnore.run(VAPID_PRIVATE_KEY_SETTING, generated.privateKey);
  });
  persistTx();

  const finalPublic = readSetting.get(VAPID_PUBLIC_KEY_SETTING) as { value: string };
  const finalPrivate = readSetting.get(VAPID_PRIVATE_KEY_SETTING) as { value: string };
  return { publicKey: finalPublic.value, privateKey: finalPrivate.value };
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function createWebPushService(
  db: Database.Database,
  deps: WebPushServiceDeps = {},
): WebPushService {
  const now = deps.now ?? (() => new Date());
  const keys = getOrCreateVapidKeys(db, deps.vapidPublicKey, deps.vapidPrivateKey);
  const subject = deps.vapidSubject || 'mailto:parent@doudou.local';

  if (!deps.sender) {
    webPushLib.setVapidDetails(subject, keys.publicKey, keys.privateKey);
  }

  const sendTimeoutMs = deps.sendTimeoutMs ?? DEFAULT_PUSH_TIMEOUT_MS;
  const sender: PushSender =
    deps.sender ??
    ((subscription, payload) =>
      webPushLib.sendNotification(subscription, payload, { timeout: sendTimeoutMs }));

  async function sendWithTimeout(
    subscription: PushSubscription,
    payload: string,
  ): Promise<unknown> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        Promise.resolve().then(() => sender(subscription, payload)),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new Error(`Web Push 发送超时（${sendTimeoutMs}ms）`));
          }, sendTimeoutMs);
        }),
      ]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  const upsertSubStmt = db.prepare(`
    INSERT INTO push_subscriptions (id, role, endpoint, p256dh, auth, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET
      role = excluded.role,
      p256dh = excluded.p256dh,
      auth = excluded.auth
  `);
  const selectSubIdByEndpointStmt = db.prepare(
    'SELECT id FROM push_subscriptions WHERE endpoint = ?',
  );
  const selectChildSubsStmt = db.prepare(
    "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE role = 'child'",
  );
  const deleteSubByEndpointStmt = db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?');

  function getPublicKey(): string {
    return keys.publicKey;
  }

  function saveSubscription(role: unknown, subscription: unknown): SaveSubscriptionResult {
    if (role !== 'child' && role !== 'parent') {
      throw new PushValidationError(400, '订阅角色无效，仅支持 child 或 parent');
    }
    if (!subscription || typeof subscription !== 'object') {
      throw new PushValidationError(400, '缺少有效的推送订阅信息');
    }
    const sub = subscription as {
      endpoint?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown };
    };
    const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint.trim() : '';
    const p256dh = typeof sub.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
    const auth = typeof sub.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

    if (!endpoint || !isValidHttpUrl(endpoint)) {
      throw new PushValidationError(400, '推送订阅 endpoint 无效');
    }
    if (!p256dh || !auth) {
      throw new PushValidationError(400, '推送订阅密钥不完整');
    }

    const newId = crypto.randomUUID();
    upsertSubStmt.run(newId, role, endpoint, p256dh, auth, now().toISOString());
    const stored = selectSubIdByEndpointStmt.get(endpoint) as { id: string };

    return { ok: true, id: stored.id, role, endpoint };
  }

  async function sendToChild(payload: PushPayload): Promise<SendPushResult> {
    const subs = selectChildSubsStmt.all() as SubscriptionRow[];
    if (subs.length === 0) {
      return { sent: 0, pruned: 0, failed: 0 };
    }

    const serialized = JSON.stringify(payload);
    let sent = 0;
    let pruned = 0;
    let failed = 0;

    for (const row of subs) {
      const pushSub: PushSubscription = {
        endpoint: row.endpoint,
        keys: { p256dh: row.p256dh, auth: row.auth },
      };
      try {
        await sendWithTimeout(pushSub, serialized);
        sent += 1;
      } catch (err) {
        const statusCode = (err as { statusCode?: unknown })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          deleteSubByEndpointStmt.run(row.endpoint);
          pruned += 1;
        } else {
          failed += 1;
          console.error('[webPush] 发送失败:', err);
        }
      }
    }

    return { sent, pruned, failed };
  }

  return {
    getPublicKey,
    saveSubscription,
    sendToChild,
  };
}
