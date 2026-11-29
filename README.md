# TEMPO SPORT

Спортивный интернет-магазин и беговой клуб с AI-агентом поддержки клиентов, админ-панелью (`/admin`) и серверной интеграцией оплаты через **Stripe**, **Payme**, **Click** и **Multicard**.

## Основные возможности

- **Каталог экипировки и тренировок**: фильтрация по категориям, выбор вариантов и размеров, корзина с расчётом суммы в UZS и USD и порогом бесплатной доставки.
- **AI Support Agent (Gemini)**: серверный эндпоинт `/api/support/chat` на базе `@google/genai` (`gemini-4-hydrogen` с автоматическим failover на `gemini-3.1-flash-lite`), консультирующий по товарам, размерам, доставке и оплате.
- **Платёжные шлюзы и сохранение заказа только после оплаты**:
  - `POST /api/payments/create-session` — создаёт только временную платёжную сессию в памяти (TTL 15 мин), не записывая заказ в базу.
  - `POST /api/webhooks/stripe` — проверка `Stripe-Signature` (HMAC-SHA256), сохранение заказа только при `payment_intent.succeeded`.
  - `POST /api/webhooks/payme` — Merchant API JSON-RPC 2.0 (`CheckPerformTransaction` → `CreateTransaction` → `PerformTransaction`), сохранение только на `PerformTransaction`.
  - `POST /api/webhooks/click` — Shop API (`Prepare action=0` → `Complete action=1`) с проверкой MD5 `sign_string`.
  - `POST /api/webhooks/multicard` — проверка HMAC-SHA256 callback по инвойсу (`status="paid"`).
- **Админ-панель (`/admin`)**: подтверждённые оплаченные заказы, смена статусов исполнения, аудит отклонённых попыток и управление наличием товаров.

## Локальный запуск

1. Установите зависимости:
   ```bash
   npm install
   ```
2. Скопируйте `.env.example` в `.env` и заполните `GEMINI_API_KEY` (и при необходимости ключи платёжных провайдеров):
   ```bash
   cp .env.example .env
   ```
3. Запустите сервер разработки (Express + Vite на порту `3000`):
   ```bash
   npm run dev
   ```
4. Сборка и запуск в production:
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```
