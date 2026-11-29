import {
  ArrowRight,
  Check,
  CheckCircle2,
  RotateCcw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_TIER_ORDER,
  formatUsd,
  formatUzs,
  getSubscriptionPlan,
  type SubscriptionPlan,
  type SubscriptionState,
  type SubscriptionTier,
} from '../shared/catalog';

interface SubscriptionsSectionProps {
  subscription: SubscriptionState | null;
  loading: boolean;
  resetting: boolean;
  onUpgradePlan: (plan: SubscriptionPlan) => void;
  onResetDemo: () => void;
}

const TIER_LABELS: Record<SubscriptionTier, string> = {
  free: 'Free',
  pro: 'Pro',
  vip: 'VIP',
};

const COMPARISON_ROWS: Array<{
  label: string;
  key: keyof Pick<
    SubscriptionPlan,
    | 'billingPeriodLabel'
    | 'visitsLabel'
    | 'gymAccessLabel'
    | 'trainerLabel'
    | 'groupRunsLabel'
    | 'recoveryLabel'
    | 'freezeLabel'
  >;
}> = [
  { label: 'Формат подписки', key: 'billingPeriodLabel' },
  { label: 'Посещения и график', key: 'visitsLabel' },
  { label: 'Доступ к залу', key: 'gymAccessLabel' },
  { label: 'Индивидуальный тренер', key: 'trainerLabel' },
  { label: 'Групповые пробежки', key: 'groupRunsLabel' },
  { label: 'Восстановление', key: 'recoveryLabel' },
  { label: 'Заморозка пропуска', key: 'freezeLabel' },
];

export function SubscriptionsSection({
  subscription,
  loading,
  resetting,
  onUpgradePlan,
  onResetDemo,
}: SubscriptionsSectionProps) {
  const currentTier: SubscriptionTier = subscription?.currentTier ?? 'free';
  const currentRank = SUBSCRIPTION_TIER_ORDER[currentTier];
  const currentPlan = getSubscriptionPlan(currentTier);
  const nextPlan: SubscriptionPlan | null =
    currentTier === 'free'
      ? getSubscriptionPlan('pro')
      : currentTier === 'pro'
        ? getSubscriptionPlan('vip')
        : null;

  return (
    <section
      id="subscriptions"
      className="py-16 sm:py-20 border-t border-black/[0.08] dark:border-white/10 bg-white dark:bg-[#131C31]"
    >
      <div className="max-w-[1200px] mx-auto px-6 space-y-10">
        {/* Section Heading */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <p className="text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA] mb-2">
              Подписки зала TEMPO SPORT
            </p>
            <h2 className="font-[var(--font-display)] text-3xl sm:text-4xl font-semibold text-[#111214] dark:text-[#F1F5F9] tracking-tight text-balance">
              Тарифы и переход Free → Pro → VIP
            </h2>
            <p className="mt-3 text-sm text-[#3F434A] dark:text-[#CBD5E1] max-w-[62ch] leading-relaxed">
              Начните с бесплатного одноразового пробного входа и переходите на
              месячный пропуск или формат с личным тренером. Уровень подписки
              обновляется автоматически сразу после серверного подтверждения
              оплаты.
            </p>
          </div>

          {currentTier !== 'free' && (
            <button
              type="button"
              disabled={resetting}
              onClick={onResetDemo}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8] hover:text-[#111214] dark:hover:text-[#F1F5F9] border border-black/15 dark:border-white/15 hover:border-[#111214] dark:hover:border-white/35 transition-colors whitespace-nowrap shrink-0 self-start lg:self-auto cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>
                {resetting ? 'Сброс...' : 'Сбросить до Free для повтора'}
              </span>
            </button>
          )}
        </div>

        {/* Live Progression Demo Strip: Free -> Pro -> VIP */}
        <div className="rounded-xl border border-black/[0.08] dark:border-white/10 bg-[#F7F7F5] dark:bg-[#0B1120] overflow-hidden">
          {/* 3-Step Progression Header */}
          <div className="p-6 border-b border-black/[0.08] dark:border-white/10">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
              <div className="text-xs font-semibold text-[#111214] dark:text-[#F1F5F9]">
                Демонстрация перехода статуса после оплаты
              </div>
              <div className="text-xs text-[#5A5E66] dark:text-[#94A3B8] tabular-nums">
                {loading
                  ? 'Загрузка статуса...'
                  : `Текущий уровень: ${currentPlan.shortName} · Пропуск ${subscription?.activePassCode ?? 'TMP-FREE'}`}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {SUBSCRIPTION_PLANS.map((plan, idx) => {
                const rank = SUBSCRIPTION_TIER_ORDER[plan.id];
                const isActive = currentTier === plan.id;
                const isCompleted = currentRank > rank;

                return (
                  <div
                    key={plan.id}
                    className={`p-4 rounded-lg border transition-colors ${
                      isActive
                        ? 'border-[#1D4ED8] dark:border-[#3B82F6] bg-white dark:bg-[#131C31]'
                        : isCompleted
                          ? 'border-emerald-300/80 dark:border-emerald-800/60 bg-white/70 dark:bg-[#131C31]/65'
                          : 'border-black/[0.08] dark:border-white/10 bg-white/40 dark:bg-[#131C31]/35'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-[#5A5E66] dark:text-[#94A3B8] tabular-nums">
                        Шаг 0{idx + 1}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isActive
                            ? 'text-[#1D4ED8] dark:text-[#60A5FA]'
                            : isCompleted
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-[#5A5E66] dark:text-[#94A3B8]'
                        }`}
                      >
                        {isCompleted && (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {isActive
                            ? 'Активен сейчас'
                            : isCompleted
                              ? 'Этап пройден'
                              : 'После оплаты'}
                        </span>
                      </span>
                    </div>

                    <div className="mt-2 font-[var(--font-display)] text-lg font-semibold text-[#111214] dark:text-[#F1F5F9]">
                      {plan.shortName}
                    </div>
                    <div className="mt-0.5 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                      {plan.id === 'free' && 'Одноразовый пробный вход в зал'}
                      {plan.id === 'pro' && 'Месячный пропуск · без тренера'}
                      {plan.id === 'vip' && 'Месяц в зал + личный тренер'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Active Digital Pass + Immediate Next-Step CTA */}
          <div className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 flex-1 text-xs">
              <div>
                <div className="text-[#5A5E66] dark:text-[#94A3B8]">
                  Активный пропуск
                </div>
                <div className="mt-1 font-mono font-semibold text-[#111214] dark:text-[#F1F5F9] tabular-nums">
                  {subscription?.activePassCode || 'TMP-FREE-DEMO'}
                </div>
                <div className="mt-0.5 text-[#5A5E66] dark:text-[#94A3B8]">
                  {subscription?.memberName || 'Гость студии TEMPO SPORT'}
                </div>
              </div>

              <div>
                <div className="text-[#5A5E66] dark:text-[#94A3B8]">
                  Условия доступа
                </div>
                <div className="mt-1 font-semibold text-[#111214] dark:text-[#F1F5F9]">
                  {subscription?.visitsRemainingLabel || currentPlan.visitsLabel}
                </div>
                <div className="mt-0.5 text-[#5A5E66] dark:text-[#94A3B8] tabular-nums">
                  {subscription?.expiresAt
                    ? `Действует до ${new Date(subscription.expiresAt).toLocaleDateString('ru-RU')}`
                    : 'Разовая активация без привязки карты'}
                </div>
              </div>

              <div>
                <div className="text-[#5A5E66] dark:text-[#94A3B8]">
                  Сопровождение тренера
                </div>
                <div className="mt-1 font-semibold text-[#111214] dark:text-[#F1F5F9] inline-flex items-center gap-1.5">
                  {subscription?.trainerAssigned && (
                    <UserCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  )}
                  <span>
                    {subscription?.trainerAssigned || 'Не подключён (доступно в VIP)'}
                  </span>
                </div>
                <div className="mt-0.5 text-[#5A5E66] dark:text-[#94A3B8]">
                  {currentTier === 'vip'
                    ? '12 персональных сессий в месяц'
                    : 'Самостоятельный режим тренировок'}
                </div>
              </div>
            </div>

            <div className="shrink-0">
              {nextPlan ? (
                <button
                  type="button"
                  onClick={() => onUpgradePlan(nextPlan)}
                  className="w-full lg:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-md text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>
                    Оплатить и перейти на {nextPlan.shortName} (
                    {formatUzs(nextPlan.priceUzs)})
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              ) : (
                <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/60 text-xs font-semibold text-emerald-800 dark:text-emerald-200 whitespace-nowrap">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>Максимальный уровень VIP подтверждён</span>
                </div>
              )}
            </div>
          </div>

          {/* Real Server Transition History */}
          {subscription && subscription.history.length > 0 && (
            <div className="px-6 py-4 border-t border-black/[0.08] dark:border-white/10 bg-white/60 dark:bg-[#131C31]/50">
              <div className="text-[11px] font-semibold text-[#5A5E66] dark:text-[#94A3B8] mb-2">
                Журнал переходов подписки (подтверждается сервером)
              </div>
              <div className="space-y-1.5">
                {subscription.history.slice(0, 4).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-[#3F434A] dark:text-[#CBD5E1] tabular-nums"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[#111214] dark:text-[#F1F5F9]">
                        {entry.fromTier
                          ? `${TIER_LABELS[entry.fromTier]} → ${TIER_LABELS[entry.toTier]}`
                          : `Старт: ${TIER_LABELS[entry.toTier]}`}
                      </span>
                      <span aria-hidden="true" className="text-[#5A5E66] dark:text-[#94A3B8]">
                        ·
                      </span>
                      <span>
                        {entry.trigger === 'verified_payment' && entry.orderNumber
                          ? `Оплата подтверждена (${entry.providerLabel}, заказ ${entry.orderNumber})`
                          : entry.trigger === 'demo_reset'
                            ? 'Сброс демонстрации на пробный вход'
                            : 'Активирован одноразовый пробный пропуск'}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-[#5A5E66] dark:text-[#94A3B8]">
                      {new Date(entry.timestamp).toLocaleString('ru-RU', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 3 SaaS Tier Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const rank = SUBSCRIPTION_TIER_ORDER[plan.id];
            const isCurrent = currentTier === plan.id;
            const isPassed = currentRank > rank;
            const isNextStep =
              (currentTier === 'free' && plan.id === 'pro') ||
              (currentTier === 'pro' && plan.id === 'vip');

            return (
              <article
                key={plan.id}
                className={`rounded-xl border p-6 flex flex-col justify-between gap-6 transition-colors ${
                  isCurrent
                    ? 'border-[#1D4ED8] dark:border-[#3B82F6] bg-[#EFF6FF]/40 dark:bg-[#1E3A8A]/20'
                    : 'border-black/[0.08] dark:border-white/10 bg-[#F7F7F5] dark:bg-[#0B1120]'
                }`}
              >
                <div>
                  {/* Unboxed kicker + status text (Zero-Pill Discipline) */}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#5A5E66] dark:text-[#94A3B8]">
                      {plan.kicker}
                    </span>
                    {isCurrent ? (
                      <span className="font-semibold text-[#1D4ED8] dark:text-[#60A5FA]">
                        Текущий тариф
                      </span>
                    ) : isPassed ? (
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        Пройден
                      </span>
                    ) : isNextStep ? (
                      <span className="font-semibold text-[#1D4ED8] dark:text-[#60A5FA]">
                        Следующий шаг
                      </span>
                    ) : null}
                  </div>

                  <h3 className="mt-3 font-[var(--font-display)] text-2xl font-semibold text-[#111214] dark:text-[#F1F5F9]">
                    {plan.name}
                  </h3>
                  <p className="mt-1 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                    {plan.audience}
                  </p>

                  {/* Price block */}
                  <div className="mt-5 pt-5 border-t border-black/[0.08] dark:border-white/10 tabular-nums">
                    <div className="flex items-baseline gap-2">
                      <span className="font-[var(--font-display)] text-3xl font-semibold text-[#111214] dark:text-[#F1F5F9]">
                        {plan.priceUzs === 0 ? '0 UZS' : formatUzs(plan.priceUzs)}
                      </span>
                      {plan.priceUzs > 0 && (
                        <span className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                          / месяц
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
                      {plan.priceUsd === 0
                        ? 'Бесплатно · без привязки карты'
                        : `${formatUsd(plan.priceUsd)} через Stripe · ${plan.billingPeriodLabel}`}
                    </div>
                  </div>

                  <p className="mt-4 text-xs text-[#3F434A] dark:text-[#CBD5E1] leading-relaxed">
                    {plan.summary}
                  </p>

                  {/* Concrete inclusions */}
                  <ul className="mt-5 space-y-2.5 text-xs text-[#111214] dark:text-[#F1F5F9]">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA] shrink-0 mt-0.5" />
                        <span className="leading-relaxed">{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Action Button */}
                <div className="pt-4 border-t border-black/[0.06] dark:border-white/10">
                  {plan.id === 'free' ? (
                    <button
                      type="button"
                      disabled={isCurrent || resetting}
                      onClick={onResetDemo}
                      className={`w-full py-3 px-4 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                        isCurrent
                          ? 'bg-white dark:bg-[#131C31] text-[#5A5E66] dark:text-[#94A3B8] border border-black/15 dark:border-white/15 cursor-default'
                          : 'bg-white dark:bg-[#131C31] text-[#111214] dark:text-[#F1F5F9] border border-black/15 dark:border-white/15 hover:border-[#111214] dark:hover:border-white/35 cursor-pointer'
                      }`}
                    >
                      {isCurrent
                        ? 'Пробный вход активен'
                        : 'Вернуться на Free (сброс демо)'}
                    </button>
                  ) : isCurrent ? (
                    <button
                      type="button"
                      disabled
                      className="w-full py-3 px-4 rounded-md text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/60 whitespace-nowrap cursor-default"
                    >
                      Тариф {plan.shortName} активен
                    </button>
                  ) : isPassed ? (
                    <button
                      type="button"
                      disabled
                      className="w-full py-3 px-4 rounded-md text-xs font-semibold bg-white dark:bg-[#131C31] text-[#5A5E66] dark:text-[#94A3B8] border border-black/10 dark:border-white/10 whitespace-nowrap cursor-default"
                    >
                      Включено в текущий VIP
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onUpgradePlan(plan)}
                      className={`w-full py-3 px-4 rounded-md text-xs font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${
                        isNextStep
                          ? 'text-white bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]'
                          : 'text-white bg-[#111214] hover:bg-[#1D4ED8] dark:bg-[#1A2540] dark:hover:bg-[#3B82F6] dark:border dark:border-white/15'
                      }`}
                    >
                      <span>Перейти на {plan.shortName} · Оплатить</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        {/* Comparison Matrix with Concrete Limits */}
        <div className="rounded-xl border border-black/[0.08] dark:border-white/10 overflow-hidden bg-white dark:bg-[#131C31]">
          <div className="px-6 py-4 border-b border-black/[0.08] dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#111214] dark:text-[#F1F5F9]">
              Сравнение условий и лимитов тарифов
            </h3>
            <span className="text-xs text-[#5A5E66] dark:text-[#94A3B8]">
              Оплата в UZS (Payme, Click, Multicard) или USD (Stripe)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-black/[0.08] dark:border-white/10 bg-[#F7F7F5] dark:bg-[#0B1120] text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8]">
                  <th className="py-3 px-6">Параметр</th>
                  <th className="py-3 px-6">Free (0 UZS)</th>
                  <th className="py-3 px-6">Pro (950 000 UZS)</th>
                  <th className="py-3 px-6">VIP (2 450 000 UZS)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.08] text-xs">
                {COMPARISON_ROWS.map((row) => (
                  <tr
                    key={row.key}
                    className="hover:bg-[#F7F7F5]/60 dark:hover:bg-[#1A2540]/50 transition-colors"
                  >
                    <td className="py-3.5 px-6 font-medium text-[#111214] dark:text-[#F1F5F9] whitespace-nowrap">
                      {row.label}
                    </td>
                    {SUBSCRIPTION_PLANS.map((plan) => (
                      <td
                        key={`${row.key}-${plan.id}`}
                        className={`py-3.5 px-6 tabular-nums ${
                          currentTier === plan.id
                            ? 'font-semibold text-[#111214] dark:text-[#F1F5F9]'
                            : 'text-[#3F434A] dark:text-[#CBD5E1]'
                        }`}
                      >
                        {plan[row.key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
