import { useEffect, useState } from 'react';
import { X, Check } from 'lucide-react';
import { formatUsd, formatUzs, type Product } from '../shared/catalog';
import { SafeImage } from './SafeImage';

interface ProductModalProps {
  product: Product | null;
  onClose: () => void;
  onAddToCart: (product: Product, variant: string) => void;
}

export function ProductModal({
  product,
  onClose,
  onAddToCart,
}: ProductModalProps) {
  const [selectedVariant, setSelectedVariant] = useState<string>('');
  const [justAdded, setJustAdded] = useState(false);

  useEffect(() => {
    if (product) {
      setSelectedVariant(product.variants[0] || '');
      setJustAdded(false);
    }
  }, [product]);

  useEffect(() => {
    if (!product) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [product, onClose]);

  if (!product) return null;

  const handleAdd = () => {
    onAddToCart(product, selectedVariant || product.variants[0]);
    setJustAdded(true);
    setTimeout(() => {
      setJustAdded(false);
      onClose();
    }, 550);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
    >
      <div
        className="w-full max-w-4xl bg-white dark:bg-[#131C31] rounded-xl overflow-hidden shadow-2xl border border-black/[0.08] dark:border-white/10 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="grid grid-cols-1 md:grid-cols-2">
          {/* Left: Product Image */}
          <div className="bg-[#EFEFED] dark:bg-[#1A2540] relative min-h-[280px] md:min-h-[460px]">
            <SafeImage
              src={product.imageUrl}
              alt={product.name}
              fallbackTitle={product.name}
              className="w-full h-full object-cover"
            />
            {product.discountPercent && (
              <span className="absolute top-4 left-4 px-2.5 py-1 rounded-md text-xs font-bold tracking-tight bg-[#DC2626] text-white shadow-sm tabular-nums">
                −{product.discountPercent}% · Новогодняя скидка
              </span>
            )}
          </div>

          {/* Right: Contiguous Purchase Module */}
          <div className="p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div>
              <div className="flex items-start justify-between gap-4">
                <div className="text-xs font-medium text-[#5A5E66] dark:text-[#94A3B8] flex items-center gap-2">
                  <span>{product.categoryLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{product.sku}</span>
                  <span aria-hidden="true">·</span>
                  <span>{product.tag}</span>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Закрыть карточку товара"
                  className="p-2 -mr-2 -mt-2 text-[#5A5E66] dark:text-[#94A3B8] hover:text-[#111214] dark:hover:text-[#F1F5F9] rounded-md transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <h2
                id="pdp-title"
                className="mt-3 font-[var(--font-display)] text-2xl sm:text-3xl font-semibold text-[#111214] dark:text-[#F1F5F9] tracking-tight"
              >
                {product.name}
              </h2>

              <div className="mt-3 space-y-1 tabular-nums">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span
                    className={`text-xl font-bold ${
                      product.discountPercent
                        ? 'text-[#DC2626] dark:text-rose-400'
                        : 'text-[#111214] dark:text-[#F1F5F9]'
                    }`}
                  >
                    {formatUzs(product.priceUzs)}
                  </span>
                  {product.originalPriceUzs && (
                    <span className="text-sm font-medium text-[#5A5E66] dark:text-[#94A3B8] line-through">
                      {formatUzs(product.originalPriceUzs)}
                    </span>
                  )}
                  <span className="text-sm font-medium text-[#5A5E66] dark:text-[#94A3B8]">
                    / {formatUsd(product.priceUsd)}
                    {product.originalPriceUsd && (
                      <span className="ml-1.5 line-through opacity-75">
                        {formatUsd(product.originalPriceUsd)}
                      </span>
                    )}{' '}
                    (Stripe)
                  </span>
                </div>
                {product.discountPercent && product.originalPriceUzs && (
                  <p className="text-xs font-medium text-[#DC2626] dark:text-rose-400">
                    Новогодняя скидка −{product.discountPercent}% · выгода{' '}
                    {formatUzs(product.originalPriceUzs - product.priceUzs)}
                  </p>
                )}
              </div>

              <p className="mt-4 text-sm leading-relaxed text-[#3F434A] dark:text-[#CBD5E1]">
                {product.description}
              </p>

              {/* Variant Selector */}
              <div className="mt-6">
                <div className="text-xs font-semibold text-[#111214] dark:text-[#F1F5F9] mb-2.5">
                  {product.variantLabel}
                </div>
                <div className="flex flex-wrap gap-2">
                  {product.variants.map((variant) => {
                    const active = selectedVariant === variant;
                    return (
                      <button
                        key={variant}
                        type="button"
                        onClick={() => setSelectedVariant(variant)}
                        className={`px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-[#111214] dark:bg-[#3B82F6] text-white border-[#111214] dark:border-[#3B82F6]'
                            : 'bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] border-black/15 dark:border-white/15 hover:border-[#111214] dark:hover:border-[#60A5FA]'
                        }`}
                      >
                        {variant}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Technical Specs */}
              <div className="mt-6 pt-5 border-t border-black/[0.08] dark:border-white/10">
                <div className="text-xs font-semibold text-[#111214] dark:text-[#F1F5F9] mb-2">
                  Характеристики
                </div>
                <ul className="space-y-1.5 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                  {product.specs.map((spec) => (
                    <li key={spec} className="leading-relaxed">
                      — {spec}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="pt-4 border-t border-black/[0.08] dark:border-white/10">
              <p className="text-xs text-[#5A5E66] dark:text-[#94A3B8] mb-4">
                {product.deliveryNote}
              </p>
              <button
                type="button"
                onClick={handleAdd}
                className="w-full py-3 px-6 rounded-md text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] transition-colors duration-150 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {justAdded ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Добавлено в корзину</span>
                  </>
                ) : (
                  <span>Добавить в корзину · {formatUzs(product.priceUzs)}</span>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
