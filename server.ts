import 'dotenv/config';
import crypto from 'crypto';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import fs from 'fs';
import path from 'path';
import Stripe from 'stripe';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  BUSINESS_INFO,
  CATALOG,
  SUBSCRIPTION_PLANS,
  calculateCartTotals,
  getSubscriptionPlan,
  type CartItem,
  type CheckoutSessionPayload,
  type ConfirmedOrder,
  type CustomerDetails,
  type FulfillmentStatus,
  type OrderLineItem,
  type PaymentAuditEvent,
  type PaymentProtocolStep,
  type PaymentProvider,
  type SubscriptionState,
  type SubscriptionTier,
  type SubscriptionTransitionRecord,
  type SupportMessage,
} from './src/shared/catalog.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.join(__dirname, 'data');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const SUBSCRIPTION_FILE = path.join(DATA_DIR, 'subscription.json');
const ADMIN_AUTH_FILE = path.join(DATA_DIR, 'admin-auth.json');

const ADMIN_SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;

interface AdminAuthRecord {
  salt: string;
  hash: string;
  createdAt: string;
}

const adminSessions = new Map<string, number>();
const loginFailures = new Map<string, { count: number; resetAt: number }>();

function getConfiguredEnvAdminPassword(): string {
  return (process.env.ADMIN_PASSWORD || '').trim();
}

function readAdminAuthRecord(): AdminAuthRecord | null {
  try {
    if (!fs.existsSync(ADMIN_AUTH_FILE)) {
      return null;
    }
    const raw = fs.readFileSync(ADMIN_AUTH_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AdminAuthRecord>;
    if (typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
      return {
        salt: parsed.salt,
        hash: parsed.hash,
        createdAt: String(parsed.createdAt || ''),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function hashAdminPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyScryptPassword(
  password: string,
  salt: string,
  expectedHashHex: string
): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function verifyConstantTimeString(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function issueAdminBearerToken(): { token: string; expiresAt: string } {
  const sid = crypto.randomBytes(24).toString('hex');
  const exp = Date.now() + ADMIN_SESSION_TTL_MS;
  const payload = `${sid}.${exp}`;
  const sig = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payload)
    .digest('hex');
  adminSessions.set(sid, exp);
  return {
    token: `${payload}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

function extractVerifiedSessionId(authHeader: string | undefined): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [sid, expStr, providedSig] = parts;
  const exp = Number(expStr);
  if (!sid || !Number.isFinite(exp) || exp <= Date.now()) {
    if (sid) adminSessions.delete(sid);
    return null;
  }
  const activeExp = adminSessions.get(sid);
  if (!activeExp || activeExp !== exp) return null;

  const expectedSig = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(`${sid}.${expStr}`)
    .digest('hex');
  const a = Buffer.from(providedSig, 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  return sid;
}

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const sid = extractVerifiedSessionId(req.headers.authorization);
  if (!sid) {
    res.status(401).json({ error: 'Требуется авторизация администратора.' });
    return;
  }
  next();
}

function getClientKey(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

// Sandbox secrets used ONLY to demonstrate genuine HMAC/Basic/MD5 signature
// verification when real merchant credentials are not provided in env.
const SANDBOX_STRIPE_WEBHOOK_SECRET =
  process.env.STRIPE_WEBHOOK_SECRET || 'whsec_tempo_sandbox_signing_key';
const SANDBOX_PAYME_MERCHANT_ID =
  process.env.PAYME_MERCHANT_ID || '65f1a9c2e8b4001tempo';
const SANDBOX_PAYME_KEY =
  process.env.PAYME_SECRET_KEY || 'payme_sandbox_merchant_key';
const SANDBOX_CLICK_SERVICE_ID = process.env.CLICK_SERVICE_ID || '31490';
const SANDBOX_CLICK_MERCHANT_ID = process.env.CLICK_MERCHANT_ID || '19842';
const SANDBOX_CLICK_SECRET_KEY =
  process.env.CLICK_SECRET_KEY || 'click_sandbox_secret_key';
const SANDBOX_MULTICARD_STORE_ID = process.env.MULTICARD_STORE_ID || '8841';
const SANDBOX_MULTICARD_SECRET =
  process.env.MULTICARD_SECRET || 'multicard_sandbox_hmac_secret';

const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim() || '';
const stripeClient = stripeSecretKey ? new Stripe(stripeSecretKey) : null;
const isStripeTestKey = stripeSecretKey.startsWith('sk_test_');

interface PendingPaymentSession {
  sessionId: string;
  provider: PaymentProvider;
  mode: 'live' | 'sandbox';
  customer: CustomerDetails;
  items: OrderLineItem[];
  subtotalUzs: number;
  subtotalUsd: number;
  shippingUzs: number;
  shippingUsd: number;
  amountUzs: number;
  amountTiyin: number;
  amountUsd: number;
  amountUsdCents: number;
  createdAt: number;
  expiresAt: string;
  gatewayData: CheckoutSessionPayload['gatewayData'];
  paymeTx?: {
    id: string;
    state: number;
    createTime: number;
  };
  clickPrepareId?: number;
  subscriptionPlanId?: 'pro' | 'vip';
  protocolTrace: PaymentProtocolStep[];
}

// Ephemeral unpaid checkout intents — NEVER written to orders.json.
const pendingSessions = new Map<string, PendingPaymentSession>();

// In-memory audit log of rejected/cancelled payment attempts (never saved as orders).
const rejectedEvents: PaymentAuditEvent[] = [];

// Live stock overrides toggled from /admin
const catalogStockOverrides: Record<string, boolean> = Object.fromEntries(
  CATALOG.map((p) => [p.id, p.inStock])
);

function recordRejectedAttempt(
  session: PendingPaymentSession,
  outcome: 'declined' | 'cancelled',
  reason: string
): void {
  rejectedEvents.unshift({
    id: `rej_${crypto.randomBytes(5).toString('hex')}`,
    sessionId: session.sessionId,
    provider: session.provider,
    providerLabel: providerDisplayName(session.provider),
    outcome,
    amountUzs: session.amountUzs,
    amountUsd: session.amountUsd,
    reason,
    timestamp: nowIso(),
  });
  if (rejectedEvents.length > 50) {
    rejectedEvents.length = 50;
  }
}

function readConfirmedOrders(): ConfirmedOrder[] {
  try {
    if (!fs.existsSync(ORDERS_FILE)) {
      return [];
    }
    const raw = fs.readFileSync(ORDERS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('Failed to read orders file:', err);
    return [];
  }
}

function writeConfirmedOrders(orders: ConfirmedOrder[]): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(ORDERS_FILE, JSON.stringify(orders, null, 2), 'utf-8');
}

function createInitialFreeSubscription(reason: 'trial_activation' | 'demo_reset' = 'trial_activation'): SubscriptionState {
  const ts = nowIso();
  const code = `TMP-FREE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  return {
    currentTier: 'free',
    activePassCode: code,
    activatedAt: ts,
    expiresAt: null,
    memberName: 'Гость студии TEMPO SPORT',
    memberEmail: null,
    visitsRemainingLabel: '1 одноразовый пробный вход',
    trainerAssigned: null,
    history: [
      {
        id: `sub_${crypto.randomBytes(5).toString('hex')}`,
        fromTier: null,
        toTier: 'free',
        trigger: reason,
        timestamp: ts,
      },
    ],
  };
}

function readSubscriptionState(): SubscriptionState {
  try {
    if (!fs.existsSync(SUBSCRIPTION_FILE)) {
      const initial = createInitialFreeSubscription('trial_activation');
      writeSubscriptionState(initial);
      return initial;
    }
    const raw = fs.readFileSync(SUBSCRIPTION_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<SubscriptionState>;
    if (
      parsed &&
      (parsed.currentTier === 'free' || parsed.currentTier === 'pro' || parsed.currentTier === 'vip') &&
      typeof parsed.activePassCode === 'string' &&
      Array.isArray(parsed.history)
    ) {
      return parsed as SubscriptionState;
    }
    const fallback = createInitialFreeSubscription('trial_activation');
    writeSubscriptionState(fallback);
    return fallback;
  } catch {
    return createInitialFreeSubscription('trial_activation');
  }
}

function writeSubscriptionState(state: SubscriptionState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(SUBSCRIPTION_FILE, JSON.stringify(state, null, 2), 'utf-8');
}

function applyVerifiedSubscriptionUpgrade(params: {
  targetTier: 'pro' | 'vip';
  customer: CustomerDetails;
  orderNumber: string;
  providerLabel: string;
  amountUzs: number;
  amountUsd: number;
  verificationMethod: string;
}): { previousTier: SubscriptionTier; updated: SubscriptionState } {
  const current = readSubscriptionState();
  const previousTier = current.currentTier;
  const ts = nowIso();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const prefix = params.targetTier === 'vip' ? 'TMP-VIP' : 'TMP-PRO';
  const passCode = `${prefix}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const record: SubscriptionTransitionRecord = {
    id: `sub_${crypto.randomBytes(5).toString('hex')}`,
    fromTier: previousTier,
    toTier: params.targetTier,
    trigger: 'verified_payment',
    timestamp: ts,
    orderNumber: params.orderNumber,
    providerLabel: params.providerLabel,
    amountUzs: params.amountUzs,
    amountUsd: params.amountUsd,
    verificationMethod: params.verificationMethod,
  };

  const updated: SubscriptionState = {
    currentTier: params.targetTier,
    activePassCode: passCode,
    activatedAt: ts,
    expiresAt,
    memberName: params.customer.fullName,
    memberEmail: params.customer.email,
    visitsRemainingLabel:
      params.targetTier === 'vip'
        ? 'Безлимит 30 дней · 12 сессий с тренером'
        : 'Безлимит на 30 дней · без тренера',
    trainerAssigned:
      params.targetTier === 'vip'
        ? 'Артём Каримов (персональный тренер)'
        : null,
    history: [record, ...current.history].slice(0, 12),
  };

  writeSubscriptionState(updated);
  return { previousTier, updated };
}

function providerDisplayName(provider: PaymentProvider): string {
  switch (provider) {
    case 'stripe':
      return 'Stripe (Visa / Mastercard)';
    case 'payme':
      return 'Payme (Uzcard / Humo)';
    case 'click':
      return 'Click (Uzcard / Humo)';
    case 'multicard':
      return 'Multicard (Uzcard / Humo)';
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function generateOrderNumber(): string {
  const existing = readConfirmedOrders();
  const seq = 1041 + existing.length;
  return `TMP-${new Date().getFullYear()}-${seq}`;
}

/**
 * Atomically promotes a verified paid pending session into a persisted Order.
 * Idempotent by sessionId and providerTransactionId.
 */
function persistVerifiedOrder(params: {
  session: PendingPaymentSession;
  providerTransactionId: string;
  verificationMethod: string;
}): ConfirmedOrder {
  const existingOrders = readConfirmedOrders();
  const alreadySaved = existingOrders.find(
    (o) =>
      o.sessionId === params.session.sessionId ||
      o.providerTransactionId === params.providerTransactionId
  );
  if (alreadySaved) {
    return alreadySaved;
  }

  const orderNumber = generateOrderNumber();
  const providerLabel = providerDisplayName(params.session.provider);

  let subscriptionUpgrade: ConfirmedOrder['subscriptionUpgrade'];
  const extraSteps: PaymentProtocolStep[] = [];

  if (params.session.subscriptionPlanId) {
    const plan = getSubscriptionPlan(params.session.subscriptionPlanId);
    const { previousTier } = applyVerifiedSubscriptionUpgrade({
      targetTier: params.session.subscriptionPlanId,
      customer: params.session.customer,
      orderNumber,
      providerLabel,
      amountUzs: params.session.amountUzs,
      amountUsd: params.session.amountUsd,
      verificationMethod: params.verificationMethod,
    });
    subscriptionUpgrade = {
      fromTier: previousTier,
      toTier: params.session.subscriptionPlanId,
      planName: plan.name,
    };
    extraSteps.push({
      step: `Переход тарифа ${previousTier.toUpperCase()} → ${params.session.subscriptionPlanId.toUpperCase()}`,
      endpoint: 'data/subscription.json',
      status: 'verified',
      detail: `Подписка обновлена до «${plan.name}» сразу после подтверждения оплаты.`,
      timestamp: nowIso(),
    });
  }

  const finalTrace: PaymentProtocolStep[] = [
    ...params.session.protocolTrace,
    {
      step: 'Сохранение заказа в базе',
      endpoint: 'data/orders.json',
      status: 'verified',
      detail: `Подтверждена транзакция ${params.providerTransactionId}. Заказ записан после верификации оплаты.`,
      timestamp: nowIso(),
    },
    ...extraSteps,
  ];

  const order: ConfirmedOrder = {
    orderNumber,
    sessionId: params.session.sessionId,
    provider: params.session.provider,
    providerLabel,
    providerTransactionId: params.providerTransactionId,
    paymentStatus: 'paid',
    fulfillmentStatus: 'new',
    currencyCharged: params.session.provider === 'stripe' ? 'USD' : 'UZS',
    amountUzs: params.session.amountUzs,
    amountUsd: params.session.amountUsd,
    shippingUzs: params.session.shippingUzs,
    shippingUsd: params.session.shippingUsd,
    customer: params.session.customer,
    items: params.session.items,
    paidAt: nowIso(),
    verificationMethod: params.verificationMethod,
    protocolTrace: finalTrace,
    ...(subscriptionUpgrade ? { subscriptionUpgrade } : {}),
  };

  writeConfirmedOrders([order, ...existingOrders]);
  pendingSessions.delete(params.session.sessionId);
  return order;
}

function computeStripeSandboxSignature(rawBody: string, timestamp: string): string {
  const signedPayload = `${timestamp}.${rawBody}`;
  return crypto
    .createHmac('sha256', SANDBOX_STRIPE_WEBHOOK_SECRET)
    .update(signedPayload)
    .digest('hex');
}

function computeClickSign(params: {
  clickTransId: string;
  serviceId: string;
  merchantTransId: string;
  merchantPrepareId?: string;
  amount: string;
  action: string;
  signTime: string;
}): string {
  const base =
    params.action === '1'
      ? `${params.clickTransId}${params.serviceId}${SANDBOX_CLICK_SECRET_KEY}${params.merchantTransId}${params.merchantPrepareId ?? ''}${params.amount}${params.action}${params.signTime}`
      : `${params.clickTransId}${params.serviceId}${SANDBOX_CLICK_SECRET_KEY}${params.merchantTransId}${params.amount}${params.action}${params.signTime}`;
  return crypto.createHash('md5').update(base).digest('hex');
}

function computeMulticardSign(params: {
  storeId: string;
  invoiceId: string;
  amountTiyin: number;
}): string {
  const payload = `${params.storeId}:${params.invoiceId}:${params.amountTiyin}`;
  return crypto
    .createHmac('sha256', SANDBOX_MULTICARD_SECRET)
    .update(payload)
    .digest('hex');
}

// Cleanup expired unpaid sessions every 5 minutes (never saved as orders)
setInterval(() => {
  const now = Date.now();
  for (const [id, session] of pendingSessions.entries()) {
    if (now - session.createdAt > 15 * 60 * 1000) {
      pendingSessions.delete(id);
    }
  }
}, 5 * 60 * 1000);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildSupportSystemInstruction(
  cartSummary?: string,
  recentOrderNumbers?: string[]
): string {
  const catalogLines = CATALOG.map((p) => {
    const discountNote =
      p.discountPercent && p.originalPriceUzs && p.originalPriceUsd
        ? ` (${p.discountLabel || `скидка −${p.discountPercent}%`}, обычная цена ${p.originalPriceUzs.toLocaleString('ru-RU')} UZS / $${p.originalPriceUsd})`
        : '';
    return `- ${p.name} (SKU: ${p.sku}, категория: ${p.categoryLabel}): ${p.priceUzs.toLocaleString('ru-RU')} UZS / $${p.priceUsd}${discountNote}. Варианты: ${p.variants.join(', ')}. ${p.shortDescription} Характеристики: ${p.specs.join('; ')}. ${p.deliveryNote}`;
  }).join('\n');

  const subscriptionLines = SUBSCRIPTION_PLANS.map(
    (s) =>
      `- ${s.name}: ${s.priceUzs === 0 ? 'Бесплатно (0 UZS)' : `${s.priceUzs.toLocaleString('ru-RU')} UZS / $${s.priceUsd} в месяц`}. ${s.summary} Условия: ${s.visitsLabel}; ${s.trainerLabel}; ${s.gymAccessLabel}; ${s.freezeLabel}.`
  ).join('\n');

  return `Ты — вежливый, точный и лаконичный AI-ассистент поддержки спортивного магазина и бегового клуба ${BUSINESS_INFO.brand} в Ташкенте.
Отвечай на языке клиента (по умолчанию на русском, кратко и по делу — 2–5 предложений или компактный список).
Используй ТОЛЬКО проверенные факты о магазине ниже. Не выдумывай скидки, промокоды или товары, которых нет в каталоге.

ПОДПИСКИ ЗАЛА (FREE → PRO → VIP):
${subscriptionLines}

КАТАЛОГ ${BUSINESS_INFO.brand}:
${catalogLines}

АДРЕС И РЕЖИМ РАБОТЫ СТУДИИ:
- Адрес: ${BUSINESS_INFO.address}
- График: ${BUSINESS_INFO.hours}
- Телефон: ${BUSINESS_INFO.phone}
- Email: ${BUSINESS_INFO.email}

ДОСТАВКА И ВОЗВРАТ:
- ${BUSINESS_INFO.deliveryRules}
- ${BUSINESS_INFO.returnPolicy}

ПОДБОР РАЗМЕРА:
- ${BUSINESS_INFO.sizingAdvice}

ОПЛАТА И ЗАКАЗЫ:
- ${BUSINESS_INFO.paymentRules}
- Если клиент спрашивает, почему заказ не появился после ошибки или отмены оплаты — объясни, что это защита от «пустых» заказов: заказ сохраняется в системе только после успешного серверного подтверждения от Stripe, Payme, Click или Multicard.

КОНТЕКСТ ТЕКУЩЕГО КЛИЕНТА:
- Текущая корзина: ${cartSummary || 'пуста'}
- Подтверждённые заказы в этой сессии: ${recentOrderNumbers && recentOrderNumbers.length > 0 ? recentOrderNumbers.join(', ') : 'пока нет'}

Если вопрос выходит за рамки информации выше (например, индивидуальная медицинская травма или корпоративный опт), предложи связаться с менеджером по телефону ${BUSINESS_INFO.phone} или email ${BUSINESS_INFO.email}.`;
}

async function startServer() {
  const app = express();

  // Preserve raw body for Stripe webhook signature verification
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf-8');
      },
    })
  );

  // 1. Public payment integration config (never exposes secrets)
  app.get('/api/payments/config', (_req: Request, res: Response) => {
    res.json({
      providers: {
        stripe: {
          mode: stripeClient ? 'live' : 'sandbox',
          currency: 'USD',
          webhookEndpoint: '/api/webhooks/stripe',
          protocol: 'PaymentIntents + HMAC-SHA256 Webhook',
        },
        payme: {
          mode: process.env.PAYME_SECRET_KEY ? 'live' : 'sandbox',
          currency: 'UZS',
          webhookEndpoint: '/api/webhooks/payme',
          protocol: 'Merchant API JSON-RPC 2.0 (CheckPerform → Create → Perform)',
        },
        click: {
          mode: process.env.CLICK_SECRET_KEY ? 'live' : 'sandbox',
          currency: 'UZS',
          webhookEndpoint: '/api/webhooks/click',
          protocol: 'Shop API (Prepare action=0 → Complete action=1 + MD5 sign)',
        },
        multicard: {
          mode: process.env.MULTICARD_SECRET ? 'live' : 'sandbox',
          currency: 'UZS',
          webhookEndpoint: '/api/webhooks/multicard',
          protocol: 'Invoice API + HMAC-SHA256 Callback',
        },
      },
      pendingUnpaidSessionsCount: pendingSessions.size,
      confirmedOrdersCount: readConfirmedOrders().length,
    });
  });

  // 2. Create temporary unpaid payment session (DOES NOT save an order or upgrade tier!)
  app.post('/api/payments/create-session', async (req: Request, res: Response) => {
    try {
      const { items, customer, provider, subscriptionPlanId } = req.body as {
        items?: CartItem[];
        customer?: CustomerDetails;
        provider?: PaymentProvider;
        subscriptionPlanId?: string;
      };

      const isSubscriptionCheckout =
        subscriptionPlanId === 'pro' || subscriptionPlanId === 'vip';

      if (subscriptionPlanId !== undefined && !isSubscriptionCheckout) {
        return res
          .status(400)
          .json({ error: 'Для платного перехода выберите тариф Pro или VIP.' });
      }

      if (!isSubscriptionCheckout && (!Array.isArray(items) || items.length === 0)) {
        return res.status(400).json({ error: 'Корзина пуста.' });
      }
      if (!provider || !['stripe', 'payme', 'click', 'multicard'].includes(provider)) {
        return res.status(400).json({ error: 'Выберите корректный способ оплаты.' });
      }
      if (
        !customer ||
        !customer.fullName?.trim() ||
        !customer.phone?.trim() ||
        !customer.email?.trim()
      ) {
        return res
          .status(400)
          .json({ error: 'Заполните имя, телефон и email для оформления.' });
      }

      const lineItems: OrderLineItem[] = [];
      let totals: {
        subtotalUzs: number;
        subtotalUsd: number;
        shippingUzs: number;
        shippingUsd: number;
        totalUzs: number;
        totalUsd: number;
      };

      if (isSubscriptionCheckout) {
        const plan = getSubscriptionPlan(subscriptionPlanId);
        lineItems.push({
          productId: `sub-${plan.id}`,
          sku: plan.sku,
          name: `Подписка ${plan.name}`,
          variant: plan.billingPeriodLabel,
          quantity: 1,
          unitPriceUzs: plan.priceUzs,
          unitPriceUsd: plan.priceUsd,
        });
        totals = {
          subtotalUzs: plan.priceUzs,
          subtotalUsd: plan.priceUsd,
          shippingUzs: 0,
          shippingUsd: 0,
          totalUzs: plan.priceUzs,
          totalUsd: plan.priceUsd,
        };
      } else {
        for (const item of items || []) {
          const product = CATALOG.find((p) => p.id === item.productId);
          if (!product || item.quantity <= 0) {
            return res.status(400).json({ error: 'Обнаружен некорректный товар в корзине.' });
          }
          lineItems.push({
            productId: product.id,
            sku: product.sku,
            name: product.name,
            variant: item.variant || product.variants[0],
            quantity: Math.floor(item.quantity),
            unitPriceUzs: product.priceUzs,
            unitPriceUsd: product.priceUsd,
          });
        }
        totals = calculateCartTotals(items || []);
      }

      const sessionId = `chk_${crypto.randomBytes(8).toString('hex')}`;
      const amountTiyin = totals.totalUzs * 100;
      const amountUsdCents = Math.round(totals.totalUsd * 100);
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

      let mode: 'live' | 'sandbox' = 'sandbox';
      const gatewayData: CheckoutSessionPayload['gatewayData'] = {};

      if (provider === 'stripe') {
        if (stripeClient) {
          mode = 'live';
          const itemsSummary = lineItems
            .map((i) => `${i.name} (${i.variant}) x${i.quantity}`)
            .join(', ')
            .slice(0, 480);
          const intent = await stripeClient.paymentIntents.create({
            amount: amountUsdCents,
            currency: 'usd',
            description: `TEMPO SPORT · ${itemsSummary}`,
            receipt_email: customer.email.trim(),
            automatic_payment_methods: {
              enabled: true,
              allow_redirects: 'never',
            },
            metadata: {
              sessionId,
              customerName: customer.fullName.trim().slice(0, 200),
              customerPhone: customer.phone.trim().slice(0, 64),
              customerEmail: customer.email.trim().slice(0, 200),
              itemsSummary,
            },
          });
          gatewayData.stripePaymentIntentId = intent.id;
          gatewayData.stripeClientSecret = intent.client_secret ?? undefined;
        } else {
          const piId = `pi_${crypto.randomBytes(10).toString('hex')}`;
          gatewayData.stripePaymentIntentId = piId;
          gatewayData.stripeClientSecret = `${piId}_secret_${crypto.randomBytes(8).toString('hex')}`;
        }
      } else if (provider === 'payme') {
        mode = process.env.PAYME_SECRET_KEY ? 'live' : 'sandbox';
        const paymeParams = Buffer.from(
          `m=${SANDBOX_PAYME_MERCHANT_ID};ac.session_id=${sessionId};a=${amountTiyin}`
        ).toString('base64');
        gatewayData.paymeMerchantId = SANDBOX_PAYME_MERCHANT_ID;
        gatewayData.paymeCheckoutUrl = `https://checkout.paycom.uz/${paymeParams}`;
      } else if (provider === 'click') {
        mode = process.env.CLICK_SECRET_KEY ? 'live' : 'sandbox';
        gatewayData.clickServiceId = SANDBOX_CLICK_SERVICE_ID;
        gatewayData.clickMerchantId = SANDBOX_CLICK_MERCHANT_ID;
        gatewayData.clickCheckoutUrl = `https://my.click.uz/services/pay?service_id=${SANDBOX_CLICK_SERVICE_ID}&merchant_id=${SANDBOX_CLICK_MERCHANT_ID}&amount=${totals.totalUzs}&transaction_param=${sessionId}`;
      } else if (provider === 'multicard') {
        mode = process.env.MULTICARD_SECRET ? 'live' : 'sandbox';
        gatewayData.multicardStoreId = SANDBOX_MULTICARD_STORE_ID;
        gatewayData.multicardInvoiceId = `mc_inv_${crypto.randomBytes(6).toString('hex')}`;
      }

      const pending: PendingPaymentSession = {
        sessionId,
        provider,
        mode,
        customer: {
          fullName: customer.fullName.trim(),
          phone: customer.phone.trim(),
          email: customer.email.trim(),
          address: customer.address?.trim() || 'Цифровой пропуск в зал TEMPO SPORT',
          comment: customer.comment?.trim() || '',
        },
        items: lineItems,
        subtotalUzs: totals.subtotalUzs,
        subtotalUsd: totals.subtotalUsd,
        shippingUzs: totals.shippingUzs,
        shippingUsd: totals.shippingUsd,
        amountUzs: totals.totalUzs,
        amountTiyin,
        amountUsd: totals.totalUsd,
        amountUsdCents,
        createdAt: Date.now(),
        expiresAt,
        gatewayData,
        ...(isSubscriptionCheckout ? { subscriptionPlanId } : {}),
        protocolTrace: [
          {
            step: 'Создана временная платёжная сессия',
            endpoint: 'POST /api/payments/create-session',
            status: 'info',
            detail: isSubscriptionCheckout
              ? `Сессия ${sessionId} для перехода на тариф ${subscriptionPlanId.toUpperCase()} открыта в памяти. Тариф ещё НЕ изменён.`
              : `Сессия ${sessionId} открыта в памяти (TTL 15 мин). Заказ в БД ещё НЕ создан.`,
            timestamp: nowIso(),
          },
        ],
      };

      pendingSessions.set(sessionId, pending);

      const responsePayload: CheckoutSessionPayload = {
        sessionId,
        provider,
        mode,
        amountUzs: pending.amountUzs,
        amountTiyin: pending.amountTiyin,
        amountUsd: pending.amountUsd,
        amountUsdCents: pending.amountUsdCents,
        shippingUzs: pending.shippingUzs,
        shippingUsd: pending.shippingUsd,
        expiresAt: pending.expiresAt,
        gatewayData: pending.gatewayData,
      };

      return res.status(201).json(responsePayload);
    } catch (err) {
      console.error('Create payment session error:', err);
      return res
        .status(500)
        .json({ error: 'Не удалось инициализировать платёжную сессию.' });
    }
  });

  // 3. Stripe Webhook Handler (persists order ONLY on verified payment_intent.succeeded)
  app.post('/api/webhooks/stripe', (req: Request, res: Response) => {
    const rawBody = (req as Request & { rawBody?: string }).rawBody || JSON.stringify(req.body);
    const sigHeader = req.headers['stripe-signature'] as string | undefined;

    if (!sigHeader) {
      return res.status(400).json({ error: 'Missing stripe-signature header' });
    }

    let eventType: string;
    let sessionId: string | undefined;
    let paymentIntentId: string;
    let failureMessage = 'Карта отклонена банком-эмитентом.';

    try {
      if (stripeClient && process.env.STRIPE_WEBHOOK_SECRET) {
        const event = stripeClient.webhooks.constructEvent(
          rawBody,
          sigHeader,
          process.env.STRIPE_WEBHOOK_SECRET
        );
        eventType = event.type;
        const intent = event.data.object as Stripe.PaymentIntent;
        sessionId = intent.metadata?.sessionId;
        paymentIntentId = intent.id;
      } else {
        const parts = Object.fromEntries(
          sigHeader.split(',').map((kv) => kv.split('='))
        );
        const expected = computeStripeSandboxSignature(rawBody, parts.t || '');
        if (!parts.v1 || parts.v1 !== expected) {
          return res.status(400).json({ error: 'Invalid Stripe webhook HMAC signature' });
        }
        eventType = req.body.type;
        sessionId = req.body.data?.object?.metadata?.sessionId;
        paymentIntentId = req.body.data?.object?.id;
        if (req.body.data?.object?.last_payment_error?.message) {
          failureMessage = req.body.data.object.last_payment_error.message;
        }
      }
    } catch (err) {
      return res.status(400).json({
        error: `Stripe signature verification failed: ${err instanceof Error ? err.message : 'unknown'}`,
      });
    }

    if (!sessionId) {
      return res.status(400).json({ error: 'Missing sessionId in PaymentIntent metadata' });
    }

    const session = pendingSessions.get(sessionId);
    if (!session) {
      const existing = readConfirmedOrders().find((o) => o.sessionId === sessionId);
      if (existing) {
        return res.json({ received: true, idempotent: true, order: existing });
      }
      return res.status(404).json({ error: 'Pending session not found or expired' });
    }

    if (eventType === 'payment_intent.succeeded') {
      session.protocolTrace.push({
        step: 'Stripe Webhook Verified',
        endpoint: 'POST /api/webhooks/stripe',
        status: 'verified',
        detail: `Событие payment_intent.succeeded (${paymentIntentId}), подпись Stripe-Signature (HMAC-SHA256) валидна.`,
        timestamp: nowIso(),
      });
      const order = persistVerifiedOrder({
        session,
        providerTransactionId: paymentIntentId,
        verificationMethod: 'Stripe Webhook HMAC-SHA256 (payment_intent.succeeded)',
      });
      return res.json({ received: true, saved: true, order });
    }

    if (eventType === 'payment_intent.payment_failed' || eventType === 'payment_intent.canceled') {
      const trace: PaymentProtocolStep[] = [
        ...session.protocolTrace,
        {
          step: `Stripe Event: ${eventType}`,
          endpoint: 'POST /api/webhooks/stripe',
          status: 'rejected',
          detail: `${failureMessage} Сессия удалена, заказ в БД НЕ сохранён.`,
          timestamp: nowIso(),
        },
      ];
      recordRejectedAttempt(
        session,
        eventType === 'payment_intent.canceled' ? 'cancelled' : 'declined',
        failureMessage
      );
      pendingSessions.delete(sessionId);
      return res.json({
        received: true,
        saved: false,
        reason: failureMessage,
        protocolTrace: trace,
      });
    }

    return res.json({ received: true, ignored: true });
  });

  // 4. Payme Merchant API JSON-RPC 2.0 Handler (persists order ONLY on PerformTransaction)
  app.post('/api/webhooks/payme', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const expectedAuth =
      'Basic ' + Buffer.from(`Paycom:${SANDBOX_PAYME_KEY}`).toString('base64');

    if (authHeader !== expectedAuth) {
      return res.json({
        jsonrpc: '2.0',
        id: req.body?.id ?? null,
        error: { code: -32504, message: { ru: 'Недостаточно привилегий (Basic Auth)' } },
      });
    }

    const { id, method, params } = req.body as {
      id: number;
      method: string;
      params: Record<string, unknown>;
    };

    const account = params?.account as { session_id?: string } | undefined;
    const txId = String(params?.id || '');

    if (method === 'CheckPerformTransaction') {
      const sessionId = account?.session_id;
      const amount = Number(params?.amount);
      const session = sessionId ? pendingSessions.get(sessionId) : undefined;
      if (!session) {
        return res.json({
          jsonrpc: '2.0',
          id,
          error: { code: -31050, message: { ru: 'Сессия оплаты не найдена' } },
        });
      }
      if (amount !== session.amountTiyin) {
        return res.json({
          jsonrpc: '2.0',
          id,
          error: { code: -31001, message: { ru: 'Неверная сумма в тийинах' } },
        });
      }
      session.protocolTrace.push({
        step: 'Payme CheckPerformTransaction',
        endpoint: 'POST /api/webhooks/payme',
        status: 'verified',
        detail: `Basic Auth OK. Сумма ${amount} тийин (${session.amountUzs} UZS) подтверждена.`,
        timestamp: nowIso(),
      });
      return res.json({ jsonrpc: '2.0', id, result: { allow: true } });
    }

    if (method === 'CreateTransaction') {
      const sessionId = account?.session_id;
      const session = sessionId ? pendingSessions.get(sessionId) : undefined;
      if (!session) {
        return res.json({
          jsonrpc: '2.0',
          id,
          error: { code: -31050, message: { ru: 'Сессия оплаты не найдена' } },
        });
      }
      const createTime = Date.now();
      session.paymeTx = { id: txId, state: 1, createTime };
      session.protocolTrace.push({
        step: 'Payme CreateTransaction',
        endpoint: 'POST /api/webhooks/payme',
        status: 'info',
        detail: `Транзакция ${txId} создана в статусе state=1 (ожидание списания). Заказ ещё не сохранён.`,
        timestamp: nowIso(),
      });
      return res.json({
        jsonrpc: '2.0',
        id,
        result: {
          create_time: createTime,
          transaction: txId,
          state: 1,
        },
      });
    }

    if (method === 'PerformTransaction') {
      const session = Array.from(pendingSessions.values()).find(
        (s) => s.paymeTx?.id === txId
      );
      if (!session) {
        const existing = readConfirmedOrders().find(
          (o) => o.providerTransactionId === txId
        );
        if (existing) {
          return res.json({
            jsonrpc: '2.0',
            id,
            result: { transaction: txId, perform_time: Date.now(), state: 2, order: existing },
          });
        }
        return res.json({
          jsonrpc: '2.0',
          id,
          error: { code: -31003, message: { ru: 'Транзакция не найдена' } },
        });
      }
      session.protocolTrace.push({
        step: 'Payme PerformTransaction',
        endpoint: 'POST /api/webhooks/payme',
        status: 'verified',
        detail: `Списание по транзакции ${txId} завершено (state=2). Инициировано сохранение заказа.`,
        timestamp: nowIso(),
      });
      const order = persistVerifiedOrder({
        session,
        providerTransactionId: txId,
        verificationMethod: 'Payme Merchant API JSON-RPC 2.0 (PerformTransaction state=2)',
      });
      return res.json({
        jsonrpc: '2.0',
        id,
        result: {
          transaction: txId,
          perform_time: Date.now(),
          state: 2,
          order,
        },
      });
    }

    if (method === 'CancelTransaction') {
      const session = Array.from(pendingSessions.values()).find(
        (s) => s.paymeTx?.id === txId || s.sessionId === account?.session_id
      );
      const trace: PaymentProtocolStep[] = session
        ? [
            ...session.protocolTrace,
            {
              step: 'Payme CancelTransaction',
              endpoint: 'POST /api/webhooks/payme',
              status: 'rejected',
              detail: 'Оплата отменена или отклонена в Payme (state=-1). Заказ в БД НЕ создан.',
              timestamp: nowIso(),
            },
          ]
        : [];
      if (session) {
        recordRejectedAttempt(
          session,
          'declined',
          'Payme CancelTransaction (state=-1): заказ не сохранён.'
        );
        pendingSessions.delete(session.sessionId);
      }
      return res.json({
        jsonrpc: '2.0',
        id,
        result: { transaction: txId, cancel_time: Date.now(), state: -1, protocolTrace: trace },
      });
    }

    return res.json({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: { ru: `Неизвестный метод ${method}` } },
    });
  });

  // 5. Click Shop API Handler (Prepare action=0 -> Complete action=1)
  app.post('/api/webhooks/click', (req: Request, res: Response) => {
    const {
      click_trans_id,
      service_id,
      merchant_trans_id,
      merchant_prepare_id,
      amount,
      action,
      error,
      sign_time,
      sign_string,
    } = req.body as Record<string, string | number | undefined>;

    const expectedSign = computeClickSign({
      clickTransId: String(click_trans_id || ''),
      serviceId: String(service_id || ''),
      merchantTransId: String(merchant_trans_id || ''),
      merchantPrepareId:
        merchant_prepare_id !== undefined ? String(merchant_prepare_id) : undefined,
      amount: String(amount || ''),
      action: String(action ?? ''),
      signTime: String(sign_time || ''),
    });

    if (sign_string !== expectedSign) {
      return res.json({ error: -1, error_note: 'SIGN CHECK FAILED!' });
    }

    const sessionId = String(merchant_trans_id || '');
    const session = pendingSessions.get(sessionId);

    if (!session) {
      const existing = readConfirmedOrders().find((o) => o.sessionId === sessionId);
      if (existing) {
        return res.json({
          click_trans_id,
          merchant_trans_id,
          merchant_confirm_id: existing.orderNumber,
          error: -4,
          error_note: 'Already paid',
          order: existing,
        });
      }
      return res.json({ error: -5, error_note: 'Session does not exist' });
    }

    if (Number(amount) !== session.amountUzs) {
      return res.json({ error: -2, error_note: 'Incorrect parameter amount' });
    }

    if (String(action) === '0') {
      const prepareId = Math.floor(100000 + Math.random() * 900000);
      session.clickPrepareId = prepareId;
      session.protocolTrace.push({
        step: 'Click Prepare (action=0)',
        endpoint: 'POST /api/webhooks/click',
        status: 'verified',
        detail: `MD5 sign_string валиден. Подготовлен merchant_prepare_id=${prepareId}. Заказ ещё не сохранён.`,
        timestamp: nowIso(),
      });
      return res.json({
        click_trans_id,
        merchant_trans_id,
        merchant_prepare_id: prepareId,
        error: 0,
        error_note: 'Success',
      });
    }

    if (String(action) === '1') {
      if (Number(error) < 0) {
        const trace: PaymentProtocolStep[] = [
          ...session.protocolTrace,
          {
            step: `Click Complete Failed (error=${error})`,
            endpoint: 'POST /api/webhooks/click',
            status: 'rejected',
            detail: 'Click вернул отрицательный код ошибки при списании. Заказ в БД НЕ создан.',
            timestamp: nowIso(),
          },
        ];
        recordRejectedAttempt(
          session,
          'declined',
          `Click Complete error=${error}: заказ не сохранён.`
        );
        pendingSessions.delete(sessionId);
        return res.json({
          click_trans_id,
          merchant_trans_id,
          error: -9,
          error_note: 'Transaction cancelled',
          protocolTrace: trace,
        });
      }

      session.protocolTrace.push({
        step: 'Click Complete (action=1)',
        endpoint: 'POST /api/webhooks/click',
        status: 'verified',
        detail: `MD5 sign_string валиден, error=0. Транзакция ${click_trans_id} подтверждена.`,
        timestamp: nowIso(),
      });

      const order = persistVerifiedOrder({
        session,
        providerTransactionId: `click_${click_trans_id}`,
        verificationMethod: 'Click Shop API Prepare + Complete (MD5 sign_string)',
      });

      return res.json({
        click_trans_id,
        merchant_trans_id,
        merchant_confirm_id: order.orderNumber,
        error: 0,
        error_note: 'Success',
        order,
      });
    }

    return res.json({ error: -3, error_note: 'Action not found' });
  });

  // 6. Multicard Invoice Callback Handler (HMAC-SHA256 verification)
  app.post('/api/webhooks/multicard', (req: Request, res: Response) => {
    const { store_id, invoice_id, session_id, amount_tiyin, status, sign, payment_id } =
      req.body as {
        store_id: string;
        invoice_id: string;
        session_id: string;
        amount_tiyin: number;
        status: 'paid' | 'failed' | 'cancelled';
        sign: string;
        payment_id: string;
      };

    const expectedSign = computeMulticardSign({
      storeId: String(store_id || ''),
      invoiceId: String(invoice_id || ''),
      amountTiyin: Number(amount_tiyin),
    });

    if (sign !== expectedSign) {
      return res.status(401).json({ error: 'Invalid Multicard HMAC signature' });
    }

    const session = pendingSessions.get(session_id);
    if (!session) {
      const existing = readConfirmedOrders().find((o) => o.sessionId === session_id);
      if (existing) {
        return res.json({ ok: true, idempotent: true, order: existing });
      }
      return res.status(404).json({ error: 'Pending session not found' });
    }

    if (status === 'paid' && Number(amount_tiyin) === session.amountTiyin) {
      session.protocolTrace.push({
        step: 'Multicard Paid Callback Verified',
        endpoint: 'POST /api/webhooks/multicard',
        status: 'verified',
        detail: `Подпись HMAC-SHA256 валидна. Счёт ${invoice_id} оплачен (${session.amountUzs} UZS).`,
        timestamp: nowIso(),
      });

      const order = persistVerifiedOrder({
        session,
        providerTransactionId: payment_id || invoice_id,
        verificationMethod: 'Multicard Invoice Callback (HMAC-SHA256)',
      });
      return res.json({ ok: true, saved: true, order });
    }

    const trace: PaymentProtocolStep[] = [
      ...session.protocolTrace,
      {
        step: `Multicard Callback: ${status}`,
        endpoint: 'POST /api/webhooks/multicard',
        status: 'rejected',
        detail: 'Оплата счёта Multicard отклонена или отменена. Заказ в БД НЕ создан.',
        timestamp: nowIso(),
      },
    ];
    recordRejectedAttempt(
      session,
      status === 'cancelled' ? 'cancelled' : 'declined',
      `Multicard callback status=${status}: заказ не сохранён.`
    );
    pendingSessions.delete(session_id);
    return res.json({
      ok: true,
      saved: false,
      reason: 'Списание через Multicard отклонено банком или отменено клиентом.',
      protocolTrace: trace,
    });
  });

  // 7. Interactive Sandbox Executor: triggers the REAL server webhook handlers above
  //    with valid cryptographic signatures so the user can test both success & decline.
  app.post('/api/payments/sandbox/execute', async (req: Request, res: Response) => {
    try {
      const { sessionId, outcome } = req.body as {
        sessionId?: string;
        outcome?: 'success' | 'declined' | 'cancelled';
      };

      if (!sessionId || !outcome) {
        return res.status(400).json({ error: 'Не передан sessionId или outcome.' });
      }

      const session = pendingSessions.get(sessionId);
      if (!session) {
        return res
          .status(404)
          .json({ error: 'Платёжная сессия не найдена или уже завершена.' });
      }

      const baseUrl = `http://127.0.0.1:${PORT}`;

      if (session.provider === 'stripe') {
        const piId =
          session.gatewayData.stripePaymentIntentId ||
          `pi_${crypto.randomBytes(8).toString('hex')}`;

        // When a real Stripe Test secret key (sk_test_...) is configured via process.env,
        // confirm or cancel the real PaymentIntent against Stripe API so the transaction
        // appears directly in the user's Stripe Dashboard (/test/payments).
        if (stripeClient && session.mode === 'live') {
          if (!isStripeTestKey) {
            return res.status(403).json({
              saved: false,
              reason:
                'Боевой ключ Stripe (sk_live_) требует подтверждения реальным клиентским платежом и подписанным webhook.',
            });
          }

          if (outcome === 'cancelled') {
            try {
              await stripeClient.paymentIntents.cancel(piId);
            } catch {
              // ignore if already canceled in Stripe
            }
            const failureMessage = 'Клиент отменил оплату на платёжной форме Stripe.';
            const trace: PaymentProtocolStep[] = [
              ...session.protocolTrace,
              {
                step: 'Stripe API: paymentIntents.cancel',
                endpoint: 'POST https://api.stripe.com/v1/payment_intents/:id/cancel',
                status: 'rejected',
                detail: `${failureMessage} Сессия удалена, заказ в БД НЕ сохранён.`,
                timestamp: nowIso(),
              },
            ];
            recordRejectedAttempt(session, 'cancelled', failureMessage);
            pendingSessions.delete(sessionId);
            return res.json({
              received: true,
              saved: false,
              reason: failureMessage,
              protocolTrace: trace,
            });
          }

          const paymentMethod =
            outcome === 'declined' ? 'pm_card_chargeDeclined' : 'pm_card_visa';

          try {
            const confirmed = await stripeClient.paymentIntents.confirm(piId, {
              payment_method: paymentMethod,
            });

            if (confirmed.status === 'succeeded') {
              session.protocolTrace.push({
                step: 'Stripe API Confirmed (Succeeded)',
                endpoint: 'POST https://api.stripe.com/v1/payment_intents/:id/confirm',
                status: 'verified',
                detail: `Реальная транзакция ${confirmed.id} подтверждена Stripe Test API (${(confirmed.amount / 100).toFixed(2)} USD) и доступна в Stripe Dashboard.`,
                timestamp: nowIso(),
              });
              const order = persistVerifiedOrder({
                session,
                providerTransactionId: confirmed.id,
                verificationMethod: 'Stripe API Verified (PaymentIntent succeeded)',
              });
              return res.json({
                received: true,
                saved: true,
                order,
                subscription: readSubscriptionState(),
              });
            }

            const failureMessage = `Stripe вернул статус платежа: ${confirmed.status}.`;
            const trace: PaymentProtocolStep[] = [
              ...session.protocolTrace,
              {
                step: `Stripe API Status: ${confirmed.status}`,
                endpoint: 'POST https://api.stripe.com/v1/payment_intents/:id/confirm',
                status: 'rejected',
                detail: `${failureMessage} Заказ в БД НЕ сохранён.`,
                timestamp: nowIso(),
              },
            ];
            recordRejectedAttempt(session, 'declined', failureMessage);
            pendingSessions.delete(sessionId);
            return res.json({
              received: true,
              saved: false,
              reason: failureMessage,
              protocolTrace: trace,
            });
          } catch (stripeErr) {
            const errMsg =
              stripeErr instanceof Error
                ? stripeErr.message
                : 'Карта отклонена Stripe API.';
            const trace: PaymentProtocolStep[] = [
              ...session.protocolTrace,
              {
                step: 'Stripe API Declined',
                endpoint: 'POST https://api.stripe.com/v1/payment_intents/:id/confirm',
                status: 'rejected',
                detail: `${errMsg} Сессия удалена, заказ в БД НЕ сохранён.`,
                timestamp: nowIso(),
              },
            ];
            recordRejectedAttempt(session, 'declined', errMsg);
            pendingSessions.delete(sessionId);
            return res.json({
              received: true,
              saved: false,
              reason: errMsg,
              protocolTrace: trace,
            });
          }
        }

        const eventBody = JSON.stringify({
          id: `evt_${crypto.randomBytes(8).toString('hex')}`,
          type:
            outcome === 'success'
              ? 'payment_intent.succeeded'
              : outcome === 'cancelled'
                ? 'payment_intent.canceled'
                : 'payment_intent.payment_failed',
          data: {
            object: {
              id: piId,
              amount: session.amountUsdCents,
              currency: 'usd',
              metadata: { sessionId: session.sessionId },
              last_payment_error:
                outcome === 'declined'
                  ? { message: 'Карта отклонена (недостаточно средств / 3DS не пройден).' }
                  : outcome === 'cancelled'
                    ? { message: 'Клиент отменил оплату на платёжной форме Stripe.' }
                    : undefined,
            },
          },
        });
        const ts = String(Math.floor(Date.now() / 1000));
        const v1 = computeStripeSandboxSignature(eventBody, ts);

        const whRes = await fetch(`${baseUrl}/api/webhooks/stripe`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'stripe-signature': `t=${ts},v1=${v1}`,
          },
          body: eventBody,
        });
        const data = await whRes.json();
        return res.json(
          data.saved
            ? { ...data, subscription: readSubscriptionState() }
            : data
        );
      }

      if (session.provider === 'payme') {
        const authHeader =
          'Basic ' + Buffer.from(`Paycom:${SANDBOX_PAYME_KEY}`).toString('base64');
        const paymeTxId = `payme_${crypto.randomBytes(6).toString('hex')}`;

        // Step 1: CheckPerformTransaction
        const checkRes = await fetch(`${baseUrl}/api/webhooks/payme`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: authHeader },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'CheckPerformTransaction',
            params: {
              amount: session.amountTiyin,
              account: { session_id: session.sessionId },
            },
          }),
        });
        const checkData = await checkRes.json();
        if (checkData.error) {
          return res.status(400).json({ saved: false, reason: checkData.error.message?.ru });
        }

        // Step 2: CreateTransaction
        await fetch(`${baseUrl}/api/webhooks/payme`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: authHeader },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 2,
            method: 'CreateTransaction',
            params: {
              id: paymeTxId,
              time: Date.now(),
              amount: session.amountTiyin,
              account: { session_id: session.sessionId },
            },
          }),
        });

        // Step 3: PerformTransaction OR CancelTransaction
        if (outcome === 'success') {
          const perfRes = await fetch(`${baseUrl}/api/webhooks/payme`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: authHeader },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 3,
              method: 'PerformTransaction',
              params: { id: paymeTxId },
            }),
          });
          const perfData = await perfRes.json();
          return res.json({
            saved: true,
            order: perfData.result?.order,
            subscription: readSubscriptionState(),
          });
        } else {
          const cancelRes = await fetch(`${baseUrl}/api/webhooks/payme`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: authHeader },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 3,
              method: 'CancelTransaction',
              params: { id: paymeTxId, reason: 5 },
            }),
          });
          const cancelData = await cancelRes.json();
          return res.json({
            saved: false,
            reason:
              outcome === 'cancelled'
                ? 'Платёж отменён пользователем в Payme.'
                : 'Payme отклонил списание по карте Uzcard/Humo (неверный SMS-код или лимит).',
            protocolTrace: cancelData.result?.protocolTrace || [],
          });
        }
      }

      if (session.provider === 'click') {
        const clickTransId = String(Math.floor(10000000 + Math.random() * 89999999));
        const signTime = new Date().toISOString().replace('T', ' ').slice(0, 19);

        // Step 1: Prepare (action = 0)
        const prepSign = computeClickSign({
          clickTransId,
          serviceId: SANDBOX_CLICK_SERVICE_ID,
          merchantTransId: session.sessionId,
          amount: String(session.amountUzs),
          action: '0',
          signTime,
        });
        const prepRes = await fetch(`${baseUrl}/api/webhooks/click`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            click_trans_id: clickTransId,
            service_id: SANDBOX_CLICK_SERVICE_ID,
            merchant_trans_id: session.sessionId,
            amount: session.amountUzs,
            action: 0,
            error: 0,
            sign_time: signTime,
            sign_string: prepSign,
          }),
        });
        const prepData = await prepRes.json();

        // Step 2: Complete (action = 1)
        const merchantPrepareId = String(prepData.merchant_prepare_id);
        const compSign = computeClickSign({
          clickTransId,
          serviceId: SANDBOX_CLICK_SERVICE_ID,
          merchantTransId: session.sessionId,
          merchantPrepareId,
          amount: String(session.amountUzs),
          action: '1',
          signTime,
        });
        const compRes = await fetch(`${baseUrl}/api/webhooks/click`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            click_trans_id: clickTransId,
            service_id: SANDBOX_CLICK_SERVICE_ID,
            merchant_trans_id: session.sessionId,
            merchant_prepare_id: merchantPrepareId,
            amount: session.amountUzs,
            action: 1,
            error: outcome === 'success' ? 0 : -5017,
            sign_time: signTime,
            sign_string: compSign,
          }),
        });
        const compData = await compRes.json();

        if (outcome === 'success' && compData.order) {
          return res.json({
            saved: true,
            order: compData.order,
            subscription: readSubscriptionState(),
          });
        }
        return res.json({
          saved: false,
          reason:
            outcome === 'cancelled'
              ? 'Оплата отменена клиентом в Click.'
              : 'Click вернул ошибку списания (error=-5017, недостаточно средств).',
          protocolTrace: compData.protocolTrace || [],
        });
      }

      if (session.provider === 'multicard') {
        const invoiceId =
          session.gatewayData.multicardInvoiceId ||
          `mc_inv_${crypto.randomBytes(6).toString('hex')}`;
        const sign = computeMulticardSign({
          storeId: SANDBOX_MULTICARD_STORE_ID,
          invoiceId,
          amountTiyin: session.amountTiyin,
        });

        const mcRes = await fetch(`${baseUrl}/api/webhooks/multicard`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            store_id: SANDBOX_MULTICARD_STORE_ID,
            invoice_id: invoiceId,
            session_id: session.sessionId,
            amount_tiyin: session.amountTiyin,
            status: outcome === 'success' ? 'paid' : outcome === 'cancelled' ? 'cancelled' : 'failed',
            payment_id: `mc_pay_${crypto.randomBytes(6).toString('hex')}`,
            sign,
          }),
        });
        const mcData = await mcRes.json();
        return res.json(
          mcData.saved
            ? { ...mcData, subscription: readSubscriptionState() }
            : mcData
        );
      }

      return res.status(400).json({ error: 'Неподдерживаемый провайдер' });
    } catch (err) {
      console.error('Sandbox payment execution error:', err);
      return res.status(500).json({
        error: 'Ошибка при обработке платежа на сервере.',
      });
    }
  });

  // 8. Fetch ONLY confirmed paid orders (+ live catalog stock map)
  app.get('/api/orders', (_req: Request, res: Response) => {
    const orders = readConfirmedOrders();
    res.json({
      orders,
      pendingUnpaidCount: pendingSessions.size,
      catalogStock: catalogStockOverrides,
    });
  });

  // 8a. SaaS Gym Subscription Status & Demo Reset (Free -> Pro -> VIP)
  app.get('/api/subscription', (_req: Request, res: Response) => {
    res.json({ subscription: readSubscriptionState() });
  });

  app.post('/api/subscription/reset', (_req: Request, res: Response) => {
    const resetState = createInitialFreeSubscription('demo_reset');
    writeSubscriptionState(resetState);
    return res.json({ subscription: resetState });
  });

  // 8b. Admin Authentication Endpoints (server-side scrypt + Bearer session tokens)
  app.get('/api/admin/auth/status', (req: Request, res: Response) => {
    const envConfigured = getConfiguredEnvAdminPassword().length > 0;
    const claimed = readAdminAuthRecord() !== null;
    const authenticated = extractVerifiedSessionId(req.headers.authorization) !== null;
    res.json({
      setupRequired: !envConfigured && !claimed,
      envConfigured,
      authenticated,
    });
  });

  app.post('/api/admin/auth/setup', (req: Request, res: Response) => {
    const envPassword = getConfiguredEnvAdminPassword();
    if (envPassword.length > 0 || readAdminAuthRecord() !== null) {
      return res.status(409).json({
        error: 'Пароль администратора уже установлен. Войдите с действующим паролем.',
      });
    }

    const { password } = req.body as { password?: unknown };
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({
        error: 'Пароль должен содержать от 8 до 128 символов.',
      });
    }

    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const { salt, hash } = hashAdminPassword(password);
      const record: AdminAuthRecord = {
        salt,
        hash,
        createdAt: nowIso(),
      };
      // Atomic exclusive write ('wx') prevents race condition double-claim
      fs.writeFileSync(ADMIN_AUTH_FILE, JSON.stringify(record, null, 2), {
        encoding: 'utf-8',
        flag: 'wx',
        mode: 0o600,
      });

      const session = issueAdminBearerToken();
      return res.status(201).json(session);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EEXIST') {
        return res.status(409).json({
          error: 'Пароль администратора уже установлен.',
        });
      }
      console.error('Admin password setup failed:', err);
      return res.status(500).json({
        error: 'Не удалось сохранить пароль администратора.',
      });
    }
  });

  app.post('/api/admin/auth/login', (req: Request, res: Response) => {
    const clientKey = getClientKey(req);
    const now = Date.now();
    const record = loginFailures.get(clientKey);
    if (record && record.resetAt > now && record.count >= LOGIN_MAX_FAILURES) {
      return res.status(429).json({
        error: 'Слишком много неверных попыток. Повторите через 5 минут.',
      });
    }

    const { password } = req.body as { password?: unknown };
    if (typeof password !== 'string' || password.length === 0 || password.length > 128) {
      return res.status(400).json({ error: 'Введите пароль администратора.' });
    }

    const envPassword = getConfiguredEnvAdminPassword();
    let valid = false;

    if (envPassword.length > 0) {
      valid = verifyConstantTimeString(password, envPassword);
    } else {
      const stored = readAdminAuthRecord();
      if (!stored) {
        return res.status(409).json({
          error: 'Пароль администратора ещё не создан. Сначала установите его.',
          setupRequired: true,
        });
      }
      valid = verifyScryptPassword(password, stored.salt, stored.hash);
    }

    if (!valid) {
      const nextCount = record && record.resetAt > now ? record.count + 1 : 1;
      loginFailures.set(clientKey, {
        count: nextCount,
        resetAt: record && record.resetAt > now ? record.resetAt : now + LOGIN_WINDOW_MS,
      });
      return res.status(401).json({ error: 'Неверный пароль администратора.' });
    }

    loginFailures.delete(clientKey);
    const session = issueAdminBearerToken();
    return res.json(session);
  });

  app.post('/api/admin/auth/logout', (req: Request, res: Response) => {
    const sid = extractVerifiedSessionId(req.headers.authorization);
    if (sid) {
      adminSessions.delete(sid);
    }
    return res.json({ ok: true });
  });

  // 8c. Protected Admin Dashboard API (all routes require valid Bearer session)
  app.get('/api/admin/overview', requireAdminAuth, (_req: Request, res: Response) => {
    const orders = readConfirmedOrders();
    const totalRevenueUzs = orders.reduce((sum, o) => sum + o.amountUzs, 0);
    const totalRevenueUsd = orders.reduce((sum, o) => sum + o.amountUsd, 0);

    res.json({
      orders,
      metrics: {
        totalRevenueUzs,
        totalRevenueUsd,
        confirmedOrdersCount: orders.length,
        pendingSessionsCount: pendingSessions.size,
        rejectedAttemptsCount: rejectedEvents.length,
      },
      providers: {
        stripe: {
          mode: stripeClient ? 'live' : 'sandbox',
          currency: 'USD',
          webhookEndpoint: '/api/webhooks/stripe',
          protocol: 'PaymentIntents + HMAC-SHA256 Webhook',
        },
        payme: {
          mode: process.env.PAYME_SECRET_KEY ? 'live' : 'sandbox',
          currency: 'UZS',
          webhookEndpoint: '/api/webhooks/payme',
          protocol: 'Merchant API JSON-RPC 2.0 (CheckPerform → Create → Perform)',
        },
        click: {
          mode: process.env.CLICK_SECRET_KEY ? 'live' : 'sandbox',
          currency: 'UZS',
          webhookEndpoint: '/api/webhooks/click',
          protocol: 'Shop API (Prepare action=0 → Complete action=1 + MD5 sign)',
        },
        multicard: {
          mode: process.env.MULTICARD_SECRET ? 'live' : 'sandbox',
          currency: 'UZS',
          webhookEndpoint: '/api/webhooks/multicard',
          protocol: 'Invoice API + HMAC-SHA256 Callback',
        },
      },
      rejectedEvents,
      catalogStock: catalogStockOverrides,
    });
  });

  app.patch(
    '/api/admin/orders/:orderNumber/fulfillment',
    requireAdminAuth,
    (req: Request, res: Response) => {
      const { orderNumber } = req.params;
      const { fulfillmentStatus } = req.body as { fulfillmentStatus?: FulfillmentStatus };

      if (!fulfillmentStatus || !['new', 'processing', 'completed'].includes(fulfillmentStatus)) {
        return res.status(400).json({ error: 'Некорректный статус исполнения заказа.' });
      }

      const orders = readConfirmedOrders();
      const idx = orders.findIndex((o) => o.orderNumber === orderNumber);
      if (idx === -1) {
        return res.status(404).json({ error: 'Заказ не найден.' });
      }

      orders[idx] = { ...orders[idx], fulfillmentStatus };
      writeConfirmedOrders(orders);
      return res.json({ order: orders[idx] });
    }
  );

  app.patch(
    '/api/admin/catalog/:productId',
    requireAdminAuth,
    (req: Request, res: Response) => {
      const { productId } = req.params;
      const { inStock } = req.body as { inStock?: boolean };

      if (typeof inStock !== 'boolean' || !(productId in catalogStockOverrides)) {
        return res.status(400).json({ error: 'Некорректные параметры позиции каталога.' });
      }

      catalogStockOverrides[productId] = inStock;
      return res.json({ productId, inStock });
    }
  );

  // 9. AI Support Agent (server-side @google/genai, gemini-4-hydrogen)
  app.post('/api/support/chat', async (req: Request, res: Response) => {
    const { messages, cartSummary, recentOrderNumbers } = req.body as {
      messages?: SupportMessage[];
      cartSummary?: string;
      recentOrderNumbers?: string[];
    };

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Введите вопрос для AI-поддержки.' });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error:
          'Сервис AI-поддержки недоступен: ключ GEMINI_API_KEY не настроен на сервере. Проверьте панель Settings > Secrets.',
      });
    }

    const rawValid = messages
      .filter(
        (m) =>
          (m.role === 'user' || m.role === 'model') &&
          typeof m.text === 'string' &&
          m.text.trim().length > 0
      )
      .slice(-12);

    // Gemini multi-turn contents must start with a 'user' turn and alternate roles.
    const firstUserIdx = rawValid.findIndex((m) => m.role === 'user');
    const trimmedTurns = firstUserIdx >= 0 ? rawValid.slice(firstUserIdx) : [];
    const sanitizedHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

    for (const msg of trimmedTurns) {
      const last = sanitizedHistory[sanitizedHistory.length - 1];
      if (last && last.role === msg.role) {
        last.parts.push({ text: msg.text.trim() });
      } else {
        sanitizedHistory.push({
          role: msg.role,
          parts: [{ text: msg.text.trim() }],
        });
      }
    }

    if (sanitizedHistory.length === 0) {
      return res.status(400).json({ error: 'Пустое сообщение.' });
    }

    const systemInstruction = buildSupportSystemInstruction(
      cartSummary,
      recentOrderNumbers
    );

    const candidateModels: Array<{
      model: string;
      thinkingLevel?: ThinkingLevel;
    }> = [
      { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
      { model: 'gemini-3.1-flash-lite' },
    ];

    let lastError: unknown = null;
    for (const candidate of candidateModels) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await ai.models.generateContent({
            model: candidate.model,
            contents: sanitizedHistory,
            config: {
              systemInstruction,
              ...(candidate.thinkingLevel
                ? { thinkingConfig: { thinkingLevel: candidate.thinkingLevel } }
                : {}),
            },
          });

          const replyText = response.text?.trim();
          if (!replyText) {
            throw new Error('Empty response from Gemini model');
          }

          return res.json({ reply: replyText });
        } catch (err) {
          lastError = err;
          const status = (err as { status?: number })?.status;
          const msg = err instanceof Error ? err.message : String(err);
          // On 503 UNAVAILABLE / overloaded, fail over immediately to the backup Gemini model
          if (status === 503 || msg.includes('UNAVAILABLE')) {
            break;
          }
          // Non-retryable client auth/bad-request error
          if (status && status >= 400 && status < 500 && status !== 429) {
            break;
          }
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        }
      }
      const status = (lastError as { status?: number })?.status;
      if (status && status >= 400 && status < 500 && status !== 429 && status !== 404) {
        break;
      }
    }

    console.error('Gemini Support Agent error:', lastError);
    const errStatus = (lastError as { status?: number })?.status;
    const errMsg = lastError instanceof Error ? lastError.message : String(lastError);
    if (
      errStatus === 403 ||
      errMsg.includes('API_KEY_INVALID') ||
      errMsg.includes('PERMISSION_DENIED')
    ) {
      return res.status(403).json({
        error:
          'Ошибка доступа к Gemini API. Пожалуйста, проверьте API-ключ в панели Settings > Secrets.',
      });
    }
    if (errStatus === 429 || errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('429')) {
      return res.status(429).json({
        error:
          'Превышена квота запросов AI-поддержки. Попробуйте повторить через минуту.',
      });
    }
    if (errStatus === 503 || errMsg.includes('UNAVAILABLE')) {
      return res.status(503).json({
        error:
          'Серверы AI сейчас перегружены. Нажмите «Повторить» через пару секунд.',
      });
    }
    if (errStatus === 404 || errMsg.includes('NOT_FOUND')) {
      return res.status(502).json({
        error: 'Выбранная модель AI временно недоступна (404).',
      });
    }
    return res.status(502).json({
      error: 'Не удалось получить ответ от AI-поддержки. Попробуйте ещё раз.',
    });
  });

  // Mount Vite middleware in dev or serve static production build
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TEMPO SPORT server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
