import 'dotenv/config';
import crypto from 'crypto';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import fs from 'fs';
import path from 'path';
import Stripe from 'stripe';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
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
} from '../shared/catalog.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_VERCEL = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

function resolveWritableDataDir(): string {
  const localDataDir = path.join(PROJECT_ROOT, 'data');
  if (IS_VERCEL) {
    return '/tmp/tempo-sport-data';
  }
  try {
    if (!fs.existsSync(localDataDir)) {
      fs.mkdirSync(localDataDir, { recursive: true });
    }
    fs.accessSync(localDataDir, fs.constants.W_OK);
    return localDataDir;
  } catch {
    return '/tmp/tempo-sport-data';
  }
}

const DATA_DIR = resolveWritableDataDir();
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const PENDING_SESSIONS_FILE = path.join(DATA_DIR, 'pending-sessions.json');
const SUBSCRIPTION_FILE = path.join(DATA_DIR, 'subscription.json');
const ADMIN_AUTH_FILE = path.join(DATA_DIR, 'admin-auth.json');

function resolveAdminSessionSecret(): string {
  const explicit = process.env.ADMIN_SESSION_SECRET?.trim();
  if (explicit) return explicit;

  // In serverless deployments where only .env.example keys are configured,
  // derive a deterministic HMAC key from server-only env secrets so Bearer
  // sessions remain verifiable across cold-started function instances.
  const seedSecret =
    process.env.ADMIN_PASSWORD?.trim() || process.env.STRIPE_SECRET_KEY?.trim();
  if (IS_VERCEL && seedSecret) {
    return crypto
      .createHmac('sha256', seedSecret)
      .update('tempo-sport-admin-session-v1')
      .digest('hex');
  }

  return crypto.randomBytes(32).toString('hex');
}

const ADMIN_SESSION_SECRET = resolveAdminSessionSecret();
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;

interface AdminAuthRecord {
  salt: string;
  hash: string;
  createdAt: string;
}

const revokedAdminSessions = new Set<string>();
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
    return null;
  }
  if (revokedAdminSessions.has(sid)) {
    return null;
  }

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

const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim() || '';
const stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim() || '';
const stripeClient = stripeSecretKey ? new Stripe(stripeSecretKey) : null;
const isStripeTestKey = stripeSecretKey.startsWith('sk_test_');
const isStripeLiveKey = stripeSecretKey.startsWith('sk_live_');
const isStripeWebhookConfigured = Boolean(stripeWebhookSecret);

function getStripeConfigSummary() {
  const keyType: 'live' | 'test' | 'unconfigured' = isStripeLiveKey
    ? 'live'
    : isStripeTestKey || stripeClient
      ? 'test'
      : 'unconfigured';
  return {
    configured: Boolean(stripeClient),
    mode: keyType,
    keyType,
    webhookConfigured: isStripeWebhookConfigured,
    currency: 'USD' as const,
    webhookEndpoint: '/api/webhooks/stripe',
    protocol: 'Stripe Hosted Checkout + Webhook (HMAC-SHA256)',
  };
}

interface PendingPaymentSession {
  sessionId: string;
  stripeSessionId?: string;
  provider: PaymentProvider;
  mode: 'live' | 'test' | 'unconfigured';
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
  subscriptionPlanId?: 'pro' | 'vip';
  protocolTrace: PaymentProtocolStep[];
}

const pendingSessions = new Map<string, PendingPaymentSession>();

function pruneExpiredPendingSessions(): boolean {
  const now = Date.now();
  let changed = false;
  for (const [id, session] of pendingSessions.entries()) {
    if (now - session.createdAt > 24 * 60 * 60 * 1000) {
      pendingSessions.delete(id);
      changed = true;
    }
  }
  return changed;
}

function loadPendingSessionsFromDisk(): void {
  try {
    if (!fs.existsSync(PENDING_SESSIONS_FILE)) return;
    const raw = fs.readFileSync(PENDING_SESSIONS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as PendingPaymentSession[];
    if (!Array.isArray(parsed)) return;
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const s of parsed) {
      if (s && typeof s.sessionId === 'string' && s.createdAt > cutoff) {
        pendingSessions.set(s.sessionId, s);
      }
    }
  } catch (err) {
    console.error('Failed to load pending sessions:', err);
  }
}

function flushPendingSessionsToDisk(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(
      PENDING_SESSIONS_FILE,
      JSON.stringify(Array.from(pendingSessions.values()), null, 2),
      'utf-8'
    );
  } catch (err) {
    console.error('Failed to write pending sessions:', err);
  }
}

function setPendingSession(session: PendingPaymentSession): void {
  pruneExpiredPendingSessions();
  pendingSessions.set(session.sessionId, session);
  flushPendingSessionsToDisk();
}

function deletePendingSession(sessionId: string): void {
  if (pendingSessions.delete(sessionId)) {
    flushPendingSessionsToDisk();
  }
}

loadPendingSessionsFromDisk();

function sanitizeOrderForCustomer(order: ConfirmedOrder): ConfirmedOrder {
  const { protocolTrace: _omit, ...rest } = order;
  return rest;
}

function resolveSafeReturnOrigin(req: Request, port = 3000): string {
  const candidateOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  if (candidateOrigin) {
    try {
      const parsed = new URL(candidateOrigin);
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        /^[a-zA-Z0-9.-]+(:\d+)?$/.test(parsed.host)
      ) {
        return parsed.origin;
      }
    } catch {
      // ignore invalid origin header
    }
  }

  const rawHost =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0]?.trim()
      : undefined) ||
    req.get('host') ||
    '';
  const rawProto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0]?.trim()
      : req.protocol;

  if (
    rawHost &&
    /^[a-zA-Z0-9.-]+(:\d+)?$/.test(rawHost) &&
    (rawProto === 'https' || rawProto === 'http')
  ) {
    return `${rawProto}://${rawHost}`;
  }

  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && envUrl !== 'MY_APP_URL') {
    try {
      return new URL(envUrl).origin;
    } catch {
      // ignore malformed APP_URL
    }
  }

  const vercelUrl =
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ||
    process.env.VERCEL_URL?.trim();
  if (vercelUrl && /^[a-zA-Z0-9.-]+$/.test(vercelUrl)) {
    return `https://${vercelUrl}`;
  }

  return `http://localhost:${port}`;
}

const rejectedEvents: PaymentAuditEvent[] = [];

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
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(ORDERS_FILE, JSON.stringify(orders, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to write orders file:', err);
  }
}

function createInitialFreeSubscription(
  reason: 'trial_activation' | 'demo_reset' = 'trial_activation'
): SubscriptionState {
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
      (parsed.currentTier === 'free' ||
        parsed.currentTier === 'pro' ||
        parsed.currentTier === 'vip') &&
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
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(SUBSCRIPTION_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to write subscription file:', err);
  }
}

function applyVerifiedSubscriptionUpgrade(params: {
  targetTier: 'pro' | 'vip';
  customer: CustomerDetails;
  orderNumber: string;
  providerLabel: string;
  amountUzs: number;
  amountUsd: number;
  verificationMethod: string;
  paidAtIso?: string;
}): { previousTier: SubscriptionTier; updated: SubscriptionState } {
  const current = readSubscriptionState();
  const previousTier = current.currentTier;
  const ts = params.paidAtIso || nowIso();
  const paidMs = Date.parse(ts) || Date.now();
  const expiresAt = new Date(paidMs + 30 * 24 * 60 * 60 * 1000).toISOString();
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
      params.targetTier === 'vip' ? 'Артём Каримов (персональный тренер)' : null,
    history: [record, ...current.history].slice(0, 12),
  };

  writeSubscriptionState(updated);
  return { previousTier, updated };
}

function providerDisplayName(_provider: PaymentProvider | string): string {
  return isStripeLiveKey
    ? 'Stripe (Visa / Mastercard)'
    : isStripeTestKey
      ? 'Stripe Test (Visa / Mastercard)'
      : 'Stripe';
}

function nowIso(): string {
  return new Date().toISOString();
}

function generateOrderNumber(): string {
  const existing = readConfirmedOrders();
  const seq = 1041 + existing.length;
  return `TMP-${new Date().getFullYear()}-${seq}`;
}

function encodeCompactCartItems(lineItems: OrderLineItem[]): Record<string, string> {
  const compact = JSON.stringify(
    lineItems.map((i) => ({ id: i.productId, v: i.variant, q: i.quantity }))
  );
  const metadata: Record<string, string> = {};
  const chunkSize = 480;
  for (let i = 0; i < compact.length && i < chunkSize * 4; i += chunkSize) {
    metadata[`items_${Math.floor(i / chunkSize)}`] = compact.slice(i, i + chunkSize);
  }
  return metadata;
}

/**
 * Reconstructs a server-verified PendingPaymentSession from a Stripe Checkout
 * Session object so payment verification and order history work reliably across
 * stateless serverless invocations (Vercel) without requiring an external DB.
 */
function reconstructSessionFromStripe(
  cs: Stripe.Checkout.Session
): PendingPaymentSession | null {
  const sessionId =
    cs.metadata?.sessionId ||
    (typeof cs.client_reference_id === 'string' ? cs.client_reference_id : '');
  if (!sessionId) return null;

  const subscriptionTierRaw = cs.metadata?.subscriptionTier;
  const subscriptionPlanId: 'pro' | 'vip' | undefined =
    subscriptionTierRaw === 'pro' || subscriptionTierRaw === 'vip'
      ? subscriptionTierRaw
      : undefined;

  const customer: CustomerDetails = {
    fullName:
      cs.metadata?.customerName ||
      cs.customer_details?.name ||
      'Клиент TEMPO SPORT',
    phone: cs.metadata?.customerPhone || cs.customer_details?.phone || '—',
    email:
      cs.metadata?.customerEmail ||
      cs.customer_email ||
      cs.customer_details?.email ||
      '',
    address:
      cs.metadata?.customerAddress ||
      (subscriptionPlanId
        ? 'Цифровой пропуск в зал TEMPO SPORT'
        : 'Уточняется при доставке'),
    comment: cs.metadata?.customerComment || '',
  };

  const lineItems: OrderLineItem[] = [];
  let subtotalUzs = 0;
  let subtotalUsd = 0;
  let shippingUzs = 0;
  let shippingUsd = 0;
  let totalUzs = 0;
  let totalUsd = 0;

  if (subscriptionPlanId) {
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
    subtotalUzs = plan.priceUzs;
    subtotalUsd = plan.priceUsd;
    totalUzs = plan.priceUzs;
    totalUsd = plan.priceUsd;
  } else {
    const joined =
      (cs.metadata?.items_0 || '') +
      (cs.metadata?.items_1 || '') +
      (cs.metadata?.items_2 || '') +
      (cs.metadata?.items_3 || '');
    const cartItems: CartItem[] = [];
    if (joined) {
      try {
        const parsed = JSON.parse(joined) as Array<{
          id?: string;
          v?: string;
          q?: number;
        }>;
        if (Array.isArray(parsed)) {
          for (const row of parsed) {
            if (
              typeof row.id === 'string' &&
              typeof row.q === 'number' &&
              row.q > 0
            ) {
              const product = CATALOG.find((p) => p.id === row.id);
              if (product) {
                const quantity = Math.floor(row.q);
                const variant = row.v || product.variants[0];
                cartItems.push({ productId: product.id, variant, quantity });
                lineItems.push({
                  productId: product.id,
                  sku: product.sku,
                  name: product.name,
                  variant,
                  quantity,
                  unitPriceUzs: product.priceUzs,
                  unitPriceUsd: product.priceUsd,
                });
              }
            }
          }
        }
      } catch {
        // ignore malformed metadata JSON
      }
    }

    if (cartItems.length > 0) {
      const totals = calculateCartTotals(cartItems);
      subtotalUzs = totals.subtotalUzs;
      subtotalUsd = totals.subtotalUsd;
      shippingUzs = totals.shippingUzs;
      shippingUsd = totals.shippingUsd;
      totalUzs = totals.totalUzs;
      totalUsd = totals.totalUsd;
    } else if (typeof cs.amount_total === 'number' && cs.amount_total > 0) {
      totalUsd = Math.round(cs.amount_total) / 100;
      totalUzs = Number(cs.metadata?.expectedUzs || 0) || Math.round(totalUsd * 12700);
      subtotalUsd = totalUsd;
      subtotalUzs = totalUzs;
    } else {
      return null;
    }
  }

  const createdMs = (cs.created || Math.floor(Date.now() / 1000)) * 1000;
  const amountUsdCents = Math.round(totalUsd * 100);

  return {
    sessionId,
    stripeSessionId: cs.id,
    provider: 'stripe',
    mode: isStripeLiveKey ? 'live' : 'test',
    customer,
    items: lineItems,
    subtotalUzs,
    subtotalUsd,
    shippingUzs,
    shippingUsd,
    amountUzs: totalUzs,
    amountTiyin: totalUzs * 100,
    amountUsd: totalUsd,
    amountUsdCents,
    createdAt: createdMs,
    expiresAt: new Date(
      (cs.expires_at || Math.floor(Date.now() / 1000) + 86400) * 1000
    ).toISOString(),
    ...(subscriptionPlanId ? { subscriptionPlanId } : {}),
    protocolTrace: [
      {
        step: `Создана Stripe Checkout Session (${cs.id})`,
        endpoint: 'POST https://api.stripe.com/v1/checkout/sessions',
        status: 'info',
        detail: `Сессия ${sessionId} восстановлена из верифицированных метаданных Stripe Checkout.`,
        timestamp: new Date(createdMs).toISOString(),
      },
    ],
  };
}

/**
 * Atomically promotes a verified paid pending session into a persisted Order.
 * Idempotent by sessionId and providerTransactionId.
 */
function persistVerifiedOrder(params: {
  session: PendingPaymentSession;
  providerTransactionId: string;
  verificationMethod: string;
  paidAtIso?: string;
  skipSubscriptionIfOlderThanCurrent?: boolean;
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
  const paidAt = params.paidAtIso || nowIso();

  let subscriptionUpgrade: ConfirmedOrder['subscriptionUpgrade'];
  const extraSteps: PaymentProtocolStep[] = [];

  if (params.session.subscriptionPlanId) {
    const plan = getSubscriptionPlan(params.session.subscriptionPlanId);
    const currentSub = readSubscriptionState();
    const currentTs = Date.parse(currentSub.activatedAt) || 0;
    const paidTs = Date.parse(paidAt) || Date.now();
    const shouldApplyUpgrade =
      !params.skipSubscriptionIfOlderThanCurrent || paidTs >= currentTs;

    if (shouldApplyUpgrade) {
      const { previousTier } = applyVerifiedSubscriptionUpgrade({
        targetTier: params.session.subscriptionPlanId,
        customer: params.session.customer,
        orderNumber,
        providerLabel,
        amountUzs: params.session.amountUzs,
        amountUsd: params.session.amountUsd,
        verificationMethod: params.verificationMethod,
        paidAtIso: paidAt,
      });
      subscriptionUpgrade = {
        fromTier: previousTier,
        toTier: params.session.subscriptionPlanId,
        planName: plan.name,
      };
    } else {
      subscriptionUpgrade = {
        fromTier: 'free',
        toTier: params.session.subscriptionPlanId,
        planName: plan.name,
      };
    }

    extraSteps.push({
      step: `Переход тарифа ${(subscriptionUpgrade.fromTier || 'free').toUpperCase()} → ${params.session.subscriptionPlanId.toUpperCase()}`,
      endpoint: 'data/subscription.json',
      status: 'verified',
      detail: `Подписка обновлена до «${plan.name}» сразу после подтверждения оплаты.`,
      timestamp: paidAt,
    });
  }

  const finalTrace: PaymentProtocolStep[] = [
    ...params.session.protocolTrace,
    {
      step: 'Сохранение заказа в базе',
      endpoint: 'data/orders.json',
      status: 'verified',
      detail: `Подтверждена транзакция ${params.providerTransactionId}. Заказ записан после верификации оплаты.`,
      timestamp: paidAt,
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
    currencyCharged: 'USD',
    amountUzs: params.session.amountUzs,
    amountUsd: params.session.amountUsd,
    shippingUzs: params.session.shippingUzs,
    shippingUsd: params.session.shippingUsd,
    customer: params.session.customer,
    items: params.session.items,
    paidAt,
    verificationMethod: params.verificationMethod,
    protocolTrace: finalTrace,
    ...(subscriptionUpgrade ? { subscriptionUpgrade } : {}),
  };

  writeConfirmedOrders([order, ...existingOrders]);
  deletePendingSession(params.session.sessionId);
  return order;
}

let lastStripeSyncAt = 0;
let inflightStripeSync: Promise<void> | null = null;

async function syncOrdersFromStripeIfServerless(force = false): Promise<void> {
  if (!IS_VERCEL || !stripeClient) return;
  const now = Date.now();
  if (!force && now - lastStripeSyncAt < 15_000) {
    return;
  }
  if (inflightStripeSync) {
    return inflightStripeSync;
  }

  inflightStripeSync = (async () => {
    try {
      const list = await stripeClient.checkout.sessions.list({
        limit: 40,
      });
      const paidTempoSessions = list.data
        .filter(
          (cs) =>
            cs.payment_status === 'paid' &&
            cs.metadata?.app === 'tempo-sport'
        )
        .sort((a, b) => (a.created || 0) - (b.created || 0));

      for (const cs of paidTempoSessions) {
        const paymentIntentId =
          typeof cs.payment_intent === 'string'
            ? cs.payment_intent
            : cs.payment_intent?.id || cs.id;
        const reconstructed = reconstructSessionFromStripe(cs);
        if (!reconstructed) continue;
        persistVerifiedOrder({
          session: reconstructed,
          providerTransactionId: paymentIntentId,
          verificationMethod: 'Stripe Hosted Checkout Verified (Stripe API sync)',
          paidAtIso: new Date((cs.created || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
          skipSubscriptionIfOlderThanCurrent: true,
        });
      }
      lastStripeSyncAt = Date.now();
    } catch (err) {
      console.error('Stripe serverless sync error:', err);
    } finally {
      inflightStripeSync = null;
    }
  })();

  return inflightStripeSync;
}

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

const STATIC_SUPPORT_CATALOG_LINES = CATALOG.map((p) => {
  const discountNote =
    p.discountPercent && p.originalPriceUzs && p.originalPriceUsd
      ? ` (−${p.discountPercent}%, была ${p.originalPriceUzs.toLocaleString('ru-RU')} UZS / $${p.originalPriceUsd})`
      : '';
  return `- ${p.name} (${p.sku}, ${p.categoryLabel}): ${p.priceUzs.toLocaleString('ru-RU')} UZS / $${p.priceUsd}${discountNote}. Варианты: ${p.variants.join(', ')}. ${p.shortDescription}`;
}).join('\n');

const STATIC_SUBSCRIPTION_LINES = SUBSCRIPTION_PLANS.map(
  (s) =>
    `- ${s.name}: ${s.priceUzs === 0 ? 'Бесплатно (0 UZS)' : `${s.priceUzs.toLocaleString('ru-RU')} UZS / $${s.priceUsd}/мес`}. ${s.visitsLabel}; ${s.trainerLabel}; ${s.gymAccessLabel}; заморозка: ${s.freezeLabel}.`
).join('\n');

const STATIC_SUPPORT_KNOWLEDGE = `Ты — вежливый, точный и лаконичный AI-ассистент поддержки спортивного магазина и бегового клуба ${BUSINESS_INFO.brand} в Ташкенте.
Отвечай на языке клиента (по умолчанию на русском, кратко и по делу — 2–5 предложений или компактный список).
Используй ТОЛЬКО проверенные факты о магазине ниже. Не выдумывай скидки, промокоды или товары, которых нет в каталоге.

ПОДПИСКИ ЗАЛА (FREE → PRO → VIP):
${STATIC_SUBSCRIPTION_LINES}

КАТАЛОГ ${BUSINESS_INFO.brand}:
${STATIC_SUPPORT_CATALOG_LINES}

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
- Если клиент спрашивает, почему заказ не появился после ошибки или отмены оплаты — объясни, что заказ сохраняется в системе только после подтверждения оплаты на странице Stripe.`;

function buildSupportSystemInstruction(
  cartSummary?: string,
  recentOrderNumbers?: string[]
): string {
  return `${STATIC_SUPPORT_KNOWLEDGE}

КОНТЕКСТ ТЕКУЩЕГО КЛИЕНТА:
- Текущая корзина: ${cartSummary || 'пуста'}
- Подтверждённые заказы в этой сессии: ${recentOrderNumbers && recentOrderNumbers.length > 0 ? recentOrderNumbers.join(', ') : 'пока нет'}

Если вопрос выходит за рамки информации выше (например, индивидуальная медицинская травма или корпоративный опт), предложи связаться с менеджером по телефону ${BUSINESS_INFO.phone} или email ${BUSINESS_INFO.email}.`;
}

export function createApiApp(port = 3000): Express {
  const app = express();
  app.set('trust proxy', 1);

  // Preserve raw body for Stripe webhook signature verification
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer | string }).rawBody = buf;
      },
    })
  );

  // 1. Public Stripe payment integration config (never exposes secrets)
  app.get('/api/payments/config', async (_req: Request, res: Response) => {
    await syncOrdersFromStripeIfServerless();
    const stripeConfig = getStripeConfigSummary();
    res.json({
      stripe: stripeConfig,
      providers: {
        stripe: stripeConfig,
      },
      pendingUnpaidSessionsCount: pendingSessions.size,
      confirmedOrdersCount: readConfirmedOrders().length,
    });
  });

  app.get('/api/payments/stripe/status', (_req: Request, res: Response) => {
    res.json(getStripeConfigSummary());
  });

  // 2. Create real Stripe Hosted Checkout Session (DOES NOT save order or upgrade tier!)
  app.post('/api/payments/create-session', async (req: Request, res: Response) => {
    try {
      if (!stripeClient) {
        return res.status(503).json({
          error:
            'Оплата через Stripe пока не активирована: добавьте STRIPE_SECRET_KEY в переменные окружения.',
          code: 'STRIPE_NOT_CONFIGURED',
        });
      }

      const { items, customer, provider = 'stripe', subscriptionPlanId } = req.body as {
        items?: CartItem[];
        customer?: CustomerDetails;
        provider?: string;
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
      if (provider !== 'stripe') {
        return res
          .status(400)
          .json({ error: 'Доступна только оплата через Stripe.' });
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
      if (amountUsdCents < 50) {
        return res
          .status(400)
          .json({ error: 'Минимальная сумма оплаты через Stripe составляет $0.50.' });
      }

      const returnOrigin = resolveSafeReturnOrigin(req, port);
      const stripeLineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = lineItems.map(
        (item) => ({
          price_data: {
            currency: 'usd',
            product_data: {
              name: item.name,
              description: `${item.variant} · SKU ${item.sku}`.slice(0, 400),
            },
            unit_amount: Math.round(item.unitPriceUsd * 100),
          },
          quantity: item.quantity,
        })
      );

      if (totals.shippingUsd > 0) {
        stripeLineItems.push({
          price_data: {
            currency: 'usd',
            product_data: {
              name: 'Курьерская доставка по Ташкенту (24 часа)',
            },
            unit_amount: Math.round(totals.shippingUsd * 100),
          },
          quantity: 1,
        });
      }

      const sanitizedAddress =
        customer.address?.trim() || 'Цифровой пропуск в зал TEMPO SPORT';
      const sanitizedComment = customer.comment?.trim() || '';

      let stripeCheckout: Stripe.Checkout.Session;
      try {
        stripeCheckout = await stripeClient.checkout.sessions.create({
          mode: 'payment',
          line_items: stripeLineItems,
          customer_email: customer.email.trim(),
          client_reference_id: sessionId,
          success_url: `${returnOrigin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${returnOrigin}/?checkout=cancelled&order_session=${encodeURIComponent(sessionId)}`,
          metadata: {
            app: 'tempo-sport',
            sessionId,
            customerName: customer.fullName.trim().slice(0, 200),
            customerPhone: customer.phone.trim().slice(0, 64),
            customerEmail: customer.email.trim().slice(0, 200),
            customerAddress: sanitizedAddress.slice(0, 300),
            ...(sanitizedComment ? { customerComment: sanitizedComment.slice(0, 200) } : {}),
            expectedUsdCents: String(amountUsdCents),
            expectedUzs: String(totals.totalUzs),
            ...(isSubscriptionCheckout
              ? { subscriptionTier: subscriptionPlanId }
              : encodeCompactCartItems(lineItems)),
          },
          payment_intent_data: {
            metadata: {
              app: 'tempo-sport',
              sessionId,
              ...(isSubscriptionCheckout ? { subscriptionTier: subscriptionPlanId } : {}),
            },
          },
        });
      } catch (stripeErr) {
        console.error('Stripe Checkout Session create failed:', stripeErr);
        return res.status(502).json({
          error:
            'Не удалось создать страницу оплаты Stripe Checkout. Проверьте корректность STRIPE_SECRET_KEY.',
        });
      }

      if (!stripeCheckout.url) {
        return res.status(502).json({
          error: 'Stripe не вернул ссылку на страницу оплаты.',
        });
      }

      const mode: 'live' | 'test' = isStripeLiveKey ? 'live' : 'test';
      const expiresAt = new Date(
        (stripeCheckout.expires_at || Math.floor(Date.now() / 1000) + 24 * 60 * 60) * 1000
      ).toISOString();

      const pending: PendingPaymentSession = {
        sessionId,
        stripeSessionId: stripeCheckout.id,
        provider: 'stripe',
        mode,
        customer: {
          fullName: customer.fullName.trim(),
          phone: customer.phone.trim(),
          email: customer.email.trim(),
          address: sanitizedAddress,
          comment: sanitizedComment,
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
        ...(isSubscriptionCheckout ? { subscriptionPlanId } : {}),
        protocolTrace: [
          {
            step: `Создана Stripe Checkout Session (${stripeCheckout.id})`,
            endpoint: 'POST https://api.stripe.com/v1/checkout/sessions',
            status: 'info',
            detail: isSubscriptionCheckout
              ? `Сессия ${sessionId} для перехода на тариф ${subscriptionPlanId.toUpperCase()} открыта. Тариф ещё НЕ изменён.`
              : `Сессия ${sessionId} открыта на $${totals.totalUsd} (${totals.totalUzs.toLocaleString('ru-RU')} UZS). Клиент направлен в Stripe Checkout.`,
            timestamp: nowIso(),
          },
        ],
      };

      setPendingSession(pending);

      const responsePayload: CheckoutSessionPayload = {
        sessionId,
        provider: 'stripe',
        mode,
        checkoutUrl: stripeCheckout.url,
        stripeSessionId: stripeCheckout.id,
        amountUzs: pending.amountUzs,
        amountTiyin: pending.amountTiyin,
        amountUsd: pending.amountUsd,
        amountUsdCents: pending.amountUsdCents,
        shippingUzs: pending.shippingUzs,
        shippingUsd: pending.shippingUsd,
        expiresAt: pending.expiresAt,
      };

      return res.status(201).json(responsePayload);
    } catch (err) {
      console.error('Create payment session error:', err);
      return res
        .status(500)
        .json({ error: 'Не удалось инициализировать оплату Stripe.' });
    }
  });

  // 3. Server-side Stripe Checkout verification when customer returns to success_url
  app.get('/api/payments/stripe/verify-session', async (req: Request, res: Response) => {
    try {
      if (!stripeClient) {
        return res.status(503).json({
          saved: false,
          error: 'Stripe не настроен на сервере.',
        });
      }

      const stripeSessionId =
        typeof req.query.session_id === 'string' ? req.query.session_id.trim() : '';

      if (!stripeSessionId || !stripeSessionId.startsWith('cs_') || stripeSessionId.length > 200) {
        return res.status(400).json({
          saved: false,
          error: 'Некорректный идентификатор сессии Stripe.',
        });
      }

      const cs = await stripeClient.checkout.sessions.retrieve(stripeSessionId, {
        expand: ['payment_intent'],
      });

      if (cs.payment_status !== 'paid') {
        return res.json({
          saved: false,
          status: cs.payment_status,
          reason: 'Оплата ещё не подтверждена Stripe.',
        });
      }

      const sessionId =
        cs.metadata?.sessionId ||
        (typeof cs.client_reference_id === 'string' ? cs.client_reference_id : '');
      const paymentIntentId =
        typeof cs.payment_intent === 'string'
          ? cs.payment_intent
          : cs.payment_intent?.id || cs.id;

      if (!sessionId) {
        return res.status(400).json({
          saved: false,
          error: 'В сессии Stripe отсутствует ссылка на заказ.',
        });
      }

      const existing = readConfirmedOrders().find(
        (o) => o.sessionId === sessionId || o.providerTransactionId === paymentIntentId
      );
      if (existing) {
        return res.json({
          saved: true,
          idempotent: true,
          order: sanitizeOrderForCustomer(existing),
          subscription: readSubscriptionState(),
        });
      }

      const session =
        pendingSessions.get(sessionId) || reconstructSessionFromStripe(cs);
      if (!session) {
        return res.status(404).json({
          saved: false,
          error: 'Сессия оформления заказа не найдена или устарела.',
        });
      }

      if (cs.amount_total !== null && cs.amount_total !== session.amountUsdCents) {
        recordRejectedAttempt(
          session,
          'declined',
          `Несоответствие суммы Stripe (${cs.amount_total} vs ${session.amountUsdCents} cents)`
        );
        return res.status(400).json({
          saved: false,
          reason: 'Сумма оплаты в Stripe не совпадает с суммой заказа.',
        });
      }

      session.protocolTrace.push({
        step: 'Stripe Checkout Session Verified',
        endpoint: 'GET /api/payments/stripe/verify-session',
        status: 'verified',
        detail: `Stripe API подтвердил payment_status=paid для ${cs.id} (${paymentIntentId}).`,
        timestamp: nowIso(),
      });

      const order = persistVerifiedOrder({
        session,
        providerTransactionId: paymentIntentId,
        verificationMethod: 'Stripe Hosted Checkout Verified (payment_status=paid)',
      });
      lastStripeSyncAt = Date.now();

      return res.json({
        saved: true,
        order: sanitizeOrderForCustomer(order),
        subscription: readSubscriptionState(),
      });
    } catch (err) {
      console.error('Verify Stripe session error:', err);
      return res.status(502).json({
        saved: false,
        error: 'Не удалось проверить статус оплаты в Stripe.',
      });
    }
  });

  // 4. Clean up cancelled Checkout session when customer cancels on Stripe page
  app.post('/api/payments/stripe/cancel-session', (req: Request, res: Response) => {
    const { sessionId } = req.body as { sessionId?: string };
    if (typeof sessionId === 'string' && sessionId.startsWith('chk_')) {
      const session = pendingSessions.get(sessionId);
      if (session) {
        recordRejectedAttempt(
          session,
          'cancelled',
          'Покупатель отменил оплату на странице Stripe Checkout.'
        );
        deletePendingSession(sessionId);
      }
    }
    return res.json({ ok: true });
  });

  // 5. Production Stripe Webhook Handler (requires STRIPE_WEBHOOK_SECRET)
  app.post('/api/webhooks/stripe', (req: Request, res: Response) => {
    if (!stripeClient || !stripeWebhookSecret) {
      return res.status(503).json({
        error: 'Stripe webhook secret is not configured',
      });
    }

    const rawBody = (req as Request & { rawBody?: Buffer | string }).rawBody;
    const sigHeader = req.headers['stripe-signature'] as string | undefined;

    if (!sigHeader || !rawBody) {
      return res.status(400).json({ error: 'Missing stripe-signature or raw body' });
    }

    let event: Stripe.Event;
    try {
      event = stripeClient.webhooks.constructEvent(rawBody, sigHeader, stripeWebhookSecret);
    } catch (err) {
      return res.status(400).json({
        error: `Stripe signature verification failed: ${err instanceof Error ? err.message : 'unknown'}`,
      });
    }

    if (
      event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded'
    ) {
      const cs = event.data.object as Stripe.Checkout.Session;
      if (cs.payment_status !== 'paid') {
        return res.json({ received: true, ignored: true });
      }

      const sessionId =
        cs.metadata?.sessionId ||
        (typeof cs.client_reference_id === 'string' ? cs.client_reference_id : '');
      const paymentIntentId =
        typeof cs.payment_intent === 'string'
          ? cs.payment_intent
          : cs.payment_intent?.id || cs.id;

      if (!sessionId) {
        return res.json({ received: true, ignored: true });
      }

      const existing = readConfirmedOrders().find(
        (o) => o.sessionId === sessionId || o.providerTransactionId === paymentIntentId
      );
      if (existing) {
        return res.json({ received: true, idempotent: true });
      }

      const session =
        pendingSessions.get(sessionId) || reconstructSessionFromStripe(cs);
      if (!session) {
        return res.json({ received: true, missingPendingSession: true });
      }

      if (cs.amount_total !== null && cs.amount_total !== session.amountUsdCents) {
        recordRejectedAttempt(
          session,
          'declined',
          `Webhook amount mismatch (${cs.amount_total} vs ${session.amountUsdCents})`
        );
        return res.status(400).json({ error: 'Amount mismatch' });
      }

      session.protocolTrace.push({
        step: `Stripe Webhook Verified (${event.type})`,
        endpoint: 'POST /api/webhooks/stripe',
        status: 'verified',
        detail: `Подпись Stripe-Signature (HMAC-SHA256) валидна. Checkout Session ${cs.id} оплачена.`,
        timestamp: nowIso(),
      });

      persistVerifiedOrder({
        session,
        providerTransactionId: paymentIntentId,
        verificationMethod: `Stripe Webhook HMAC-SHA256 (${event.type})`,
      });
      lastStripeSyncAt = Date.now();

      return res.json({ received: true, saved: true });
    }

    if (
      event.type === 'checkout.session.expired' ||
      event.type === 'checkout.session.async_payment_failed'
    ) {
      const cs = event.data.object as Stripe.Checkout.Session;
      const sessionId =
        cs.metadata?.sessionId ||
        (typeof cs.client_reference_id === 'string' ? cs.client_reference_id : '');
      const session = sessionId ? pendingSessions.get(sessionId) : undefined;
      if (session) {
        recordRejectedAttempt(
          session,
          event.type === 'checkout.session.expired' ? 'cancelled' : 'declined',
          `Stripe ${event.type}: заказ не сохранён.`
        );
        deletePendingSession(sessionId);
      }
      return res.json({ received: true, saved: false });
    }

    if (event.type === 'payment_intent.payment_failed') {
      const intent = event.data.object as Stripe.PaymentIntent;
      const sessionId = intent.metadata?.sessionId;
      const session = sessionId ? pendingSessions.get(sessionId) : undefined;
      if (session) {
        recordRejectedAttempt(
          session,
          'declined',
          intent.last_payment_error?.message || 'Карта отклонена Stripe.'
        );
        deletePendingSession(sessionId);
      }
      return res.json({ received: true, saved: false });
    }

    return res.json({ received: true, ignored: true });
  });

  // 6. Fetch ONLY confirmed paid orders (without internal audit trace) + live catalog stock map
  app.get('/api/orders', async (_req: Request, res: Response) => {
    await syncOrdersFromStripeIfServerless();
    const orders = readConfirmedOrders().map(sanitizeOrderForCustomer);
    res.json({
      orders,
      pendingUnpaidCount: pendingSessions.size,
      catalogStock: catalogStockOverrides,
    });
  });

  // 8a. SaaS Gym Subscription Status & Demo Reset (Free -> Pro -> VIP)
  app.get('/api/subscription', async (_req: Request, res: Response) => {
    await syncOrdersFromStripeIfServerless();
    res.json({ subscription: readSubscriptionState() });
  });

  app.post('/api/subscription/reset', (_req: Request, res: Response) => {
    const resetState = createInitialFreeSubscription('demo_reset');
    writeSubscriptionState(resetState);
    return res.json({ subscription: resetState });
  });

  // 8b. Admin Authentication Endpoints (server-side scrypt + stateless HMAC Bearer session tokens)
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
      revokedAdminSessions.add(sid);
    }
    return res.json({ ok: true });
  });

  // 8c. Protected Admin Dashboard API (all routes require valid Bearer session)
  app.get('/api/admin/overview', requireAdminAuth, async (_req: Request, res: Response) => {
    await syncOrdersFromStripeIfServerless(true);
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
        stripe: getStripeConfigSummary(),
      },
      rejectedEvents,
      catalogStock: catalogStockOverrides,
    });
  });

  app.patch(
    '/api/admin/orders/:orderNumber/fulfillment',
    requireAdminAuth,
    async (req: Request, res: Response) => {
      await syncOrdersFromStripeIfServerless();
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

  // 9. AI Support Agent (server-side @google/genai Interactions API, ultra-fast gemini-3.5-flash-lite)
  app.post('/api/support/chat', async (req: Request, res: Response) => {
    const {
      messages,
      cartSummary,
      recentOrderNumbers,
      stream: wantsStream = false,
    } = req.body as {
      messages?: SupportMessage[];
      cartSummary?: string;
      recentOrderNumbers?: string[];
      stream?: boolean;
    };

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Введите вопрос для AI-поддержки.' });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error:
          'Сервис AI-поддержки недоступен: ключ GEMINI_API_KEY не настроен на сервере.',
      });
    }

    const rawValid = messages
      .filter(
        (m) =>
          (m.role === 'user' || m.role === 'model') &&
          typeof m.text === 'string' &&
          m.text.trim().length > 0
      )
      .slice(-10);

    const firstUserIdx = rawValid.findIndex((m) => m.role === 'user');
    const trimmedTurns = firstUserIdx >= 0 ? rawValid.slice(firstUserIdx) : [];
    const sanitizedTurns: Array<{
      type: 'user_input' | 'model_output';
      content: Array<{ type: 'text'; text: string }>;
    }> = [];

    for (const msg of trimmedTurns) {
      const turnType = msg.role === 'user' ? 'user_input' : 'model_output';
      const last = sanitizedTurns[sanitizedTurns.length - 1];
      if (last && last.type === turnType) {
        last.content.push({ type: 'text', text: msg.text.trim() });
      } else {
        sanitizedTurns.push({
          type: turnType,
          content: [{ type: 'text', text: msg.text.trim() }],
        });
      }
    }

    if (sanitizedTurns.length === 0) {
      return res.status(400).json({ error: 'Пустое сообщение.' });
    }

    const systemInstruction = buildSupportSystemInstruction(
      cartSummary,
      recentOrderNumbers
    );

    const candidateModels: Array<{
      model: string;
      thinkingLevel: 'minimal' | 'low';
    }> = [
      { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' },
      { model: 'gemini-4-hydrogen', thinkingLevel: 'low' },
    ];

    let lastError: unknown = null;
    let streamHeadersSent = false;

    for (const candidate of candidateModels) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (wantsStream) {
            const eventStream = await ai.interactions.create({
              model: candidate.model,
              input: sanitizedTurns,
              system_instruction: systemInstruction,
              generation_config: { thinking_level: candidate.thinkingLevel },
              stream: true,
              store: false,
            });

            let receivedText = false;
            for await (const event of eventStream) {
              if (
                event.event_type === 'step.delta' &&
                event.delta.type === 'text' &&
                event.delta.text
              ) {
                if (!streamHeadersSent) {
                  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
                  res.setHeader('Cache-Control', 'no-cache, no-transform');
                  res.setHeader('Connection', 'keep-alive');
                  res.flushHeaders?.();
                  streamHeadersSent = true;
                }
                receivedText = true;
                res.write(`data: ${JSON.stringify({ delta: event.delta.text })}\n\n`);
              }
            }

            if (!receivedText) {
              throw new Error('Empty stream response from Gemini model');
            }

            res.write(`data: ${JSON.stringify({ done: true, model: candidate.model })}\n\n`);
            res.end();
            return;
          }

          const interaction = await ai.interactions.create({
            model: candidate.model,
            input: sanitizedTurns,
            system_instruction: systemInstruction,
            generation_config: { thinking_level: candidate.thinkingLevel },
            store: false,
          });

          const replyText = interaction.output_text?.trim();
          if (!replyText) {
            throw new Error('Empty response from Gemini model');
          }

          return res.json({ reply: replyText, model: candidate.model });
        } catch (err) {
          lastError = err;
          if (streamHeadersSent) {
            console.error('Gemini Support stream interrupted:', err);
            res.write(
              `data: ${JSON.stringify({ error: 'Соединение с AI прервалось. Нажмите «Повторить».' })}\n\n`
            );
            res.end();
            return;
          }
          const status = (err as { status?: number })?.status;
          const msg = err instanceof Error ? err.message : String(err);
          if (status === 503 || msg.includes('UNAVAILABLE')) {
            break;
          }
          if (status && status >= 400 && status < 500 && status !== 429) {
            break;
          }
          await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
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
          'Ошибка доступа к Gemini API. Пожалуйста, проверьте GEMINI_API_KEY в переменных окружения.',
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

  return app;
}
