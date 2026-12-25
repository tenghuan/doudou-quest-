import type { RealtimeEvent, RealtimeEventType } from '@doudou/shared';

export interface LocationLike {
  protocol: string;
  host: string;
}

export interface WebSocketLike {
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  close(): void;
}

export type WsConnectionState = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface WsClientOptions {
  location?: LocationLike;
  WebSocketImpl?: new (url: string) => WebSocketLike;
  initialBackoffMs?: number;
  maxBackoffMs?: number;
}

export type EventHandler<T = Record<string, unknown>> = (event: RealtimeEvent<T>) => void;

export interface WsClient {
  on<T = Record<string, unknown>>(
    type: RealtimeEventType,
    handler: EventHandler<T>,
  ): () => void;
  onAny(handler: EventHandler): () => void;
  onStateChange(handler: (state: WsConnectionState) => void): () => void;
  getState(): WsConnectionState;
  close(): void;
}

const DEFAULT_INITIAL_BACKOFF_MS = 1000;
const DEFAULT_MAX_BACKOFF_MS = 15000;

export function buildWsUrl(
  role: 'child' | 'parent',
  token?: string,
  loc?: LocationLike,
): string {
  const target =
    loc ??
    (typeof window !== 'undefined'
      ? { protocol: window.location.protocol, host: window.location.host }
      : { protocol: 'http:', host: 'localhost:3000' });
  const wsProtocol = target.protocol === 'https:' ? 'wss:' : 'ws:';
  const params = new URLSearchParams({ role });
  if (token) {
    params.set('token', token);
  }
  return `${wsProtocol}//${target.host}/ws?${params.toString()}`;
}

export function createWsClient(
  role: 'child' | 'parent',
  token?: string,
  options: WsClientOptions = {},
): WsClient {
  const WebSocketCtor =
    options.WebSocketImpl ?? (WebSocket as unknown as new (url: string) => WebSocketLike);
  const initialBackoffMs = options.initialBackoffMs ?? DEFAULT_INITIAL_BACKOFF_MS;
  const maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
  const url = buildWsUrl(role, token, options.location);

  const typedListeners = new Map<RealtimeEventType, Set<EventHandler>>();
  const anyListeners = new Set<EventHandler>();
  const stateListeners = new Set<(state: WsConnectionState) => void>();

  let socket: WebSocketLike | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let backoffMs = initialBackoffMs;
  let state: WsConnectionState = 'connecting';
  let closed = false;

  const setState = (next: WsConnectionState) => {
    if (state === next) {
      return;
    }
    state = next;
    for (const listener of stateListeners) {
      listener(next);
    }
  };

  const clearReconnectTimer = () => {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const scheduleReconnect = () => {
    if (closed || reconnectTimer !== null) {
      return;
    }
    const delay = backoffMs;
    backoffMs = Math.min(maxBackoffMs, backoffMs * 2);
    setState('reconnecting');
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!closed) {
        connect();
      }
    }, delay);
  };

  const connect = () => {
    if (closed) {
      return;
    }
    clearReconnectTimer();
    const ws = new WebSocketCtor(url);
    socket = ws;

    ws.onopen = () => {
      if (closed || socket !== ws) {
        return;
      }
      backoffMs = initialBackoffMs;
      setState('open');
    };

    ws.onmessage = (ev) => {
      if (closed || socket !== ws) {
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== 'object' || typeof (parsed as RealtimeEvent).type !== 'string') {
        return;
      }
      const event = parsed as RealtimeEvent;
      const handlers = typedListeners.get(event.type);
      if (handlers) {
        for (const handler of handlers) {
          handler(event);
        }
      }
      for (const handler of anyListeners) {
        handler(event);
      }
    };

    ws.onerror = () => {
      // close 事件会紧接着触发重连
    };

    ws.onclose = () => {
      if (socket === ws) {
        socket = null;
      }
      if (closed) {
        setState('closed');
        return;
      }
      scheduleReconnect();
    };
  };

  connect();

  return {
    on<T = Record<string, unknown>>(
      type: RealtimeEventType,
      handler: EventHandler<T>,
    ) {
      let set = typedListeners.get(type);
      if (!set) {
        set = new Set();
        typedListeners.set(type, set);
      }
      const wrapped = handler as EventHandler;
      set.add(wrapped);
      return () => {
        set?.delete(wrapped);
      };
    },
    onAny(handler: EventHandler) {
      anyListeners.add(handler);
      return () => {
        anyListeners.delete(handler);
      };
    },
    onStateChange(handler: (nextState: WsConnectionState) => void) {
      stateListeners.add(handler);
      return () => {
        stateListeners.delete(handler);
      };
    },
    getState() {
      return state;
    },
    close() {
      if (closed) {
        return;
      }
      closed = true;
      clearReconnectTimer();
      setState('closed');
      if (socket) {
        const active = socket;
        socket = null;
        active.close();
      }
    },
  };
}
