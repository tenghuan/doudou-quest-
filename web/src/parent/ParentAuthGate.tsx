import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Link, Outlet } from 'react-router-dom';
import { ArrowLeft, KeyRound, Loader2, RefreshCw, ShieldCheck, WifiOff } from 'lucide-react';
import {
  api,
  ApiError,
  clearParentToken,
  getParentToken,
  setParentToken,
} from '../lib/api';

declare global {
  interface Window {
    AndroidParentBridge?: {
      onAuthToken(token: string): void;
      onLogout?(): void;
    };
  }
}

export interface ParentAuthContextValue {
  token: string;
  deviceLabel: string;
  logout: () => void;
}

const ParentAuthContext = createContext<ParentAuthContextValue | null>(null);

export function useParentAuth(): ParentAuthContextValue {
  const ctx = useContext(ParentAuthContext);
  if (!ctx) {
    throw new Error('useParentAuth 必须在 ParentAuthGate 内使用');
  }
  return ctx;
}

const DEFAULT_DEVICE_LABEL = '家长小米手机';

export interface ParentAuthGateProps {
  children?: ReactNode;
}

export function ParentAuthGate({ children }: ParentAuthGateProps) {
  const pinId = useId();
  const labelId = useId();

  const [status, setStatus] = useState<
    'checking' | 'retry' | 'unauthenticated' | 'authenticated'
  >('checking');
  const [token, setToken] = useState<string>('');
  const [deviceLabel, setDeviceLabel] = useState<string>(DEFAULT_DEVICE_LABEL);

  const [pin, setPin] = useState('');
  const [inputLabel, setInputLabel] = useState(DEFAULT_DEVICE_LABEL);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const verifySeqRef = useRef(0);

  const verifySavedToken = useCallback(() => {
    const saved = getParentToken();
    if (!saved) {
      setStatus('unauthenticated');
      return;
    }

    const seq = ++verifySeqRef.current;
    setStatus('checking');
    setError(null);
    void api
      .checkParentAuth()
      .then((res) => {
        if (!mountedRef.current || seq !== verifySeqRef.current) {
          return;
        }
        setToken(saved);
        setDeviceLabel(res.deviceLabel || DEFAULT_DEVICE_LABEL);
        setStatus('authenticated');
        // 每次重启小米 APK 时同步已有 token 给原生 RealtimeService
        window.AndroidParentBridge?.onAuthToken(saved);
      })
      .catch((err) => {
        if (!mountedRef.current || seq !== verifySeqRef.current) {
          return;
        }
        if (err instanceof ApiError && err.status === 401) {
          clearParentToken();
          setToken('');
          setStatus('unauthenticated');
          setError('登录已过期，请重新输入家长口令');
          return;
        }
        // 非 401 的网络波动或服务异常时保留本地 token，避免弱网被迫重输口令
        setStatus('retry');
        setError('网络连接不稳定，点击重试连接家长端');
      });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    verifySavedToken();
    return () => {
      mountedRef.current = false;
      verifySeqRef.current += 1;
    };
  }, [verifySavedToken]);

  const logout = useCallback(() => {
    clearParentToken();
    window.AndroidParentBridge?.onLogout?.();
    setToken('');
    setPin('');
    setError(null);
    setStatus('unauthenticated');
  }, []);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) {
      return;
    }
    const trimmedPin = pin.trim();
    if (!trimmedPin) {
      setError('请先输入家长口令哦');
      return;
    }
    const finalLabel = inputLabel.trim() || DEFAULT_DEVICE_LABEL;

    setSubmitting(true);
    setError(null);
    try {
      const res = await api.parentLogin(trimmedPin, finalLabel);
      setParentToken(res.token);
      setToken(res.token);
      setDeviceLabel(res.deviceLabel || finalLabel);
      setPin('');
      setStatus('authenticated');
      window.AndroidParentBridge?.onAuthToken(res.token);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message || '口令好像不对哦，请再试一次');
      } else if (err instanceof Error && err.message.trim()) {
        setError(err.message);
      } else {
        setError('口令验证失败，请稍后重试');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const authValue = useMemo<ParentAuthContextValue>(
    () => ({ token, deviceLabel, logout }),
    [token, deviceLabel, logout],
  );

  if (status === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="paper-card flex w-full max-w-sm flex-col items-center gap-3 p-8 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-lavender-deep" />
          <p className="text-sm text-ink-muted">正在确认家长端登录状态...</p>
        </div>
      </div>
    );
  }

  if (status === 'retry') {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-8">
        <div className="paper-card w-full max-w-sm space-y-5 p-6 text-center sm:p-7">
          <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-soft/75 text-ink">
            <WifiOff className="h-6 w-6 text-amber-soft-deep" />
          </span>
          <div className="space-y-1.5">
            <p className="text-xs tracking-[0.18em] text-ink-muted">拼豆计划 · 家长端</p>
            <h1 className="text-lg font-semibold text-ink">暂未连上服务器</h1>
            <p role="alert" className="text-xs leading-relaxed text-ink-muted">
              {error ?? '网络连接不稳定，点击重试连接家长端'}
            </p>
          </div>
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={verifySavedToken}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-lavender px-5 text-sm font-semibold text-ink shadow-xs transition hover:bg-lavender-deep/60"
            >
              <RefreshCw className="h-4 w-4" />
              <span>重试连接</span>
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-full border border-line bg-paper px-5 text-xs font-medium text-ink-muted transition hover:bg-cream-deep hover:text-ink"
            >
              切换口令重新登录
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-8">
        <div className="paper-card w-full max-w-sm space-y-6 p-6 sm:p-7">
          <div className="space-y-2 text-center">
            <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-lavender/75 text-ink">
              <ShieldCheck className="h-6 w-6" />
            </span>
            <p className="text-xs tracking-[0.18em] text-ink-muted">拼豆计划 · 家长端</p>
            <h1 className="text-xl font-semibold text-ink">输入家长口令</h1>
            <p className="text-xs leading-relaxed text-ink-muted">
              随时查看孩子专注进度，轻松点赞鼓励与审核照片
            </p>
          </div>

          <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor={pinId} className="block text-sm font-medium text-ink">
                家长口令
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  id={pinId}
                  type="password"
                  inputMode="numeric"
                  autoComplete="current-password"
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="请输入家长口令"
                  className="min-h-[48px] w-full rounded-2xl border border-line bg-cream/70 pr-4 pl-10 text-base tracking-[0.2em] text-ink placeholder:text-sm placeholder:tracking-normal placeholder:text-ink-muted/70 focus:border-lavender-deep focus:bg-paper focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={labelId} className="block text-xs font-medium text-ink-muted">
                设备备注（可选）
              </label>
              <input
                id={labelId}
                type="text"
                maxLength={32}
                value={inputLabel}
                onChange={(e) => setInputLabel(e.target.value)}
                placeholder={DEFAULT_DEVICE_LABEL}
                className="min-h-[44px] w-full rounded-2xl border border-line bg-cream/60 px-3.5 text-sm text-ink placeholder:text-ink-muted/70 focus:border-lavender-deep focus:bg-paper focus:outline-none"
              />
            </div>

            {error ? (
              <p
                role="alert"
                className="rounded-xl border border-amber-soft-deep/60 bg-amber-soft/45 px-3.5 py-2.5 text-xs leading-relaxed text-ink"
              >
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-lavender px-5 text-sm font-semibold text-ink shadow-xs transition hover:bg-lavender-deep/60 disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>正在验证...</span>
                </>
              ) : (
                <span>解锁家长端</span>
              )}
            </button>
          </form>

          <div className="border-t border-line/70 pt-3 text-center">
            <Link
              to="/child"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-4 text-xs text-ink-muted transition hover:bg-cream-deep hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回孩子端</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <ParentAuthContext.Provider value={authValue}>
      {children ?? <Outlet />}
    </ParentAuthContext.Provider>
  );
}
