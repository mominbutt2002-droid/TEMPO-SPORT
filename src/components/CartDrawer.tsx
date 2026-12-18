import { Minus, Plus, Trash2, X, ArrowRight } from 'lucide-react';
import {
  CATALOG,
  FREE_DELIVERY_THRESHOLD_UZS,
  calculateCartTotals,
  formatUsd,
  formatUzs,
  type CartItem,
} from '../shared/catalog';
import { SafeImage } from './SafeImage';

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  onClose: () => void;
  onUpdateQuantity: (productId: string, variant: string, delta: number) => void;
  onRemoveItem: (productId: string, variant: string) => void;
  onProceedToCheckout: () => void;
}

export function CartDrawer({
  open,
  items,
  onClose,
  onUpdateQuantity,
  onRemoveItem,
  onProceedToCheckout,
}: CartDrawerProps) {
  if (!open) return null;

  const totals = calculateCartTotals(items);
  const remainingForFreeShipping = Math.max(
    0,
    FREE_DELIVERY_THRESHOLD_UZS - totals.subtotalUzs
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Корзина покупок"
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#131C31] h-full flex flex-col shadow-2xl border-l border-black/[0.08] dark:border-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-black/[0.08] dark:border-white/10 flex items-center justify-between">
          <div>
            <h2 className="font-[var(--font-display)] text-xl font-semibold text-[#111214] dark:text-[#F1F5F9]">
              Корзина
            </h2>
            <p className="text-xs text-[#5A5E66] dark:text-[#94A3B8] mt-0.5">
              Заказ сохраняется только после подтверждённой оплаты
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть корзину"
            className="p-2 -mr-2 text-[#5A5E66] dark:text-[#94A3B8] hover:text-[#111214] dark:hover:text-[#F1F5F9] rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Free shipping indicator */}
        {items.length > 0 && totals.hasPhysicalItems && (
          <div className="px-6 py-3 bg-[#F7F7F5] dark:bg-[#0B1120] border-b border-black/[0.06] dark:border-white/10 text-xs text-[#3F434A] dark:text-[#CBD5E1] tabular-nums">
            {remainingForFreeShipping === 0 ? (
              <span>Бесплатная курьерская доставка по Ташкенту активирована</span>
            ) : (
              <span>
                До бесплатной доставки по Ташкенту осталось{' '}
                <strong className="font-semibold text-[#111214] dark:text-[#F1F5F9]">
                  {formatUzs(remainingForFreeShipping)}
                </strong>
              </span>
            )}
          </div>
        )}

        {/* Line Items */}
        <div className="flex-1 overflow-y-auto px-6 py-4 divide-y divide-black/[0.06] dark:divide-white/10">
          {items.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-sm font-medium text-[#111214] dark:text-[#F1F5F9]">
                В корзине пока нет товаров
              </p>
              <p className="text-xs text-[#5A5E66] dark:text-[#94A3B8] mt-2 max-w-xs mx-auto leading-relaxed">
                Выберите экипировку, клубный абонемент или пакет персональных
                тренировок в каталоге.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-6 px-5 py-2.5 text-xs font-semibold text-[#111214] dark:text-[#F1F5F9] border border-black/15 dark:border-white/15 hover:border-[#111214] dark:hover:border-[#60A5FA] rounded-md transition-colors cursor-pointer"
              >
                Вернуться в каталог
              </button>
            </div>
          ) : (
            items.map((item) => {
              const product = CATALOG.find((p) => p.id === item.productId);
              if (!product) return null;
              return (
                <div
                  key={`${item.productId}-${item.variant}`}
                  className="py-4 flex gap-4"
                >
                  <div className="w-20 h-20 rounded-md overflow-hidden bg-[#EFEFED] dark:bg-[#1A2540] shrink-0">
                    <SafeImage
                      src={product.imageUrl}
                      alt={product.name}
                      fallbackTitle={product.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#111214] dark:text-[#F1F5F9] truncate">
                        {product.name}
                      </h3>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.productId, item.variant)}
                        aria-label={`Удалить ${product.name}`}
                        className="p-1 text-[#5A5E66] dark:text-[#94A3B8] hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-xs text-[#5A5E66] dark:text-[#94A3B8] mt-0.5">
                      {product.variantLabel}: {item.variant}
                    </p>
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <div className="inline-flex items-center border border-black/15 dark:border-white/15 rounded-md">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateQuantity(item.productId, item.variant, -1)
                          }
                          aria-label="Уменьшить количество"
                          className="w-8 h-8 flex items-center justify-center text-[#111214] dark:text-[#F1F5F9] hover:bg-[#F7F7F5] dark:hover:bg-[#1A2540] cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center text-xs font-semibold text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateQuantity(item.productId, item.variant, 1)
                          }
                          aria-label="Увеличить количество"
                          className="w-8 h-8 flex items-center justify-center text-[#111214] dark:text-[#F1F5F9] hover:bg-[#F7F7F5] dark:hover:bg-[#1A2540] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="flex items-baseline justify-end gap-1.5">
                          <span
                            className={`text-sm font-semibold ${
                              product.discountPercent
                                ? 'text-[#DC2626] dark:text-rose-400'
                                : 'text-[#111214] dark:text-[#F1F5F9]'
                            }`}
                          >
                            {formatUzs(product.priceUzs * item.quantity)}
                          </span>
                        </div>
                        {product.originalPriceUzs && (
                          <div className="text-[11px] text-[#5A5E66] dark:text-[#94A3B8] line-through">
                            {formatUzs(product.originalPriceUzs * item.quantity)}
                          </div>
                        )}
                        <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                          {formatUsd(product.priceUsd * item.quantity)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Summary & CTA */}
        {items.length > 0 && (
          <div className="p-6 border-t border-black/[0.08] dark:border-white/10 bg-[#F7F7F5] dark:bg-[#0B1120] space-y-4">
            <div className="space-y-1.5 text-sm tabular-nums">
              <div className="flex justify-between text-[#5A5E66] dark:text-[#94A3B8]">
                <span>Товары</span>
                <span>{formatUzs(totals.subtotalUzs)}</span>
              </div>
              {totals.savingsUzs > 0 && (
                <div className="flex justify-between text-[#DC2626] dark:text-rose-400 font-medium">
                  <span>Новогодняя скидка −27% на обувь</span>
                  <span>−{formatUzs(totals.savingsUzs)}</span>
                </div>
              )}
              <div className="flex justify-between text-[#5A5E66] dark:text-[#94A3B8]">
                <span>Доставка</span>
                <span>
                  {totals.shippingUzs === 0
                    ? 'Бесплатно'
                    : formatUzs(totals.shippingUzs)}
                </span>
              </div>
              <div className="pt-2 border-t border-black/[0.08] dark:border-white/10 flex justify-between items-baseline font-bold text-[#111214] dark:text-[#F1F5F9]">
                <span>Итого к оплате</span>
                <div className="text-right">
                  <div>{formatUsd(totals.totalUsd)} · Stripe</div>
                  <div className="text-xs font-medium text-[#5A5E66] dark:text-[#94A3B8]">
                    эквивалент {formatUzs(totals.totalUzs)}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onProceedToCheckout}
              className="w-full py-3.5 px-6 rounded-md text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] transition-colors duration-150 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Перейти к оплате</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
