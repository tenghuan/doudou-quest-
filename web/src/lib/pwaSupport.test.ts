import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeEvent } from '@doudou/shared';
import {
  acquireWakeLock,
  getPwaCapabilities,
  subscribeChildPush,
  type WindowLike,
} from './pwaSupport';
import { buildWsUrl, createWsClient, type WebSocketLike } from './wsClient';

function createFakeVapidKey(bytes: number[] = [4, 1, 2, 3, 4]): string {
  const binary = String.fromCharCode(...bytes);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('PWA graceful degradation under HTTP transition', () => {
  it('reports push/wakeLock unavailable without throwing when isSecureContext is false (HTTP)', async () => {
    const httpWin = { isSecureContext: false, navigator: {} } as WindowLike;
    const caps = getPwaCapabilities(httpWin);

    expect(caps.isSecureContext).toBe(false);
    expect(caps.canPush).toBe(false);
    expect(caps.canWakeLock).toBe(false);
    expect(caps.isStandalone).toBe(false);
    expect(caps.statusHint).toContain('HTTPS');
    expect(caps.statusHint).toContain('不影响核心功能');

    const release = await acquireWakeLock(httpWin);
    expect(() => release()).not.toThrow();

    const fetchSpy = vi.fn();
    const result = await subscribeChildPush({ win: httpWin, fetchFn: fetchSpy });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('HTTPS');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not call wakeLock.request on HTTP even if wakeLock property exists', async () => {
    const request = vi.fn();
    const httpWin: WindowLike = {
      isSecureContext: false,
      navigator: { wakeLock: { request } },
    };

    const release = await acquireWakeLock(httpWin);
    expect(request).not.toHaveBeenCalled();
    expect(() => release()).not.toThrow();
  });

  it('reports push and wakeLock available when isSecureContext is true with PushManager and wakeLock', () => {
    const httpsWin: WindowLike = {
      isSecureContext: true,
      PushManager: function PushManager() {} as unknown as WindowLike['PushManager'],
      Notification: {
        permission: 'default',
        requestPermission: vi.fn().mockResolvedValue('granted'),
      },
      matchMedia: vi.fn().mockReturnValue({ matches: true }),
      navigator: {
        serviceWorker: {
          register: vi.fn(),
        },
        wakeLock: {
          request: vi.fn(),
        },
      },
    };

    const caps = getPwaCapabilities(httpsWin);
    expect(caps.isSecureContext).toBe(true);
    expect(caps.canPush).toBe(true);
    expect(caps.canWakeLock).toBe(true);
    expect(caps.isStandalone).toBe(true);
  });

  it('detects standalone mode via navigator.standalone on iPadOS Safari', () => {
    const ipadWin: WindowLike = {
      isSecureContext: true,
      navigator: { standalone: true },
    };

    const caps = getPwaCapabilities(ipadWin);
    expect(caps.isStandalone).toBe(true);
    expect(caps.canPush).toBe(false);
    expect(caps.canWakeLock).toBe(false);
  });

  it('acquires and releases screen wakeLock when supported, and falls back to no-op on rejection', async () => {
    const sentinelRelease = vi.fn().mockResolvedValue(undefined);
    const requestOk = vi.fn().mockResolvedValue({ release: sentinelRelease });
    const supportedWin: WindowLike = {
      isSecureContext: true,
      navigator: { wakeLock: { request: requestOk } },
    };

    const release = await acquireWakeLock(supportedWin);
    expect(requestOk).toHaveBeenCalledWith('screen');
    release();
    expect(sentinelRelease).toHaveBeenCalledTimes(1);

    const requestFail = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    const rejectingWin: WindowLike = {
      isSecureContext: true,
      navigator: { wakeLock: { request: requestFail } },
    };

    const noopRelease = await acquireWakeLock(rejectingWin);
    expect(() => noopRelease()).not.toThrow();
  });

  it('subscribes child push when secure context and permission granted', async () => {
    const subscription = {
      endpoint: 'https://push.example.com/sub/abc',
      toJSON: () => ({
        endpoint: 'https://push.example.com/sub/abc',
        keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
      }),
    };
    const subscribe = vi.fn().mockResolvedValue(subscription);
    const getSubscription = vi.fn().mockResolvedValue(null);
    const register = vi.fn().mockResolvedValue({
      pushManager: { getSubscription, subscribe },
    });
    const requestPermission = vi.fn().mockResolvedValue('granted');

    const httpsWin: WindowLike = {
      isSecureContext: true,
      PushManager: function PushManager() {} as unknown as WindowLike['PushManager'],
      Notification: {
        permission: 'default',
        requestPermission,
      },
      navigator: {
        serviceWorker: { register },
      },
    };

    const vapidKey = createFakeVapidKey([4, 10, 20, 30]);
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ publicKey: vapidKey }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, id: 'sub-1', role: 'child', endpoint: subscription.endpoint }),
      });

    const result = await subscribeChildPush({ win: httpsWin, fetchFn: fetchFn as unknown as typeof fetch });
    expect(result).toEqual({ ok: true });
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith('/sw.js');
    expect(fetchFn).toHaveBeenNthCalledWith(1, '/api/push/vapid-public-key');
    expect(subscribe).toHaveBeenCalledWith(
      expect.objectContaining({
        userVisibleOnly: true,
        applicationServerKey: expect.any(Uint8Array),
      }),
    );
    expect(fetchFn).toHaveBeenNthCalledWith(
      2,
      '/api/push/subscribe',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'child', subscription: subscription.toJSON() }),
      }),
    );
  });

  it('waits for serviceWorker.ready when register() resolves before activation', async () => {
    const callOrder: string[] = [];
    const subscription = {
      endpoint: 'https://push.example.com/sub/ready',
      toJSON: () => ({
        endpoint: 'https://push.example.com/sub/ready',
        keys: { p256dh: 'p256dh-ready', auth: 'auth-ready' },
      }),
    };
    const unreadyPushManager = {
      getSubscription: vi.fn().mockRejectedValue(new Error('no active Service Worker')),
      subscribe: vi.fn().mockRejectedValue(new Error('no active Service Worker')),
    };
    const readyPushManager = {
      getSubscription: vi.fn().mockResolvedValue(null),
      subscribe: vi.fn().mockImplementation(async () => {
        callOrder.push('ready.subscribe');
        return subscription;
      }),
    };
    const register = vi.fn().mockImplementation(async () => {
      callOrder.push('register');
      return { active: null, pushManager: unreadyPushManager };
    });
    const ready = Promise.resolve({
      active: { state: 'activated' },
      pushManager: readyPushManager,
    });
    const requestPermission = vi.fn().mockImplementation(async () => {
      callOrder.push('requestPermission');
      return 'granted' as NotificationPermission;
    });

    const httpsWin: WindowLike = {
      isSecureContext: true,
      PushManager: function PushManager() {} as unknown as WindowLike['PushManager'],
      Notification: {
        permission: 'default',
        requestPermission,
      },
      navigator: {
        serviceWorker: { register, ready },
      },
    };

    const vapidKey = createFakeVapidKey([4, 11, 22, 33]);
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ publicKey: vapidKey }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, id: 'sub-2', role: 'child', endpoint: subscription.endpoint }),
      });

    const result = await subscribeChildPush({ win: httpsWin, fetchFn: fetchFn as unknown as typeof fetch });
    expect(result).toEqual({ ok: true });
    expect(unreadyPushManager.getSubscription).not.toHaveBeenCalled();
    expect(unreadyPushManager.subscribe).not.toHaveBeenCalled();
    expect(readyPushManager.getSubscription).toHaveBeenCalledTimes(1);
    expect(readyPushManager.subscribe).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual(['requestPermission', 'register', 'ready.subscribe']);
  });

  it('returns ok: false cleanly when notification permission is denied', async () => {
    const register = vi.fn();
    const httpsWin: WindowLike = {
      isSecureContext: true,
      PushManager: function PushManager() {} as unknown as WindowLike['PushManager'],
      Notification: {
        permission: 'default',
        requestPermission: vi.fn().mockResolvedValue('denied'),
      },
      navigator: {
        serviceWorker: { register },
      },
    };

    const result = await subscribeChildPush({ win: httpsWin, fetchFn: vi.fn() });
    expect(result.ok).toBe(false);
    expect(result.reason).toBeTruthy();
    expect(register).not.toHaveBeenCalled();
  });
});

class FakeWebSocket implements WebSocketLike {
  static instances: FakeWebSocket[] = [];
  readonly url: string;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  close(): void {
    this.closed = true;
    this.onclose?.({});
  }

  triggerOpen(): void {
    this.onopen?.({});
  }

  triggerMessage(data: string): void {
    this.onmessage?.({ data });
  }

  triggerClose(): void {
    this.onclose?.({});
  }
}

describe('wsClient URL builder and exponential-backoff reconnect', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('builds ws:// and wss:// same-origin URLs with role and encoded token', () => {
    expect(buildWsUrl('child', undefined, { protocol: 'http:', host: '192.168.1.10:5173' })).toBe(
      'ws://192.168.1.10:5173/ws?role=child',
    );
    expect(buildWsUrl('parent', 'tok+1/2', { protocol: 'https:', host: 'doudou.example.com' })).toBe(
      'wss://doudou.example.com/ws?role=parent&token=tok%2B1%2F2',
    );
  });

  it('dispatches typed events and ignores malformed JSON frames', () => {
    const client = createWsClient('child', undefined, {
      location: { protocol: 'http:', host: 'localhost:3000' },
      WebSocketImpl: FakeWebSocket,
    });

    const praiseSpy = vi.fn();
    const anySpy = vi.fn();
    client.on('parent_praise', praiseSpy);
    client.onAny(anySpy);

    const ws = FakeWebSocket.instances[0];
    expect(ws.url).toBe('ws://localhost:3000/ws?role=child');

    ws.triggerMessage('not-json{{{');
    expect(anySpy).not.toHaveBeenCalled();

    const event: RealtimeEvent = {
      type: 'parent_praise',
      timestamp: '2026-12-25T16:00:00.000Z',
      taskId: 't-1',
      message: '太棒了！',
    };
    ws.triggerMessage(JSON.stringify(event));

    expect(praiseSpy).toHaveBeenCalledWith(event);
    expect(anySpy).toHaveBeenCalledWith(event);

    client.close();
  });

  it('reconnects with exponential backoff capped at 15s and stops after close()', () => {
    const client = createWsClient('parent', 'secret-token', {
      location: { protocol: 'https:', host: 'doudou.cn' },
      WebSocketImpl: FakeWebSocket,
    });

    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(FakeWebSocket.instances[0].url).toBe('wss://doudou.cn/ws?role=parent&token=secret-token');

    // Close 1 -> wait 1s
    FakeWebSocket.instances[0].triggerClose();
    vi.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(2);

    // Close 2 -> wait 2s
    FakeWebSocket.instances[1].triggerClose();
    vi.advanceTimersByTime(1999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(3);

    // Close 3 -> 4s, Close 4 -> 8s, Close 5 -> 15s (capped!)
    FakeWebSocket.instances[2].triggerClose();
    vi.advanceTimersByTime(4000);
    expect(FakeWebSocket.instances).toHaveLength(4);

    FakeWebSocket.instances[3].triggerClose();
    vi.advanceTimersByTime(8000);
    expect(FakeWebSocket.instances).toHaveLength(5);

    FakeWebSocket.instances[4].triggerClose();
    vi.advanceTimersByTime(14999);
    expect(FakeWebSocket.instances).toHaveLength(5);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(6);

    // Opening resets backoff back to 1s
    FakeWebSocket.instances[5].triggerOpen();
    FakeWebSocket.instances[5].triggerClose();
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(7);

    // Calling close() prevents further reconnects
    client.close();
    vi.advanceTimersByTime(30000);
    expect(FakeWebSocket.instances).toHaveLength(7);
  });
});
