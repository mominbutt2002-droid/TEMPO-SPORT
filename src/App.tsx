import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Loader2, MessageSquare, Plus } from 'lucide-react';
import {
  BUSINESS_INFO,
  CATALOG,
  HERO_IMAGE_URL,
  formatUsd,
  formatUzs,
  type CartItem,
  type ConfirmedOrder,
  type Product,
  type ProductCategory,
  type SubscriptionPlan,
  type SubscriptionState,
} from './shared/catalog';
import { Header } from './components/Header';
import { SafeImage } from './components/SafeImage';
import { ProductModal } from './components/ProductModal';
import { CartDrawer } from './components/CartDrawer';
import {
  CheckoutModal,
  type CheckoutExternalResult,
} from './components/CheckoutModal';
import { SubscriptionsSection } from './components/SubscriptionsSection';
import { SupportAgentWidget } from './components/SupportAgentWidget';
import { AdminDashboard } from './components/AdminDashboard';
import { useTheme } from './hooks/useTheme';

const CART_STORAGE_KEY = 'tempo-cart-v1';

function loadSavedCart(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (i): i is CartItem =>
        Boolean(i) &&
        typeof i.productId === 'string' &&
        typeof i.variant === 'string' &&
        typeof i.quantity === 'number' &&
        i.quantity > 0
    );
  } catch {
    return [];
  }
}

type CategoryFilter = 'all' | 'footwear' | ProductCategory;

function isAdminLocation(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname;
  const hash = window.location.hash;
  const params = new URLSearchParams(window.location.search);
  return (
    path === '/admin' ||
    path.startsWith('/admin/') ||
    hash === '#/admin' ||
    hash === '#admin' ||
    params.get('admin') === '1'
  );
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [isAdminView, setIsAdminView] = useState<boolean>(() => isAdminLocation());
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [cart, setCart] = useState<CartItem[]>(() => loadSavedCart());
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutExternalResult, setCheckoutExternalResult] =
    useState<CheckoutExternalResult | null>(null);
  const [verifyingStripeReturn, setVerifyingStripeReturn] = useState(false);
  const [checkoutSubscriptionPlan, setCheckoutSubscriptionPlan] =
    useState<SubscriptionPlan | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionState | null>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(true);
  const [subscriptionResetting, setSubscriptionResetting] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [orders, setOrders] = useState<ConfirmedOrder[]>([]);
  const [catalogStock, setCatalogStock] = useState<Record<string, boolean>>({});
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const stripeReturnHandledRef = useRef(false);

  useEffect(() => {
    const syncRoute = () => setIsAdminView(isAdminLocation());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const navigate = useCallback((nextPath: string) => {
    const goingAdmin = nextPath === '/admin' || nextPath === '#/admin';
    try {
      window.history.pushState({}, '', goingAdmin ? '/admin' : '/');
    } catch {
      window.location.hash = goingAdmin ? '#/admin' : '';
    }
    setIsAdminView(goingAdmin);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const fetchOrders = useCallback(async () => {
    try {
      const res = await fetch('/api/orders');
      if (res.ok) {
        const data = await res.json();
        setOrders(Array.isArray(data.orders) ? data.orders : []);
        if (data.catalogStock && typeof data.catalogStock === 'object') {
          setCatalogStock(data.catalogStock);
        }
      }
    } catch (err) {
      console.error('Failed to fetch orders:', err);
    }
  }, []);

  const fetchSubscription = useCallback(async () => {
    try {
      const res = await fetch('/api/subscription');
      if (res.ok) {
        const data = await res.json();
        if (data.subscription) {
          setSubscription(data.subscription);
        }
      }
    } catch (err) {
      console.error('Failed to fetch subscription:', err);
    } finally {
      setSubscriptionLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOrders();
    fetchSubscription();
  }, [fetchOrders, fetchSubscription, isAdminView]);

  useEffect(() => {
    try {
      if (cart.length === 0) {
        window.localStorage.removeItem(CART_STORAGE_KEY);
      } else {
        window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
      }
    } catch {
      // ignore storage quota errors
    }
  }, [cart]);

  useEffect(() => {
    if (typeof window === 'undefined' || stripeReturnHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const checkoutParam = params.get('checkout');
    const stripeSessionId = params.get('session_id')?.trim() || '';
    const orderSession = params.get('order_session')?.trim() || '';

    if (!checkoutParam) return;
    stripeReturnHandledRef.current = true;

    const cleanUrl = `${window.location.pathname || '/'}${window.location.hash || ''}`;
    try {
      window.history.replaceState({}, '', cleanUrl);
    } catch {
      // ignore history errors
    }

    if (checkoutParam === 'success' && stripeSessionId.startsWith('cs_')) {
      setVerifyingStripeReturn(true);
      fetch(
        `/api/payments/stripe/verify-session?session_id=${encodeURIComponent(stripeSessionId)}`
      )
        .then(async (res) => {
          const data = await res.json();
          if (res.ok && data.saved && data.order) {
            const confirmed = data.order as ConfirmedOrder;
            if (!confirmed.subscriptionUpgrade) {
              setCart([]);
            }
            if (data.subscription) {
              setSubscription(data.subscription as SubscriptionState);
            } else if (confirmed.subscriptionUpgrade) {
              fetchSubscription();
            }
            setOrders((prev) => [
              confirmed,
              ...prev.filter((o) => o.orderNumber !== confirmed.orderNumber),
            ]);
            fetchOrders();
            setCheckoutSubscriptionPlan(null);
            setCheckoutExternalResult({ type: 'success', order: confirmed });
            setCheckoutOpen(true);
          } else {
            setCheckoutExternalResult({
              type: 'error',
              message:
                data?.reason ||
                data?.error ||
                'Оплата не была подтверждена Stripe.',
            });
            setCheckoutOpen(true);
          }
        })
        .catch(() => {
          setCheckoutExternalResult({
            type: 'error',
            message: 'Не удалось проверить статус оплаты Stripe.',
          });
          setCheckoutOpen(true);
        })
        .finally(() => {
          setVerifyingStripeReturn(false);
        });
    } else if (checkoutParam === 'cancelled') {
      if (orderSession.startsWith('chk_')) {
        fetch('/api/payments/stripe/cancel-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: orderSession }),
        }).catch(() => {
          // ignore cleanup errors
        });
      }
      setCheckoutSubscriptionPlan(null);
      setCheckoutExternalResult({ type: 'cancelled' });
      setCheckoutOpen(true);
    }
  }, [fetchOrders, fetchSubscription]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2400);
  };

  const handleResetSubscriptionDemo = async () => {
    setSubscriptionResetting(true);
    try {
      const res = await fetch('/api/subscription/reset', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.subscription) {
          setSubscription(data.subscription);
          showToast('Демонстрация сброшена: активен пробный тариф Free');
        }
      }
    } catch (err) {
      console.error('Failed to reset subscription demo:', err);
    } finally {
      setSubscriptionResetting(false);
    }
  };

  const handleAddToCart = (product: Product, variant?: string) => {
    const chosenVariant = variant || product.variants[0];
    setCart((prev) => {
      const existingIndex = prev.findIndex(
        (i) => i.productId === product.id && i.variant === chosenVariant
      );
      if (existingIndex >= 0) {
        return prev.map((item, idx) =>
          idx === existingIndex
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }
      return [
        ...prev,
        { productId: product.id, variant: chosenVariant, quantity: 1 },
      ];
    });
    showToast(`Добавлено: ${product.name} (${chosenVariant})`);
  };

  const handleUpdateQuantity = (
    productId: string,
    variant: string,
    delta: number
  ) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.productId === productId && item.variant === variant
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveItem = (productId: string, variant: string) => {
    setCart((prev) =>
      prev.filter(
        (item) => !(item.productId === productId && item.variant === variant)
      )
    );
  };

  const totalCartCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const filteredProducts = useMemo(() => {
    if (filter === 'all') return CATALOG;
    if (filter === 'footwear') return CATALOG.filter((p) => p.isFootwear);
    return CATALOG.filter((p) => p.category === filter);
  }, [filter]);

  const cartSummaryForAI = useMemo(() => {
    if (cart.length === 0) return 'пуста';
    return cart
      .map((item) => {
        const product = CATALOG.find((p) => p.id === item.productId);
        return product
          ? `${product.name} (${item.variant}) × ${item.quantity}`
          : item.productId;
      })
      .join(', ');
  }, [cart]);

  const recentOrderNumbers = useMemo(
    () => orders.slice(0, 5).map((o) => o.orderNumber),
    [orders]
  );

  if (isAdminView) {
    return (
      <AdminDashboard
        adminToken={adminToken}
        onAdminTokenChange={setAdminToken}
        onNavigateStore={() => navigate('/')}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  return (
    <div id="top" className="min-h-screen flex flex-col bg-[#F7F7F5] dark:bg-[#0B1120] text-[#111214] dark:text-[#F1F5F9]">
      <Header
        cartCount={totalCartCount}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenCart={() => setCartOpen(true)}
        onOpenAdmin={() => navigate('/admin')}
      />

      <main className="flex-1">
        {/* 1. Storefront Hero Section */}
        <section className="py-12 sm:py-16 lg:py-20">
          <div className="max-w-[1200px] mx-auto px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
              <div className="lg:col-span-5 flex flex-col justify-between gap-8 py-2">
                <div>
                  <p className="text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8]">
                    Ташкент · Спортивная экипировка и беговой клуб
                  </p>
                  <h1 className="mt-4 font-[var(--font-display)] text-[clamp(2.35rem,4.2vw,3.65rem)] font-semibold leading-[1.06] tracking-tight text-[#111214] dark:text-[#F1F5F9] text-balance">
                    Экипировка и тренировки для стабильного темпа
                  </h1>
                  <p className="mt-5 text-base text-[#3F434A] dark:text-[#CBD5E1] leading-relaxed max-w-[44ch]">
                    Карбоновые кроссовки, дышащая форма, снаряжение для зала и
                    клубные абонементы в одном пространстве. Мгновенная
                    AI-поддержка и защищённая оплата банковскими картами через
                    Stripe.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <a
                    href="#catalog"
                    className="inline-flex items-center gap-2 px-6 py-3.5 rounded-md text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] transition-colors duration-150 whitespace-nowrap shrink-0"
                  >
                    <span>Перейти в каталог</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setSupportOpen(true)}
                    className="inline-flex items-center gap-2 px-5 py-3.5 rounded-md text-sm font-semibold text-[#111214] dark:text-[#F1F5F9] border border-black/15 dark:border-white/15 hover:border-[#111214] dark:hover:border-white/35 bg-white dark:bg-[#131C31] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA]" />
                    <span>Спросить AI-поддержку</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7">
                <div className="w-full aspect-[16/10] lg:aspect-auto lg:h-full min-h-[300px] lg:min-h-[420px] rounded-xl overflow-hidden bg-[#EAEAE6] dark:bg-[#1A2540]">
                  <SafeImage
                    src={HERO_IMAGE_URL}
                    alt="Атлет TEMPO SPORT на утренней пробежке по стадиону"
                    fallbackTitle="TEMPO SPORT"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>

            {/* Full-width 4-column commercial trust strip */}
            <div className="mt-12 pt-8 border-t border-black/[0.08] dark:border-white/10 grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
              <div>
                <div className="font-[var(--font-display)] text-2xl font-semibold text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                  24 часа
                </div>
                <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8] mt-1 leading-relaxed">
                  Курьерская доставка и примерка по Ташкенту
                </div>
              </div>
              <div>
                <div className="font-[var(--font-display)] text-2xl font-semibold text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                  Stripe
                </div>
                <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8] mt-1 leading-relaxed">
                  Защищённая оплата картами Visa и Mastercard
                </div>
              </div>
              <div>
                <div className="font-[var(--font-display)] text-2xl font-semibold text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                  14 дней
                </div>
                <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8] mt-1 leading-relaxed">
                  Свободный обмен размера и возврат экипировки
                </div>
              </div>
              <div>
                <div className="font-[var(--font-display)] text-2xl font-semibold text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                  AI-поддержка
                </div>
                <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8] mt-1 leading-relaxed">
                  Быстрые ответы по размерам, доставке и абонементам
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. SaaS Gym Subscriptions (Free -> Pro -> VIP) */}
        <SubscriptionsSection
          subscription={subscription}
          loading={subscriptionLoading}
          resetting={subscriptionResetting}
          onUpgradePlan={(plan) => {
            setCheckoutExternalResult(null);
            setCheckoutSubscriptionPlan(plan);
            setCheckoutOpen(true);
          }}
          onResetDemo={handleResetSubscriptionDemo}
        />

        {/* 3. Featured Catalog Grid */}
        <section
          id="catalog"
          className="py-16 sm:py-20 border-t border-black/[0.08] dark:border-white/10"
        >
          <div className="max-w-[1200px] mx-auto px-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 mb-10">
              <div>
                <p className="text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA] mb-2">
                  Коллекция и клубные форматы
                </p>
                <h2 className="font-[var(--font-display)] text-3xl sm:text-4xl font-semibold text-[#111214] dark:text-[#F1F5F9] tracking-tight">
                  Каталог TEMPO SPORT
                </h2>
              </div>

              {/* Interactive segmented filter control */}
              <div
                role="group"
                aria-label="Фильтр каталога"
                className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#EAEAE6] dark:bg-[#1A2540] rounded-lg self-start sm:self-auto"
              >
                {(
                  [
                    { id: 'all', label: 'Все позиции' },
                    { id: 'footwear', label: 'Обувь −27%' },
                    { id: 'gear', label: 'Экипировка' },
                    { id: 'training', label: 'Тренировки и клуб' },
                  ] as const
                ).map((tab) => {
                  const active = filter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilter(tab.id)}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-[#131C31] text-[#111214] dark:text-[#F1F5F9] shadow-xs'
                          : 'text-[#5A5E66] dark:text-[#94A3B8] hover:text-[#111214] dark:hover:text-[#F1F5F9]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* New Year Footwear Sale Strip */}
            <div className="mb-8 px-5 py-4 rounded-xl bg-white dark:bg-[#131C31] border border-red-200/80 dark:border-rose-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-bold tracking-tight bg-[#DC2626] text-white tabular-nums">
                  −27% · Новый год
                </span>
                <p className="text-sm font-semibold text-[#111214] dark:text-[#F1F5F9]">
                  Новогодние скидки на всю спортивную обувь TEMPO SPORT
                </p>
                <span className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                  Скидка уже применена к ценам всех 6 моделей кроссовок и учитывается при оплате.
                </span>
              </div>
              {filter !== 'footwear' && (
                <button
                  type="button"
                  onClick={() => setFilter('footwear')}
                  className="text-xs font-semibold text-[#DC2626] dark:text-rose-400 hover:underline whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
                >
                  Показать только обувь
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
              {filteredProducts.map((product) => {
                const isAvailable = catalogStock[product.id] ?? product.inStock;
                return (
                <article
                  key={product.id}
                  className="group bg-white dark:bg-[#131C31] rounded-xl border border-black/[0.08] dark:border-white/10 overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md dark:hover:shadow-black/40"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedProduct(product)}
                    className="relative block w-full aspect-[4/3] overflow-hidden bg-[#EFEFED] dark:bg-[#1A2540] text-left cursor-pointer"
                  >
                    <SafeImage
                      src={product.imageUrl}
                      alt={product.name}
                      fallbackTitle={product.name}
                      className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                        !isAvailable ? 'opacity-65 grayscale-[30%]' : ''
                      }`}
                    />
                    {product.discountPercent && (
                      <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md text-[11px] font-bold tracking-tight bg-[#DC2626] text-white shadow-sm tabular-nums">
                        −{product.discountPercent}% · Новый год
                      </span>
                    )}
                  </button>

                  <div className="p-6 flex-1 flex flex-col justify-between gap-5">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                        <span className="font-medium">{product.categoryLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className={!isAvailable ? 'text-red-700 dark:text-red-400 font-medium' : ''}>
                          {isAvailable ? product.tag : 'Нет в наличии'}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setSelectedProduct(product)}
                        className="mt-2 block text-left text-base font-semibold text-[#111214] dark:text-[#F1F5F9] hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors cursor-pointer"
                      >
                        {product.name}
                      </button>

                      <p className="mt-2 text-xs text-[#5A5E66] dark:text-[#94A3B8] leading-relaxed line-clamp-2">
                        {product.shortDescription}
                      </p>
                    </div>

                    <div className="pt-4 border-t border-black/[0.06] dark:border-white/10 flex items-center justify-between gap-3">
                      <div className="tabular-nums min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span
                            className={`text-[15px] font-bold ${
                              product.discountPercent
                                ? 'text-[#DC2626] dark:text-rose-400'
                                : 'text-[#111214] dark:text-[#F1F5F9]'
                            }`}
                          >
                            {formatUzs(product.priceUzs)}
                          </span>
                          {product.originalPriceUzs && (
                            <span className="text-xs text-[#5A5E66] dark:text-[#94A3B8] line-through">
                              {formatUzs(product.originalPriceUzs)}
                            </span>
                          )}
                        </div>
                        <div className="flex items-baseline gap-1.5 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                          <span>{formatUsd(product.priceUsd)}</span>
                          {product.originalPriceUsd && (
                            <span className="line-through opacity-75">
                              {formatUsd(product.originalPriceUsd)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedProduct(product)}
                          className="px-3 py-2 text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8] hover:text-[#111214] dark:hover:text-[#F1F5F9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Подробнее
                        </button>
                        <button
                          type="button"
                          disabled={!isAvailable}
                          onClick={() => handleAddToCart(product)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold text-white bg-[#111214] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] disabled:bg-black/25 dark:disabled:bg-white/15 dark:disabled:text-white/45 disabled:cursor-not-allowed transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{isAvailable ? 'В корзину' : 'Закончился'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
              })}
            </div>
          </div>
        </section>

        {/* 5. Club & Studio Craftsmanship Band */}
        <section
          id="club"
          className="py-16 sm:py-20 border-t border-black/[0.08] dark:border-white/10 bg-white dark:bg-[#131C31]"
        >
          <div className="max-w-[1200px] mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5">
              <p className="text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA] mb-2">
                Флагманская студия
              </p>
              <h2 className="font-[var(--font-display)] text-3xl sm:text-4xl font-semibold text-[#111214] dark:text-[#F1F5F9] tracking-tight text-balance">
                Примерить экипировку и пробежать с клубом
              </h2>
              <p className="mt-4 text-sm text-[#3F434A] dark:text-[#CBD5E1] leading-relaxed">
                В студии TEMPO SPORT можно протестировать карбоновые кроссовки
                на механической дорожке, получить консультацию по пульсовым
                зонам и присоединиться к регулярным пробежкам в центре Ташкента.
              </p>
              <button
                type="button"
                onClick={() => setSupportOpen(true)}
                className="mt-6 inline-flex items-center gap-2 px-5 py-3 rounded-md text-sm font-semibold text-white bg-[#111214] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] transition-colors cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                <span>Задать вопрос AI-консультанту</span>
              </button>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-8 text-sm">
              <div className="pt-4 border-t border-black/[0.08] dark:border-white/10">
                <div className="text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8]">
                  Адрес и часы работы
                </div>
                <p className="mt-2 font-medium text-[#111214] dark:text-[#F1F5F9]">
                  {BUSINESS_INFO.address}
                </p>
                <p className="mt-1 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                  {BUSINESS_INFO.hours}
                </p>
              </div>

              <div className="pt-4 border-t border-black/[0.08] dark:border-white/10">
                <div className="text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8]">
                  Контакты и поддержка
                </div>
                <p className="mt-2 font-medium text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                  {BUSINESS_INFO.phone}
                </p>
                <p className="mt-1 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                  {BUSINESS_INFO.email}
                </p>
              </div>

              <div className="pt-4 border-t border-black/[0.08] dark:border-white/10">
                <div className="text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8]">
                  Доставка и примерка
                </div>
                <p className="mt-2 text-xs text-[#3F434A] dark:text-[#CBD5E1] leading-relaxed">
                  {BUSINESS_INFO.deliveryRules}
                </p>
              </div>

              <div className="pt-4 border-t border-black/[0.08] dark:border-white/10">
                <div className="text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8]">
                  Возврат и заморозка
                </div>
                <p className="mt-2 text-xs text-[#3F434A] dark:text-[#CBD5E1] leading-relaxed">
                  {BUSINESS_INFO.returnPolicy}
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-black/[0.08] dark:border-white/10 bg-[#F7F7F5] dark:bg-[#0B1120] py-10">
        <div className="max-w-[1200px] mx-auto px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-[var(--font-display)] text-sm font-semibold text-[#111214] dark:text-[#F1F5F9] tracking-wide">
              TEMPO SPORT
            </span>
            <span aria-hidden="true">·</span>
            <span>© {new Date().getFullYear()} Все права защищены</span>
            <span aria-hidden="true">·</span>
            <span>Ташкент</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#subscriptions" className="hover:text-[#111214] dark:hover:text-[#F1F5F9] transition-colors">
              Тарифы
            </a>
            <a href="#catalog" className="hover:text-[#111214] dark:hover:text-[#F1F5F9] transition-colors">
              Каталог
            </a>
            <a href="#club" className="hover:text-[#111214] dark:hover:text-[#F1F5F9] transition-colors">
              Клуб
            </a>
            <a
              href="/admin"
              onClick={(e) => {
                e.preventDefault();
                navigate('/admin');
              }}
              className="font-semibold text-[#111214] dark:text-[#F1F5F9] hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors"
            >
              Админ-панель
            </a>
          </div>
        </div>
      </footer>

      {/* Cart Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-5 z-40 px-4 py-3 rounded-lg bg-[#111214] dark:bg-[#1A2540] border border-transparent dark:border-white/15 text-white text-xs font-medium shadow-lg inline-flex items-center gap-2"
        >
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Modals & Drawers */}
      <ProductModal
        product={selectedProduct}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={(product, variant) => handleAddToCart(product, variant)}
      />

      {verifyingStripeReturn && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/55 dark:bg-black/75 backdrop-blur-[2px]"
        >
          <div className="px-6 py-5 rounded-xl bg-white dark:bg-[#131C31] border border-black/[0.08] dark:border-white/10 shadow-xl inline-flex items-center gap-3 text-sm font-medium text-[#111214] dark:text-[#F1F5F9]">
            <Loader2 className="w-5 h-5 animate-spin text-[#1D4ED8] dark:text-[#60A5FA]" />
            <span>Проверяем статус оплаты Stripe...</span>
          </div>
        </div>
      )}

      <CartDrawer
        open={cartOpen}
        items={cart}
        onClose={() => setCartOpen(false)}
        onUpdateQuantity={handleUpdateQuantity}
        onRemoveItem={handleRemoveItem}
        onProceedToCheckout={() => {
          setCartOpen(false);
          setCheckoutExternalResult(null);
          setCheckoutSubscriptionPlan(null);
          setCheckoutOpen(true);
        }}
      />

      <CheckoutModal
        open={checkoutOpen}
        items={cart}
        subscriptionPlan={checkoutSubscriptionPlan}
        currentTier={subscription?.currentTier ?? 'free'}
        externalResult={checkoutExternalResult}
        onClose={() => {
          setCheckoutOpen(false);
          setCheckoutSubscriptionPlan(null);
          setCheckoutExternalResult(null);
        }}
      />

      <SupportAgentWidget
        open={supportOpen}
        onToggle={() => setSupportOpen((prev) => !prev)}
        cartSummary={cartSummaryForAI}
        recentOrderNumbers={recentOrderNumbers}
      />
    </div>
  );
}
