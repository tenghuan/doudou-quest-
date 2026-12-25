export interface WakeLockSentinelLike {
  release(): Promise<void>;
}

export interface WakeLockLike {
  request(type: 'screen'): Promise<WakeLockSentinelLike>;
}

export interface PushSubscriptionLike {
  endpoint?: string;
  toJSON?: () => Record<string, unknown>;
}

export interface PushManagerLike {
  getSubscription?(): Promise<PushSubscriptionLike | null>;
  subscribe(options: {
    userVisibleOnly: boolean;
    applicationServerKey: Uint8Array;
  }): Promise<PushSubscriptionLike>;
}

export interface ServiceWorkerRegistrationLike {
  active?: unknown;
  pushManager?: PushManagerLike;
}

export interface ServiceWorkerContainerLike {
  register(scriptURL: string): Promise<ServiceWorkerRegistrationLike>;
  ready?: Promise<ServiceWorkerRegistrationLike>;
}

export interface NotificationLike {
  permission: NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
}

export interface NavigatorLike {
  serviceWorker?: ServiceWorkerContainerLike;
  wakeLock?: WakeLockLike;
  standalone?: boolean;
}

export interface WindowLike {
  isSecureContext?: boolean;
  navigator?: NavigatorLike;
  PushManager?: unknown;
  Notification?: NotificationLike;
  matchMedia?: (query: string) => { matches: boolean };
}

export interface PwaCapabilities {
  isSecureContext: boolean;
  canPush: boolean;
  canWakeLock: boolean;
  isStandalone: boolean;
  statusHint: string;
}

export interface SubscribeChildPushOptions {
  win?: WindowLike;
  fetchFn?: typeof fetch;
  swPath?: string;
}

export interface SubscribeChildPushResult {
  ok: boolean;
  reason?: string;
}

const HTTP_TRANSITION_HINT =
  'HTTPS 域名备案完成后即可开启 iPad 后台推送与自动常亮，当前不影响核心功能使用。';

function resolveWindow(win?: WindowLike): WindowLike | undefined {
  if (win) {
    return win;
  }
  if (typeof window !== 'undefined') {
    return window as unknown as WindowLike;
  }
  return undefined;
}

function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const normalized = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padding = '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(normalized + padding);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function getPwaCapabilities(win?: WindowLike): PwaCapabilities {
  const target = resolveWindow(win);
  const isSecureContext = Boolean(target?.isSecureContext);
  const nav = target?.navigator;
  const isStandalone = Boolean(
    nav?.standalone === true ||
      target?.matchMedia?.('(display-mode: standalone)')?.matches,
  );
  const canPush = Boolean(
    isSecureContext &&
      nav?.serviceWorker &&
      typeof nav.serviceWorker.register === 'function' &&
      target?.PushManager &&
      target?.Notification &&
      typeof target.Notification.requestPermission === 'function',
  );
  const canWakeLock = Boolean(
    isSecureContext &&
      nav?.wakeLock &&
      typeof nav.wakeLock.request === 'function',
  );

  let statusHint: string;
  if (!isSecureContext) {
    statusHint = HTTP_TRANSITION_HINT;
  } else if (canPush && canWakeLock) {
    statusHint = '已支持后台推送与专注自动常亮，可点击开启提醒。';
  } else if (!canPush && !isStandalone) {
    statusHint = '可在 Safari 中「添加到主屏幕」以获得更完整的推送与常亮体验，当前不影响核心功能使用。';
  } else if (!canPush) {
    statusHint = '当前浏览器暂不支持后台推送，任务、专注与拼豆核心功能均可正常使用。';
  } else {
    statusHint = '已支持后台推送；当前浏览器暂不支持自动常亮，专注时请保持屏幕开启。';
  }

  return {
    isSecureContext,
    canPush,
    canWakeLock,
    isStandalone,
    statusHint,
  };
}

/**
 * 订阅孩子端 Web Push 通知。
 * 注意：iPadOS Safari 要求必须由用户点击事件（user gesture）触发调用。
 */
export async function subscribeChildPush(
  options: SubscribeChildPushOptions = {},
): Promise<SubscribeChildPushResult> {
  const target = resolveWindow(options.win);
  const caps = getPwaCapabilities(target);

  if (!caps.canPush || !target?.navigator?.serviceWorker || !target.Notification) {
    return {
      ok: false,
      reason: caps.statusHint,
    };
  }

  const fetchImpl: typeof fetch | undefined =
    options.fetchFn ??
    (typeof globalThis.fetch === 'function'
      ? (input, init) => globalThis.fetch(input, init)
      : undefined);
  if (!fetchImpl) {
    return {
      ok: false,
      reason: '当前环境不支持网络请求，暂无法开启推送提醒。',
    };
  }

  try {
    const permission =
      target.Notification.permission === 'granted'
        ? 'granted'
        : await target.Notification.requestPermission();

    if (permission !== 'granted') {
      return {
        ok: false,
        reason: '未获得通知权限，可在浏览器或系统设置中重新开启。',
      };
    }

    const registration = await target.navigator.serviceWorker.register(
      options.swPath ?? '/sw.js',
    );
    const activeRegistration =
      registration.active || !target.navigator.serviceWorker.ready
        ? registration
        : await target.navigator.serviceWorker.ready;
    const pushManager = activeRegistration.pushManager;
    if (!pushManager) {
      return {
        ok: false,
        reason: '当前浏览器暂不支持 PushManager，无法订阅推送通知。',
      };
    }

    const keyRes = await fetchImpl('/api/push/vapid-public-key');
    if (!keyRes.ok) {
      return {
        ok: false,
        reason: '获取推送公钥失败，请稍后重试。',
      };
    }
    const keyData = (await keyRes.json()) as { publicKey?: string };
    if (!keyData.publicKey) {
      return {
        ok: false,
        reason: '服务端未返回有效的推送公钥。',
      };
    }

    let subscription = (await pushManager.getSubscription?.()) ?? null;
    if (!subscription) {
      subscription = await pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToUint8Array(keyData.publicKey),
      });
    }

    const serialized =
      typeof subscription.toJSON === 'function' ? subscription.toJSON() : subscription;

    const subRes = await fetchImpl('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'child', subscription: serialized }),
    });

    if (!subRes.ok) {
      return {
        ok: false,
        reason: '保存推送订阅失败，请稍后重试。',
      };
    }

    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : '开启推送提醒失败，请稍后重试。';
    return { ok: false, reason: message };
  }
}

export async function acquireWakeLock(win?: WindowLike): Promise<() => void> {
  const target = resolveWindow(win);
  const caps = getPwaCapabilities(target);
  const noop = () => {};

  if (!caps.canWakeLock || !target?.navigator?.wakeLock) {
    return noop;
  }

  try {
    const sentinel = await target.navigator.wakeLock.request('screen');
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      void Promise.resolve(sentinel.release()).catch(() => {});
    };
  } catch {
    return noop;
  }
}
