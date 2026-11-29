import { ShoppingBag } from 'lucide-react';
import type { ThemeMode } from '../hooks/useTheme';
import { ThemeToggle } from './ThemeToggle';

interface HeaderProps {
  cartCount: number;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenCart: () => void;
  onOpenAdmin: () => void;
}

export function Header({
  cartCount,
  theme,
  onToggleTheme,
  onOpenCart,
  onOpenAdmin,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-[#F7F7F5]/95 dark:bg-[#0B1120]/95 backdrop-blur-sm border-b border-black/[0.08] dark:border-white/10 transition-colors duration-150">
      <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="#top"
          className="font-[var(--font-display)] text-xl font-semibold tracking-[0.04em] text-[#111214] dark:text-[#F1F5F9] whitespace-nowrap shrink-0"
        >
          TEMPO SPORT
        </a>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav
          aria-label="Основная навигация"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5A5E66] dark:text-[#94A3B8]"
        >
          <a
            href="#subscriptions"
            className="hover:text-[#111214] dark:hover:text-[#F1F5F9] underline-offset-4 hover:underline transition-colors duration-150 whitespace-nowrap shrink-0"
          >
            Тарифы
          </a>
          <a
            href="#catalog"
            className="hover:text-[#111214] dark:hover:text-[#F1F5F9] underline-offset-4 hover:underline transition-colors duration-150 whitespace-nowrap shrink-0"
          >
            Каталог
          </a>
          <a
            href="#payments"
            className="hover:text-[#111214] dark:hover:text-[#F1F5F9] underline-offset-4 hover:underline transition-colors duration-150 whitespace-nowrap shrink-0"
          >
            Оплата
          </a>
          <a
            href="#orders"
            className="hover:text-[#111214] dark:hover:text-[#F1F5F9] underline-offset-4 hover:underline transition-colors duration-150 whitespace-nowrap shrink-0"
          >
            Заказы
          </a>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="hover:text-[#111214] dark:hover:text-[#F1F5F9] underline-offset-4 hover:underline transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Админка
          </button>
        </nav>

        {/* Zone 3: Theme icon toggle + primary Cart CTA */}
        <div className="flex items-center gap-2.5 shrink-0">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          <button
            type="button"
            onClick={onOpenCart}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#111214] hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] dark:focus-visible:outline-[#60A5FA] cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4 shrink-0" strokeWidth={1.8} />
            <span className="tabular-nums">
              {cartCount > 0 ? `Корзина (${cartCount})` : 'Корзина'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
