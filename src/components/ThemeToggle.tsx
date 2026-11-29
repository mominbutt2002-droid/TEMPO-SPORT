import { Moon, Sun } from 'lucide-react';
import type { ThemeMode } from '../hooks/useTheme';

interface ThemeToggleProps {
  theme: ThemeMode;
  onToggle: () => void;
}

export function ThemeToggle({ theme, onToggle }: ThemeToggleProps) {
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={isDark ? 'Включить светлую тему' : 'Включить тёмную тему'}
      title={isDark ? 'Светлая тема' : 'Тёмная тема'}
      className="w-10 h-10 inline-flex items-center justify-center rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#131C31] text-[#111214] dark:text-[#F1F5F9] hover:border-[#1D4ED8] dark:hover:border-[#60A5FA] hover:text-[#1D4ED8] dark:hover:text-[#60A5FA] transition-colors duration-150 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] dark:focus-visible:outline-[#60A5FA]"
    >
      {isDark ? (
        <Sun className="w-4 h-4 shrink-0" strokeWidth={1.8} />
      ) : (
        <Moon className="w-4 h-4 shrink-0" strokeWidth={1.8} />
      )}
    </button>
  );
}
