import { useEffect, useState } from 'react';
import {
  X,
  Lock,
  CheckCircle2,
  AlertCircle,
  CreditCard,
  ShieldCheck,
  ArrowLeft,
  Loader2,
  Clock,
} from 'lucide-react';
import {
  calculateCartTotals,
  formatUsd,
  formatUzs,
  type CartItem,
  type CheckoutSessionPayload,
  type ConfirmedOrder,
  type CustomerDetails,
  type PaymentProtocolStep,
  type PaymentProvider,
  type SubscriptionPlan,
  type SubscriptionState,
  type SubscriptionTier,
} from '../shared/catalog';

interface CheckoutModalProps {
  open: boolean;
  items: CartItem[];
  subscriptionPlan?: SubscriptionPlan | null;
  currentTier?: SubscriptionTier;
  onClose: () => void;
  onOrderConfirmed: (order: ConfirmedOrder, subscription?: SubscriptionState) => void;
}

const PROVIDERS: Array<{
  id: PaymentProvider;
  name: string;
  subtitle: string;
  currency: 'USD' | 'UZS';
  protocol: string;
}> = [
  {
    id: 'stripe',
    name: 'Stripe',
    subtitle: 'Visa / Mastercard · Международные карты',
    currency: 'USD',
    protocol: 'PaymentIntent + HMAC Webhook',
  },
  {
    id: 'payme',
    name: 'Payme',
    subtitle: 'Uzcard / Humo · Локальный шлюз',
    currency: 'UZS',
    protocol: 'Merchant API JSON-RPC 2.0',
  },
  {
    id: 'click',
    name: 'Click',
    subtitle: 'Uzcard / Humo · Click Pass',
    currency: 'UZS',
    protocol: 'Shop API Prepare & Complete',
  },
  {
    id: 'multicard',
    name: 'Multicard',
    subtitle: 'Uzcard / Humo · Счёт на оплату',
    currency: 'UZS',
    protocol: 'Invoice API + HMAC Callback',
  },
];

type CheckoutStep = 'details' | 'gateway' | 'success' | 'failed';

const TIER_SHORT: Record<SubscriptionTier, string> = {
  free: 'Free',
  pro: 'Pro',
  vip: 'VIP',
};

// The server expires pending sessions after 15 minutes; warn the customer ahead of time.
const SESSION_WARNING_THRESHOLD_MS = 2 * 60 * 1000;

function formatSessionCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

export function CheckoutModal({
  open,
  items,
  subscriptionPlan = null,
  currentTier = 'free',
  onClose,
  onOrderConfirmed,
}: CheckoutModalProps) {
  const [step, setStep] = useState<CheckoutStep>('details');
  const [provider, setProvider] = useState<PaymentProvider>('stripe');
  const [customer, setCustomer] = useState<CustomerDetails>({
    fullName: '',
    phone: '+998 ',
    email: '',
    address: '',
    comment: '',
  });
  const [cardNumber, setCardNumber] = useState('4242 4242 4242 4242');
  const [cardExpiry, setCardExpiry] = useState('12/28');
  const [cardCvc, setCardCvc] = useState('424');
  const [localCard, setLocalCard] = useState('8600 1204 8832 4190');
  const [smsCode, setSmsCode] = useState('666666');

  const [session, setSession] = useState<CheckoutSessionPayload | null>(null);
  const [confirmedOrder, setConfirmedOrder] = useState<ConfirmedOrder | null>(null);
  const [failureReason, setFailureReason] = useState<string>('');
  const [failureTrace, setFailureTrace] = useState<PaymentProtocolStep[]>([]);
  const [formError, setFormError] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!open || step !== 'gateway' || !session) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open, step, session]);

  if (!open) return null;

  const isSubscription = Boolean(subscriptionPlan);
  const totals = subscriptionPlan
    ? {
        subtotalUzs: subscriptionPlan.priceUzs,
        subtotalUsd: subscriptionPlan.priceUsd,
        shippingUzs: 0,
        shippingUsd: 0,
        totalUzs: subscriptionPlan.priceUzs,
        totalUsd: subscriptionPlan.priceUsd,
        hasPhysicalItems: false,
      }
    : calculateCartTotals(items);

  const sessionExpiresAtMs = session ? Date.parse(session.expiresAt) : Number.NaN;
  const hasSessionExpiry = Number.isFinite(sessionExpiresAtMs);
  const sessionRemainingMs = hasSessionExpiry ? Math.max(0, sessionExpiresAtMs - nowMs) : 0;
  const isSessionExpired = hasSessionExpiry && sessionRemainingMs <= 0;
  const isSessionExpiringSoon =
    hasSessionExpiry && !isSessionExpired && sessionRemainingMs <= SESSION_WARNING_THRESHOLD_MS;

  const resetAndClose = () => {
    setStep('details');
    setSession(null);
    setConfirmedOrder(null);
    setFailureReason('');
    setFailureTrace([]);
    setFormError('');
    setLoading(false);
    onClose();
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!customer.fullName.trim() || !customer.phone.trim() || !customer.email.trim()) {
      setFormError('Пожалуйста, заполните имя, телефон и email.');
      return;
    }
    if (totals.hasPhysicalItems && !customer.address.trim()) {
      setFormError('Укажите адрес доставки для физических товаров.');
      return;
    }

    setLoading(true);
    try {
      const payload = subscriptionPlan
        ? { subscriptionPlanId: subscriptionPlan.id, customer, provider }
        : { items, customer, provider };

      const res = await fetch('/api/payments/create-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'Не удалось создать сессию оплаты.');
        return;
      }
      setSession(data);
      setStep('gateway');
    } catch {
      setFormError('Сетевая ошибка при подключении к платёжному шлюзу.');
    } finally {
      setLoading(false);
    }
  };

  const handleExecutePayment = async (outcome: 'success' | 'declined' | 'cancelled') => {
    if (!session) return;
    setLoading(true);
    setFormError('');

    // For Stripe card input, also detect declined test card number automatically
    let effectiveOutcome = outcome;
    if (
      outcome === 'success' &&
      session.provider === 'stripe' &&
      cardNumber.replace(/\s+/g, '').endsWith('0002')
    ) {
      effectiveOutcome = 'declined';
    }

    try {
      const res = await fetch('/api/payments/sandbox/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: session.sessionId,
          outcome: effectiveOutcome,
        }),
      });
      const data = await res.json();

      if (data.saved && data.order) {
        setConfirmedOrder(data.order);
        onOrderConfirmed(data.order, data.subscription);
        setStep('success');
      } else {
        setFailureReason(
          data.reason ||
            data.error ||
            'Оплата не подтверждена платёжным провайдером.'
        );
        setFailureTrace(Array.isArray(data.protocolTrace) ? data.protocolTrace : []);
        setStep('failed');
      }
    } catch {
      setFailureReason('Ошибка сети при подтверждении платежа. Заказ не создан.');
      setFailureTrace([]);
      setStep('failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/55 dark:bg-black/75 backdrop-blur-[2px]"
      onClick={resetAndClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-heading"
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-[#131C31] rounded-xl shadow-2xl border border-black/[0.08] dark:border-white/10 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="px-6 py-5 border-b border-black/[0.08] dark:border-white/10 flex items-center justify-between">
          <div>
            <h2
              id="checkout-heading"
              className="font-[var(--font-display)] text-xl font-semibold text-[#111214] dark:text-[#F1F5F9]"
            >
              {step === 'details' &&
                (subscriptionPlan
                  ? `Переход на тариф ${subscriptionPlan.shortName} (${TIER_SHORT[currentTier]} → ${subscriptionPlan.shortName})`
                  : 'Оформление и выбор оплаты')}
              {step === 'gateway' &&
                `Оплата через ${PROVIDERS.find((p) => p.id === provider)?.name}`}
              {step === 'success' &&
                (confirmedOrder?.subscriptionUpgrade
                  ? `Тариф обновлён: ${TIER_SHORT[confirmedOrder.subscriptionUpgrade.fromTier || 'free']} → ${TIER_SHORT[confirmedOrder.subscriptionUpgrade.toTier]}`
                  : 'Оплата подтверждена · Заказ сохранён')}
              {step === 'failed' &&
                (isSubscription
                  ? 'Оплата не прошла · Тариф не изменён'
                  : 'Оплата не прошла · Заказ не создан')}
            </h2>
            <p className="text-xs text-[#5A5E66] dark:text-[#94A3B8] mt-0.5 tabular-nums">
              {step === 'details' &&
                (subscriptionPlan
                  ? `${subscriptionPlan.name} · ${formatUzs(totals.totalUzs)} (${formatUsd(totals.totalUsd)})`
                  : `Сумма: ${formatUzs(totals.totalUzs)} (${formatUsd(totals.totalUsd)})`)}
              {step === 'gateway' &&
                session &&
                (isSubscription
                  ? `Сессия ${session.sessionId} · Тариф изменится только после подтверждения оплаты`
                  : `Сессия ${session.sessionId} · Заказ ещё не записан в БД`)}
              {step === 'success' &&
                confirmedOrder &&
                `Заказ ${confirmedOrder.orderNumber} подтверждён сервером`}
              {step === 'failed' &&
                (isSubscription
                  ? `Платёж отклонён, ваш текущий тариф ${TIER_SHORT[currentTier]} остался прежним`
                  : 'Платёжная сессия закрыта, товары остались в вашей корзине')}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Закрыть окно оплаты"
            className="p-2 -mr-2 text-[#5A5E66] dark:text-[#94A3B8] hover:text-[#111214] dark:hover:text-[#F1F5F9] rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* STEP 1: Customer Form + Provider Choice */}
        {step === 'details' && (
          <form onSubmit={handleCreateSession} className="p-6 space-y-6">
            {subscriptionPlan && (
              <div className="p-4 rounded-lg bg-[#F7F7F5] dark:bg-[#0B1120] border border-black/[0.08] dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA]">
                    Переход подписки: {TIER_SHORT[currentTier]} →{' '}
                    {subscriptionPlan.shortName}
                  </div>
                  <div className="text-sm font-semibold text-[#111214] dark:text-[#F1F5F9] mt-0.5">
                    {subscriptionPlan.name}
                  </div>
                  <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8] mt-0.5">
                    {subscriptionPlan.visitsLabel} · {subscriptionPlan.trainerLabel}
                  </div>
                </div>
                <div className="text-left sm:text-right tabular-nums shrink-0">
                  <div className="text-sm font-bold text-[#111214] dark:text-[#F1F5F9]">
                    {formatUzs(subscriptionPlan.priceUzs)}
                  </div>
                  <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                    {formatUsd(subscriptionPlan.priceUsd)} / мес
                  </div>
                </div>
              </div>
            )}

            <div>
              <h3 className="text-sm font-semibold text-[#111214] dark:text-[#F1F5F9] mb-3">
                1. Контактные данные
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#94A3B8] mb-1.5">
                    Имя и фамилия *
                  </label>
                  <input
                    type="text"
                    required
                    value={customer.fullName}
                    onChange={(e) =>
                      setCustomer({ ...customer, fullName: e.target.value })
                    }
                    placeholder="Тимур Алимов"
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] placeholder:text-[#5A5E66]/70 dark:placeholder:text-[#94A3B8] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#94A3B8] mb-1.5">
                    Телефон *
                  </label>
                  <input
                    type="tel"
                    required
                    value={customer.phone}
                    onChange={(e) =>
                      setCustomer({ ...customer, phone: e.target.value })
                    }
                    placeholder="+998 90 123 45 67"
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] placeholder:text-[#5A5E66]/70 dark:placeholder:text-[#94A3B8] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#94A3B8] mb-1.5">
                    Email (для чека и пропуска) *
                  </label>
                  <input
                    type="email"
                    required
                    value={customer.email}
                    onChange={(e) =>
                      setCustomer({ ...customer, email: e.target.value })
                    }
                    placeholder="client@example.com"
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] placeholder:text-[#5A5E66]/70 dark:placeholder:text-[#94A3B8] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#94A3B8] mb-1.5">
                    {totals.hasPhysicalItems
                      ? 'Адрес доставки (Ташкент / регион) *'
                      : 'Комментарий к активации'}
                  </label>
                  <input
                    type="text"
                    required={totals.hasPhysicalItems}
                    value={customer.address}
                    onChange={(e) =>
                      setCustomer({ ...customer, address: e.target.value })
                    }
                    placeholder={
                      totals.hasPhysicalItems
                        ? 'Ташкент, ул. Амира Темура, 15'
                        : 'Активация абонемента'
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] placeholder:text-[#5A5E66]/70 dark:placeholder:text-[#94A3B8] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA]"
                  />
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-[#111214] dark:text-[#F1F5F9] mb-3">
                2. Выберите платёжного провайдера
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {PROVIDERS.map((p) => {
                  const active = provider === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setProvider(p.id)}
                      className={`text-left p-4 rounded-lg border transition-colors duration-150 cursor-pointer ${
                        active
                          ? 'border-[#1D4ED8] dark:border-[#3B82F6] bg-[#EFF6FF] dark:bg-[#1E3A8A]/35'
                          : 'border-black/12 dark:border-white/15 bg-white dark:bg-[#1A2540] hover:border-black/30 dark:hover:border-white/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-[#111214] dark:text-[#F1F5F9]">
                          {p.name}
                        </span>
                        <span className="text-xs font-mono font-medium text-[#5A5E66] dark:text-[#94A3B8]">
                          {p.currency}
                        </span>
                      </div>
                      <div className="text-xs text-[#3F434A] dark:text-[#CBD5E1] mt-1">
                        {p.subtitle}
                      </div>
                      <div className="text-[11px] font-mono text-[#5A5E66] dark:text-[#94A3B8] mt-2">
                        {p.protocol}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {formError && (
              <div className="p-3.5 rounded-md bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/60 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="pt-4 border-t border-black/[0.08] dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                <div className="font-semibold text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                  К списанию:{' '}
                  {provider === 'stripe'
                    ? formatUsd(totals.totalUsd)
                    : formatUzs(totals.totalUzs)}
                </div>
                <div>Сохранение заказа только после подтверждения webhook</div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="px-6 py-3 rounded-md text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Создание сессии...</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Перейти к оплате</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* STEP 2: Interactive Gateway Verification */}
        {step === 'gateway' && session && (
          <div className="p-6 space-y-6">
            <button
              type="button"
              onClick={() => setStep('details')}
              disabled={loading}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A5E66] dark:text-[#94A3B8] hover:text-[#111214] dark:hover:text-[#F1F5F9] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Изменить способ оплаты</span>
            </button>

            {/* Server Session Metadata */}
            <div className="p-4 rounded-lg bg-[#F7F7F5] dark:bg-[#0B1120] border border-black/[0.08] dark:border-white/10 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#111214] dark:text-[#F1F5F9]">
                  Временная платёжная сессия (не сохранена как заказ)
                </span>
                <span className="font-mono text-[#5A5E66] dark:text-[#94A3B8]">
                  {session.mode === 'live' ? 'Live API' : 'Sandbox Webhook'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] text-[#3F434A] dark:text-[#CBD5E1] tabular-nums">
                <div>session_id: {session.sessionId}</div>
                <div>
                  amount:{' '}
                  {session.provider === 'stripe'
                    ? `${session.amountUsdCents} cents ($${session.amountUsd})`
                    : `${session.amountUzs.toLocaleString('ru-RU')} UZS (${session.amountTiyin.toLocaleString('ru-RU')} тийин)`}
                </div>
                {session.gatewayData.stripePaymentIntentId && (
                  <div className="sm:col-span-2 truncate">
                    payment_intent: {session.gatewayData.stripePaymentIntentId}
                  </div>
                )}
                {session.gatewayData.paymeMerchantId && (
                  <div className="sm:col-span-2 truncate">
                    payme_merchant: {session.gatewayData.paymeMerchantId} · JSON-RPC 2.0
                  </div>
                )}
                {session.gatewayData.clickServiceId && (
                  <div className="sm:col-span-2 truncate">
                    click_service_id: {session.gatewayData.clickServiceId} · merchant_id:{' '}
                    {session.gatewayData.clickMerchantId}
                  </div>
                )}
                {session.gatewayData.multicardInvoiceId && (
                  <div className="sm:col-span-2 truncate">
                    multicard_invoice: {session.gatewayData.multicardInvoiceId} · store:{' '}
                    {session.gatewayData.multicardStoreId}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 mt-1 border-t border-black/[0.08] dark:border-white/10">
                <span
                  className={`inline-flex items-center gap-1.5 font-semibold tabular-nums ${
                    isSessionExpired
                      ? 'text-red-700 dark:text-red-300'
                      : isSessionExpiringSoon
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-[#111214] dark:text-[#F1F5F9]'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {isSessionExpired
                      ? 'Резерв сессии истёк'
                      : hasSessionExpiry
                        ? `Резерв сессии: ещё ${formatSessionCountdown(sessionRemainingMs)}`
                        : 'Резерв сессии: 15 минут'}
                  </span>
                </span>
                <span
                  role="status"
                  aria-live="polite"
                  className="text-[11px] text-[#5A5E66] dark:text-[#94A3B8]"
                >
                  {isSessionExpired
                    ? 'Создайте новую сессию, чтобы продолжить'
                    : isSessionExpiringSoon
                      ? 'Подтвердите оплату, иначе сессия будет удалена'
                      : 'Суммы пересчитаны на сервере'}
                </span>
              </div>
            </div>

            {/* Provider-specific Payment Form */}
            {session.provider === 'stripe' ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#111214] dark:text-[#F1F5F9]">
                    <CreditCard className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA]" />
                    <span>Данные карты Visa / Mastercard (Stripe)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCardNumber('4242 4242 4242 4242')}
                      className="text-xs text-[#1D4ED8] dark:text-[#60A5FA] hover:underline cursor-pointer"
                    >
                      Тест: Успех
                    </button>
                    <span className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">·</span>
                    <button
                      type="button"
                      onClick={() => setCardNumber('4000 0000 0000 0002')}
                      className="text-xs text-[#5A5E66] dark:text-[#94A3B8] hover:text-[#111214] dark:hover:text-[#F1F5F9] hover:underline cursor-pointer"
                    >
                      Тест: Отказ
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-3">
                    <label className="block text-xs text-[#5A5E66] dark:text-[#94A3B8] mb-1">
                      Номер карты
                    </label>
                    <input
                      type="text"
                      value={cardNumber}
                      onChange={(e) => setCardNumber(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-[#5A5E66] dark:text-[#94A3B8] mb-1">
                      Срок действия
                    </label>
                    <input
                      type="text"
                      value={cardExpiry}
                      onChange={(e) => setCardExpiry(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#5A5E66] dark:text-[#94A3B8] mb-1">CVC</label>
                    <input
                      type="text"
                      value={cardCvc}
                      onChange={(e) => setCardCvc(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA]"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#111214] dark:text-[#F1F5F9]">
                  <ShieldCheck className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA]" />
                  <span>
                    Подтверждение карты Uzcard / Humo ({PROVIDERS.find((p) => p.id === session.provider)?.name})
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-[#5A5E66] dark:text-[#94A3B8] mb-1">
                      Номер карты Uzcard / Humo
                    </label>
                    <input
                      type="text"
                      value={localCard}
                      onChange={(e) => setLocalCard(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#5A5E66] dark:text-[#94A3B8] mb-1">
                      SMS-код 3DS
                    </label>
                    <input
                      type="text"
                      value={smsCode}
                      onChange={(e) => setSmsCode(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] border border-black/15 dark:border-white/15 rounded-md focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA]"
                    />
                  </div>
                </div>
                <p className="text-xs text-[#5A5E66] dark:text-[#94A3B8] leading-relaxed">
                  {session.provider === 'payme' &&
                    'При подтверждении сервер последовательно выполнит методы Payme Merchant API: CheckPerformTransaction → CreateTransaction → PerformTransaction и сохранит заказ только на финальном шаге.'}
                  {session.provider === 'click' &&
                    'При подтверждении сервер проверит MD5 sign_string для Click Prepare (action=0) и Click Complete (action=1), сохраняя заказ только при error=0.'}
                  {session.provider === 'multicard' &&
                    'При подтверждении Multicard отправит подписанный HMAC-SHA256 callback по счёту, после чего сервер сохранит заказ.'}
                </p>
              </div>
            )}

            {/* Action Buttons: Success vs Decline vs Cancel */}
            <div className="pt-4 border-t border-black/[0.08] dark:border-white/10 space-y-3">
              {isSessionExpired && (
                <div className="p-3.5 rounded-md bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-950 dark:text-amber-100 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-300" />
                  <span>
                    Время резервации истекло: платёж по этой сессии не будет принят, заказ не
                    создан. Вернитесь к оформлению, чтобы получить новую сессию.
                  </span>
                </div>
              )}
              <button
                type="button"
                disabled={loading || isSessionExpired}
                onClick={() => handleExecutePayment('success')}
                className="w-full py-3.5 px-6 rounded-md text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Проверка подписи webhook на сервере...</span>
                  </>
                ) : (
                  <span>
                    Оплатить{' '}
                    {session.provider === 'stripe'
                      ? formatUsd(session.amountUsd)
                      : formatUzs(session.amountUzs)}
                  </span>
                )}
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleExecutePayment('declined')}
                  className="py-2.5 px-4 rounded-md text-xs font-semibold text-[#111214] dark:text-[#F1F5F9] border border-black/15 dark:border-white/15 hover:border-red-500 dark:hover:border-red-400/70 hover:text-red-700 dark:hover:text-red-300 transition-colors cursor-pointer"
                >
                  Смоделировать отказ банка
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleExecutePayment('cancelled')}
                  className="py-2.5 px-4 rounded-md text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8] border border-black/15 dark:border-white/15 hover:border-[#111214] dark:hover:border-white/35 hover:text-[#111214] dark:hover:text-[#F1F5F9] transition-colors cursor-pointer"
                >
                  Отменить оплату
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3A: Payment Confirmed & Order Persisted */}
        {step === 'success' && confirmedOrder && (
          <div className="p-6 space-y-6">
            <div className="p-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-sm text-emerald-950 dark:text-emerald-100">
                <div className="font-semibold">
                  {confirmedOrder.subscriptionUpgrade
                    ? `Переход ${TIER_SHORT[confirmedOrder.subscriptionUpgrade.fromTier || 'free']} → ${TIER_SHORT[confirmedOrder.subscriptionUpgrade.toTier]} выполнен (заказ ${confirmedOrder.orderNumber})`
                    : `Заказ ${confirmedOrder.orderNumber} подтверждён и сохранён`}
                </div>
                <p className="text-xs text-emerald-900 dark:text-emerald-200/90 mt-1">
                  Способ проверки: {confirmedOrder.verificationMethod}.{' '}
                  {confirmedOrder.subscriptionUpgrade
                    ? `Новый цифровой пропуск «${confirmedOrder.subscriptionUpgrade.planName}» активирован и отправлен на ${confirmedOrder.customer.email}.`
                    : `Чек направлен на ${confirmedOrder.customer.email}.`}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs border-y border-black/[0.08] dark:border-white/10 py-4 tabular-nums">
              <div>
                <div className="text-[#5A5E66] dark:text-[#94A3B8]">Провайдер</div>
                <div className="font-semibold text-[#111214] dark:text-[#F1F5F9] mt-1">
                  {confirmedOrder.providerLabel}
                </div>
              </div>
              <div>
                <div className="text-[#5A5E66] dark:text-[#94A3B8]">ID транзакции</div>
                <div className="font-mono font-medium text-[#111214] dark:text-[#F1F5F9] mt-1 truncate">
                  {confirmedOrder.providerTransactionId}
                </div>
              </div>
              <div>
                <div className="text-[#5A5E66] dark:text-[#94A3B8]">Оплачено</div>
                <div className="font-bold text-[#111214] dark:text-[#F1F5F9] mt-1">
                  {confirmedOrder.currencyCharged === 'USD'
                    ? formatUsd(confirmedOrder.amountUsd)
                    : formatUzs(confirmedOrder.amountUzs)}
                </div>
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-[#111214] dark:text-[#F1F5F9] mb-2.5">
                Серверная трассировка верификации
              </div>
              <ol className="space-y-2 text-xs">
                {confirmedOrder.protocolTrace.map((trace, i) => (
                  <li
                    key={`${trace.step}-${i}`}
                    className="p-3 rounded-md bg-[#F7F7F5] dark:bg-[#0B1120] border border-black/[0.06] dark:border-white/10"
                  >
                    <div className="flex items-center justify-between gap-2 font-medium text-[#111214] dark:text-[#F1F5F9]">
                      <span>
                        {i + 1}. {trace.step}
                      </span>
                      <span className="font-mono text-[11px] text-[#5A5E66] dark:text-[#94A3B8]">
                        {trace.endpoint}
                      </span>
                    </div>
                    <p className="text-[#5A5E66] dark:text-[#94A3B8] mt-1">{trace.detail}</p>
                  </li>
                ))}
              </ol>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={resetAndClose}
                className="px-6 py-3 rounded-md text-sm font-semibold text-white bg-[#111214] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] transition-colors cursor-pointer"
              >
                {confirmedOrder.subscriptionUpgrade
                  ? 'Готово · Посмотреть обновлённый тариф'
                  : 'Готово · Перейти к заказам'}
              </button>
            </div>
          </div>
        )}

        {/* STEP 3B: Payment Declined / Cancelled -> NO ORDER SAVED */}
        {step === 'failed' && (
          <div className="p-6 space-y-6">
            <div className="p-4 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/60 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
              <div className="text-sm text-red-950 dark:text-red-100">
                <div className="font-semibold">
                  {isSubscription
                    ? `Оплата отклонена — тариф остался ${TIER_SHORT[currentTier]}`
                    : 'Оплата отклонена — заказ НЕ сохранён в базе'}
                </div>
                <p className="text-xs text-red-900 dark:text-red-200/90 mt-1">{failureReason}</p>
              </div>
            </div>

            {failureTrace.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-[#111214] dark:text-[#F1F5F9] mb-2.5">
                  Серверный журнал отклонения
                </div>
                <ol className="space-y-2 text-xs">
                  {failureTrace.map((trace, i) => (
                    <li
                      key={`${trace.step}-${i}`}
                      className="p-3 rounded-md bg-[#F7F7F5] dark:bg-[#0B1120] border border-black/[0.06] dark:border-white/10"
                    >
                      <div className="flex items-center justify-between gap-2 font-medium text-[#111214] dark:text-[#F1F5F9]">
                        <span>
                          {i + 1}. {trace.step}
                        </span>
                        <span className="font-mono text-[11px] text-[#5A5E66] dark:text-[#94A3B8]">
                          {trace.endpoint}
                        </span>
                      </div>
                      <p className="text-[#5A5E66] dark:text-[#94A3B8] mt-1">{trace.detail}</p>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={resetAndClose}
                className="px-5 py-2.5 rounded-md text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8] border border-black/15 dark:border-white/15 hover:text-[#111214] dark:hover:text-[#F1F5F9] dark:hover:border-white/35 cursor-pointer"
              >
                Закрыть
              </button>
              <button
                type="button"
                onClick={() => setStep('details')}
                className="px-5 py-2.5 rounded-md text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] cursor-pointer"
              >
                Выбрать другой способ оплаты
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
