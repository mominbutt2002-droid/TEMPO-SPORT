import { useEffect, useState } from 'react';
import {
  X,
  Lock,
  CheckCircle2,
  AlertCircle,
  CreditCard,
  ArrowLeft,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import {
  CATALOG,
  calculateCartTotals,
  formatUsd,
  formatUzs,
  type CartItem,
  type CheckoutSessionPayload,
  type ConfirmedOrder,
  type CustomerDetails,
  type SubscriptionPlan,
  type SubscriptionTier,
} from '../shared/catalog';

export type CheckoutExternalResult =
  | { type: 'success'; order: ConfirmedOrder }
  | { type: 'cancelled' }
  | { type: 'error'; message: string };

interface CheckoutModalProps {
  open: boolean;
  items: CartItem[];
  subscriptionPlan?: SubscriptionPlan | null;
  currentTier?: SubscriptionTier;
  externalResult?: CheckoutExternalResult | null;
  onClose: () => void;
}

interface StripeStatusInfo {
  configured: boolean;
  mode: 'live' | 'test' | 'unconfigured';
  keyType: 'test' | 'live' | 'unconfigured';
  webhookConfigured: boolean;
}

type CheckoutStep = 'details' | 'redirect' | 'success' | 'cancelled' | 'error';

const TIER_SHORT: Record<SubscriptionTier, string> = {
  free: 'Free',
  pro: 'Pro',
  vip: 'VIP',
};

export function CheckoutModal({
  open,
  items,
  subscriptionPlan = null,
  currentTier = 'free',
  externalResult = null,
  onClose,
}: CheckoutModalProps) {
  const [step, setStep] = useState<CheckoutStep>('details');
  const [stripeStatus, setStripeStatus] = useState<StripeStatusInfo | null>(null);
  const [customer, setCustomer] = useState<CustomerDetails>({
    fullName: '',
    phone: '+998 ',
    email: '',
    address: '',
    comment: '',
  });

  const [checkoutUrl, setCheckoutUrl] = useState<string>('');
  const [confirmedOrder, setConfirmedOrder] = useState<ConfirmedOrder | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;

    if (externalResult) {
      if (externalResult.type === 'success') {
        setConfirmedOrder(externalResult.order);
        setErrorMessage('');
        setStep('success');
      } else if (externalResult.type === 'cancelled') {
        setConfirmedOrder(null);
        setErrorMessage('');
        setStep('cancelled');
      } else {
        setConfirmedOrder(null);
        setErrorMessage(externalResult.message);
        setStep('error');
      }
    } else {
      setConfirmedOrder(null);
      setErrorMessage('');
      setFormError('');
      setCheckoutUrl('');
      setStep('details');
    }
  }, [open, externalResult]);

  useEffect(() => {
    if (!open || externalResult) return;
    let active = true;
    fetch('/api/payments/stripe/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((json: StripeStatusInfo | null) => {
        if (active && json) {
          setStripeStatus(json);
        }
      })
      .catch(() => {
        // ignore status check errors
      });
    return () => {
      active = false;
    };
  }, [open, externalResult]);

  if (!open) return null;

  const isSubscription = Boolean(subscriptionPlan || confirmedOrder?.subscriptionUpgrade);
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

  const resetAndClose = () => {
    setStep('details');
    setCheckoutUrl('');
    setConfirmedOrder(null);
    setErrorMessage('');
    setFormError('');
    setLoading(false);
    onClose();
  };

  const openOfficialStripeCheckout = (url: string) => {
    setCheckoutUrl(url);
    try {
      if (window.self === window.top) {
        window.location.assign(url);
        return;
      }
      if (window.top) {
        window.top.location.href = url;
      }
    } catch {
      // Cross-origin iframe prevented top-level navigation; show direct Stripe link button below
    }
    setStep('redirect');
  };

  const handleStartStripeCheckout = async (e: React.FormEvent) => {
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
        ? { subscriptionPlanId: subscriptionPlan.id, customer, provider: 'stripe' }
        : { items, customer, provider: 'stripe' };

      const res = await fetch('/api/payments/create-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as Partial<CheckoutSessionPayload> & { error?: string };

      if (!res.ok || !data.checkoutUrl) {
        setFormError(data.error || 'Не удалось открыть страницу оплаты Stripe.');
        return;
      }

      openOfficialStripeCheckout(data.checkoutUrl);
    } catch {
      setFormError('Сетевая ошибка при подключении к Stripe. Попробуйте ещё раз.');
    } finally {
      setLoading(false);
    }
  };

  const stripeReady = stripeStatus === null || stripeStatus.configured;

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
                  : 'Оформление заказа · Stripe')}
              {step === 'redirect' && 'Переход на страницу оплаты Stripe'}
              {step === 'success' &&
                (confirmedOrder?.subscriptionUpgrade
                  ? `Тариф обновлён: ${TIER_SHORT[confirmedOrder.subscriptionUpgrade.fromTier || 'free']} → ${TIER_SHORT[confirmedOrder.subscriptionUpgrade.toTier]}`
                  : 'Оплата прошла успешно')}
              {step === 'cancelled' && 'Оплата отменена'}
              {step === 'error' && 'Оплата не завершена'}
            </h2>
            <p className="text-xs text-[#5A5E66] dark:text-[#94A3B8] mt-0.5 tabular-nums">
              {step === 'details' &&
                (subscriptionPlan
                  ? `${subscriptionPlan.name} · ${formatUsd(totals.totalUsd)} (${formatUzs(totals.totalUzs)})`
                  : `К оплате: ${formatUsd(totals.totalUsd)} (${formatUzs(totals.totalUzs)})`)}
              {step === 'redirect' &&
                `Сумма к оплате: ${formatUsd(totals.totalUsd)} (${formatUzs(totals.totalUzs)})`}
              {step === 'success' &&
                confirmedOrder &&
                `Заказ ${confirmedOrder.orderNumber} успешно оплачен`}
              {step === 'cancelled' &&
                (isSubscription
                  ? `Текущий тариф ${TIER_SHORT[currentTier]} не изменён`
                  : 'Заказ не оформлен, товары сохранены в корзине')}
              {step === 'error' && 'Попробуйте повторить оплату позже'}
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

        {/* STEP 1: Customer Details -> Official Stripe Hosted Checkout */}
        {step === 'details' && (
          <form onSubmit={handleStartStripeCheckout} className="p-6 space-y-6">
            {subscriptionPlan ? (
              <div className="p-4 rounded-lg bg-[#F7F7F5] dark:bg-[#0B1120] border border-black/[0.08] dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA]">
                    Переход подписки: {TIER_SHORT[currentTier]} → {subscriptionPlan.shortName}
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
                    {formatUsd(subscriptionPlan.priceUsd)} / мес
                  </div>
                  <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                    {formatUzs(subscriptionPlan.priceUzs)}
                  </div>
                </div>
              </div>
            ) : (
              items.length > 0 && (
                <div className="p-4 rounded-lg bg-[#F7F7F5] dark:bg-[#0B1120] border border-black/[0.08] dark:border-white/10 space-y-2 text-xs">
                  <div className="font-semibold text-[#111214] dark:text-[#F1F5F9]">
                    Состав заказа ({items.reduce((s, i) => s + i.quantity, 0)} шт.)
                  </div>
                  <div className="space-y-1.5">
                    {items.map((item) => {
                      const p = CATALOG.find((c) => c.id === item.productId);
                      if (!p) return null;
                      return (
                        <div
                          key={`${item.productId}-${item.variant}`}
                          className="flex items-center justify-between gap-2 text-[#3F434A] dark:text-[#CBD5E1]"
                        >
                          <span className="truncate">
                            {p.name} ({item.variant}) × {item.quantity}
                          </span>
                          <span className="font-medium tabular-nums shrink-0">
                            {formatUsd(p.priceUsd * item.quantity)}
                          </span>
                        </div>
                      );
                    })}
                    {totals.shippingUsd > 0 && (
                      <div className="flex items-center justify-between gap-2 text-[#5A5E66] dark:text-[#94A3B8] pt-1 border-t border-black/[0.06] dark:border-white/10">
                        <span>Курьерская доставка по Ташкенту</span>
                        <span className="tabular-nums shrink-0">{formatUsd(totals.shippingUsd)}</span>
                      </div>
                    )}
                  </div>
                </div>
              )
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
                    onChange={(e) => setCustomer({ ...customer, fullName: e.target.value })}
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
                    onChange={(e) => setCustomer({ ...customer, phone: e.target.value })}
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
                    onChange={(e) => setCustomer({ ...customer, email: e.target.value })}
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
                    onChange={(e) => setCustomer({ ...customer, address: e.target.value })}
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
                2. Оплата через Stripe
              </h3>
              <div className="p-4 rounded-lg border border-[#1D4ED8] dark:border-[#3B82F6] bg-[#EFF6FF]/60 dark:bg-[#1E3A8A]/25 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA]" />
                    <span className="text-sm font-bold text-[#111214] dark:text-[#F1F5F9]">
                      Stripe Checkout · Visa / Mastercard / Apple Pay
                    </span>
                  </div>
                </div>
                <p className="text-xs text-[#3F434A] dark:text-[#CBD5E1] leading-relaxed">
                  После нажатия кнопки откроется официальная защищённая страница Stripe.
                  Данные карты вводятся только на стороне Stripe и не сохраняются на сайте магазина.
                </p>
                {stripeStatus && !stripeStatus.configured && (
                  <p className="text-xs font-medium text-amber-800 dark:text-amber-300 leading-relaxed pt-1">
                    Оплата временно недоступна: ключ <code className="font-mono">STRIPE_SECRET_KEY</code>{' '}
                    не добавлен в Settings → Secrets.
                  </p>
                )}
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
                  К оплате в Stripe: {formatUsd(totals.totalUsd)} ({formatUzs(totals.totalUzs)})
                </div>
                <div>Безопасная оплата на странице Stripe</div>
              </div>
              <button
                type="submit"
                disabled={loading || !stripeReady}
                className="px-6 py-3 rounded-md text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] disabled:opacity-55 disabled:cursor-not-allowed transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Переход в Stripe...</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Оплатить в Stripe · {formatUsd(totals.totalUsd)}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* STEP 2: Direct Official Stripe Checkout Link (fallback if browser blocks iframe top redirect) */}
        {step === 'redirect' && checkoutUrl && (
          <div className="p-6 space-y-6">
            <div className="p-5 rounded-lg bg-[#EFF6FF]/60 dark:bg-[#1E3A8A]/25 border border-[#1D4ED8]/30 dark:border-[#3B82F6]/40 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#111214] dark:text-[#F1F5F9]">
                <Lock className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA]" />
                <span>Защищённая страница оплаты Stripe готова</span>
              </div>
              <p className="text-xs text-[#3F434A] dark:text-[#CBD5E1] leading-relaxed">
                Нажмите кнопку ниже, чтобы открыть официальную форму оплаты Stripe. После завершения
                оплаты вы автоматически вернётесь в магазин TEMPO SPORT.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep('details')}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8] hover:text-[#111214] dark:hover:text-[#F1F5F9] border border-black/15 dark:border-white/15 rounded-md cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Изменить данные</span>
              </button>

              <a
                href={checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-6 py-3 rounded-md text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <span>Открыть страницу оплаты Stripe</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>
          </div>
        )}

        {/* STEP 3A: Clean Customer Confirmation (No technical logs) */}
        {step === 'success' && confirmedOrder && (
          <div className="p-6 space-y-6">
            <div className="p-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-sm text-emerald-950 dark:text-emerald-100">
                <div className="font-semibold">
                  {confirmedOrder.subscriptionUpgrade
                    ? `Переход ${TIER_SHORT[confirmedOrder.subscriptionUpgrade.fromTier || 'free']} → ${TIER_SHORT[confirmedOrder.subscriptionUpgrade.toTier]} выполнен`
                    : `Заказ ${confirmedOrder.orderNumber} подтверждён`}
                </div>
                <p className="text-xs text-emerald-900 dark:text-emerald-200/90 mt-1">
                  {confirmedOrder.subscriptionUpgrade
                    ? `Ваш пропуск «${confirmedOrder.subscriptionUpgrade.planName}» активирован. Чек отправлен на ${confirmedOrder.customer.email}.`
                    : `Спасибо за покупку! Чек и детали доставки отправлены на ${confirmedOrder.customer.email}.`}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs border-y border-black/[0.08] dark:border-white/10 py-4 tabular-nums">
              <div>
                <div className="text-[#5A5E66] dark:text-[#94A3B8]">Номер заказа</div>
                <div className="font-semibold text-[#111214] dark:text-[#F1F5F9] mt-1">
                  {confirmedOrder.orderNumber}
                </div>
              </div>
              <div>
                <div className="text-[#5A5E66] dark:text-[#94A3B8]">Способ оплаты</div>
                <div className="font-semibold text-[#111214] dark:text-[#F1F5F9] mt-1">
                  Stripe
                </div>
              </div>
              <div>
                <div className="text-[#5A5E66] dark:text-[#94A3B8]">Оплачено</div>
                <div className="font-bold text-[#111214] dark:text-[#F1F5F9] mt-1">
                  {formatUsd(confirmedOrder.amountUsd)} ({formatUzs(confirmedOrder.amountUzs)})
                </div>
              </div>
            </div>

            {confirmedOrder.items.length > 0 && (
              <div className="space-y-2 text-xs">
                <div className="font-semibold text-[#111214] dark:text-[#F1F5F9]">
                  {confirmedOrder.subscriptionUpgrade ? 'Оформленный тариф' : 'Товары в заказе'}
                </div>
                <ul className="space-y-1.5">
                  {confirmedOrder.items.map((item, idx) => (
                    <li
                      key={`${item.productId}-${item.variant}-${idx}`}
                      className="flex items-center justify-between gap-3 py-2 px-3 rounded-md bg-[#F7F7F5] dark:bg-[#0B1120] text-[#3F434A] dark:text-[#CBD5E1]"
                    >
                      <span>
                        {item.name} ({item.variant}) × {item.quantity}
                      </span>
                      <span className="font-medium tabular-nums">
                        {formatUsd(item.unitPriceUsd * item.quantity)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={resetAndClose}
                className="px-6 py-3 rounded-md text-sm font-semibold text-white bg-[#111214] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] transition-colors cursor-pointer"
              >
                {confirmedOrder.subscriptionUpgrade
                  ? 'Готово · Посмотреть обновлённый тариф'
                  : 'Готово · Вернуться на витрину'}
              </button>
            </div>
          </div>
        )}

        {/* STEP 3B: Customer Cancelled on Stripe Page */}
        {step === 'cancelled' && (
          <div className="p-6 space-y-6">
            <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/60 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-sm text-amber-950 dark:text-amber-100">
                <div className="font-semibold">Оплата отменена на странице Stripe</div>
                <p className="text-xs text-amber-900 dark:text-amber-200/90 mt-1">
                  Средства не списаны, заказ не создан. Вы можете вернуться к оформлению и оплатить
                  покупку в любое время.
                </p>
              </div>
            </div>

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
                Попробовать снова
              </button>
            </div>
          </div>
        )}

        {/* STEP 3C: Clean Error Notice (No technical logs) */}
        {step === 'error' && (
          <div className="p-6 space-y-6">
            <div className="p-4 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/60 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
              <div className="text-sm text-red-950 dark:text-red-100">
                <div className="font-semibold">Не удалось подтвердить оплату</div>
                <p className="text-xs text-red-900 dark:text-red-200/90 mt-1">
                  {errorMessage || 'Оплата не была завершена на стороне Stripe.'}
                </p>
              </div>
            </div>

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
                Вернуться к оформлению
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
