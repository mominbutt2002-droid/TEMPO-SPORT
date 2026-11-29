import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Lock,
  LogOut,
  Package,
  RefreshCw,
  Search,
  ShoppingBag,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import {
  CATALOG,
  formatUsd,
  formatUzs,
  type ConfirmedOrder,
  type FulfillmentStatus,
  type PaymentAuditEvent,
  type PaymentProvider,
} from '../shared/catalog';
import { ThemeToggle } from './ThemeToggle';
import type { ThemeMode } from '../hooks/useTheme';

interface AdminDashboardProps {
  adminToken: string | null;
  onAdminTokenChange: (token: string | null) => void;
  onNavigateStore: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

type AdminSection = 'orders' | 'gateways' | 'catalog';

interface ProviderConfigEntry {
  mode: 'live' | 'sandbox';
  currency: 'USD' | 'UZS';
  webhookEndpoint: string;
  protocol: string;
}

interface AdminOverviewResponse {
  orders: ConfirmedOrder[];
  metrics: {
    totalRevenueUzs: number;
    totalRevenueUsd: number;
    confirmedOrdersCount: number;
    pendingSessionsCount: number;
    rejectedAttemptsCount: number;
  };
  providers: Record<PaymentProvider, ProviderConfigEntry>;
  rejectedEvents: PaymentAuditEvent[];
  catalogStock: Record<string, boolean>;
}

interface AuthStatusResponse {
  setupRequired: boolean;
  envConfigured: boolean;
  authenticated: boolean;
}

const FULFILLMENT_LABELS: Record<FulfillmentStatus, string> = {
  new: 'Новый',
  processing: 'В обработке',
  completed: 'Выполнен',
};

export function AdminDashboard({
  adminToken,
  onAdminTokenChange,
  onNavigateStore,
  theme,
  onToggleTheme,
}: AdminDashboardProps) {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [section, setSection] = useState<AdminSection>('orders');
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [providerFilter, setProviderFilter] = useState<'all' | PaymentProvider>('all');
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const checkAuthStatus = useCallback(async () => {
    setAuthChecking(true);
    try {
      const res = await fetch('/api/admin/auth/status', {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : {},
      });
      if (res.ok) {
        const json: AuthStatusResponse = await res.json();
        setAuthStatus(json);
        if (adminToken && !json.authenticated) {
          onAdminTokenChange(null);
        }
      }
    } catch {
      setAuthError('Не удалось проверить статус авторизации.');
    } finally {
      setAuthChecking(false);
    }
  }, [adminToken, onAdminTokenChange]);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  const loadOverview = useCallback(async () => {
    if (!adminToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAdminTokenChange(null);
        setData(null);
        return;
      }
      if (!res.ok) {
        throw new Error('Не удалось загрузить данные админ-панели');
      }
      const json: AdminOverviewResponse = await res.json();
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Ошибка загрузки данных сервера'
      );
    } finally {
      setLoading(false);
    }
  }, [adminToken, onAdminTokenChange]);

  useEffect(() => {
    if (adminToken && authStatus?.authenticated) {
      loadOverview();
    }
  }, [adminToken, authStatus?.authenticated, loadOverview]);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (password.length < 8) {
      setAuthError('Пароль должен содержать минимум 8 символов.');
      return;
    }
    if (password !== confirmPassword) {
      setAuthError('Пароли не совпадают.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/admin/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error || 'Не удалось установить пароль.');
        if (res.status === 409) {
          await checkAuthStatus();
        }
        return;
      }
      setPassword('');
      setConfirmPassword('');
      onAdminTokenChange(json.token);
      setAuthStatus({
        setupRequired: false,
        envConfigured: false,
        authenticated: true,
      });
    } catch {
      setAuthError('Ошибка сети при сохранении пароля.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!password) {
      setAuthError('Введите пароль администратора.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error || 'Неверный пароль.');
        if (json.setupRequired) {
          await checkAuthStatus();
        }
        return;
      }
      setPassword('');
      onAdminTokenChange(json.token);
      setAuthStatus((prev) => ({
        setupRequired: false,
        envConfigured: prev?.envConfigured ?? false,
        authenticated: true,
      }));
    } catch {
      setAuthError('Ошибка сети при входе в админ-панель.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    if (adminToken) {
      try {
        await fetch('/api/admin/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        });
      } catch {
        // ignore network errors on logout
      }
    }
    onAdminTokenChange(null);
    setData(null);
    setAuthStatus((prev) =>
      prev ? { ...prev, authenticated: false } : null
    );
  };

  const handleFulfillmentChange = async (
    orderNumber: string,
    fulfillmentStatus: FulfillmentStatus
  ) => {
    if (!adminToken) return;
    setUpdatingId(orderNumber);
    try {
      const res = await fetch(
        `/api/admin/orders/${encodeURIComponent(orderNumber)}/fulfillment`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ fulfillmentStatus }),
        }
      );
      if (res.status === 401) {
        onAdminTokenChange(null);
        return;
      }
      if (res.ok) {
        await loadOverview();
      }
    } finally {
      setUpdatingId(null);
    }
  };

  const handleToggleStock = async (productId: string, nextInStock: boolean) => {
    if (!adminToken) return;
    setUpdatingId(productId);
    try {
      const res = await fetch(
        `/api/admin/catalog/${encodeURIComponent(productId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ inStock: nextInStock }),
        }
      );
      if (res.status === 401) {
        onAdminTokenChange(null);
        return;
      }
      if (res.ok) {
        await loadOverview();
      }
    } finally {
      setUpdatingId(null);
    }
  };

  const filteredOrders = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.orders.filter((order) => {
      if (providerFilter !== 'all' && order.provider !== providerFilter) {
        return false;
      }
      if (!q) return true;
      return (
        order.orderNumber.toLowerCase().includes(q) ||
        order.customer.fullName.toLowerCase().includes(q) ||
        order.customer.email.toLowerCase().includes(q) ||
        order.providerTransactionId.toLowerCase().includes(q)
      );
    });
  }, [data, searchQuery, providerFilter]);

  // Auth Gate (Loading / First-Run Setup / Login)
  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F7F7F5] dark:bg-[#0B1120] flex items-center justify-center p-6">
        <div className="inline-flex items-center gap-2.5 text-sm text-[#5A5E66] dark:text-[#94A3B8]">
          <Loader2 className="w-4 h-4 animate-spin text-[#1D4ED8] dark:text-[#60A5FA]" />
          <span>Проверка доступа к админ-панели...</span>
        </div>
      </div>
    );
  }

  if (!adminToken || !authStatus?.authenticated) {
    const isSetup = authStatus?.setupRequired === true;

    return (
      <div className="min-h-screen bg-[#F7F7F5] dark:bg-[#0B1120] text-[#111214] dark:text-[#F1F5F9] flex flex-col">
        <header className="h-16 px-6 bg-white dark:bg-[#131C31] border-b border-black/[0.08] dark:border-white/10 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onNavigateStore}
            className="font-[var(--font-display)] text-lg font-semibold tracking-[0.04em] text-[#111214] dark:text-[#F1F5F9] whitespace-nowrap cursor-pointer"
          >
            TEMPO SPORT
          </button>
          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            <button
              type="button"
              onClick={onNavigateStore}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#111214] dark:text-[#F1F5F9] border border-black/15 dark:border-white/15 hover:border-[#111214] dark:hover:border-white/35 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Вернуться на витрину</span>
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-white dark:bg-[#131C31] border border-black/[0.08] dark:border-white/10 rounded-xl p-6 sm:p-8 space-y-6">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA] mb-2">
                <Lock className="w-3.5 h-3.5" />
                <span>Защищённый раздел</span>
              </div>
              <h1 className="font-[var(--font-display)] text-2xl font-semibold text-[#111214] dark:text-[#F1F5F9] tracking-tight">
                {isSetup
                  ? 'Установите пароль администратора'
                  : 'Вход в админ-панель'}
              </h1>
              <p className="mt-2 text-xs text-[#5A5E66] dark:text-[#94A3B8] leading-relaxed">
                {isSetup
                  ? 'Пароль ещё не задан. Придумайте надёжный пароль (минимум 8 символов) — он будет захеширован на сервере, а форма первичной настройки автоматически заблокируется.'
                  : 'Введите пароль администратора для доступа к заказам, платёжным логам и управлению каталогом.'}
              </p>
            </div>

            <form
              onSubmit={isSetup ? handleSetupSubmit : handleLoginSubmit}
              className="space-y-4"
            >
              <div>
                <label
                  htmlFor="admin-password"
                  className="block text-xs font-medium text-[#5A5E66] dark:text-[#94A3B8] mb-1.5"
                >
                  {isSetup ? 'Новый пароль (минимум 8 символов)' : 'Пароль'}
                </label>
                <input
                  id="admin-password"
                  type="password"
                  autoComplete={isSetup ? 'new-password' : 'current-password'}
                  required
                  minLength={isSetup ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] placeholder:text-[#5A5E66]/70 dark:placeholder:text-[#94A3B8] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA]"
                />
              </div>

              {isSetup && (
                <div>
                  <label
                    htmlFor="admin-password-confirm"
                    className="block text-xs font-medium text-[#5A5E66] dark:text-[#94A3B8] mb-1.5"
                  >
                    Подтвердите пароль
                  </label>
                  <input
                    id="admin-password-confirm"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] placeholder:text-[#5A5E66]/70 dark:placeholder:text-[#94A3B8] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA]"
                  />
                </div>
              )}

              {authError && (
                <div className="p-3 rounded-md bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/60 text-xs text-red-800 dark:text-red-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-3 px-5 rounded-md text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {authSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Проверка...</span>
                  </>
                ) : (
                  <span>
                    {isSetup ? 'Сохранить пароль и войти' : 'Войти в админ-панель'}
                  </span>
                )}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  const breadcrumbLabel =
    section === 'orders'
      ? 'Оплаченные заказы'
      : section === 'gateways'
        ? 'Платёжные шлюзы и аудит'
        : 'Управление каталогом';

  return (
    <div className="min-h-screen bg-[#F7F7F5] dark:bg-[#0B1120] text-[#111214] dark:text-[#F1F5F9] flex flex-col lg:flex-row">
      {/* Left Sidebar Navigation (256px) */}
      <aside className="w-full lg:w-64 bg-white dark:bg-[#131C31] border-b lg:border-b-0 lg:border-r border-black/[0.08] dark:border-white/10 shrink-0 flex flex-col justify-between">
        <div>
          <div className="h-16 px-6 flex items-center border-b border-black/[0.08] dark:border-white/10">
            <button
              type="button"
              onClick={onNavigateStore}
              className="font-[var(--font-display)] text-lg font-semibold tracking-[0.04em] text-[#111214] dark:text-[#F1F5F9] whitespace-nowrap cursor-pointer"
            >
              TEMPO SPORT
            </button>
          </div>

          <nav aria-label="Разделы админ-панели" className="p-4 space-y-1">
            <button
              type="button"
              onClick={() => setSection('orders')}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                section === 'orders'
                  ? 'bg-[#111214] dark:bg-[#3B82F6] text-white'
                  : 'text-[#5A5E66] dark:text-[#94A3B8] hover:bg-[#F7F7F5] dark:hover:bg-[#1A2540] hover:text-[#111214] dark:hover:text-[#F1F5F9]'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <ShoppingBag className="w-4 h-4 shrink-0" />
                <span>Заказы</span>
              </span>
              <span className="font-mono text-xs tabular-nums opacity-80">
                {data?.metrics.confirmedOrdersCount ?? 0}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSection('gateways')}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                section === 'gateways'
                  ? 'bg-[#111214] dark:bg-[#3B82F6] text-white'
                  : 'text-[#5A5E66] dark:text-[#94A3B8] hover:bg-[#F7F7F5] dark:hover:bg-[#1A2540] hover:text-[#111214] dark:hover:text-[#F1F5F9]'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <CreditCard className="w-4 h-4 shrink-0" />
                <span>Шлюзы и аудит</span>
              </span>
              <span className="font-mono text-xs tabular-nums opacity-80">4</span>
            </button>

            <button
              type="button"
              onClick={() => setSection('catalog')}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                section === 'catalog'
                  ? 'bg-[#111214] dark:bg-[#3B82F6] text-white'
                  : 'text-[#5A5E66] dark:text-[#94A3B8] hover:bg-[#F7F7F5] dark:hover:bg-[#1A2540] hover:text-[#111214] dark:hover:text-[#F1F5F9]'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Package className="w-4 h-4 shrink-0" />
                <span>Каталог</span>
              </span>
              <span className="font-mono text-xs tabular-nums opacity-80">
                {CATALOG.length}
              </span>
            </button>
          </nav>
        </div>

        <div className="p-4 border-t border-black/[0.08] dark:border-white/10 space-y-3">
          <p className="text-xs text-[#5A5E66] dark:text-[#94A3B8] leading-relaxed">
            Заказы попадают в таблицу строго после серверного подтверждения
            Stripe, Payme, Click или Multicard.
          </p>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8] hover:text-red-700 dark:hover:text-red-300 border border-black/15 dark:border-white/15 hover:border-red-300 dark:hover:border-red-500/50 rounded-md transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Выйти из админки</span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar with Breadcrumbs + Actions */}
        <header className="h-16 px-6 bg-white dark:bg-[#131C31] border-b border-black/[0.08] dark:border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-[#5A5E66] dark:text-[#94A3B8] whitespace-nowrap">Панель управления</span>
            <span className="text-[#5A5E66] dark:text-[#94A3B8]" aria-hidden="true">/</span>
            <span className="font-semibold text-[#111214] dark:text-[#F1F5F9] truncate">
              {breadcrumbLabel}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            <button
              type="button"
              onClick={loadOverview}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#111214] dark:text-[#F1F5F9] border border-black/15 dark:border-white/15 hover:border-[#111214] dark:hover:border-white/35 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Обновить</span>
            </button>
            <button
              type="button"
              onClick={onNavigateStore}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>На витрину</span>
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="p-6 lg:p-8 max-w-[1280px] w-full space-y-8">
          {error && (
            <div className="p-4 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/60 text-sm text-red-900 dark:text-red-200 flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* 4-Column KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-[#131C31] border border-black/[0.08] dark:border-white/10 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-black/[0.08] dark:divide-white/10">
            <div className="p-5">
              <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">Подтверждённая выручка</div>
              <div className="mt-2 font-[var(--font-display)] text-2xl font-semibold text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                {formatUzs(data?.metrics.totalRevenueUzs ?? 0)}
              </div>
              <div className="mt-1 text-xs text-[#5A5E66] dark:text-[#94A3B8] tabular-nums">
                {formatUsd(data?.metrics.totalRevenueUsd ?? 0)} по курсу каталога
              </div>
            </div>

            <div className="p-5">
              <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">Оплаченных заказов</div>
              <div className="mt-2 font-[var(--font-display)] text-2xl font-semibold text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                {data?.metrics.confirmedOrdersCount ?? 0}
              </div>
              <div className="mt-1 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                Подтверждены провайдерами
              </div>
            </div>

            <div className="p-5">
              <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">Активные сессии оплаты</div>
              <div className="mt-2 font-[var(--font-display)] text-2xl font-semibold text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                {data?.metrics.pendingSessionsCount ?? 0}
              </div>
              <div className="mt-1 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                В памяти сервера · не в БД
              </div>
            </div>

            <div className="p-5">
              <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">Отклонённые попытки</div>
              <div className="mt-2 font-[var(--font-display)] text-2xl font-semibold text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                {data?.metrics.rejectedAttemptsCount ?? 0}
              </div>
              <div className="mt-1 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                Заблокированы без записи заказа
              </div>
            </div>
          </div>

          {/* SECTION 1: ORDERS TABLE */}
          {section === 'orders' && (
            <div className="bg-white dark:bg-[#131C31] border border-black/[0.08] dark:border-white/10 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-black/[0.08] dark:border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 text-[#5A5E66] dark:text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Поиск по номеру, клиенту или ID транзакции"
                    className="w-full pl-9 pr-3.5 py-2 text-sm bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] placeholder:text-[#5A5E66]/70 dark:placeholder:text-[#94A3B8] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA]"
                  />
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-[#F7F7F5] dark:bg-[#0B1120] rounded-lg self-start md:self-auto">
                  {(
                    [
                      { id: 'all', label: 'Все' },
                      { id: 'stripe', label: 'Stripe' },
                      { id: 'payme', label: 'Payme' },
                      { id: 'click', label: 'Click' },
                      { id: 'multicard', label: 'Multicard' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setProviderFilter(item.id)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        providerFilter === item.id
                          ? 'bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] shadow-xs'
                          : 'text-[#5A5E66] dark:text-[#94A3B8] hover:text-[#111214] dark:hover:text-[#F1F5F9]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {loading && !data ? (
                <div className="p-8 space-y-3">
                  <div className="h-10 bg-[#F7F7F5] dark:bg-[#1A2540] rounded animate-pulse" />
                  <div className="h-10 bg-[#F7F7F5] dark:bg-[#1A2540] rounded animate-pulse" />
                  <div className="h-10 bg-[#F7F7F5] dark:bg-[#1A2540] rounded animate-pulse" />
                </div>
              ) : filteredOrders.length === 0 ? (
                <div className="p-12 text-center">
                  <h3 className="text-sm font-semibold text-[#111214] dark:text-[#F1F5F9]">
                    Нет подтверждённых заказов по выбранным условиям
                  </h3>
                  <p className="mt-2 text-xs text-[#5A5E66] dark:text-[#94A3B8] max-w-md mx-auto leading-relaxed">
                    Оформите тестовую оплату на витрине через Stripe, Payme,
                    Click или Multicard — сразу после верификации заказ появится
                    в этой таблице.
                  </p>
                  <button
                    type="button"
                    onClick={onNavigateStore}
                    className="mt-5 px-4 py-2 text-xs font-semibold text-white bg-[#111214] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] rounded-md transition-colors cursor-pointer"
                  >
                    Перейти на витрину
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-black/[0.08] dark:border-white/10 bg-[#F7F7F5] dark:bg-[#0B1120] text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8]">
                        <th className="py-3 px-4">Заказ</th>
                        <th className="py-3 px-4">Покупатель</th>
                        <th className="py-3 px-4">Провайдер</th>
                        <th className="py-3 px-4">Статус исполнения</th>
                        <th className="py-3 px-4 text-right">Сумма</th>
                        <th className="py-3 px-4 text-right">Проверка</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.08] text-sm">
                      {filteredOrders.map((order) => {
                        const isOpen = expandedOrder === order.orderNumber;
                        const status: FulfillmentStatus =
                          order.fulfillmentStatus || 'new';
                        return (
                          <tr
                            key={order.orderNumber}
                            className="hover:bg-[#F7F7F5]/60 dark:hover:bg-[#1A2540]/60 transition-colors align-top"
                          >
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <div className="font-mono text-xs font-semibold text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                                {order.orderNumber}
                              </div>
                              <div className="text-[11px] text-[#5A5E66] dark:text-[#94A3B8] mt-0.5 tabular-nums">
                                {new Date(order.paidAt).toLocaleString('ru-RU', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </div>
                            </td>

                            <td className="py-3.5 px-4">
                              <div className="font-medium text-[#111214] dark:text-[#F1F5F9]">
                                {order.customer.fullName}
                              </div>
                              <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                                {order.customer.phone} · {order.customer.email}
                              </div>
                              <div className="text-xs text-[#3F434A] dark:text-[#CBD5E1] mt-1">
                                {order.items
                                  .map((i) => `${i.name} (${i.variant}) × ${i.quantity}`)
                                  .join(', ')}
                              </div>
                              {order.subscriptionUpgrade && (
                                <div className="text-[11px] font-semibold text-[#1D4ED8] dark:text-[#60A5FA] mt-1">
                                  Переход подписки:{' '}
                                  {(order.subscriptionUpgrade.fromTier || 'free').toUpperCase()}{' '}
                                  → {order.subscriptionUpgrade.toTier.toUpperCase()}
                                </div>
                              )}
                              {isOpen && (
                                <div className="mt-3 p-3 rounded-md bg-[#F7F7F5] dark:bg-[#0B1120] border border-black/[0.08] dark:border-white/10 space-y-1.5 text-xs">
                                  <div className="font-semibold text-[#111214] dark:text-[#F1F5F9]">
                                    Трассировка оплаты ({order.verificationMethod})
                                  </div>
                                  {order.protocolTrace.map((t, i) => (
                                    <div key={`${t.step}-${i}`} className="text-[#3F434A] dark:text-[#CBD5E1]">
                                      <span className="font-mono text-[#5A5E66] dark:text-[#94A3B8] mr-1.5">
                                        0{i + 1}.
                                      </span>
                                      <span className="font-medium text-[#111214] dark:text-[#F1F5F9]">{t.step}</span>
                                      <span className="text-[#5A5E66] dark:text-[#94A3B8]"> — {t.detail}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <div className="text-xs font-semibold text-[#111214] dark:text-[#F1F5F9]">
                                {order.providerLabel}
                              </div>
                              <div className="font-mono text-[11px] text-[#5A5E66] dark:text-[#94A3B8] mt-0.5">
                                {order.providerTransactionId}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <select
                                aria-label={`Статус заказа ${order.orderNumber}`}
                                value={status}
                                disabled={updatingId === order.orderNumber}
                                onChange={(e) =>
                                  handleFulfillmentChange(
                                    order.orderNumber,
                                    e.target.value as FulfillmentStatus
                                  )
                                }
                                className="px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA] cursor-pointer"
                              >
                                {(
                                  Object.keys(
                                    FULFILLMENT_LABELS
                                  ) as FulfillmentStatus[]
                                ).map((st) => (
                                  <option key={st} value={st}>
                                    {FULFILLMENT_LABELS[st]}
                                  </option>
                                ))}
                              </select>
                            </td>

                            <td className="py-3.5 px-4 text-right whitespace-nowrap tabular-nums">
                              <div className="font-semibold text-[#111214] dark:text-[#F1F5F9]">
                                {order.currencyCharged === 'USD'
                                  ? formatUsd(order.amountUsd)
                                  : formatUzs(order.amountUzs)}
                              </div>
                              <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                                {order.currencyCharged === 'USD'
                                  ? formatUzs(order.amountUzs)
                                  : formatUsd(order.amountUsd)}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedOrder(
                                    isOpen ? null : order.orderNumber
                                  )
                                }
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA] hover:underline cursor-pointer"
                              >
                                <span>{isOpen ? 'Скрыть' : 'Лог'}</span>
                                {isOpen ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* SECTION 2: PAYMENT GATEWAYS & REJECTED AUDIT */}
          {section === 'gateways' && data && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-[#131C31] border border-black/[0.08] dark:border-white/10 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-black/[0.08] dark:border-white/10">
                  <h2 className="text-sm font-semibold text-[#111214] dark:text-[#F1F5F9]">
                    Подключённые платёжные шлюзы
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-black/[0.08] dark:border-white/10 bg-[#F7F7F5] dark:bg-[#0B1120] text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8]">
                        <th className="py-3 px-5">Провайдер</th>
                        <th className="py-3 px-5">Режим</th>
                        <th className="py-3 px-5">Валюта</th>
                        <th className="py-3 px-5">Endpoint</th>
                        <th className="py-3 px-5">Протокол верификации</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.08] text-xs">
                      {(
                        Object.entries(data.providers) as Array<
                          [PaymentProvider, ProviderConfigEntry]
                        >
                      ).map(([key, info]) => (
                        <tr key={key} className="hover:bg-[#F7F7F5]/60 dark:hover:bg-[#1A2540]/60">
                          <td className="py-3.5 px-5 font-semibold text-[#111214] dark:text-[#F1F5F9] uppercase">
                            {key}
                          </td>
                          <td className="py-3.5 px-5">
                            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>
                                {info.mode === 'live' ? 'Live API' : 'Sandbox (подпись активна)'}
                              </span>
                            </span>
                          </td>
                          <td className="py-3.5 px-5 font-mono text-[#111214] dark:text-[#F1F5F9]">
                            {info.currency}
                          </td>
                          <td className="py-3.5 px-5 font-mono text-[#3F434A] dark:text-[#CBD5E1]">
                            {info.webhookEndpoint}
                          </td>
                          <td className="py-3.5 px-5 text-[#5A5E66] dark:text-[#94A3B8]">
                            {info.protocol}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white dark:bg-[#131C31] border border-black/[0.08] dark:border-white/10 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-black/[0.08] dark:border-white/10 flex items-center justify-between gap-4">
                  <h2 className="text-sm font-semibold text-[#111214] dark:text-[#F1F5F9]">
                    Отклонённые и отменённые попытки (не сохранены как заказы)
                  </h2>
                  <span className="text-xs text-[#5A5E66] dark:text-[#94A3B8] tabular-nums">
                    Записей: {data.rejectedEvents.length}
                  </span>
                </div>

                {data.rejectedEvents.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                    Отклонённых попыток в текущей сессии сервера не зафиксировано.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-black/[0.08] dark:border-white/10 bg-[#F7F7F5] dark:bg-[#0B1120] text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8]">
                          <th className="py-3 px-5">Время</th>
                          <th className="py-3 px-5">Сессия</th>
                          <th className="py-3 px-5">Провайдер</th>
                          <th className="py-3 px-5">Причина отклонения</th>
                          <th className="py-3 px-5 text-right">Сумма</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.08] text-xs">
                        {data.rejectedEvents.map((ev) => (
                          <tr key={ev.id} className="hover:bg-[#F7F7F5]/60 dark:hover:bg-[#1A2540]/60">
                            <td className="py-3 px-5 font-mono text-[#5A5E66] dark:text-[#94A3B8] whitespace-nowrap tabular-nums">
                              {new Date(ev.timestamp).toLocaleTimeString('ru-RU')}
                            </td>
                            <td className="py-3 px-5 font-mono text-[#111214] dark:text-[#F1F5F9] whitespace-nowrap">
                              {ev.sessionId}
                            </td>
                            <td className="py-3 px-5 font-medium text-[#111214] dark:text-[#F1F5F9] whitespace-nowrap">
                              {ev.providerLabel}
                            </td>
                            <td className="py-3 px-5 text-red-700 dark:text-red-400">{ev.reason}</td>
                            <td className="py-3 px-5 text-right font-mono text-[#111214] dark:text-[#F1F5F9] tabular-nums whitespace-nowrap">
                              {ev.provider === 'stripe'
                                ? formatUsd(ev.amountUsd)
                                : formatUzs(ev.amountUzs)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 3: CATALOG INVENTORY */}
          {section === 'catalog' && data && (
            <div className="bg-white dark:bg-[#131C31] border border-black/[0.08] dark:border-white/10 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-black/[0.08] dark:border-white/10">
                <h2 className="text-sm font-semibold text-[#111214] dark:text-[#F1F5F9]">
                  Позиции каталога и наличие на витрине
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-black/[0.08] dark:border-white/10 bg-[#F7F7F5] dark:bg-[#0B1120] text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8]">
                      <th className="py-3 px-5">SKU</th>
                      <th className="py-3 px-5">Наименование</th>
                      <th className="py-3 px-5">Категория</th>
                      <th className="py-3 px-5 text-right">Цена UZS</th>
                      <th className="py-3 px-5 text-right">Цена USD</th>
                      <th className="py-3 px-5 text-right">Наличие</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.08] text-sm">
                    {CATALOG.map((product) => {
                      const inStock = data.catalogStock[product.id] ?? product.inStock;
                      return (
                        <tr key={product.id} className="hover:bg-[#F7F7F5]/60 dark:hover:bg-[#1A2540]/60">
                          <td className="py-3.5 px-5 font-mono text-xs text-[#5A5E66] dark:text-[#94A3B8] whitespace-nowrap">
                            {product.sku}
                          </td>
                          <td className="py-3.5 px-5 font-medium text-[#111214] dark:text-[#F1F5F9]">
                            <div className="flex flex-wrap items-center gap-2">
                              <span>{product.name}</span>
                              {product.discountPercent && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-100 dark:bg-rose-950/80 text-[#DC2626] dark:text-rose-300 tabular-nums">
                                  −{product.discountPercent}% НГ
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 px-5 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                            {product.categoryLabel}
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono text-xs tabular-nums">
                            <div
                              className={
                                product.discountPercent
                                  ? 'font-semibold text-[#DC2626] dark:text-rose-400'
                                  : 'text-[#111214] dark:text-[#F1F5F9]'
                              }
                            >
                              {formatUzs(product.priceUzs)}
                            </div>
                            {product.originalPriceUzs && (
                              <div className="text-[11px] text-[#5A5E66] dark:text-[#94A3B8] line-through">
                                {formatUzs(product.originalPriceUzs)}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono text-xs tabular-nums">
                            <div
                              className={
                                product.discountPercent
                                  ? 'font-semibold text-[#DC2626] dark:text-rose-400'
                                  : 'text-[#111214] dark:text-[#F1F5F9]'
                              }
                            >
                              {formatUsd(product.priceUsd)}
                            </div>
                            {product.originalPriceUsd && (
                              <div className="text-[11px] text-[#5A5E66] dark:text-[#94A3B8] line-through">
                                {formatUsd(product.originalPriceUsd)}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              disabled={updatingId === product.id}
                              onClick={() => handleToggleStock(product.id, !inStock)}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                                inStock
                                  ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                                  : 'border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/60'
                              }`}
                            >
                              {inStock ? 'В наличии' : 'Нет в наличии'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
