import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { PaymentProvider } from '../shared/catalog';

interface ProviderSpec {
  id: PaymentProvider;
  label: string;
  cards: string;
  currency: string;
  endpoint: string;
  signature: string;
  commitTrigger: string;
  steps: string[];
  samplePayload: string;
}

const PROVIDER_SPECS: ProviderSpec[] = [
  {
    id: 'stripe',
    label: 'Stripe',
    cards: 'Visa / Mastercard / Apple Pay',
    currency: 'USD (центы)',
    endpoint: 'POST /api/webhooks/stripe',
    signature: 'Заголовок Stripe-Signature (HMAC-SHA256 + timestamp)',
    commitTrigger: 'Только при событии payment_intent.succeeded',
    steps: [
      'Клиент отправляет корзину → сервер создаёт временную сессию и PaymentIntent (заказ в БД ещё не создан).',
      'Оплата проходит на стороне Stripe, при отказе карты или отмене сессия удаляется без записи заказа.',
      'Stripe присылает подписанный webhook payment_intent.succeeded на /api/webhooks/stripe.',
      'Сервер проверяет HMAC-подпись, идемпотентность и сохраняет заказ в data/orders.json.',
    ],
    samplePayload: `{
  "type": "payment_intent.succeeded",
  "data": {
    "object": {
      "id": "pi_3Qx8Tempo...",
      "amount": 16500,
      "currency": "usd",
      "metadata": { "sessionId": "chk_..." }
    }
  }
}`,
  },
  {
    id: 'payme',
    label: 'Payme',
    cards: 'Uzcard / Humo (Узбекистан)',
    currency: 'UZS (в тийинах × 100)',
    endpoint: 'POST /api/webhooks/payme',
    signature: 'Authorization: Basic base64("Paycom:<SECRET_KEY>")',
    commitTrigger: 'Только при JSON-RPC методе PerformTransaction (state = 2)',
    steps: [
      'CheckPerformTransaction: Payme проверяет существование сессии и точную сумму в тийинах.',
      'CreateTransaction: резервирует транзакцию в состоянии state=1 (заказ всё ещё не сохранён).',
      'PerformTransaction: после списания средств переводит state=2 и атомарно сохраняет заказ.',
      'CancelTransaction: при отмене или таймауте сессия очищается, заказ не создаётся.',
    ],
    samplePayload: `{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "PerformTransaction",
  "params": {
    "id": "payme_65f1a9c2e8b4"
  }
}`,
  },
  {
    id: 'click',
    label: 'Click',
    cards: 'Uzcard / Humo / Click Pass',
    currency: 'UZS (сумы)',
    endpoint: 'POST /api/webhooks/click',
    signature: 'MD5 sign_string(click_trans_id + service_id + secret_key + ...)',
    commitTrigger: 'Только при action=1 (Complete) и error=0',
    steps: [
      'Prepare (action=0): проверка MD5-подписи, суммы и наличия сессии; возврат merchant_prepare_id.',
      'Complete (action=1): повторная проверка MD5-подписи и кода error от Click.',
      'Если error=0 — сервер подтверждает оплату и записывает заказ в базу.',
      'Если error < 0 — транзакция отклоняется, неоплаченный заказ в базе не появляется.',
    ],
    samplePayload: `{
  "click_trans_id": "48291034",
  "merchant_trans_id": "chk_...",
  "merchant_prepare_id": "591024",
  "amount": 2100000,
  "action": 1,
  "error": 0
}`,
  },
  {
    id: 'multicard',
    label: 'Multicard',
    cards: 'Uzcard / Humo (Invoice API)',
    currency: 'UZS (в тийинах × 100)',
    endpoint: 'POST /api/webhooks/multicard',
    signature: 'HMAC-SHA256(store_id:invoice_id:amount_tiyin, secret)',
    commitTrigger: 'Только при callback status="paid" с валидной подписью',
    steps: [
      'Сервер выставляет инвойс Multicard по временной сессии с уникальным invoice_id.',
      'Клиент подтверждает списание по карте Uzcard/Humo с SMS-кодом.',
      'Multicard отправляет server-to-server callback на /api/webhooks/multicard.',
      'После верификации HMAC-подписи и суммы сервер сохраняет подтверждённый заказ.',
    ],
    samplePayload: `{
  "store_id": "8841",
  "invoice_id": "mc_inv_9a4f12",
  "amount_tiyin": 210000000,
  "status": "paid",
  "sign": "hmac_sha256_hex..."
}`,
  },
];

export function PaymentArchitectureSection() {
  const [activeTab, setActiveTab] = useState<PaymentProvider>('stripe');
  const current =
    PROVIDER_SPECS.find((p) => p.id === activeTab) || PROVIDER_SPECS[0];

  return (
    <section
      id="payments"
      className="py-16 sm:py-20 border-t border-black/[0.08] dark:border-white/10"
    >
      <div className="max-w-[1200px] mx-auto px-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA] mb-2">
              Безопасная архитектура оплаты
            </p>
            <h2 className="font-[var(--font-display)] text-3xl sm:text-4xl font-semibold text-[#111214] dark:text-[#F1F5F9] tracking-tight text-balance">
              Заказ сохраняется только после подтверждённой оплаты
            </h2>
            <p className="mt-3 text-sm sm:text-base text-[#5A5E66] dark:text-[#94A3B8] leading-relaxed">
              При переходе к оплате создаётся лишь временная сессия в памяти
              сервера. Постоянная запись заказа происходит исключительно после
              криптографической проверки webhook или callback от Stripe, Payme,
              Click или Multicard.
            </p>
          </div>

          {/* Interactive provider selector tabs */}
          <div
            role="tablist"
            aria-label="Платёжные провайдеры"
            className="inline-flex items-center gap-1 p-1 bg-[#EAEAE6] dark:bg-[#131C31] border border-transparent dark:border-white/10 rounded-lg self-start lg:self-auto"
          >
            {PROVIDER_SPECS.map((spec) => {
              const isActive = spec.id === activeTab;
              return (
                <button
                  key={spec.id}
                  role="tab"
                  aria-selected={isActive}
                  type="button"
                  onClick={() => setActiveTab(spec.id)}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-white dark:bg-[#1A2540] text-[#111214] dark:text-[#F1F5F9] shadow-xs'
                      : 'text-[#5A5E66] dark:text-[#94A3B8] hover:text-[#111214] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  {spec.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Single-elevation structural split */}
        <div className="bg-white dark:bg-[#131C31] border border-black/[0.08] dark:border-white/10 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-7 p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5A5E66] dark:text-[#94A3B8]">
              <span className="font-semibold text-[#111214] dark:text-[#F1F5F9]">
                {current.label}
              </span>
              <span aria-hidden="true">·</span>
              <span>{current.cards}</span>
              <span aria-hidden="true">·</span>
              <span>{current.currency}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 border-y border-black/[0.08] dark:border-white/10 text-xs">
              <div>
                <div className="text-[#5A5E66] dark:text-[#94A3B8]">
                  Серверный обработчик
                </div>
                <div className="font-mono font-medium text-[#111214] dark:text-[#F1F5F9] mt-1">
                  {current.endpoint}
                </div>
              </div>
              <div>
                <div className="text-[#5A5E66] dark:text-[#94A3B8]">
                  Проверка подлинности
                </div>
                <div className="font-medium text-[#111214] dark:text-[#F1F5F9] mt-1">
                  {current.signature}
                </div>
              </div>
              <div className="sm:col-span-2 pt-2">
                <div className="text-[#5A5E66] dark:text-[#94A3B8]">
                  Условие записи заказа в БД
                </div>
                <div className="font-semibold text-[#1D4ED8] dark:text-[#60A5FA] mt-1 inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>{current.commitTrigger}</span>
                </div>
              </div>
            </div>

            <ol className="space-y-3 text-sm text-[#3F434A] dark:text-[#CBD5E1]">
              {current.steps.map((stepText, idx) => (
                <li key={stepText} className="flex gap-3 leading-relaxed">
                  <span className="font-mono text-xs font-semibold text-[#5A5E66] dark:text-[#94A3B8] pt-0.5 tabular-nums shrink-0">
                    0{idx + 1}.
                  </span>
                  <span>{stepText}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="lg:col-span-5 bg-[#111214] dark:bg-[#080D18] text-[#E4E6EB] p-6 sm:p-8 flex flex-col justify-between gap-6 border-t lg:border-t-0 lg:border-l border-white/10">
            <div>
              <div className="text-xs font-medium text-[#94A3B8] mb-3">
                Пример входящего события ({current.label})
              </div>
              <pre className="font-mono text-xs leading-relaxed text-[#E2E8F0] overflow-x-auto">
                <code>{current.samplePayload}</code>
              </pre>
            </div>
            <div className="pt-4 border-t border-white/10 text-xs text-[#94A3B8] leading-relaxed">
              Вы можете проверить оба сценария прямо сейчас в корзине: успешная
              оплата сохранит заказ в разделе ниже, а отказ или отмена удалят
              сессию без создания записи.
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
