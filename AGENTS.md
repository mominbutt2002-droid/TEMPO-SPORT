# AGENTS.md — TEMPO SPORT

Инструкция для AI-агентов и разработчиков, работающих с этим репозиторием.
Читай её целиком перед любыми изменениями.

---

## 1. Что это за проект

**TEMPO SPORT** — одностраничный спортивный интернет-магазин + беговой клуб (Ташкент) с:

- каталогом экипировки и тренировочных пакетов, корзиной, оформлением заказа;
- подписками Free → Pro → VIP с серверной активацией только после оплаты;
- AI-поддержкой клиентов на Gemini (серверный эндпоинт);
- админ-панелью `/admin` (заказы, статусы, наличие, аудит отклонённых платежей);
- приёмом оплаты через **Stripe** (USD) и локальные **Payme / Click / Multicard** (UZS).

Ключевой принцип бизнес-логики: **заказ сохраняется и тариф меняется только после
криптографически подтверждённого webhook/callback от платёжного провайдера.**
Неоплаченные/отменённые попытки не создают заказ.

---

## 2. Стек

| Слой | Технологии |
| --- | --- |
| UI | React 19, TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react`, `motion` |
| Сборка | Vite 8, `@vitejs/plugin-react`, alias `@` → корень проекта |
| Сервер | Node.js + Express 4, один файл `server.ts`, запуск через `tsx` |
| AI | `@google/genai` — `gemini-4-hydrogen` с failover на `gemini-3.1-flash-lite` |
| Платежи | `stripe` SDK + собственные реализации Payme JSON-RPC, Click Shop API, Multicard |
| Хранение | JSON-файлы в `data/` + in-memory `Map`/массивы (без БД) |
| Язык контента | Русский (весь UI-текст, ошибки API, README) |

Пакетный менеджер: в репозитории лежит `bun.lock`; скрипты совместимы и с npm.
TypeScript-конфиг строгий по смыслу: `noEmit`, `moduleResolution: bundler`,
`allowImportingTsExtensions`, `jsx: react-jsx`, `paths: { "@/*": ["./*"] }`.

---

## 3. Команды

```bash
npm install          # или: bun install
npm run dev          # tsx server.ts → Express + Vite middleware, http://localhost:3000
npm run lint         # tsc --noEmit — ОБЯЗАТЕЛЬНО должен проходить без ошибок
npm run build        # vite build → dist/
NODE_ENV=production npm start   # раздача dist/ + API с того же Express
npm run clean        # удаляет dist/ и server.js
```

Проверок/тестов, ESLint и Prettier в проекте **нет**. Единственный контроль
качества — `npm run lint`. Форматирование поддерживается вручную (см. §6).

---

## 4. Структура проекта

```
TEMPO-SPORT/
├─ server.ts                  # ВСЯ серверная логика (Express + платежи + Gemini + admin)
├─ index.html                 # HTML-оболочка, шрифты, anti-FOUC скрипт темы
├─ vite.config.ts             # react + tailwind + плагин копирования assets + HMR-флаги
├─ tsconfig.json
├─ metadata.json              # метаданные AI Studio (server-side Gemini capability)
├─ .env.example               # шаблон переменных окружения
├─ data/                      # runtime-данные (в .gitignore, в репозиторий не коммитить)
│  ├─ orders.json             # подтверждённые оплаченные заказы
│  ├─ subscription.json       # текущее состояние подписки
│  └─ admin-auth.json         # scrypt-хэш пароля админа
└─ src/
   ├─ main.tsx                # createRoot → <App />
   ├─ App.tsx                 # корневой компонент: состояние, роутинг, композиция секций
   ├─ index.css               # @import "tailwindcss", @custom-variant dark, @theme шрифты
   ├─ shared/catalog.ts       # ЕДИНЫЙ источник типов, каталога, тарифов, BUSINESS_INFO
   ├─ hooks/useTheme.ts       # light/dark, localStorage "tempo-theme"
   ├─ components/             # UI-компоненты (PascalCase, именованные экспорты)
   │  ├─ Header.tsx
   │  ├─ ProductModal.tsx
   │  ├─ CartDrawer.tsx
   │  ├─ CheckoutModal.tsx    # выбор провайдера, создание сессии, sandbox-оплата
   │  ├─ OrdersSection.tsx
   │  ├─ SubscriptionsSection.tsx
   │  ├─ PaymentArchitectureSection.tsx
   │  ├─ SupportAgentWidget.tsx
   │  ├─ AdminDashboard.tsx   # /admin: авторизация, заказы, шлюзы, наличие
   │  ├─ ThemeToggle.tsx
   │  └─ SafeImage.tsx        # <img> с fallback-плейсхолдером
   └─ assets/images/          # изображения, подключаются абсолютными URL
```

### Изображения

Все картинки лежат в `src/assets/images/` и используются **абсолютными путями**
вида `/src/assets/images/product_....jpg` (см. `HERO_IMAGE_URL` и `imageUrl` в
каталоге). В production их копирует в `dist/src/assets` кастомный Vite-плагин
`copy-unbundled-src-assets`. Не переноси ассеты и не меняй формат путей, иначе
прод-сборка потеряет картинки.

---

## 5. Архитектура

### 5.1 Фронтенд

- **Роутинга нет.** `App.tsx` определяет админку по `pathname` (`/admin`),
  хэшу (`#/admin`, `#admin`) или `?admin=1` (`isAdminLocation`) и переключает
  `isAdminView`. Навигация — `window.history.pushState` в `navigate()`.
- **Стейт-менеджера нет.** Всё состояние (корзина, подписка, заказы, тосты,
  adminToken) живёт в `useState` внутри `App.tsx` и передаётся вниз пропсами.
  `adminToken` хранится только в памяти React (не в localStorage).
- Секции страницы — отдельные компоненты, собираемые в `App.tsx`.
- Все типы и константы каталога импортируются из `src/shared/catalog.ts`.
  Не дублируй цены/тарифы/тексты в компонентах.
- Запросы к API — обычный `fetch('/api/...')` с проверкой `res.ok`, `try/catch`
  и `console.error` при ошибке. Ошибки для пользователя — по-русски.
- Форматирование денег — только через `formatUzs()` / `formatUsd()`.
- Изображения товаров — только через `SafeImage` (он умеет fallback).

### 5.2 Сервер (`server.ts`)

Монолит с пронумерованными секциями в `startServer()`. Порядок важен:

1. `express.json({ verify })` — сохраняет `rawBody` для проверки подписи Stripe.
2. `GET /api/payments/config` — публичная конфигурация провайдеров (без секретов).
3. `POST /api/payments/create-session` — создаёт **временную** сессию в памяти
   (`pendingSessions`, TTL 15 мин). Заказ НЕ пишется, тариф НЕ меняется.
   Суммы пересчитываются на сервере из `CATALOG` / `SUBSCRIPTION_PLANS`.
4. Webhooks: `/api/webhooks/stripe|payme|click|multicard` — проверка подписи,
   идемпотентность, сохранение заказа через `persistVerifiedOrder()`.
5. `POST /api/payments/sandbox/execute` — имитация оплаты в sandbox-режиме
   (и реальное подтверждение Stripe при `sk_test_`).
6. `GET /api/orders`, `GET /api/subscription`, `POST /api/subscription/reset` (demo).
7. Admin auth: `status`, `setup`, `login`, `logout`; защищённые маршруты —
   `requireAdminAuth` + `GET /api/admin/overview`,
   `PATCH /api/admin/orders/:orderNumber/fulfillment`,
   `PATCH /api/admin/catalog/:productId`.
8. `POST /api/support/chat` — Gemini с очисткой истории (начинается с `user`,
   чередование ролей, последние 12 реплик) и failover между моделями.
9. Vite middleware в dev / `express.static(dist)` + SPA-fallback в production.
10. `app.listen(PORT, '0.0.0.0')`, `PORT` по умолчанию `3000`.

### 5.3 Платёжный поток

```
Корзина → POST /api/payments/create-session
        → pendingSessions (in-memory, TTL 15 мин, без записи заказа)
        → провайдер (Stripe PaymentIntent / Payme / Click / Multicard URL)
        → подписанный webhook
        → проверка подписи + идемпотентность
        → persistVerifiedOrder() → data/orders.json (+ обновление подписки)
```

- Без ключей провайдера система работает в **sandbox**: подписи проверяются
  тестовыми секретами (`SANDBOX_*`), а оплату эмулирует `/api/payments/sandbox/execute`.
- Stripe: HMAC-SHA256 по `Stripe-Signature` и `rawBody`, только
  `payment_intent.succeeded` создаёт заказ. Боевой `sk_live_` нельзя
  «подтвердить» из sandbox-эндпоинта.
- Payme: JSON-RPC 2.0, Basic-auth `Paycom:<key>`, `CheckPerformTransaction` →
  `CreateTransaction` → `PerformTransaction`.
- Click: `Prepare (action=0)` → `Complete (action=1)`, MD5 `sign_string`.
- Multicard: HMAC-SHA256 callback, только `status="paid"`.
- Повторные webhook-и должны быть идемпотентны (проверяй существующий заказ).

### 5.4 Админ-авторизация

- Пароль: `ADMIN_PASSWORD` из env **или** одноразовый setup (`/api/admin/auth/setup`)
  с scrypt-хэшем в `data/admin-auth.json` (атомарная запись `wx`, mode `0600`).
- Сессии — Bearer-токены в памяти (`adminSessions`), TTL 8 часов, HMAC-подпись.
- Rate limit: 5 неудачных попыток за 5 минут → 429.
- Пароль **никогда** не проверяется на клиенте и не отдаётся в API.

### 5.5 Данные и окружение

- `data/` создаётся автоматически, полностью в `.gitignore` — не коммить.
- `pendingSessions`, `rejectedEvents`, `catalogStockOverrides`, `adminSessions`
  живут только в памяти и обнуляются при рестарте (это осознанное demo-решение).
- Переменные окружения (см. `.env.example`): `GEMINI_API_KEY`, `APP_URL`,
  `PORT`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`,
  `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  `PAYME_MERCHANT_ID`, `PAYME_SECRET_KEY`,
  `CLICK_SERVICE_ID`, `CLICK_MERCHANT_ID`, `CLICK_SECRET_KEY`,
  `MULTICARD_STORE_ID`, `MULTICARD_SECRET`.
- Секреты не попадают в клиентский бандл и в ответы API.

---

## 6. Стиль кода

Следуй существующему коду; не «улучшай» форматирование соседних файлов.

- **Отступы** — 2 пробела. **Кавычки** — одинарные. Точки с запятой — есть.
  Завершающие запятые — в многострочных литералах/аргументах.
- **Импорты**: типы через `import type` / `type` в списке; порядок —
  внешние пакеты → внутренние модули → локальные компоненты.
  В `server.ts` и `src/main.tsx` импорты без пробелов внутри скобок
  (`{createRoot}`), в остальных файлах — с пробелами (`{ useState }`).
  Не меняй эти привычки в чужих файлах.
- **Экспорты**: компоненты — `export function Name(...)` (именованные),
  `App` — `export default`. Хуки — `useXxx`. Никаких `React.FC`.
- **Именование**: компоненты/файлы компонентов — `PascalCase.tsx`;
  хуки/утилиты — `camelCase.ts`; общие типы — `PascalCase`;
  константы — `UPPER_SNAKE_CASE`; функции — `camelCase` с глаголом.
- **TypeScript**: явные типы для пропсов (`interface XxxProps`), возвращаемые
  типы для серверных хелперов, никаких `any` без необходимости,
  используй `unknown` + сужение. Модель данных — через `src/shared/catalog.ts`.
- **Текст**: идентификаторы и комментарии — английский; пользовательские
  строки, ошибки, тексты — русский. Тон — нейтральный, конкретный.
- **Tailwind**: утилитарные классы строками, длинные списки классов допустимы.
  Цвета задаются arbitrary-значениями (`bg-[#F7F7F5]`, `text-[#111214]`,
  `dark:bg-[#0B1120]`). Каждый цветовой класс должен иметь парный `dark:`-вариант.
  Тёмная тема — через класс `.dark` (`@custom-variant dark`), а не `prefers-color-scheme`
  напрямую.
- **Комментарии** — только по делу, объясняют «почему», а не «что».
  В `server.ts` секции помечены нумерованными комментариями — сохраняй нумерацию.
- **Доступность**: интерактивные элементы — с `aria-label`/`aria-*`, изображения
  с осмысленным `alt`, модалки закрываются по Esc/оверлею (как в существующих).
- **Ошибки API**: `res.status(...).json({ error: 'русский текст' })`;
  не раскрывай внутренние детали и секреты.

---

## 7. Что нельзя трогать

### Безопасность платежей — критично

- **Не удалять и не ослаблять** `express.json({ verify })`, сохраняющий `rawBody`:
  без него не работает проверка подписи Stripe.
- **Не обходить** проверки подписи: `computeStripeSandboxSignature`,
  `computeClickSign`, `computeMulticardSign`, HMAC/MD5-проверки в webhooks,
  Basic-auth Payme.
- **Не вызывать** `persistVerifiedOrder()` (и не писать `orders.json` /
  `subscription.json`) из `create-session`, sandbox-эндпоинта или клиента.
  Заказ создаётся только после верифицированного webhook.
- **Не доверять** суммам, ценам и `provider` с клиента: всё пересчитывается
  на сервере из `CATALOG` / `SUBSCRIPTION_PLANS`.
- **Не логировать** и не возвращать в ответах ключи, пароли, токены, полные
  данные карт. `/api/payments/config` отдаёт только `mode`, `currency`,
  `webhookEndpoint`, `protocol`.
- **Не переносить** админ-авторизацию на клиент, не отключать `requireAdminAuth`,
  rate limit и scrypt. Не коммить `data/admin-auth.json`.
- **Не коммитить** `.env` и `data/`. Секреты — только в env.

### Конфигурация сборки

- `vite.config.ts` → блок `server.hmr` / `server.watch`: **не менять**.
  `DISABLE_HMR` управляет наблюдением за файлами в AI Studio, изменение ломает среду.
- `vite.config.ts` → плагин `copy-unbundled-src-assets`: **не удалять**,
  иначе прод-сборка не находит `/src/assets/...`.
- Alias `@` → корень проекта и `paths` в `tsconfig.json` должны совпадать.
- Не переименовывать `src/assets/images/*`: имена зашиты в `catalog.ts`.
- Импорт `./src/shared/catalog.ts` в `server.ts` **с расширением `.ts`** —
  это требование запуска через `tsx`/Node; не убирать расширение.

### Данные и контракты

- `src/shared/catalog.ts` — единый контракт клиента и сервера. Меняя тип,
  обновляй **обе** стороны и проверяй, что старые `data/orders.json` читаются.
- `id` товаров (`tempo-carbon-pro`, `aero-dry-kit`, …) — ключи корзины,
  `catalogStockOverrides` и истории; не переименовывай без миграции.
- Цены парные: `priceUzs` ↔ `priceUsd`, `originalPriceUzs` ↔ `originalPriceUsd`.
  Меняй их согласованно; скидки (`discountPercent`, `discountLabel`) — тоже.
- `calculateCartTotals()` — единственный источник итогов корзины (порог
  бесплатной доставки `FREE_DELIVERY_THRESHOLD_UZS`, `STANDARD_SHIPPING_*`).
  Не дублируй расчёты в компонентах.
- Порядок секций/эндпоинтов и нумерацию комментариев в `server.ts` сохраняй.
- Не удаляй демо-функции (`/api/subscription/reset`, sandbox-оплата) —
  на них построена демонстрация проекта.
- Не меняй `metadata.json` (`majorCapabilities`) без необходимости.

---

## 8. Чеклист перед завершением задачи

1. `npm run lint` проходит без ошибок.
2. Для UI-изменений — проверь светлую и тёмную тему, мобильную и десктопную ширину.
3. Платёжные изменения — проверь оба режима: sandbox (без ключей) и live-ветку
   по коду; убедись, что заказ не создаётся без верификации и что повторный
   webhook идемпотентен.
4. Новые env-переменные добавлены в `.env.example` (без реальных значений).
5. Новые пользовательские строки — на русском; ошибки API — `{ error: '...' }`.
6. В diff нет `.env`, `data/`, секретов, случайных переформатирований.
7. Не добавлены лишние зависимости; новые пакеты — только при явной необходимости.
