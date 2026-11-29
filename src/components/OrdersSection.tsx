import { useState } from 'react';
import { ChevronDown, ChevronUp, CheckCircle2 } from 'lucide-react';
import {
  formatUsd,
  formatUzs,
  type ConfirmedOrder,
} from '../shared/catalog';

interface OrdersSectionProps {
  orders: ConfirmedOrder[];
  loading: boolean;
}

export function OrdersSection({ orders, loading }: OrdersSectionProps) {
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);

  return (
    <section
      id="orders"
      className="py-16 sm:py-20 border-t border-black/[0.08] dark:border-white/10"
    >
      <div className="max-w-[1200px] mx-auto px-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA] mb-2">
              История подтверждённых покупок
            </p>
            <h2 className="font-[var(--font-display)] text-3xl sm:text-4xl font-semibold text-[#111214] dark:text-[#F1F5F9] tracking-tight">
              Оплаченные заказы
            </h2>
          </div>
          <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8] tabular-nums">
            Сохранено в базе:{' '}
            <strong className="text-[#111214] dark:text-[#F1F5F9]">
              {orders.length}
            </strong>
          </div>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-[#5A5E66] dark:text-[#94A3B8]">
            Загрузка подтверждённых заказов...
          </div>
        ) : orders.length === 0 ? (
          <div className="bg-white dark:bg-[#131C31] border border-black/[0.08] dark:border-white/10 rounded-xl p-8 sm:p-10 text-center">
            <h3 className="text-base font-semibold text-[#111214] dark:text-[#F1F5F9]">
              Подтверждённых заказов пока нет
            </h3>
            <p className="mt-2 text-sm text-[#5A5E66] dark:text-[#94A3B8] max-w-lg mx-auto leading-relaxed">
              Неоплаченные корзины и отменённые попытки оплаты не сохраняются.
              Оформите и оплатите любой товар через Stripe, Payme, Click или
              Multicard — заказ появится здесь сразу после верификации платежа.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => {
              const isOpen = expandedOrder === order.orderNumber;
              return (
                <article
                  key={order.orderNumber}
                  className="bg-white dark:bg-[#131C31] border border-black/[0.08] dark:border-white/10 rounded-xl overflow-hidden"
                >
                  <div className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Оплачен</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono font-semibold text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                          {order.orderNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{order.providerLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {new Date(order.paidAt).toLocaleString('ru-RU', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      <div className="text-sm font-medium text-[#111214] dark:text-[#F1F5F9]">
                        {order.items
                          .map((i) => `${i.name} (${i.variant}) × ${i.quantity}`)
                          .join(', ')}
                      </div>

                      <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                        Покупатель: {order.customer.fullName} · {order.customer.email} ·{' '}
                        <span className="font-mono">{order.providerTransactionId}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between lg:justify-end gap-6 pt-3 lg:pt-0 border-t lg:border-t-0 border-black/[0.06] dark:border-white/10">
                      <div className="text-left lg:text-right tabular-nums">
                        <div className="text-base font-bold text-[#111214] dark:text-[#F1F5F9]">
                          {order.currencyCharged === 'USD'
                            ? formatUsd(order.amountUsd)
                            : formatUzs(order.amountUzs)}
                        </div>
                        <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                          {order.currencyCharged === 'USD'
                            ? formatUzs(order.amountUzs)
                            : formatUsd(order.amountUsd)}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedOrder(isOpen ? null : order.orderNumber)
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#111214] dark:text-[#F1F5F9] border border-black/15 dark:border-white/15 hover:border-[#111214] dark:hover:border-[#60A5FA] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>Детали проверки</span>
                        {isOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="px-6 py-5 bg-[#F7F7F5] dark:bg-[#0B1120] border-t border-black/[0.08] dark:border-white/10 space-y-4 text-xs">
                      <div className="flex flex-wrap gap-x-6 gap-y-2 text-[#3F434A] dark:text-[#CBD5E1]">
                        <div>
                          <span className="text-[#5A5E66] dark:text-[#94A3B8]">
                            Верификация:{' '}
                          </span>
                          <span className="font-medium text-[#111214] dark:text-[#F1F5F9]">
                            {order.verificationMethod}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#5A5E66] dark:text-[#94A3B8]">
                            Адрес / доставка:{' '}
                          </span>
                          <span className="font-medium text-[#111214] dark:text-[#F1F5F9]">
                            {order.customer.address}
                          </span>
                        </div>
                      </div>

                      <ol className="space-y-2">
                        {order.protocolTrace.map((step, index) => (
                          <li
                            key={`${step.step}-${index}`}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 py-2 border-b last:border-b-0 border-black/[0.06] dark:border-white/10"
                          >
                            <div>
                              <span className="font-mono text-[#5A5E66] dark:text-[#94A3B8] mr-2 tabular-nums">
                                0{index + 1}.
                              </span>
                              <span className="font-semibold text-[#111214] dark:text-[#F1F5F9]">
                                {step.step}
                              </span>
                              <span className="text-[#5A5E66] dark:text-[#94A3B8] ml-2">
                                — {step.detail}
                              </span>
                            </div>
                            <span className="font-mono text-[11px] text-[#5A5E66] dark:text-[#94A3B8] shrink-0">
                              {step.endpoint}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
