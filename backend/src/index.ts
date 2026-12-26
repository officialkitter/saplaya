import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { createClient, type SupabaseClientOptions, type User } from '@supabase/supabase-js';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import { City, Country, State } from 'country-state-city';
import WebSocket from 'ws';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { claimImages, claimTurn, createProRouter, PRO_REF, proUntil, settleProPayment } from './pro.js';
import { finishPlan, geminiJson, MEAL_PLAN_SCHEMA, mealPlanInput, mealPlanPrompt, planCandidates } from './meal-plan.js';
import { bestByGroup, budgetBasics, buildCombo, comboItems, groupKey, matchPick, rankByOrders, resolvePicks, topUp, type ComboItem, type HighlightListing, type OrderedLine } from './highlights.js';
import { pickOptions, suggestMeals, suggestPicks } from './highlight-generator.js';
import { DEFAULT_PACKAGE_PERCENTAGES, MAX_PACKAGE_PERCENT, PACKAGE_IDS, packageOverridesFrom, withPackageOverrides, deriveOrderMode, haversineKm, packagePercentagesFrom, packageUnitPrice, priceForQuantity, publicTierPrices, searchStorefrontProducts, selectStorefrontProducts, type OrderMode, type PackagePercentages } from './storefront.js';
import { customerOrders } from './customer-orders.js';
import { orderDeliveryDetails } from './order-delivery.js';
import { DEFAULT_ONLINE_PRICING, channelPrice, onlinePricingFrom, onlinePricingSchema, onlineUnitPrice, priceBeforeOffer, publicOffer, type OnlinePricing, type PriceChannel } from './pricing.js';
import {
  amountInMinorUnits,
  isE164Phone,
  paymentAmountsMatch,
  quoteCurrencyAmount,
  type CurrencyQuote,
} from './currency.js';
import { activateTeamInvitation, claimPendingTeamInvitation, teamInvitationRedirect } from './team-auth.js';
import {
  calculateWeeklyCommission,
  supplierMatchesScopes,
  weekBoundsUtc,
  type CommissionTier,
  type OperationScope,
} from './management.js';
import { getRegisteredIpns, ipnAcknowledgement, registerIpn } from './pesapal.js';
import { CUSTOM_DELIVERY_HOURS, customSlotProblem, emergencySlotProblem, isDailyDeliveryWindowAvailable } from './delivery-time.js';
import { emailOrderDocuments } from './order-documents.js';
import { loadPaymentGatewayConfig, PAYMENT_PROVIDER_IDS, type PaymentProviderId } from './payments/config.js';
import { PaymentGateway, settlePayment, type SettlementStore, type StoredPayment } from './payments/gateway.js';
import {
  PaymentProviderError,
  PayPalProvider,
  StripeProvider,
  checkoutProviderPresentation,
  verifySnippeWebhook,
  verifyStripeWebhook,
  WebhookVerificationError,
  SNIPPE_PUSH_PREFIX,
  snippePhone,
} from './payments/providers.js';
import ordersAgentsRouter from './orders-agents.js';
import { locationSearchRouter } from './location-search.js';
import { publicErrorMessage } from './middleware.js';
import { createMeRouter } from './me.js';
import { createProductFeedbackRouter } from './product-feedback.js';
import { createOccasionsRouter } from './occasions.js';
import { createEofficeRouter, HttpError as EofficeHttpError, removalError } from './eoffice/router.js';
import { rateLimits, securityHeaders } from './security.js';
import { languageCode, ORDER_MESSAGE_KINDS, orderMessage } from './eoffice/message.js';
import { createServices as createEofficeServices, probeServices as probeEofficeServices } from './eoffice/services.js';
import { createPhotoRouter } from './photo-routes.js';
import { photoFit, photoFrame, type PhotoBox, type PhotoFit, type PhotoFitChoice, type PhotoFrame } from './photos.js';
import { createListsRouter } from './lists.js';
import { createPlansRouter, usePlanPricing, type NotifyFn } from './plans.js';
import { doorRewrite, membershipsForDoor, wrongDoorMessage, type Door, type SellerChannel } from './doors.js';
import { createNotificationsRouter, createNotifier, firebasePushSender, runProductWatch } from './notify.js';
import { clientIp, createPublicFormsRouter, createRateLimiter } from './public-forms.js';
import { flagPaidWithoutOrder, startPaymentSafetyNet } from './payment-safety.js';
import { createGoogleTranslator, englishName, interpretSearch, type SearchInterpretation } from './multilingual.js';
import Anthropic from '@anthropic-ai/sdk';
import { DEFAULT_ASSISTANT_MODEL, sdkStreamingClient } from './assistant/agent.js';
import { createAssistantRouter, loopbackShopApi } from './assistant/router.js';
import { DEFAULT_GEMINI_FALLBACKS, DEFAULT_GEMINI_MODEL } from './assistant/gemini.js';
import {
  VARIANT_COLUMNS, displayName, familyBasePriceSchema, familyMatchesQuery, familySchema, minimumOf, minimumProblem, publicVariant, tierMinimumsFrom, variantUpdateSchema,
  type CatalogVariantRow, type FamilyRow,
} from './catalog-variants.js';

const {
  SUPABASE_URL,
  SUPABASE_SECRET_KEY,
  PORT = '3000',
  PAYMENT_APP_CALLBACK_URL = 'saplaya://payment-callback',
  WEB_CHECKOUT_CALLBACK_URL,
  GOOGLE_MAPS_API_KEY,
  WEB_ORIGIN = '*', // e.g. https://admin.saplaya.com
} = process.env;

if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY');
}

// Secret-key client: bypasses RLS. NEVER ship this key inside the mobile app.
type RealtimeTransport = NonNullable<
  NonNullable<SupabaseClientOptions<'public'>['realtime']>['transport']
>;
// ws is runtime-compatible; its Node event types differ from Supabase's browser-shaped interface.
const realtimeTransport = WebSocket as unknown as RealtimeTransport;
const db = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { persistSession: false },
  realtime: { transport: realtimeTransport },
});
// Customer notifications: in-app inbox row plus FCM push (Android, iOS and web tokens).
const notifyCustomer: NotifyFn = createNotifier({
  db,
  sendPush: firebasePushSender(() => getFirebaseAdminMessaging()),
  marketOrigin: process.env.MARKET_ORIGIN ?? 'https://app.saplaya.org',
});

function formatTsh(amount: number) {
  return `TSh ${Math.round(amount).toLocaleString('en-US')}`;
}

/** Fire-and-forget "order placed" / "payment received" notifications. Never blocks checkout. */
function notifyOrderEvent(orderId: string, kind: 'placed' | 'paid') {
  void (async () => {
    const { data: order, error } = await db.from('orders')
      .select('customer_id, subtotal, delivery_fee')
      .eq('id', orderId)
      .maybeSingle();
    if (error || !order?.customer_id) return;
    const total = formatTsh(Number(order.subtotal ?? 0) + Number(order.delivery_fee ?? 0));
    const ref = orderId.slice(0, 8).toUpperCase();
    await notifyCustomer(order.customer_id, kind === 'placed'
      ? {
        type: 'order_placed',
        subject: 'Order placed',
        body: `Order ${ref} (${total}) is confirmed. Pay cash on delivery.`,
        link: `/orders?tab=track&order=${orderId}`,
        data: { order_id: orderId },
        dedupeKey: `order:${orderId}:placed`,
      }
      : {
        type: 'order_paid',
        subject: 'Payment received',
        body: `We received ${total} for order ${ref}. We are preparing it now.`,
        link: `/orders?tab=track&order=${orderId}`,
        data: { order_id: orderId },
        dedupeKey: `order:${orderId}:paid`,
      });
  })().catch((cause: unknown) => console.error('Order notification failed:', cause instanceof Error ? cause.message : cause));
}
// Invalid explicit payment settings stop startup instead of silently degrading checkout.
const paymentConfig = loadPaymentGatewayConfig(process.env);
const paymentGateway = new PaymentGateway(paymentConfig, { loadPesapalIpnId });
const publicApiBase = paymentConfig.publicApiUrl?.replace(/\/+$/, '');

async function loadPesapalIpnId(): Promise<string | null> {
  const { data, error } = await db.from('payment_provider_config')
    .select('ipn_id')
    .eq('provider', 'pesapal')
    .maybeSingle();
  if (error) throw new PaymentProviderError('Could not load Pesapal notification configuration.', 503);
  return data?.ipn_id ?? null;
}

const STORED_PAYMENT_COLUMNS = 'transaction_ref, provider, gateway_transaction_id, redirect_url, payment_amount, currency, status, order_id';

const settlementStore: SettlementStore = {
  async markFailed(transactionRef) {
    const { error } = await db.from('checkout_payments')
      .update({ status: 'failed' })
      .eq('transaction_ref', transactionRef)
      .eq('status', 'pending');
    if (error) throw new Error(`Could not mark payment failed: ${error.message}`);
  },
  async complete(transactionRef, provider, gatewayId) {
    const { data, error } = await db.rpc('complete_checkout_payment', {
      p_transaction_ref: transactionRef,
      p_provider: provider,
      p_gateway_transaction_id: gatewayId,
    });
    if (error || typeof data !== 'string') {
      const reason = `Paid, but the order could not be created: ${error?.message ?? 'no order ID'}`;
      await flagPaidWithoutOrder(db, transactionRef, reason, new Date()).catch((flagError: unknown) => {
        console.error('Could not flag paid payment for staff:', flagError instanceof Error ? flagError.message : flagError);
      });
      throw new Error(`Verified payment could not be converted to an order: ${error?.message ?? 'no order ID'}`);
    }
    const { data: assisted } = await db.from('checkout_payments').select('assisted_by').eq('transaction_ref', transactionRef).maybeSingle();
    if (assisted?.assisted_by) {
      await db.from('orders').update({ assisted_by: assisted.assisted_by }).eq('id', data);
    } else {
      notifyOrderEvent(data, 'paid');
    }
    emailOrderDocuments(db, data);
    return data;
  },
};

async function settleStoredPaymentByGateway(provider: PaymentProviderId, gatewayId: string) {
  const { data, error } = await db.from('checkout_payments')
    .select(STORED_PAYMENT_COLUMNS)
    .eq('provider', provider)
    .eq('gateway_transaction_id', gatewayId)
    .maybeSingle();
  if (error) throw new Error(`Could not load checkout for ${provider} notification: ${error.message}`);
  if (!data) return null;
  return settlePayment(paymentGateway, settlementStore, data as StoredPayment);
}

const app = express();
app.disable('x-powered-by');
app.use(securityHeaders);
app.use(cors({ origin: WEB_ORIGIN === '*' ? true : WEB_ORIGIN.split(',') }));
app.use(rateLimits);
app.use((_req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});
app.get('/', (_req, res) => res.redirect(301, 'https://www.saplaya.org/'));

// Webhook signatures cover the exact bytes, so these routes must read the raw body before express.json().
const rawWebhookBody = express.raw({ type: '*/*', limit: '256kb' });

app.post('/api/v1/payments/stripe-webhook', rawWebhookBody, async (req, res) => {
  const stripe = paymentConfig.providers.find((provider) => provider.id === 'stripe');
  if (!stripe || stripe.id !== 'stripe') return res.status(404).json({ error: 'Stripe is not enabled.' });
  let event: Record<string, unknown>;
  try {
    event = verifyStripeWebhook(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), req.get('stripe-signature'), stripe.webhookSecret);
  } catch (error) {
    console.warn('Rejected Stripe webhook:', (error as Error).message);
    return res.status(400).json({ error: 'Invalid signature.' });
  }
  if (event.livemode !== stripe.livemode) return res.status(400).json({ error: 'Webhook mode mismatch.' });
  const handled = new Set([
    'payment_intent.succeeded',
    'payment_intent.processing',
    'payment_intent.payment_failed',
    'payment_intent.canceled',
  ]);
  const data = event.data as { object?: Record<string, unknown> } | undefined;
  const intent = data?.object;
  const intentId = typeof intent?.id === 'string' ? intent.id : '';
  const metadata = (intent?.metadata ?? {}) as Record<string, unknown>;
  const reference = typeof metadata.transaction_ref === 'string' ? metadata.transaction_ref : '';
  if (!handled.has(String(event.type)) || !intentId.startsWith('pi_') || !reference.startsWith('saplaya-')) {
    return res.json({ received: true });
  }
  try {
    const result = await settleStoredPaymentByGateway('stripe', intentId);
    if (!result) {
      console.warn('Stripe webhook referenced an unknown PaymentIntent:', intentId);
      return res.json({ received: true });
    }
    if (result.outcome === 'mismatch') console.error('Stripe payment mismatch:', reference, result.reason);
    return res.json({ received: true });
  } catch (error) {
    console.error('Stripe webhook settlement failed:', error);
    return res.status(503).json({ error: 'Settlement temporarily unavailable.' });
  }
});

app.post('/api/v1/payments/snippe-webhook', rawWebhookBody, async (req, res) => {
  const snippe = paymentConfig.providers.find((provider) => provider.id === 'snippe');
  if (!snippe || snippe.id !== 'snippe') return res.status(404).json({ error: 'Snippe is not enabled.' });
  let event: Record<string, unknown>;
  try {
    event = verifySnippeWebhook(
      Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
      req.get('x-webhook-signature'),
      req.get('x-webhook-timestamp'),
      snippe.webhookSecret,
    );
  } catch (error) {
    console.warn('Rejected Snippe webhook:', (error as Error).message);
    return res.status(401).json({ error: 'Invalid signature.' });
  }
  const data = (event.data ?? {}) as Record<string, unknown>;
  const metadata = (data.metadata ?? {}) as Record<string, unknown>;
  const reference = typeof metadata.transaction_ref === 'string' ? metadata.transaction_ref : '';
  const sessionReference = typeof data.session_reference === 'string' ? data.session_reference : '';
  try {
    let gatewayId = sessionReference;
    if (!gatewayId && /^saplaya-[0-9a-f-]{36}$/i.test(reference)) {
      const { data: payment, error } = await db.from('checkout_payments')
        .select('gateway_transaction_id')
        .eq('provider', 'snippe')
        .eq('transaction_ref', reference)
        .maybeSingle();
      if (error) throw new Error(error.message);
      gatewayId = payment?.gateway_transaction_id ?? '';
    }
    const paymentReference = typeof data.reference === 'string' ? data.reference : '';
    if (!gatewayId && /^[A-Za-z0-9_-]{4,120}$/.test(paymentReference)) gatewayId = `${SNIPPE_PUSH_PREFIX}${paymentReference}`;
    if (!gatewayId) return res.json({ received: true });
    const result = await settleStoredPaymentByGateway('snippe', gatewayId);
    if (result?.outcome === 'mismatch') console.error('Snippe payment mismatch:', gatewayId, result.reason);
    return res.json({ received: true });
  } catch (error) {
    console.error('Snippe webhook settlement failed:', error);
    return res.status(503).json({ error: 'Settlement temporarily unavailable.' });
  }
});

app.post('/api/v1/payments/paypal-webhook', rawWebhookBody, async (req, res) => {
  const paypal = paymentGateway.get('paypal');
  if (!(paypal instanceof PayPalProvider)) return res.status(404).json({ error: 'PayPal is not enabled.' });
  let event: Record<string, unknown> | null;
  try {
    event = await paypal.verifyWebhook(
      Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
      {
        transmissionId: req.get('paypal-transmission-id'),
        transmissionTime: req.get('paypal-transmission-time'),
        certUrl: req.get('paypal-cert-url'),
        authAlgo: req.get('paypal-auth-algo'),
        transmissionSig: req.get('paypal-transmission-sig'),
      },
    );
  } catch (error) {
    if (error instanceof WebhookVerificationError) {
      console.warn('Rejected PayPal webhook:', error.message);
      return res.status(400).json({ error: 'Invalid signature.' });
    }
    console.error('Could not verify PayPal webhook:', error);
    return res.status(503).json({ error: 'Webhook verification temporarily unavailable.' });
  }
  if (!event) return res.status(401).json({ error: 'Invalid signature.' });

  const eventType = String(event.event_type ?? '');
  const supportedEvents = new Set(['CHECKOUT.ORDER.APPROVED', 'CHECKOUT.ORDER.COMPLETED', 'PAYMENT.CAPTURE.COMPLETED']);
  if (!supportedEvents.has(eventType)) return res.json({ received: true });
  const resource = event.resource && typeof event.resource === 'object'
    ? event.resource as Record<string, unknown>
    : {};
  const supplementary = resource.supplementary_data && typeof resource.supplementary_data === 'object'
    ? resource.supplementary_data as Record<string, unknown>
    : {};
  const relatedIds = supplementary.related_ids && typeof supplementary.related_ids === 'object'
    ? supplementary.related_ids as Record<string, unknown>
    : {};
  const gatewayId = eventType === 'PAYMENT.CAPTURE.COMPLETED'
    ? String(relatedIds.order_id ?? '')
    : String(resource.id ?? '');
  if (!/^[A-Za-z0-9-]{8,64}$/.test(gatewayId)) return res.json({ received: true });
  try {
    const result = await settleStoredPaymentByGateway('paypal', gatewayId);
    if (result?.outcome === 'mismatch') console.error('PayPal payment mismatch:', gatewayId, result.reason);
    return res.json({ received: true });
  } catch (error) {
    console.error('PayPal webhook settlement failed:', error);
    return res.status(503).json({ error: 'Settlement temporarily unavailable.' });
  }
});

// Messages to Saplaya may carry up to three photos, made small by the app.
app.use('/assistant/turn', express.json({ limit: '5mb' }));
// eOffice Smart Intake accepts a photo of a handwritten order.
app.use('/eoffice/intake', express.json({ limit: '8mb' }));
app.use(express.json());
app.use(doorRewrite);
app.use(locationSearchRouter);

app.get('/locations/countries', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  return res.json(Country.getAllCountries()
    .map((country) => ({ code: country.isoCode, name: country.name }))
    .sort((left, right) => left.name.localeCompare(right.name)));
});

app.get('/locations/countries/:countryCode/regions', (req, res) => {
  const countryCode = z.string().regex(/^[A-Z]{2}$/).safeParse(req.params.countryCode.toUpperCase());
  if (!countryCode.success) return res.status(400).json({ error: 'Invalid country code.' });
  res.set('Cache-Control', 'public, max-age=3600');
  return res.json(State.getStatesOfCountry(countryCode.data)
    .map((region) => ({ code: region.isoCode, name: region.name }))
    .sort((left, right) => left.name.localeCompare(right.name)));
});

app.get('/locations/countries/:countryCode/regions/:regionCode/districts', (req, res) => {
  const countryCode = z.string().regex(/^[A-Z]{2}$/).safeParse(req.params.countryCode.toUpperCase());
  const regionCode = z.string().trim().min(1).max(100).safeParse(req.params.regionCode);
  if (!countryCode.success || !regionCode.success) return res.status(400).json({ error: 'Invalid country or region code.' });
  res.set('Cache-Control', 'public, max-age=3600');
  return res.json(City.getCitiesOfState(countryCode.data, regionCode.data)
    .map((district) => ({ code: district.name, name: district.name }))
    .sort((left, right) => left.name.localeCompare(right.name)));
});

// ======================================================================
// Roles and permissions (the web admin panel mirrors this table)
// ======================================================================
type Role = string;
type Perm =
  | 'dashboard.view' | 'orders.view' | 'orders.update_status'
  | 'products.view' | 'products.edit' | 'stock.adjust' | 'inventory.view'
  | 'catalog.manage'
  | 'suppliers.view_all' | 'suppliers.manage'
  | 'team.view' | 'team.manage' | 'settings.manage'
  | 'finance.view' | 'marketing.view' | 'stores.view' | 'system.view' | 'team.roles.manage'
  | 'management.view' | 'management.manage'
  | 'claims.view' | 'claims.claim'
  | 'eoffice.intake' | 'eoffice.procure' | 'eoffice.approve' | 'eoffice.dispatch' | 'eoffice.ledger' | 'eoffice.manage';

const ALL: Perm[] = [
  'dashboard.view', 'orders.view', 'orders.update_status', 'products.view', 'products.edit',
  'stock.adjust', 'inventory.view', 'catalog.manage', 'suppliers.view_all', 'suppliers.manage',
  'team.view', 'team.manage', 'settings.manage', 'finance.view', 'marketing.view',
  'stores.view', 'system.view', 'team.roles.manage', 'management.view', 'management.manage',
  'claims.view', 'claims.claim',
  'eoffice.intake', 'eoffice.procure', 'eoffice.approve', 'eoffice.dispatch', 'eoffice.ledger', 'eoffice.manage',
];

// A driver may only move an order along the road; they cannot pack or cancel.
const DRIVER_STATUSES = ['en_route', 'delivered'];

type Member = {
  id: string; user_id: string; supplier_id: string | null;
  /** Farm to door ('farm') or Market to door ('market') for seller accounts; null for Saplaya staff. */
  supplier_channel: SellerChannel | null;
  full_name: string; email: string; role: Role; status: string;
  role_label: string; department_id: string; department: string; department_theme: string;
  role_scope: 'platform' | 'farm'; permissions: Perm[];
  phone: string | null; age: number | null; job_title: string | null; job_description: string | null; bio: string | null;
  avatar_url: string | null; operation_scope_mode: 'global' | 'restricted';
  operation_scopes: OperationScope[];
};
type AuthedRequest = Request & {
  userId?: string;
  isAnonymous?: boolean;
  authProvider?: 'supabase' | 'firebase';
  authUser?: User;
  member?: Member;
  door?: Door;
};

const isPlatform = (m: Member) => m.supplier_id === null;
const isPlatformAdministrator = (m: Member) =>
  isPlatform(m) && ['platform_owner', 'administrator', 'platform_admin'].includes(m.role);
const canViewTierPricing = (m: Member) =>
  m.role === 'platform_owner'
  || (m.role_scope === 'platform' && ['administrator', 'platform_admin'].includes(m.role))
  || (m.role === 'supplier_owner' && m.role_scope === 'farm');

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID ?? 'saplaya-v1';
const FIREBASE_APP_NAME = 'saplaya-backend';

function getFirebaseAdminAuth() {
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!serviceAccountJson) {
    throw new Error('Firebase server credentials are not configured.');
  }

  const parsedServiceAccount = z.object({
    project_id: z.string().min(1),
    client_email: z.string().email(),
    private_key: z.string().min(1),
  }).safeParse(JSON.parse(serviceAccountJson));
  if (!parsedServiceAccount.success || parsedServiceAccount.data.project_id !== FIREBASE_PROJECT_ID) {
    throw new Error('Firebase server credentials do not match the configured project.');
  }

  const existingApp = getApps().find((app) => app.name === FIREBASE_APP_NAME);
  if (existingApp) return getAuth(existingApp);

  const app = initializeApp({
    credential: cert({
      projectId: parsedServiceAccount.data.project_id,
      clientEmail: parsedServiceAccount.data.client_email,
      privateKey: parsedServiceAccount.data.private_key.replace(/\\n/g, '\n'),
    }),
    projectId: FIREBASE_PROJECT_ID,
  }, FIREBASE_APP_NAME);
  return getAuth(app);
}

function getFirebaseAdminMessaging() {
  getFirebaseAdminAuth();
  const adminApp = getApps().find((app) => app.name === FIREBASE_APP_NAME);
  if (!adminApp) throw new Error('Firebase server application was not initialized.');
  return getMessaging(adminApp);
}

function isFirebaseTokenForProject(token: string): boolean {
  const payload = token.split('.')[1];
  if (!payload) return false;
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof claims !== 'object' || claims === null) return false;
    const tokenClaims = claims as Record<string, unknown>;
    return tokenClaims.aud === FIREBASE_PROJECT_ID
      && tokenClaims.iss === `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`
      && typeof tokenClaims.sub === 'string';
  } catch {
    return false;
  }
}

async function findFirebaseIdentity(
  firebaseUser: DecodedIdToken,
): Promise<{ authUserId: string }> {
  const { data: linkedIdentity, error: linkedError } = await db
    .from('firebase_auth_identities')
    .select('auth_user_id')
    .eq('firebase_uid', firebaseUser.uid)
    .maybeSingle();
  if (linkedError) throw new Error('Could not look up the Firebase identity mapping.');
  if (linkedIdentity) return { authUserId: linkedIdentity.auth_user_id };

  const verifiedPhone = typeof firebaseUser.phone_number === 'string' ? firebaseUser.phone_number : null;
  const verifiedEmail = firebaseUser.email_verified && typeof firebaseUser.email === 'string'
    ? firebaseUser.email.trim().toLowerCase()
    : null;
  if (!verifiedPhone && !verifiedEmail) {
    throw new Error('Verify a phone number or email address before linking this Firebase account.');
  }

  const candidates = new Map<string, { auth_user_id: string }>();
  if (verifiedPhone) {
    const { data, error } = await db.from('firebase_auth_identities')
      .select('auth_user_id')
      .eq('phone_e164', verifiedPhone)
      .is('firebase_uid', null)
      .limit(2);
    if (error) throw new Error('Could not match the verified Firebase phone number.');
    for (const identity of data ?? []) candidates.set(identity.auth_user_id, identity);
  }
  if (verifiedEmail) {
    const { data, error } = await db.from('firebase_auth_identities')
      .select('auth_user_id')
      .eq('email', verifiedEmail)
      .is('firebase_uid', null)
      .limit(2);
    if (error) throw new Error('Could not match the verified Firebase email address.');
    for (const identity of data ?? []) candidates.set(identity.auth_user_id, identity);
  }
  if (candidates.size > 1) {
    throw new Error('The verified Firebase phone and email belong to different existing accounts. Contact support to link them safely.');
  }

  let authUserId = [...candidates.keys()][0];
  if (!authUserId) {
    const { data, error } = await db.auth.admin.createUser({
      ...(verifiedPhone ? { phone: verifiedPhone, phone_confirm: true } : {}),
      ...(verifiedEmail ? { email: verifiedEmail, email_confirm: true } : {}),
      user_metadata: {
        ...(typeof firebaseUser.name === 'string' ? { full_name: firebaseUser.name } : {}),
        auth_provider: 'firebase',
      },
    });
    if (error || !data.user) {
      throw new Error('Could not create the Supabase customer identity. If this email or phone already has an account, sign in to that account first.');
    }
    authUserId = data.user.id;

    const { error: insertError } = await db.from('firebase_auth_identities').insert({
      firebase_uid: firebaseUser.uid,
      auth_user_id: authUserId,
      phone_e164: verifiedPhone,
      email: verifiedEmail,
    });
    if (insertError) {
      const { data: racedIdentity } = await db.from('firebase_auth_identities')
        .select('auth_user_id')
        .eq('firebase_uid', firebaseUser.uid)
        .maybeSingle();
      if (racedIdentity) return { authUserId: racedIdentity.auth_user_id };

      console.error('Could not persist a new Firebase identity mapping.', insertError.message);
      const { error: cleanupError } = await db.auth.admin.deleteUser(authUserId);
      if (cleanupError) {
        console.error('Could not remove an unlinked Supabase Auth user.', cleanupError.message);
      }
      throw new Error('Could not finish setting up this customer account. Please retry.');
    }
    return { authUserId };
  }

  const { data: updatedIdentity, error: updateError } = await db
    .from('firebase_auth_identities')
    .update({ firebase_uid: firebaseUser.uid })
    .eq('auth_user_id', authUserId)
    .is('firebase_uid', null)
    .select('auth_user_id')
    .maybeSingle();
  if (updateError) throw new Error('Could not link the verified Firebase identity.');
  if (updatedIdentity) return { authUserId: updatedIdentity.auth_user_id };

  const { data: racedIdentity, error: raceError } = await db
    .from('firebase_auth_identities')
    .select('auth_user_id')
    .eq('firebase_uid', firebaseUser.uid)
    .maybeSingle();
  if (raceError || !racedIdentity || racedIdentity.auth_user_id !== authUserId) {
    throw new Error('This Firebase account could not be linked safely. Please retry or contact support.');
  }
  return { authUserId };
}

async function requireUser(req: AuthedRequest, res: Response, next: NextFunction) {
  const authorization = req.headers.authorization;
  const token = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'Missing token' });

  const { data, error } = await db.auth.getUser(token);
  if (!error && data.user) {
    req.userId = data.user.id;
    req.isAnonymous = data.user.is_anonymous === true;
    req.authProvider = 'supabase';
    req.authUser = data.user;
    return next();
  }

  if (!isFirebaseTokenForProject(token)) return res.status(401).json({ error: 'Invalid token' });
  let firebaseAuth;
  try {
    firebaseAuth = getFirebaseAdminAuth();
  } catch (firebaseError) {
    console.error('Firebase authentication configuration is unavailable.', firebaseError instanceof Error ? firebaseError.message : 'Unknown error');
    return res.status(503).json({ error: 'Firebase authentication is not available. Check the server configuration.' });
  }
  let firebaseUser: DecodedIdToken;
  try {
    firebaseUser = await firebaseAuth.verifyIdToken(token, true);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired Firebase token.' });
  }
  if (firebaseUser.role !== 'authenticated') {
    return res.status(401).json({ error: 'Refresh the Firebase ID token after completing account setup.' });
  }

  const { data: identity, error: identityError } = await db
    .from('firebase_auth_identities')
    .select('auth_user_id')
    .eq('firebase_uid', firebaseUser.uid)
    .maybeSingle();
  if (identityError) {
    console.error('Firebase identity mapping lookup failed.', identityError.message);
    return res.status(503).json({ error: 'Could not load the customer identity mapping.' });
  }
  if (!identity) return res.status(401).json({ error: 'Complete Firebase account setup before continuing.' });

  req.userId = identity.auth_user_id;
  req.isAnonymous = false;
  req.authProvider = 'firebase';
  next();
}

/** Loads the signed-in person's team record and checks they hold the permission. */
function requirePerm(perm?: Perm) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    await requireUser(req, res, async () => {
      if (req.authProvider !== 'supabase') {
        return res.status(403).json({ error: 'Web team accounts must sign in with Supabase Auth.' });
      }
      const requestedMemberId = req.get('x-saplaya-team-member');
      let membershipsQuery = db
        .from('team_members')
        .select('id, user_id, supplier_id, full_name, email, role, status')
        .eq('user_id', req.userId!)
        .in('status', ['invited', 'active'])
        .limit(100);
      let { data: memberships, error: memberError } = await membershipsQuery;
      if (memberError) {
        console.error('Could not load team account:', memberError.message);
        return res.status(503).json({ error: 'Could not load your team access.' });
      }
      if ((!memberships || memberships.length === 0) && req.authUser) {
        try {
          await claimPendingTeamInvitation(db, req.authUser);
          const relinked = await db
            .from('team_members')
            .select('id, user_id, supplier_id, full_name, email, role, status')
            .eq('user_id', req.userId!)
            .in('status', ['invited', 'active'])
            .limit(100);
          memberships = relinked.data;
          if (relinked.error) memberError = relinked.error;
        } catch (error) {
          console.error('Could not link team invitation:', error instanceof Error ? error.message : 'Unknown error');
          return res.status(503).json({ error: 'Could not load your team access.' });
        }
      }
      if (req.door && memberships?.length) {
        const sellerIds = [...new Set(memberships.map((membership) => membership.supplier_id).filter((id): id is string => !!id))];
        const channels = new Map<string, SellerChannel>();
        if (sellerIds.length && req.door !== 'admin') {
          const { data: sellers, error: sellerError } = await db.from('suppliers').select('id, channel').in('id', sellerIds);
          if (sellerError) {
            console.error('Could not load seller channels:', sellerError.message);
            return res.status(503).json({ error: 'Could not load your team access.' });
          }
          for (const seller of sellers ?? []) channels.set(seller.id, seller.channel === 'market' ? 'market' : 'farm');
        }
        memberships = membershipsForDoor(memberships, req.door, (id) => channels.get(id));
        if (!memberships.length) return res.status(403).json({ error: wrongDoorMessage(req.door), code: 'wrong_door' });
      }
      if (!memberships || memberships.length === 0) return res.status(403).json({ error: 'No active team account' });
      // Without a chosen role, a staff role wins over a seller role, so someone who is both staff
      // and a seller always lands in the same place instead of whichever row comes back first.
      const fallback = memberships.find((membership) => membership.status === 'active' && !membership.supplier_id)
        ?? memberships.find((membership) => membership.status === 'active')
        ?? memberships[0];
      const data = requestedMemberId
        ? memberships.find((membership) => membership.id === requestedMemberId) ?? fallback
        : fallback;
      const [roleResult, profileResult, scopesResult, supplierResult] = await Promise.all([
        db.from('team_roles')
          .select('role_key, name, department_id, scope, permissions')
          .eq('role_key', data.role)
          .maybeSingle(),
        db.from('team_member_profiles')
          .select('phone, age, job_title, job_description, bio, avatar_url, operation_scope_mode')
          .eq('team_member_id', data.id)
          .maybeSingle(),
        db.from('team_member_operation_scopes')
          .select('country_code, country_name, region_code, region_name, district_code, district_name')
          .eq('team_member_id', data.id),
        data.supplier_id
          ? db.from('suppliers').select('status, channel').eq('id', data.supplier_id).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      const { data: role, error: roleError } = roleResult;
      if (roleError || !role) {
        console.error('Could not load team role configuration:', roleError?.message ?? 'Assigned role was not found.');
        return res.status(503).json({ error: 'Could not load your role permissions.' });
      }
      const { data: department, error: departmentError } = await db.from('team_departments')
        .select('name, theme_color')
        .eq('id', role.department_id)
        .maybeSingle();
      if (departmentError || !department) {
        console.error('Could not load team department configuration:', departmentError?.message ?? 'Assigned department was not found.');
        return res.status(503).json({ error: 'Could not load your department.' });
      }
      const { data: profile, error: profileError } = profileResult;
      const { data: operationScopes, error: scopesError } = scopesResult;
      if (profileError || scopesError) {
        console.error('Could not load team member profile and operation scopes:', profileError?.message ?? scopesError?.message);
        return res.status(503).json({ error: 'Could not load your team profile and operation access.' });
      }
      if (supplierResult.error) {
        console.error('Could not validate the team member farm:', supplierResult.error.message);
        return res.status(503).json({ error: 'Could not validate your farm account.' });
      }
      if (data.supplier_id && supplierResult.data?.status !== 'active') {
        return res.status(403).json({ error: data.supplier_id && supplierResult.data?.channel === 'market' ? 'This vendor account is not active' : 'This farm account is not active' });
      }
      let m: Member = {
        ...data,
        supplier_channel: data.supplier_id ? (supplierResult.data?.channel === 'market' ? 'market' : 'farm') : null,
        role: role.role_key,
        role_label: role.name,
        department_id: role.department_id,
        department: department.name,
        department_theme: department.theme_color,
        role_scope: role.scope,
        permissions: role.permissions.filter((permission: string): permission is Perm => ALL.includes(permission as Perm)),
        phone: profile?.phone ?? null,
        age: profile?.age ?? null,
        job_title: profile?.job_title ?? null,
        job_description: profile?.job_description ?? null,
        bio: profile?.bio ?? null,
        avatar_url: profile?.avatar_url ?? null,
        operation_scope_mode: profile?.operation_scope_mode === 'restricted' ? 'restricted' : 'global',
        operation_scopes: operationScopes ?? [],
      };
      if (!m || m.status === 'suspended') return res.status(403).json({ error: 'No active team account' });
      if (m.status === 'invited') {
        if (!await activateTeamInvitation(db, m.id, req.userId!)) {
          return res.status(403).json({ error: 'Could not activate this team invitation.' });
        }
        m = { ...m, status: 'active' };
      }
      if (perm && !m.permissions.includes(perm)) {
        return res.status(403).json({ error: 'Your role is not allowed to do this' });
      }
      req.member = m;
      next();
    });
  };
}

async function scopedSupplierIds(member: Member): Promise<string[] | null> {
  if (member.supplier_id) return [member.supplier_id];
  if (member.operation_scope_mode !== 'restricted') return null;
  if (!member.operation_scopes.length) return [];

  const countryCodes = [...new Set(member.operation_scopes.map((scope) => scope.country_code))];
  const { data, error } = await db.from('suppliers')
    .select('id, country_code, region_code, district_code')
    .in('country_code', countryCodes);
  if (error) {
    console.error('Could not resolve farm locations for operation scope:', error.message);
    throw new Error('Could not load your assigned operation areas.');
  }
  return (data ?? [])
    .filter((supplier) => supplierMatchesScopes(supplier, member.operation_scopes))
    .map((supplier) => supplier.id);
}

async function memberCanAccessSupplier(member: Member, supplierId: string): Promise<boolean> {
  const allowed = await scopedSupplierIds(member);
  return allowed === null || allowed.includes(supplierId);
}

function relationRecord(value: unknown): Record<string, unknown> | null {
  const relation = Array.isArray(value) ? value[0] : value;
  return typeof relation === 'object' && relation !== null
    ? relation as Record<string, unknown>
    : null;
}

function operationScopesOverlap(left: OperationScope, right: OperationScope): boolean {
  return left.country_code === right.country_code
    && left.region_code === right.region_code
    && (left.district_code === null || right.district_code === null || left.district_code === right.district_code);
}

function memberCanAccessLocation(
  member: Member,
  location: OperationScope,
): boolean {
  return member.operation_scope_mode !== 'restricted'
    || member.operation_scopes.some((scope) => (
      scope.country_code === location.country_code
      && scope.region_code === location.region_code
      && (scope.district_code === null || scope.district_code === location.district_code)
    ));
}


// ---------- Delivery tiers (single source of truth; the app mirrors this) ----------
function deliveryFor(km: number, settings: {
  free_radius_km: number; mid_radius_km: number; mid_fee: number; far_fee: number;
}) {
  if (km <= Number(settings.free_radius_km)) return 0;
  if (km <= Number(settings.mid_radius_km)) return Number(settings.mid_fee);
  return Number(settings.far_fee);
}

const DELIVERY_ETAS = [
  { value: '12h', title: 'Within 12 hours' },
  { value: '24h', title: 'Within 24 hours' },
  { value: '48h', title: 'Within 48 hours' },
  { value: '72h', title: 'Within 72 hours' },
  { value: '7d', title: 'Within 7 days' },
  { value: '10d', title: 'Within 10 days' },
  { value: '14d', title: 'Within 14 days' },
] as const;
const DELIVERY_WINDOWS = [
  { value: 'morning', title: 'Morning (07:00–10:00)', fee: 0 },
  { value: 'evening', title: 'Evening (15:00–18:00)', fee: 0 },
] as const;
/** Any time, any basket: priced from distance and load with rates only staff can see. */
const EMERGENCY_WINDOW = 'emergency';
/** A time the shopper picks between 07:00 and 19:00; cheaper than emergency, dearer than the windows. */
const CUSTOM_WINDOW = 'custom';
/** Windows where the shopper may give a delivery time: required for custom, optional for emergency. */
const timedDelivery = (window: string) => window === CUSTOM_WINDOW || window === EMERGENCY_WINDOW;
const DELIVERY_WINDOW_VALUES = ['morning', 'evening', EMERGENCY_WINDOW, CUSTOM_WINDOW, ...DELIVERY_ETAS.map((option) => option.value)] as const;

/** Basket lines worth less than this are left out of an order. */
const MIN_LINE_VALUE_TZS = 500;
function lineValueMessage(name: string) {
  return `Each item needs at least TZS ${MIN_LINE_VALUE_TZS.toLocaleString('en-US')}. Add more ${name} or remove it from your basket.`;
}

function isDailyDeliveryMode(mode: OrderMode) {
  return mode === 'retail' || mode === 'wholesale';
}

function validDeliveryWindow(mode: OrderMode, window: string) {
  if (window === EMERGENCY_WINDOW || window === CUSTOM_WINDOW) return true;
  if (!isDailyDeliveryMode(mode)) return DELIVERY_ETAS.some((option) => option.value === window);
  if (window === 'morning') return true;
  if (window === 'evening') return isDailyDeliveryWindowAvailable('evening');
  return false;
}

function deliverySpeedFeeFor(mode: OrderMode, window: string, fees: unknown): number | null {
  if (!validDeliveryWindow(mode, window) || window === EMERGENCY_WINDOW || window === CUSTOM_WINDOW) return null;
  if (isDailyDeliveryMode(mode)) return 0;
  if (typeof fees !== 'object' || fees === null || Array.isArray(fees)) return null;
  const fee = (fees as Record<string, unknown>)[window];
  return typeof fee === 'number' && Number.isSafeInteger(fee) && fee >= 0 ? fee : null;
}

/**
 * Delivery charge for a basket. Emergency delivery replaces the distance bands and the timeframe fee
 * with one charge from public.emergency_delivery_fee, the same function the order is checked against.
 */
async function deliveryChargeFor(
  mode: OrderMode,
  window: string,
  distance: number,
  items: { product_id: string; qty: number }[],
  settings: { free_radius_km: number; mid_radius_km: number; mid_fee: number; far_fee: number; delivery_option_fees: unknown },
): Promise<{ distance_fee: number; speed_fee: number } | null> {
  if (window === EMERGENCY_WINDOW || window === CUSTOM_WINDOW) {
    const { data, error } = await db.rpc(window === EMERGENCY_WINDOW ? 'emergency_delivery_fee' : 'custom_delivery_fee', {
      p_distance: Number(distance.toFixed(2)),
      p_items: items.map((item) => ({ product_id: item.product_id, qty: item.qty })),
    });
    if (error || typeof data !== 'number') {
      console.error(`Could not price ${window} delivery:`, error?.message ?? 'No charge returned.');
      return null;
    }
    return { distance_fee: 0, speed_fee: data };
  }
  const speedFee = deliverySpeedFeeFor(mode, window, settings.delivery_option_fees);
  // Rounded like the stored distance_km, so the band matches the database check at the edges.
  return speedFee === null ? null : { distance_fee: deliveryFor(Number(distance.toFixed(2)), settings), speed_fee: speedFee };
}

/**
 * The basket's order mode, worked out on the server from the priced lines.
 * Baskets may mix retail, wholesale, bulk and mega-bulk lines: each line is priced at its own tier,
 * and the highest tier decides delivery options. The mode the client posted is only a hint.
 */
function basketOrderMode(
  items: { qty: number }[],
  products: { wholesale_min_qty: number }[],
): OrderMode {
  return deriveOrderMode(items.map((item, index) => ({
    qty: item.qty,
    product: { wholesale_min_qty: Number(products[index]?.wholesale_min_qty ?? 1) },
  })), 'retail');
}

function deliveryWindowMismatch(mode: OrderMode) {
  return isDailyDeliveryMode(mode)
    ? 'Your basket now uses daily delivery. Choose a morning or evening delivery time and try again.'
    : 'Your basket now includes bulk quantities. Choose a bulk delivery timeframe and try again.';
}

function distanceToSupplier(product: { suppliers?: unknown }, latitude: number, longitude: number): number | null {
  const relation = product.suppliers;
  const supplier = Array.isArray(relation) ? relation[0] : relation;
  if (typeof supplier !== 'object' || supplier === null) return null;
  const location = supplier as Record<string, unknown>;
  if (
    typeof location.latitude !== 'number' || !Number.isFinite(location.latitude)
    || typeof location.longitude !== 'number' || !Number.isFinite(location.longitude)
    || location.status !== 'active'
  ) return null;
  return haversineKm(location.latitude, location.longitude, latitude, longitude);
}

// ---------- Customer routes (suppliers are never exposed) ----------
app.post('/auth/firebase/bootstrap', async (req, res) => {
  const token = req.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'Missing Firebase ID token.' });
  if (!isFirebaseTokenForProject(token)) return res.status(401).json({ error: 'Invalid Firebase ID token.' });

  let firebaseAuth;
  try {
    firebaseAuth = getFirebaseAdminAuth();
  } catch (bootstrapError) {
    console.error('Firebase authentication configuration is unavailable.', bootstrapError instanceof Error ? bootstrapError.message : 'Unknown error');
    return res.status(503).json({ error: 'Firebase authentication is not available. Check the server configuration.' });
  }
  let firebaseUser: DecodedIdToken;
  try {
    firebaseUser = await firebaseAuth.verifyIdToken(token, true);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired Firebase token.' });
  }

  try {
    const identity = await findFirebaseIdentity(firebaseUser);
    const firebaseRecord = await firebaseAuth.getUser(firebaseUser.uid);
    const claims = firebaseRecord.customClaims ?? {};
    const requiresTokenRefresh = claims.role !== 'authenticated';
    if (requiresTokenRefresh) {
      await firebaseAuth.setCustomUserClaims(firebaseUser.uid, {
        ...claims,
        role: 'authenticated',
      });
    }
    return res.json({
      customer_id: identity.authUserId,
      requires_token_refresh: requiresTokenRefresh,
    });
  } catch (bootstrapError) {
    const message = bootstrapError instanceof Error ? bootstrapError.message : 'Could not configure the Firebase account.';
    console.error('Firebase account bootstrap failed.', message);
    const status = message.includes('different existing accounts') || message.includes('already has an account') ? 409 : 503;
    return res.status(status).json({ error: message });
  }
});

app.use(createMeRouter({
  db,
  requireUser,
  firebaseAuth: getFirebaseAdminAuth,
  webSessionSecret: process.env.WEB_SESSION_SECRET,
}));
app.use(createListsRouter({
  db,
  requireUser,
  onSharedListEdited: async ({ listId, listName, actorId, recipients }) => {
    const { data: actor } = await db.from('customer_profiles').select('full_name').eq('customer_id', actorId).maybeSingle();
    const who = (actor as { full_name?: string } | null)?.full_name?.trim() || 'Someone';
    const hour = new Date().toISOString().slice(0, 13);
    for (const recipient of recipients) {
      await notifyCustomer(recipient, {
        type: 'list_edited',
        subject: 'Shared list updated',
        body: `${who} edited "${listName}".`,
        link: `/list?list=${listId}`,
        data: { list_id: listId },
        // At most one alert per list per hour, however many edits.
        dedupeKey: `list:${listId}:${hour}`,
      });
    }
  },
}));
app.use(createNotificationsRouter({ db, requireUser }));
app.use(createPublicFormsRouter({ db, ipSalt: process.env.IP_HASH_SALT ?? SUPABASE_SECRET_KEY }));

/** Attaches the caller when a valid Supabase token is sent; anonymous requests continue unchanged. */
async function optionalSupabaseUser(req: AuthedRequest, _res: Response, next: NextFunction) {
  const token = req.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (token) {
    try {
      const { data } = await db.auth.getUser(token);
      if (data.user) {
        req.userId = data.user.id;
        req.isAnonymous = data.user.is_anonymous === true;
      }
    } catch {
      // Posting still works without an identity.
    }
  }
  next();
}

// Product photos: clean-up, checks and the open-licence photo finder (catalog staff only).
app.use(createPhotoRouter({
  onPhotosChanged: () => { photoExtrasAt = 0; },
  db,
  requireCatalog: requirePerm('catalog.manage') as unknown as express.RequestHandler,
  anthropic: process.env.ANTHROPIC_API_KEY ? new Anthropic() : null,
  model: process.env.PHOTO_FINDER_MODEL?.trim() || 'claude-opus-5-5',
}));

app.use(createOccasionsRouter({
  db,
  requireManager: requirePerm('settings.manage') as unknown as express.RequestHandler,
  userId: (req) => (req as AuthedRequest).userId,
}));

// eOffice (staff): intake, market runs, packing and the audited ledger.
// The Go, Python and Java services in eoffice/ are optional; without them the gateway does the work.
const eofficeUrls = {
  procurementUrl: process.env.EOFFICE_PROCUREMENT_URL?.trim() || undefined,
  intakeUrl: process.env.EOFFICE_INTAKE_URL?.trim() || undefined,
  ledgerUrl: process.env.EOFFICE_LEDGER_URL?.trim() || undefined,
};
if (process.env.NODE_ENV !== 'test') setTimeout(() => void probeEofficeServices(eofficeUrls), 3000).unref();
const eofficeServices = createEofficeServices({
  ...eofficeUrls,
  serviceKey: process.env.EOFFICE_SERVICE_KEY?.trim() || undefined,
  anthropic: process.env.ANTHROPIC_API_KEY ? new Anthropic() : null,
  intakeModel: process.env.EOFFICE_INTAKE_MODEL?.trim() || 'claude-opus-5-5',
});
app.use(createEofficeRouter({
  db,
  requireTeam: requirePerm() as unknown as express.RequestHandler,
  member: (req) => (req as AuthedRequest).member,
  services: eofficeServices,
  notifyOrder: (orderId, status) => notifyCustomerOrderStatus(orderId, status),
}));

// A ready-to-send text about one order (SMS, WhatsApp or copy), in the customer's language.
// Platform staff only: farm accounts never receive a customer's full contact details.
const orderMessageInput = z.object({
  kind: z.enum(ORDER_MESSAGE_KINDS).default('summary'),
  language: z.string().trim().max(24).optional(),
});
app.post('/admin/supplier-orders/:id/message', requirePerm('orders.view'), async (req: AuthedRequest, res: Response) => {
  const m = req.member!;
  if (m.supplier_id) return res.status(403).json({ error: 'Farm accounts cannot message customers directly.' });
  const parsed = orderMessageInput.safeParse(req.body ?? {});
  const id = z.string().uuid().safeParse(req.params.id);
  if (!parsed.success || !id.success) return res.status(400).json({ error: 'Choose a message and a language.' });
  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(m);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  let q = db.from('supplier_orders')
    .select('id, order_id, supplier_id, status, orders!supplier_orders_order_id_fkey(id, delivery_fee, delivery_speed_fee, discount, contact_name, contact_phone, recipient_name, recipient_phone, delivery_address), order_items!order_items_supplier_order_id_fkey(qty, unit_price, unit, products(name, unit))')
    .eq('id', id.data);
  if (allowedSupplierIds) q = q.in('supplier_id', allowedSupplierIds);
  const { data: row, error } = await q.maybeSingle();
  if (error) return res.status(500).json({ error: publicErrorMessage(error) });
  if (!row) return res.status(404).json({ error: 'Not found' });
  const order = (Array.isArray(row.orders) ? row.orders[0] : row.orders) as Record<string, unknown> | null;
  if (!order) return res.status(404).json({ error: 'Not found' });
  const recipient = typeof order.recipient_phone === 'string' && order.recipient_phone ? order : null;
  const name = String((recipient?.recipient_name as string) || order.contact_name || 'Customer');
  const phone = String((recipient?.recipient_phone as string) || order.contact_phone || '');
  const english = orderMessage({
    code: String(row.order_id).slice(0, 8).toUpperCase(),
    customer_name: name,
    status: String(row.status),
    area: String(order.delivery_address || 'your address').split(',')[0].trim() || 'your address',
    // orders.delivery_fee already includes the delivery speed fee.
    delivery_fee: Number(order.delivery_fee ?? 0),
    discount: Number(order.discount ?? 0),
    lines: ((row.order_items ?? []) as Record<string, any>[]).map((item) => ({
      name: String(item.products?.name ?? 'Item'),
      qty: Number(item.qty),
      unit: String(item.unit || item.products?.unit || ''),
      line_total: Math.round(Number(item.qty) * Number(item.unit_price)),
    })),
  }, parsed.data.kind);
  const language = languageCode(parsed.data.language) ?? 'en';
  const out = await eofficeServices.translate(english, language);
  console.info(`[admin] message prepared for order ${String(row.order_id).slice(0, 8)} by ${m.id} (${parsed.data.kind}, ${out.language})`);
  return res.json({ text: out.text, language: out.language, translated: out.translated, requested: language, phone });
});

app.use(createProductFeedbackRouter({
  db,
  optionalUser: optionalSupabaseUser,
  requireModerator: requirePerm('catalog.manage'),
  ipSalt: process.env.IP_HASH_SALT ?? SUPABASE_SECRET_KEY,
}));
app.use(createAssistantRouter({
  db,
  requireUser,
  // Saplaya Intelligence (standard, free): Gemini.
  standard: process.env.GEMINI_API_KEY?.trim()
    ? {
      apiKey: process.env.GEMINI_API_KEY.trim(),
      model: process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
      fallbackModels: process.env.GEMINI_FALLBACK_MODELS?.split(',').map((name) => name.trim()).filter(Boolean) ?? DEFAULT_GEMINI_FALLBACKS,
    }
    : null,
  // Saplaya Pro (paid pass): Claude. On when ANTHROPIC_API_KEY is set, unless ASSISTANT_PRO_ENABLED=false.
  client: process.env.ANTHROPIC_API_KEY ? sdkStreamingClient(new Anthropic()) : null,
  model: process.env.ASSISTANT_MODEL?.trim() || DEFAULT_ASSISTANT_MODEL,
  proEnabled: process.env.ASSISTANT_PRO_ENABLED !== 'false',
  shopApi: loopbackShopApi(`http://127.0.0.1:${PORT}`),
  access: {
    proUntil: (userId) => proUntil(db, userId),
    claim: (userId, voice, pro) => claimTurn(db, userId, voice, pro),
    claimImages: (userId, count, pro) => claimImages(db, userId, count, pro),
  },
}));
app.use(createProRouter({
  db,
  requireUser,
  provider: () => paymentGateway.get('pesapal'),
  publicApiBase,
  returnUrl: process.env.PRO_RETURN_URL?.trim() || 'https://www.saplaya.org/m/market',
}));
app.use(createPlansRouter({
  db,
  requireUser,
  notify: notifyCustomer,
  cronSecret: process.env.CRON_SECRET,
  extraCron: async () => ({ watch: await runProductWatch(db, notifyCustomer) }),
}));

app.get('/health', async (_req, res) => {
  const { error } = await db.from('storefront_products').select('id').limit(0);
  if (error) {
    console.error('Health check failed: Supabase storefront query is unavailable.', error);
    return res.status(503).json({ ok: false, service: 'saplaya-api', database: 'unavailable' });
  }
  res.json({ ok: true, service: 'saplaya-api', database: 'connected' });
});

app.post('/location/reverse-geocode', async (req, res) => {
  if (!GOOGLE_MAPS_API_KEY) {
    return res.status(503).json({ error: 'Location-name service is not configured.' });
  }
  const coordinates = z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }).safeParse(req.body);
  if (!coordinates.success) {
    return res.status(400).json({ error: 'Provide valid latitude and longitude coordinates.' });
  }

  try {
    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.searchParams.set('latlng', `${coordinates.data.lat},${coordinates.data.lng}`);
    url.searchParams.set('key', GOOGLE_MAPS_API_KEY);
    url.searchParams.set('language', 'en');
    const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!response.ok) {
      console.error('Google Maps reverse-geocoding request failed with HTTP status.', response.status);
      return res.status(503).json({ error: 'Location name is temporarily unavailable.' });
    }

    const payload: unknown = await response.json();
    const result = z.object({
      status: z.string(),
      results: z.array(z.object({
        address_components: z.array(z.object({
          long_name: z.string(),
          short_name: z.string(),
          types: z.array(z.string()),
        })),
      })),
    }).safeParse(payload);
    if (!result.success) {
      console.error('Google Maps returned an invalid reverse-geocoding response.');
      return res.status(503).json({ error: 'Location name is temporarily unavailable.' });
    }
    if (result.data.status === 'ZERO_RESULTS') {
      return res.status(404).json({ error: 'No named location was found for these coordinates.' });
    }
    if (result.data.status !== 'OK' || !result.data.results[0]) {
      console.error('Google Maps reverse-geocoding service returned status.', result.data.status);
      return res.status(503).json({ error: 'Location name is temporarily unavailable.' });
    }

    const components = result.data.results[0].address_components;
    const component = (type: string) => components.find((item) => item.types.includes(type));
    const neighborhood = component('neighborhood') ?? component('sublocality_level_1');
    const townOrCity = component('locality') ?? component('postal_town');
    const administrativeArea = component('administrative_area_level_2')
      ?? component('administrative_area_level_1');
    const country = component('country');
    const placeName = [...new Set([
      neighborhood?.long_name,
      townOrCity?.long_name ?? administrativeArea?.long_name,
      country?.long_name,
    ].filter((part): part is string => Boolean(part)))].join(', ');
    if (!placeName) {
      return res.status(404).json({ error: 'No named location was found for these coordinates.' });
    }

    res.set('Cache-Control', 'private, no-store');
    return res.json({
      place_name: placeName,
      country_name: country?.long_name ?? null,
      country_code: country?.short_name ?? null,
    });
  } catch (error) {
    console.error('Google Maps reverse-geocoding request failed.', error instanceof Error ? error.name : 'Unknown error');
    return res.status(503).json({ error: 'Location name is temporarily unavailable.' });
  }
});

/** Google Cloud Translation for searches in languages other than English and Swahili. Off without a key. */
const searchTranslator = process.env.GOOGLE_TRANSLATE_API_KEY?.trim()
  ? createGoogleTranslator({ apiKey: process.env.GOOGLE_TRANSLATE_API_KEY.trim() })
  : null;

/** Every live listing shoppers can buy (approved options from active farms), nearest farm first when located. */
async function loadStorefrontSelection(location: { lat: number; lng: number } | null, channel: SellerChannel | null = null) {
  const queryBatchSize = 500;
  const products: Array<Record<string, unknown> & {
    id: string; name: string; stock: number; supplier_id: string; catalog_product_id: string | null;
  }> = [];

  for (let offset = 0; ; offset += queryBatchSize) {
    const { data, error } = await db
      .from('products')
      .select('*')
      .eq('active', true)
      .gt('stock', 0)
      .order('name')
      .order('stock', { ascending: false })
      .order('id')
      .range(offset, offset + queryBatchSize - 1);
    if (error) return { error: publicErrorMessage(error) };
    products.push(...(data ?? []));
    if ((data?.length ?? 0) < queryBatchSize) break;
  }
  // Shoppers see online prices everywhere: lists, filters, sorting, Highlights.
  const pricing = await loadOnlinePricing();
  for (let index = 0; index < products.length; index += 1) products[index] = onlineRow(products[index], pricing);

  const supplierIds = [...new Set(products.map((product) => product.supplier_id))];
  const catalogIds = [...new Set(products.map((product) => product.catalog_product_id).filter((id): id is string => !!id))];
  const suppliers: { id: string; latitude: number | null; longitude: number | null; status: string; channel?: string; name?: string; market_name?: string | null; stall_number?: string | null }[] = [];
  const approvedCatalogIds = new Set<string>();
  const catalogById = new Map<string, CatalogVariantRow>();
  const lookupBatchSize = 100;
  for (let offset = 0; offset < Math.max(supplierIds.length, catalogIds.length); offset += lookupBatchSize) {
    const supplierBatch = supplierIds.slice(offset, offset + lookupBatchSize);
    const catalogBatch = catalogIds.slice(offset, offset + lookupBatchSize);
    const [{ data: supplierData, error: supplierError }, { data: catalogData, error: catalogError }] = await Promise.all([
      supplierBatch.length
        ? db.from('suppliers').select('id, latitude, longitude, status, channel, name, market_name, stall_number').in('id', supplierBatch)
        : Promise.resolve({ data: [], error: null }),
      catalogBatch.length
        ? db.from('catalog_products').select(VARIANT_COLUMNS).in('id', catalogBatch)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (supplierError || catalogError) {
      console.error('Could not load storefront suppliers or catalog approvals:', supplierError?.message ?? catalogError?.message);
      return { error: 'Could not load available products.' };
    }
    suppliers.push(...(supplierData ?? []));
    for (const item of (catalogData ?? []) as CatalogVariantRow[]) {
      catalogById.set(item.id, item);
      if (item.price_approved) approvedCatalogIds.add(item.id);
    }
  }
  const families = await activeFamilies();
  // Farm to door shows farm listings, Market to door shows market vendors; no channel shows both.
  const sellers = channel ? suppliers.filter((supplier) => (supplier.channel === 'market' ? 'market' : 'farm') === channel) : suppliers;
  const selectedProducts = selectStorefrontProducts(products, sellers, approvedCatalogIds, location);
  const sellerById = new Map(suppliers.map((supplier) => [supplier.id, supplier]));
  return { selectedProducts, catalogById, families, sellerById };
}

app.get('/products', async (req, res) => {
  const filtersSchema = z.object({
    q: z.string().trim().max(100).optional(),
    category: z.string().trim().max(100).optional(),
    minPrice: z.coerce.number().finite().nonnegative().optional(),
    maxPrice: z.coerce.number().finite().nonnegative().optional(),
    fresh: z.enum(['true', 'false']).optional(),
    sort: z.enum(['default', 'price_asc', 'price_desc', 'nearby']).optional(),
    channel: z.enum(['farm', 'market', 'all']).optional(),
  });
  const parsedFilters = filtersSchema.safeParse(req.query);
  if (!parsedFilters.success) return res.status(400).json({ error: 'Invalid product search filters.' });
  const filters = parsedFilters.data;
  if (filters.minPrice !== undefined && filters.maxPrice !== undefined && filters.minPrice > filters.maxPrice) {
    return res.status(400).json({ error: 'Minimum price cannot exceed maximum price.' });
  }
  const requestedPage = Number(req.query.page ?? 0);
  const requestedSize = Number(req.query.size ?? 20);
  const page = Number.isFinite(requestedPage) ? Math.max(0, Math.floor(requestedPage)) : 0;
  const size = Number.isFinite(requestedSize) ? Math.min(40, Math.max(1, Math.floor(requestedSize))) : 20;
  const hasLatitude = req.query.lat !== undefined;
  const hasLongitude = req.query.lng !== undefined;
  const latitude = Number(req.query.lat);
  const longitude = Number(req.query.lng);
  if (hasLatitude !== hasLongitude || (hasLatitude && (
    !Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
  ))) {
    return res.status(400).json({ error: 'Provide a valid latitude and longitude pair.' });
  }
  const hasCustomerLocation = hasLatitude && hasLongitude;
  if (filters.sort === 'nearby' && !hasCustomerLocation) {
    return res.status(400).json({ error: 'A location is required to sort by nearby farms.' });
  }
  const channel = filters.channel === 'farm' || filters.channel === 'market' ? filters.channel : null;
  const selection = await loadStorefrontSelection(hasCustomerLocation ? { lat: latitude, lng: longitude } : null, channel);
  if ('error' in selection) return res.status(500).json({ error: selection.error });
  const { selectedProducts, catalogById, families, sellerById } = selection;
  const categories = [...new Set(selectedProducts.map(({ product }) => product.category)
    .filter((category): category is string => typeof category === 'string' && category.trim().length > 0))]
    .sort((a, b) => a.localeCompare(b));
  const searchFilters = {
    category: filters.category,
    minPrice: filters.minPrice,
    maxPrice: filters.maxPrice,
    fresh: filters.fresh === 'true',
    sort: filters.sort,
  };
  let results = searchStorefrontProducts(selectedProducts, { ...searchFilters, query: filters.q });
  // "Apples" finds the Apple cabinet first, then every drawer in it, then anything else that matched.
  const matchedFamilies = filters.q ? families.filter((family) => familyMatchesQuery(family, filters.q!)) : [];
  const cabinets = matchedFamilies.flatMap((family) => {
    const drawers = selectedProducts.filter(({ product }) => product.catalog_product_id
      && catalogById.get(product.catalog_product_id)?.family_id === family.id);
    // A family with one option is just a product; no need for a separate card.
    if (drawers.length < 2) return [];
    const cheapest = drawers.reduce((best, current) => (Number(current.product.retail_price) < Number(best.product.retail_price) ? current : best));
    return [{
      id: family.id,
      name: family.name,
      // Shoppers see English names only; local names stay in search.
      local_name: null,
      category: family.category ?? null,
      image_url: visiblePhoto(family.image_url) ?? drawers.map(({ product }) => visiblePhoto(product.image_url as string | null)).find(Boolean) ?? null,
      drawer_count: drawers.length,
      price_from: Number(cheapest.product.retail_price),
      price_from_unit: String(cheapest.product.unit),
      drawers,
    }];
  });
  if (cabinets.length) {
    const drawerListings = searchStorefrontProducts(cabinets.flatMap((cabinet) => cabinet.drawers), searchFilters);
    const seen = new Set(drawerListings.map(({ product }) => product.id));
    results = [...drawerListings, ...results.filter(({ product }) => !seen.has(product.id))];
  }
  let interpretation: SearchInterpretation | null = null;
  if (filters.q && results.length === 0) {
    // Nothing matched as typed: try the shopper's words in Swahili or, through Google, any language.
    const interpreted = await interpretSearch(
      filters.q,
      (term) => searchStorefrontProducts(selectedProducts, { ...searchFilters, query: term }),
      searchTranslator,
      (listing) => String(listing.product.id),
    );
    results = searchStorefrontProducts(interpreted.results, searchFilters);
    interpretation = interpreted.interpretation;
  }
  const variantOf = (product: { catalog_product_id: string | null }) => {
    const row = product.catalog_product_id ? catalogById.get(product.catalog_product_id) : undefined;
    return publicVariant(row, row?.family_id ? families.find((family) => family.id === row.family_id) : null);
  };
  const rates = await loadPackageRates();
  const items = results.slice(page * size, (page + 1) * size)
    .map(({ product, distance }) => ({
      ...storefrontItem(product, distance, variantOf(product), rates),
      seller: publicSeller(sellerById.get(product.supplier_id)),
    }));
  // Sidebar facts for the Market page: counts per category and the retail price range, across
  // every listed product (not only this page), so the filters describe the whole catalog.
  // A product family is one product to shoppers, however many options it has.
  const productKey = (product: { id: string; catalog_product_id: string | null }) => {
    const familyId = product.catalog_product_id ? catalogById.get(product.catalog_product_id)?.family_id : null;
    return familyId ? `family:${familyId}` : `id:${product.id}`;
  };
  const categoryCounts: Record<string, number> = {};
  const counted = new Set<string>();
  let lowestPrice = Infinity;
  let highestPrice = 0;
  for (const { product } of selectedProducts) {
    const category = typeof product.category === 'string' ? product.category.trim() : '';
    const key = `${category}|${productKey(product)}`;
    if (category && !counted.has(key)) {
      counted.add(key);
      categoryCounts[category] = (categoryCounts[category] ?? 0) + 1;
    }
    const price = Number(product.retail_price);
    if (Number.isFinite(price) && price > 0) {
      lowestPrice = Math.min(lowestPrice, price);
      highestPrice = Math.max(highestPrice, price);
    }
  }
  res.json({
    items,
    hasMore: results.length > (page + 1) * size,
    categories,
    category_counts: categoryCounts,
    price_range: highestPrice > 0 ? { min: lowestPrice, max: highestPrice } : null,
    total: new Set(results.map(({ product }) => productKey(product))).size,
    interpretation,
    families: cabinets.map(({ drawers: _drawers, ...cabinet }) => cabinet),
  });
});

/** What shoppers see about who sells a listing: the channel, and for market vendors their stall. */
function publicSeller(supplier: { channel?: string; name?: string; market_name?: string | null; stall_number?: string | null } | undefined) {
  if (!supplier) return null;
  if (supplier.channel !== 'market') return { channel: 'farm' as const, name: null, market: null, stall: null };
  return { channel: 'market' as const, name: supplier.name ?? null, market: supplier.market_name ?? null, stall: supplier.stall_number ?? null };
}

/** The signed-in shopper behind an optional bearer token, or null. Never rejects the request. */
async function optionalUserId(req: Request): Promise<string | null> {
  const token = req.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token || isFirebaseTokenForProject(token)) return null;
  const { data, error } = await db.auth.getUser(token).catch(() => ({ data: { user: null }, error: true }));
  return !error && data.user ? data.user.id : null;
}

/** Order lines placed since a date (cancelled orders left out), optionally for one shopper. */
async function recentOrderLines(sinceDays: number, customerId?: string): Promise<OrderedLine[]> {
  let query = db.from('orders').select('id').neq('status', 'cancelled')
    .gte('created_at', new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000).toISOString())
    .order('created_at', { ascending: false }).limit(customerId ? 60 : 500);
  if (customerId) query = query.eq('customer_id', customerId);
  const { data: orders, error } = await query;
  if (error) throw new Error(error.message);
  const ids = (orders ?? []).map((order) => order.id as string);
  const lines: OrderedLine[] = [];
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data, error: linesError } = await db.from('order_items').select('order_id, product_id, qty').in('order_id', ids.slice(offset, offset + 100));
    if (linesError) throw new Error(linesError.message);
    lines.push(...((data ?? []) as OrderedLine[]));
  }
  return lines;
}

/** Product family of each ordered listing (old listings included), for ranking by family. */
async function familyKeysFor(productIds: string[], known: Map<string, string>) {
  const keys = new Map(known);
  const unknown = [...new Set(productIds.filter((id) => !keys.has(id)))];
  for (let offset = 0; offset < unknown.length; offset += 100) {
    const { data: listings } = await db.from('products').select('id, catalog_product_id').in('id', unknown.slice(offset, offset + 100));
    const catalogIds = [...new Set((listings ?? []).map((row) => row.catalog_product_id).filter((id): id is string => typeof id === 'string'))];
    const { data: catalog } = catalogIds.length ? await db.from('catalog_products').select('id, family_id').in('id', catalogIds) : { data: [] };
    const familyOf = new Map((catalog ?? []).map((row) => [row.id as string, row.family_id as string | null]));
    for (const row of listings ?? []) {
      const family = row.catalog_product_id ? familyOf.get(row.catalog_product_id) : null;
      keys.set(row.id as string, family ?? `id:${row.id}`);
    }
  }
  return (productId: string) => keys.get(productId) ?? null;
}

/**
 * The Highlights page: Recommended and Special for you (staff picks), Combos, Trending (what
 * people order most), Picked for you (from the shopper's own orders) and Budget basics
 * (Essential packaging and Grade C first).
 */
/** The Market's listings in the shape Highlights and the meal planner use, and the storefront card for each. */
async function highlightListings(selection: Exclude<Awaited<ReturnType<typeof loadStorefrontSelection>>, { error: string }>) {
  const { selectedProducts, catalogById, families } = selection;
  const familyById = new Map(families.map((family) => [family.id, family]));
  const rates = await loadPackageRates();
  const byId = new Map(selectedProducts.map((entry) => [entry.product.id, entry]));
  const listings: HighlightListing[] = selectedProducts.map(({ product }) => {
    const row = product.catalog_product_id ? catalogById.get(product.catalog_product_id) : undefined;
    const family = row?.family_id ? familyById.get(row.family_id) : undefined;
    return {
      id: product.id,
      name: englishName(product.name),
      familyId: family?.id ?? null,
      familyName: family?.name ?? null,
      category: typeof product.category === 'string' ? product.category : '',
      unit: String(product.unit ?? ''),
      price: Number(product.retail_price),
      stock: Number(product.stock),
      grade: (row?.grade as HighlightListing['grade']) ?? null,
      tier: (row?.tier as HighlightListing['tier']) ?? null,
      harvestedAt: typeof product.harvested_at === 'string' ? product.harvested_at : null,
    };
  });
  const item = (listing: HighlightListing) => {
    const { product, distance } = byId.get(listing.id)!;
    const row = product.catalog_product_id ? catalogById.get(product.catalog_product_id) : undefined;
    return storefrontItem(product, distance, publicVariant(row, row?.family_id ? familyById.get(row.family_id) : null), rates);
  };
  return { listings, item };
}

const mealPlanLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, perKey: 8, global: 400 });

/** Meal ideas and a shopping list from the shopper's budget, kitchen tools and tastes (Saplaya Intelligence). */
app.post('/highlights/plan', async (req, res) => {
  const parsed = mealPlanInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a budget, then try again.' });
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return res.status(503).json({ error: 'Meal ideas are not available right now. You can still fill your budget.' });
  const limit = mealPlanLimiter(`plan:${clientIp(req)}`);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfter));
    return res.status(429).json({ error: 'You have asked for a lot of plans. Please try again in a few minutes.' });
  }
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const location = req.query.lat !== undefined && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  const selection = await loadStorefrontSelection(location);
  if ('error' in selection) return res.status(500).json({ error: selection.error });
  const { listings, item } = await highlightListings(selection);
  const candidates = planCandidates(listings);
  if (!candidates.length) return res.status(503).json({ error: 'No products are available right now.' });
  try {
    const models = [process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL, ...(process.env.GEMINI_FALLBACK_MODELS?.split(',').map((name) => name.trim()).filter(Boolean) ?? DEFAULT_GEMINI_FALLBACKS)];
    const raw = await geminiJson({ apiKey, models, prompt: mealPlanPrompt(parsed.data, candidates), schema: MEAL_PLAN_SCHEMA });
    const plan = finishPlan(raw, candidates, parsed.data.budget);
    if (!plan) return res.status(502).json({ error: 'Saplaya could not make a plan this time. Please try again.' });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      meals: plan.meals,
      note: plan.note,
      total: plan.total,
      budget: parsed.data.budget,
      lines: plan.lines.map((line) => ({ qty: line.qty, total: line.total, product: item(line.listing) })),
    });
  } catch (error) {
    console.error('Meal plan failed:', error instanceof Error ? error.message : error);
    return res.status(502).json({ error: 'Saplaya could not make a plan this time. Please try again.' });
  }
});

app.get('/highlights', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const location = req.query.lat !== undefined && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  const [selection, userId, picks, combos] = await Promise.all([
    loadStorefrontSelection(location),
    optionalUserId(req),
    db.from('highlight_picks').select('section, match').eq('active', true).order('position').order('created_at'),
    db.from('highlight_combos').select('id, name, description, items').eq('active', true).order('position').order('created_at'),
  ]);
  if ('error' in selection) return res.status(500).json({ error: selection.error });
  const { listings, item } = await highlightListings(selection);
  if (picks.error) console.error('Could not load highlight picks:', picks.error.message);
  if (combos.error) console.error('Could not load highlight combos:', combos.error.message);
  const matches = (section: string) => (picks.data ?? []).filter((pick) => pick.section === section).map((pick) => String(pick.match));
  const recommended = resolvePicks(matches('recommended'), listings);
  const special = resolvePicks(matches('special'), listings);
  const best = bestByGroup(listings);
  const known = new Map(listings.map((listing) => [listing.id, groupKey(listing)]));

  let trending: HighlightListing[] = [];
  let picked: HighlightListing[] = [];
  try {
    const lines = await recentOrderLines(90);
    const keyOf = await familyKeysFor(lines.map((line) => line.product_id), known);
    trending = rankByOrders(lines, keyOf).flatMap((key) => best.get(key) ?? []).slice(0, 16);
    if (userId) {
      const mine = await recentOrderLines(365, userId);
      const myKeyOf = await familyKeysFor(mine.map((line) => line.product_id), known);
      const again = rankByOrders(mine, myKeyOf).flatMap((key) => best.get(key) ?? []);
      const categories = new Set(again.map((listing) => listing.category));
      picked = topUp(again, trending.filter((listing) => categories.has(listing.category)), 16);
    }
  } catch (error) {
    console.error('Could not rank highlights by orders:', error instanceof Error ? error.message : error);
  }
  trending = topUp(trending, recommended, 12);
  // Without order history: the freshest harvests, then the specials.
  if (!picked.length) {
    const freshest = [...best.values()].sort((a, b) => Date.parse(b.harvestedAt ?? '') - Date.parse(a.harvestedAt ?? '') || a.price - b.price);
    picked = topUp(freshest.slice(0, 8), special, 12);
  }

  const sections = [
    { id: 'recommended', title: 'Recommended', subtitle: 'Kitchen staples at fair prices', listings: recommended },
    { id: 'special', title: 'Special for you', subtitle: 'Fresh and a little different', listings: special },
    { id: 'trending', title: 'Trending', subtitle: 'What people order most', listings: trending },
    { id: 'picked', title: 'Picked for you', subtitle: userId ? 'Based on your orders' : 'Freshest today', listings: picked },
    { id: 'budget', title: 'Budget basics', subtitle: 'Essential packaging and Grade C first', listings: budgetBasics(listings, matches('recommended')) },
  ];
  // Every option of each family shown, so a card can switch between them like on the Market.
  const shownFamilies = new Set(sections.flatMap((section) => section.listings.flatMap((listing) => listing.familyId ?? [])));
  const drawers: Record<string, ReturnType<typeof item>[]> = {};
  for (const listing of listings) {
    if (!listing.familyId || !shownFamilies.has(listing.familyId)) continue;
    (drawers[listing.familyId] ??= []).push(item(listing));
  }
  for (const key of Object.keys(drawers)) if (drawers[key].length < 2) delete drawers[key];

  res.setHeader('Cache-Control', userId ? 'private, no-store' : 'public, max-age=60');
  res.json({
    drawers,
    sections: sections.map(({ listings: shown, ...section }) => ({ ...section, items: shown.map(item) })),
    combos: (combos.data ?? []).flatMap((combo) => {
      const built = buildCombo(comboItems(combo.items), listings);
      return built ? [{
        id: combo.id,
        name: combo.name,
        description: combo.description ?? null,
        total: built.total,
        lines: built.lines.map((line) => ({ qty: line.qty, total: line.total, product: item(line.listing) })),
      }] : [];
    }),
  });
});

const highlightMatch = z.string().trim().min(1).max(80);
const comboInput = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200).nullable().default(null),
  items: z.array(z.object({ match: highlightMatch, qty: z.number().positive().max(1000) })).min(2).max(20),
  position: z.number().int().min(0).max(1000).default(0),
  active: z.boolean().default(true),
});

app.get('/admin/highlights', requirePerm('catalog.manage'), async (_req: AuthedRequest, res: Response) => {
  const [picks, combos] = await Promise.all([
    db.from('highlight_picks').select('id, section, match, position, active').order('section').order('position'),
    db.from('highlight_combos').select('id, name, description, items, position, active').order('position').order('created_at'),
  ]);
  if (picks.error || combos.error) return res.status(500).json({ error: 'Could not load highlights.' });
  res.json({ picks: picks.data ?? [], combos: combos.data ?? [] });
});

/** Sets the products of a section, in order. Products taken off are switched off, not deleted. */
app.put('/admin/highlights/picks/:section', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const section = z.enum(['recommended', 'special']).safeParse(req.params.section);
  const body = z.object({ matches: z.array(highlightMatch).max(40) }).safeParse(req.body);
  if (!section.success || !body.success) return res.status(400).json({ error: 'Choose up to 40 products.' });
  const seen = new Set<string>();
  const matches = body.data.matches.filter((match) => !seen.has(match.toLowerCase()) && seen.add(match.toLowerCase()));
  const now = new Date().toISOString();
  const { data: existing, error: loadError } = await db.from('highlight_picks').select('id, match').eq('section', section.data);
  if (loadError) return res.status(500).json({ error: 'Could not save highlights.' });
  const kept = new Set(matches.map((match) => match.toLowerCase()));
  const off = (existing ?? []).filter((row) => !kept.has(String(row.match).toLowerCase())).map((row) => row.id as string);
  const rows = matches.map((match, index) => {
    const current = (existing ?? []).find((row) => String(row.match).toLowerCase() === match.toLowerCase());
    return { ...(current ? { id: current.id } : {}), section: section.data, match: current?.match ?? match, position: index + 1, active: true, updated_at: now };
  });
  const [saved, hidden] = await Promise.all([
    rows.length ? db.from('highlight_picks').upsert(rows) : Promise.resolve({ error: null }),
    off.length ? db.from('highlight_picks').update({ active: false, updated_at: now }).in('id', off) : Promise.resolve({ error: null }),
  ]);
  if (saved.error || hidden.error) return res.status(500).json({ error: 'Could not save highlights.' });
  res.json({ saved: true });
});

app.post('/admin/highlights/combos', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = comboInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'A combo needs a name and at least two products.' });
  const { data, error } = await db.from('highlight_combos').insert(parsed.data).select('id').single();
  if (error) return res.status(500).json({ error: 'Could not save the combo.' });
  res.status(201).json(data);
});

app.patch('/admin/highlights/combos/:id', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = comboInput.partial().safeParse(req.body);
  if (!id.success || !parsed.success) return res.status(400).json({ error: 'A combo needs a name and at least two products.' });
  const { data, error } = await db.from('highlight_combos').update({ ...parsed.data, updated_at: new Date().toISOString() }).eq('id', id.data).select('id').maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not save the combo.' });
  if (!data) return res.status(404).json({ error: 'Combo not found.' });
  res.json(data);
});

app.delete('/admin/highlights/combos/:id', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Combo not found.' });
  const { data, error } = await db.from('highlight_combos').delete().eq('id', id.data).select('id').maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not delete the combo.' });
  if (!data) return res.status(404).json({ error: 'Combo not found.' });
  res.json({ ok: true });
});

/** Today's listings as Highlights sees them, without a shopper location. */
async function adminHighlightListings() {
  const selection = await loadStorefrontSelection(null);
  if ('error' in selection) throw new Error(selection.error);
  return highlightListings(selection);
}

/** A combo as shoppers would see it right now, with the items that would be left out. */
function comboPreview(items: ComboItem[], listings: HighlightListing[], item: (listing: HighlightListing) => { image_url?: string | null }) {
  const built = buildCombo(items, listings);
  const missing = items.filter((entry) => !matchPick(entry.match, listings)).map((entry) => entry.match);
  return {
    shown: Boolean(built),
    total: built?.total ?? 0,
    missing,
    main_missing: items.length > 0 && !matchPick(items[0].match, listings),
    lines: (built?.lines ?? []).map((line) => ({ name: line.listing.name, qty: line.qty, unit: line.listing.unit, total: line.total, image_url: item(line.listing).image_url ?? null })),
  };
}

/** Everything staff can feature, with photo, price and stock, for the pickers. */
app.get('/admin/highlights/options', requirePerm('catalog.manage'), async (_req: AuthedRequest, res: Response) => {
  try {
    const { listings, item } = await adminHighlightListings();
    const byId = new Map(listings.map((listing) => [listing.id, listing]));
    res.json(pickOptions(listings).map(({ listingId, ...option }) => ({ ...option, image_url: byId.has(listingId) ? item(byId.get(listingId)!).image_url ?? null : null })));
  } catch (error) {
    console.error('Highlight options failed:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Could not load products.' });
  }
});

/** Live price and contents of combos being edited. */
app.post('/admin/highlights/preview', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({ combos: z.array(z.array(z.object({ match: highlightMatch, qty: z.number().positive().max(1000) })).max(20)).max(40) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Could not read the combos.' });
  try {
    const { listings, item } = await adminHighlightListings();
    res.json({ combos: parsed.data.combos.map((items) => comboPreview(items, listings, item)) });
  } catch (error) {
    console.error('Highlight preview failed:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Could not price the combos.' });
  }
});

/** Ready meal combos for a household size, and starting lists for the two pick sections. */
app.get('/admin/highlights/suggestions', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const people = z.coerce.number().int().min(1).max(50).catch(4).parse(req.query.people ?? 4);
  try {
    const { listings, item } = await adminHighlightListings();
    res.json({
      people,
      meals: suggestMeals(people, listings).map((meal) => ({ ...meal, preview: comboPreview(meal.items, listings, item) })),
      picks: suggestPicks(listings),
    });
  } catch (error) {
    console.error('Highlight suggestions failed:', error instanceof Error ? error.message : error);
    res.status(500).json({ error: 'Could not make suggestions.' });
  }
});

/** One storefront listing as shoppers see it (no farm or confidential price fields). */
let packageRates: { value: PackagePercentages; at: number } | null = null;
/** Each product family's own Classic / Premium percentages, refreshed with the platform ones. */
let familyPackageRates = new Map<string, Partial<PackagePercentages>>();
/** Package percentages for pricing, cached for a minute. Never sent to shoppers as percentages. */
type PhotoCredit = { source: string; title: string | null; author: string | null; license: string; license_url: string | null; page_url: string };
/** Photos of each family's options (with their colour), so an option without a photo can show a real sibling's. */
let familyPhotos = new Map<string, { color: string | null; image_url: string }[]>();
/** Credits for photos taken from open libraries, by photo address. */
let photoCredits = new Map<string, PhotoCredit>();
/** Photos an administrator hid because they show the wrong product. */
let hiddenPhotos = new Set<string>();
/** The photo address, or null when it is hidden from the shop. */
function visiblePhoto(url: string | null | undefined): string | null {
  return url && !hiddenPhotos.has(url) ? url : null;
}
/** How each photo sits on the card ('fill' edge to edge, or 'white'), by photo address. */
let photoFits = new Map<string, { fit: PhotoFit; box: PhotoFrame | null }>();

let photoExtrasAt = 0;

async function loadPhotoExtras() {
  if (Date.now() - photoExtrasAt < 5 * 60_000) return;
  photoExtrasAt = Date.now();
  const [options, credits, checks, choices] = await Promise.all([
    db.from('catalog_products').select('family_id, color, image_url').eq('price_approved', true).not('image_url', 'is', null).not('family_id', 'is', null),
    db.from('photo_credits').select('image_url, source, title, author, license, license_url, page_url'),
    db.from('photo_checks').select('image_url, width, height, white_border, content'),
    db.from('photo_display').select('image_url, fit, hidden'),
  ]);
  if (checks.error || choices.error) console.error('Could not load photo fits:', (checks.error ?? choices.error)!.message);
  else {
    const chosen = new Map((choices.data ?? []).map((row) => [row.image_url as string, row.fit as PhotoFitChoice]));
    hiddenPhotos = new Set((choices.data ?? []).filter((row) => row.hidden === true).map((row) => row.image_url as string));
    const next = new Map<string, { fit: PhotoFit; box: PhotoFrame | null }>();
    for (const row of checks.data ?? []) {
      const fit = photoFit(row as { white_border: number; content: PhotoBox | null }, chosen.get(row.image_url as string));
      next.set(row.image_url as string, { fit, box: photoFrame(row as { width: number; height: number; content: PhotoBox | null }, fit) });
    }
    for (const [url, fit] of chosen) if (!next.has(url)) next.set(url, { fit: photoFit(null, fit), box: null });
    photoFits = next;
  }
  if (options.error) console.error('Could not load family photos:', options.error.message);
  else {
    const next = new Map<string, { color: string | null; image_url: string }[]>();
    for (const row of options.data ?? []) {
      if (hiddenPhotos.has(row.image_url as string)) continue;
      const list = next.get(row.family_id as string) ?? [];
      list.push({ color: (row.color as string | null) ?? null, image_url: row.image_url as string });
      next.set(row.family_id as string, list);
    }
    familyPhotos = next;
  }
  if (credits.error) console.error('Could not load photo credits:', credits.error.message);
  else photoCredits = new Map((credits.data ?? []).map(({ image_url, ...credit }) => [image_url as string, credit as PhotoCredit]));
}

/**
 * A real photo for an option that has none: a sibling of the same colour, or any sibling when
 * the option has no colour. Never a stock picture, and never a photo of another colour.
 */
function familyPhotoFor(variant: { family?: { id: string } | null; color?: string | null } | null | undefined): string | null {
  const list = variant?.family ? familyPhotos.get(variant.family.id) : undefined;
  if (!list?.length) return null;
  const color = variant?.color ?? null;
  return list.find((photo) => photo.color === color)?.image_url ?? (color ? null : list[0].image_url);
}

async function loadPackageRates(): Promise<PackagePercentages> {
  await loadPhotoExtras().catch((error) => console.error('Could not load photo details:', error instanceof Error ? error.message : 'Unknown error'));
  if (packageRates && Date.now() - packageRates.at < 60_000) return packageRates.value;
  const [{ data, error }, families] = await Promise.all([
    db.from('platform_settings').select('package_percentages').eq('id', 'primary').maybeSingle(),
    db.from('product_families').select('id, package_percentages').not('package_percentages', 'is', null),
  ]);
  if (error) {
    console.error('Could not load package pricing:', error.message);
    return packageRates?.value ?? DEFAULT_PACKAGE_PERCENTAGES;
  }
  if (families.error) console.error('Could not load product package pricing:', families.error.message);
  else familyPackageRates = new Map((families.data ?? []).map((family) => [family.id as string, packageOverridesFrom(family.package_percentages)]));
  packageRates = { value: packagePercentagesFrom(data?.package_percentages), at: Date.now() };
  return packageRates.value;
}

/**
 * Package percentages per listing for checkout: the platform ones with each product family's
 * own on top. Only looked up when a line asks for Classic or Premium.
 */
async function packageRatesByProduct(items: { package?: string }[], productIds: string[], base: PackagePercentages) {
  const plain = () => base;
  if (!items.some((item) => item.package === 'classic' || item.package === 'premium') || !productIds.length) return plain;
  const listings = await db.from('products').select('id, catalog_product_id').in('id', [...new Set(productIds)]);
  const catalogIds = [...new Set((listings.data ?? []).map((row) => row.catalog_product_id).filter((id): id is string => typeof id === 'string'))];
  const catalog = catalogIds.length ? await db.from('catalog_products').select('id, family_id').in('id', catalogIds) : { data: [], error: null };
  const familyIds = [...new Set((catalog.data ?? []).map((row) => row.family_id).filter((id): id is string => typeof id === 'string'))];
  const families = familyIds.length ? await db.from('product_families').select('id, package_percentages').in('id', familyIds) : { data: [], error: null };
  if (listings.error || catalog.error || families.error) {
    throw new Error(listings.error?.message ?? catalog.error?.message ?? families.error?.message ?? 'Package pricing lookup failed.');
  }
  const familyOf = new Map((catalog.data ?? []).map((row) => [row.id as string, row.family_id as string | null]));
  const overrides = new Map((families.data ?? []).map((row) => [row.id as string, packageOverridesFrom(row.package_percentages)]));
  const byProduct = new Map((listings.data ?? []).map((row) => {
    const family = row.catalog_product_id ? familyOf.get(row.catalog_product_id) : null;
    return [row.id as string, withPackageOverrides(base, family ? overrides.get(family) : null)];
  }));
  return (productId: string) => byProduct.get(productId) ?? base;
}

/**
 * Online pricing (markup, season, offer, rounding) as stored in platform_settings, cached for
 * 30 seconds. Saving it in admin refreshes the cache at once.
 */
let onlinePricingCache: { value: OnlinePricing; at: number } | null = null;
async function loadOnlinePricing(force = false): Promise<OnlinePricing> {
  if (!force && onlinePricingCache && Date.now() - onlinePricingCache.at < 30_000) return onlinePricingCache.value;
  const { data, error } = await db.from('platform_settings').select('online_pricing').eq('id', 'primary').maybeSingle();
  if (error || !data) {
    console.error('Could not load online pricing:', error?.message ?? 'Settings are not initialized.');
    return onlinePricingCache?.value ?? DEFAULT_ONLINE_PRICING;
  }
  onlinePricingCache = { value: onlinePricingFrom(data.online_pricing), at: Date.now() };
  return onlinePricingCache.value;
}
const currentOnlinePricing = () => onlinePricingCache?.value ?? DEFAULT_ONLINE_PRICING;
usePlanPricing((row) => onlineRow(row));

/** Team-placed orders (admin assist, admin orders) sell at store prices; shoppers at online prices. */
const priceChannelFor = (req: Request): PriceChannel => (req.path.startsWith('/admin/') ? 'office' : 'online');

/**
 * A listing as shoppers see it: every tier at its online price. The store prices stay on the
 * row (store_*) for package prices, which are marked up after the package percentage, exactly
 * like the database does it.
 */
function onlineRow<T extends Record<string, any>>(product: T, pricing = currentOnlinePricing()): T {
  if (product.store_retail_price !== undefined) return product;
  const category = typeof product.category === 'string' ? product.category : null;
  const online = (value: unknown) => {
    const price = Number(value);
    return Number.isFinite(price) && price > 0 ? onlineUnitPrice(price, pricing, category) : value;
  };
  const was = Number(product.retail_price) > 0 ? priceBeforeOffer(Number(product.retail_price), pricing, category) : null;
  return {
    ...product,
    store_retail_price: product.retail_price,
    store_wholesale_price: product.wholesale_price,
    retail_price: online(product.retail_price),
    wholesale_price: online(product.wholesale_price),
    ...('bulk_price' in product ? { bulk_price: product.bulk_price == null ? null : online(product.bulk_price) } : {}),
    ...('mega_bulk_price' in product ? { mega_bulk_price: product.mega_bulk_price == null ? null : online(product.mega_bulk_price) } : {}),
    price_before_offer: was,
  };
}

/** Unit prices for the Classic and Premium packages at the public price tiers. */
function packagePrices(product: Record<string, any>, rates: PackagePercentages) {
  const pricing = currentOnlinePricing();
  const category = typeof product.category === 'string' ? product.category : null;
  const online = (value: number | null) => (value === null || product.store_retail_price === undefined ? value : onlineUnitPrice(value, pricing, category));
  const at = (pkg: 'classic' | 'premium') => ({
    retail: online(packageUnitPrice(Number(product.store_retail_price ?? product.retail_price), pkg, rates)),
    wholesale: online(packageUnitPrice(Number(product.store_wholesale_price ?? product.wholesale_price), pkg, rates)),
  });
  return { classic: at('classic'), premium: at('premium') };
}

/**
 * image_fit, and image_frame when the card should zoom: the picture inside its padding (fill)
 * or a small product on white (white).
 */
function photoDisplay(url: string | null | undefined) {
  const display = url ? photoFits.get(url) : undefined;
  if (!display) return { image_fit: 'white' as const };
  return { image_fit: display.fit, ...(display.box ? { image_frame: display.box } : {}) };
}

function storefrontItem(product: Record<string, any>, distance: number | null, variant: ReturnType<typeof publicVariant>, rates: PackagePercentages = packageRates?.value ?? DEFAULT_PACKAGE_PERCENTAGES) {
  return {
    id: product.id,
    // Only the product's name ("Apple"); class, grade, colour and the rest travel in variant.
    name: displayName(englishName(product.name), variant),
    category: product.category ?? '',
    unit: product.unit,
    retail_price: product.retail_price,
    wholesale_price: product.wholesale_price,
    wholesale_min_qty: product.wholesale_min_qty,
    ...publicTierPrices(),
    stock: product.stock,
    image_url: visiblePhoto(product.image_url) ?? familyPhotoFor(variant),
    /** Who made the photo and its licence, when it came from an open photo library. */
    image_credit: photoCredits.get(visiblePhoto(product.image_url) ?? familyPhotoFor(variant) ?? '') ?? null,
    /** 'fill': the photo has its own background and covers the card. 'white': the whole product on white. */
    ...photoDisplay(visiblePhoto(product.image_url) ?? familyPhotoFor(variant)),
    harvested_at: product.harvested_at,
    updated_at: product.updated_at,
    /** Online price before a running offer, for a struck-through "was" price; null without an offer. */
    price_before_offer: product.price_before_offer ?? null,
    farm_distance_km: distance === null ? null : Number(distance.toFixed(2)),
    package_prices: packagePrices(product, withPackageOverrides(rates, variant?.family ? familyPackageRates.get(variant.family.id) : null)),
    ...(variant ? { variant } : {}),
  };
}

async function activeFamilies(): Promise<FamilyRow[]> {
  const { data, error } = await db.from('product_families')
    .select('id, name, local_name, category, description, image_url')
    .eq('active', true)
    .order('name');
  if (error) {
    // Families only add grouping; the market keeps working without them.
    console.error('Could not load product families:', error.message);
    return [];
  }
  return data ?? [];
}

/** A cabinet and its drawers: every live listing of every catalog product in the family. */
app.get('/families/:id', async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: 'Product not found.' });
  const lat = req.query.lat === undefined ? null : Number(req.query.lat);
  const lng = req.query.lng === undefined ? null : Number(req.query.lng);
  const location = lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  const { data: family, error: familyError } = await db.from('product_families')
    .select('id, name, local_name, category, description, image_url')
    .eq('id', id.data).eq('active', true).maybeSingle();
  if (familyError) {
    console.error('Could not load a product family:', familyError.message);
    return res.status(500).json({ error: 'Could not load this product.' });
  }
  if (!family) return res.status(404).json({ error: 'Product not found.' });
  const { data: catalogRows, error: catalogError } = await db.from('catalog_products')
    .select(VARIANT_COLUMNS).eq('family_id', family.id).eq('price_approved', true);
  if (catalogError) {
    console.error('Could not load family drawers:', catalogError.message);
    return res.status(500).json({ error: 'Could not load this product.' });
  }
  const rows = (catalogRows ?? []) as CatalogVariantRow[];
  const publicFamily = { ...family, local_name: null };
  if (!rows.length) return res.json({ family: publicFamily, drawers: [] });
  const { data: listings, error: listingError } = await db.from('products')
    .select('*').eq('active', true).gt('stock', 0).in('catalog_product_id', rows.map((row) => row.id));
  if (listingError) {
    console.error('Could not load family listings:', listingError.message);
    return res.status(500).json({ error: 'Could not load this product.' });
  }
  const supplierIds = [...new Set((listings ?? []).map((listing) => listing.supplier_id))];
  const { data: suppliers, error: supplierError } = supplierIds.length
    ? await db.from('suppliers').select('id, latitude, longitude, status').in('id', supplierIds)
    : { data: [], error: null };
  if (supplierError) {
    console.error('Could not load family farms:', supplierError.message);
    return res.status(500).json({ error: 'Could not load this product.' });
  }
  const pricing = await loadOnlinePricing();
  const selected = selectStorefrontProducts((listings ?? []).map((listing) => onlineRow(listing, pricing)), suppliers ?? [], new Set(rows.map((row) => row.id)), location);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const rates = await loadPackageRates();
  const drawers = selected.map(({ product, distance }) => storefrontItem(product, distance, publicVariant(byId.get(product.catalog_product_id!), family), rates));
  res.set('Cache-Control', 'public, max-age=60');
  return res.json({ family: publicFamily, drawers });
});

/**
 * Checks each basket line against its drawer's minimum order and the tier minimum value.
 * Lines are the products that will actually be ordered, with their final unit prices.
 */
async function basketMinimumProblem(lines: { product_id: string; qty: number; unit_price: number }[]): Promise<string | null | Error> {
  if (!lines.length) return null;
  const { data: products, error } = await db.from('products')
    .select('id, name, unit, catalog_product_id').in('id', lines.map((line) => line.product_id));
  if (error) return new Error(error.message);
  const catalogIds = [...new Set((products ?? []).map((product) => product.catalog_product_id).filter((id): id is string => !!id))];
  if (!catalogIds.length) return null;
  const [{ data: catalogRows, error: catalogError }, { data: settings, error: settingsError }] = await Promise.all([
    db.from('catalog_products').select('id, tier, min_order_qty').in('id', catalogIds),
    db.from('platform_settings').select('tier_min_order_value').eq('id', 'primary').maybeSingle(),
  ]);
  if (catalogError || settingsError) return new Error(catalogError?.message ?? settingsError?.message);
  const tierMinimums = tierMinimumsFrom(settings?.tier_min_order_value);
  for (const line of lines) {
    const product = products?.find((candidate) => candidate.id === line.product_id);
    const row = catalogRows?.find((candidate) => candidate.id === product?.catalog_product_id);
    if (!product || !row) continue;
    const problem = minimumProblem({
      name: englishName(product.name), unit: product.unit, qty: line.qty, unitPrice: line.unit_price,
      minOrderQty: minimumOf(row), tier: row.tier,
    }, tierMinimums);
    if (problem) return problem;
  }
  return null;
}

app.get('/products/:id', async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: 'Product not found.' });

  const { data: product, error: productError } = await db.from('products')
    .select('*')
    .eq('id', id.data)
    .eq('active', true)
    .gt('stock', 0)
    .maybeSingle();
  if (productError) {
    console.error('Could not load storefront product:', productError.message);
    return res.status(500).json({ error: 'Could not load this product.' });
  }
  if (!product) return res.status(404).json({ error: 'Product not found.' });

  const [supplierResult, catalogResult] = await Promise.all([
    db.from('suppliers')
      .select('id, latitude, longitude, status')
      .eq('id', product.supplier_id)
      .maybeSingle(),
    product.catalog_product_id
      ? db.from('catalog_products')
        .select(VARIANT_COLUMNS)
        .eq('id', product.catalog_product_id)
        .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (supplierResult.error || catalogResult.error) {
    console.error('Could not verify storefront product availability:', supplierResult.error?.message ?? catalogResult.error?.message);
    return res.status(500).json({ error: 'Could not verify this product.' });
  }

  const approvedCatalogIds = new Set(
    catalogResult.data?.price_approved ? [catalogResult.data.id] : [],
  );
  const [selected] = selectStorefrontProducts(
    [onlineRow(product, await loadOnlinePricing())],
    supplierResult.data ? [supplierResult.data] : [],
    approvedCatalogIds,
    null,
  );
  if (!selected) return res.status(404).json({ error: 'Product not found.' });

  const catalogRow = catalogResult.data as CatalogVariantRow | null;
  let family: FamilyRow | null = null;
  if (catalogRow?.family_id) {
    const { data } = await db.from('product_families').select('id, name, local_name').eq('id', catalogRow.family_id).eq('active', true).maybeSingle();
    family = data;
  }
  const { farm_distance_km: _distance, ...item } = storefrontItem(selected.product, null, publicVariant(catalogRow, family), await loadPackageRates());
  return res.json(item);
});

app.get('/promos', async (_req, res) => {
  const { data, error } = await db.from('promos').select('*').eq('active', true).order('sort_order');
  if (error) return res.status(500).json({ error: publicErrorMessage(error) });
  res.json(data);
});

let exchangeRateCache: {
  rates: Record<string, number>;
  updatedAt: string;
  expiresAt: number;
} | null = null;

async function loadExchangeRates() {
  if (exchangeRateCache && exchangeRateCache.expiresAt > Date.now()) {
    return exchangeRateCache;
  }

  const response = await fetch('https://open.er-api.com/v6/latest/TZS', {
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error(`Exchange-rate service returned ${response.status}.`);
  const payload: unknown = await response.json();
  if (
    typeof payload !== 'object'
    || payload === null
    || !('result' in payload) || payload.result !== 'success'
    || !('rates' in payload) || typeof payload.rates !== 'object' || payload.rates === null
    || !('time_last_update_utc' in payload) || typeof payload.time_last_update_utc !== 'string'
  ) {
    throw new Error('Exchange-rate service returned an invalid response.');
  }
  const rates = Object.fromEntries(
    Object.entries(payload.rates).filter((entry): entry is [string, number] =>
      typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] > 0,
    ),
  );
  if (rates.TZS !== 1 || typeof rates.USD !== 'number') {
    throw new Error('Exchange-rate response is missing required currencies.');
  }
  exchangeRateCache = {
    rates,
    updatedAt: payload.time_last_update_utc,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  };
  return exchangeRateCache;
}

async function readyPaymentCurrencies(): Promise<string[]> {
  const providers = await paymentGateway.readyProviders();
  return [...new Set(providers.flatMap((provider) => provider.currencies))];
}

async function paymentQuoteFor(
  amount: number,
  currency: string,
  allowTzsQuote = false,
): Promise<{ quote: CurrencyQuote } | { error: string; status: 400 | 503 }> {
  let paymentCurrencies: string[];
  try {
    paymentCurrencies = await readyPaymentCurrencies();
  } catch (error) {
    console.error('Could not load payment provider readiness:', error);
    return { error: 'Online payment options are temporarily unavailable.', status: 503 };
  }
  if (!paymentCurrencies.includes(currency) && !(allowTzsQuote && currency === 'TZS')) {
    return { error: `Online payments in ${currency} are not supported by this merchant.`, status: 400 };
  }
  try {
    const rates = currency === 'TZS' ? { TZS: 1 } : (await loadExchangeRates()).rates;
    const allowedCurrencies = allowTzsQuote ? [...new Set([...paymentCurrencies, 'TZS'])] : paymentCurrencies;
    const quote = quoteCurrencyAmount(amount, currency, rates, allowedCurrencies);
    if (!quote) {
      return { error: `Online payments in ${currency} are not supported by this merchant.`, status: 400 };
    }
    return { quote };
  } catch (error) {
    console.error(`Could not prepare ${currency} payment quote:`, error);
    return { error: `A ${currency} payment quote is temporarily unavailable.`, status: 503 };
  }
}

app.get('/exchange-rates', async (_req, res) => {
  try {
    const { rates, updatedAt } = await loadExchangeRates();
    res.set('Cache-Control', 'public, max-age=3600');
    return res.json({ base: 'TZS', rates, updated_at: updatedAt });
  } catch (error) {
    console.error('Could not load display exchange rates:', error);
    return res.status(503).json({ error: 'Display exchange rates are temporarily unavailable.' });
  }
});

app.get('/delivery-options', async (_req, res) => {
  const { data, error } = await db
    .from('platform_settings')
    .select('delivery_option_fees')
    .eq('id', 'primary')
    .maybeSingle();
  if (error || !data) {
    console.error('Could not load delivery timeframe settings:', error?.message ?? 'Settings are not initialized.');
    return res.status(503).json({ error: 'Delivery options are not configured.' });
  }
  const fees = data.delivery_option_fees;
  const options = DELIVERY_ETAS.flatMap((option) => {
    if (typeof fees !== 'object' || fees === null || Array.isArray(fees)) return [];
    const fee = (fees as Record<string, unknown>)[option.value];
    return typeof fee === 'number' && Number.isSafeInteger(fee) && fee >= 0
      ? [{ ...option, fee }]
      : [];
  });
  return res.json([
    ...DELIVERY_WINDOWS,
    ...options,
    // Priced per basket in the checkout quote; the rates are not published.
    { value: CUSTOM_WINDOW, title: 'Custom time (07:00–19:00)', fee: null, priced_at_checkout: true, hours: CUSTOM_DELIVERY_HOURS },
    { value: EMERGENCY_WINDOW, title: 'Emergency delivery (24 hours)', fee: null, priced_at_checkout: true },
  ]);
});

/** Package add-on percentages. Only queried when a basket line asks for Classic or Premium. */
async function packagePercentagesFor(items: { package?: string }[]): Promise<PackagePercentages | null> {
  if (!items.some((item) => item.package === 'classic' || item.package === 'premium')) return DEFAULT_PACKAGE_PERCENTAGES;
  const { data, error } = await db.from('platform_settings')
    .select('package_percentages')
    .eq('id', 'primary')
    .maybeSingle();
  if (error || !data) {
    console.error('Could not load package pricing:', error?.message ?? 'Settings are not initialized.');
    return null;
  }
  return packagePercentagesFrom(data.package_percentages);
}

// Package percentages are private to staff. Shoppers see package prices on each product instead.
app.get('/packages', (_req, res) => res.status(410).json({ error: 'Package prices are listed with each product.' }));

app.get('/admin/pricing-policy', requirePerm('products.view'), async (_req: AuthedRequest, res) => {
  const { data, error } = await db.from('platform_settings')
    .select('tier_price_percentages')
    .eq('id', 'primary')
    .maybeSingle();
  if (error || !data) {
    console.error('Could not load product tier pricing policy:', error?.message ?? 'Settings are not initialized.');
    return res.status(503).json({ error: 'Product pricing rules are not configured.' });
  }
  return res.json(data.tier_price_percentages);
});

app.get('/checkout/options', async (_req, res) => {
  let providers: Awaited<ReturnType<PaymentGateway['readyProviders']>>;
  try {
    providers = await paymentGateway.readyProviders();
  } catch (error) {
    console.error('Could not check payment readiness:', error);
    return res.status(503).json({ error: 'Could not load checkout payment options.' });
  }
  return res.json({
    cash_on_delivery: true,
    cash_currency: 'TZS',
    online_payment: providers.length > 0 && Boolean(WEB_CHECKOUT_CALLBACK_URL),
    payment_currencies: [...new Set(providers.flatMap((provider) => provider.currencies))],
    payment_providers: providers.map((provider) => ({
      id: provider.id,
      ...checkoutProviderPresentation(provider),
      channels: provider.channels,
      currencies: provider.currencies,
      requires_phone: provider.requiresPhone,
    })),
  });
});

app.get('/admin/payments/gateway-status', requirePerm('settings.manage'), async (_req, res) => {
  try {
    const providers = await paymentGateway.readiness();
    return res.json({
      mode: paymentConfig.mode,
      environment: paymentConfig.environment,
      web_return_configured: Boolean(WEB_CHECKOUT_CALLBACK_URL),
      providers,
    });
  } catch (error) {
    console.error('Could not load payment gateway status:', error);
    return res.status(503).json({ error: 'Could not load payment gateway status.' });
  }
});

const shopperLocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().nonnegative().max(100_000).optional(),
});
const promoCodeSchema = z.string().trim().max(20).transform((code) => code.toUpperCase().replace(/\s+/g, ''))
  .refine((code) => code === '' || /^[A-Z0-9]{3,20}$/.test(code), 'Promo codes are 3 to 20 letters and numbers.');

/**
 * Nobody orders blind: the delivery pin is always required, and a shopper ordering for
 * themselves or someone else must share where their own device is, so the team can reach
 * both people. Team-placed orders only need the delivery pin.
 */
function orderLocationProblem(channel: PriceChannel, value: { lat?: number; lng?: number; shopper_location?: unknown }) {
  if (value.lat === undefined || value.lng === undefined) {
    return 'Set the delivery location on the map before placing the order.';
  }
  if (channel === 'online' && !value.shopper_location) {
    return 'Allow location access so we can see where this order is placed from. If your app does not ask, update Saplaya.';
  }
  return null;
}

/** Where a promo is being used: the website, the app, or the team on a customer's behalf. */
const promoSource = (req: Request, platform?: 'mobile' | 'web') => (req.path.startsWith('/admin/') ? 'assisted' : platform === 'web' ? 'web' : 'app');

type PromoResult = { ok: true; code: string; title: string; discount: number } | { ok: false; reason: string };
async function evaluatePromo(code: string, customerId: string | null, phone: string | null, subtotal: number, fee: number, source: string): Promise<PromoResult> {
  const { data, error } = await db.rpc('promo_evaluate', {
    p_code: code, p_customer: customerId, p_phone: phone, p_subtotal: subtotal, p_fee: fee, p_source: source,
  });
  if (error || !data) {
    console.error('Could not check a promo code:', error?.message ?? 'No result.');
    return { ok: false, reason: 'Promo codes cannot be checked right now. Try again shortly or remove the code.' };
  }
  const result = data as Record<string, unknown>;
  return result.ok === true
    ? { ok: true, code: String(result.code), title: String(result.title ?? ''), discount: Number(result.discount) || 0 }
    : { ok: false, reason: String(result.reason ?? 'This code is not valid.') };
}

const checkoutFields = z.object({
  client_platform: z.enum(['mobile', 'web']).default('mobile'),
  mode: z.enum(['retail', 'wholesale', 'bulk', 'mega_bulk']),
  delivery_window: z.enum(DELIVERY_WINDOW_VALUES),
  delivery_fee_accepted: z.boolean().default(false),
  quoted_delivery_fee: z.number().int().nonnegative(),
  quoted_subtotal: z.number().int().nonnegative().optional(),
  items: z.array(z.object({
    product_id: z.string().uuid(),
    qty: z.number().positive().max(10000),
    package: z.enum(PACKAGE_IDS).optional(),
  })).min(1).max(100).superRefine((items, ctx) => {
    const ids = new Set<string>();
    for (const [index, item] of items.entries()) {
      if (ids.has(item.product_id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, 'product_id'],
          message: 'Each product can only appear once.',
        });
      }
      ids.add(item.product_id);
    }
  }),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  /** Where the shopper's device is right now (it may differ from the delivery pin). */
  shopper_location: shopperLocationSchema.optional(),
  promo_code: promoCodeSchema.optional(),
  customer: z.object({
    name: z.string().trim().min(1).max(120),
    /** Optional: many shoppers have no email. Missing or blank becomes an empty string; the phone is required. */
    email: z.string().trim().max(254).optional().default('')
      .refine((email) => email === '' || z.string().email().safeParse(email).success, 'Enter a valid email address or leave it empty.'),
    phone: z.string().trim().min(5).max(32),
  }),
  payment_phone: z.string().trim().min(5).max(32).optional(),
  payment_provider: z.enum(PAYMENT_PROVIDER_IDS).optional(),
  /** Web checkout asks Snippe to push a USSD PIN prompt instead of opening a hosted page. */
  payment_flow: z.enum(['redirect', 'ussd_push']).optional(),
  currency: z.string().regex(/^[A-Za-z]{3}$/).transform((currency) => currency.toUpperCase()).default('TZS'),
  quoted_payment_amount: z.number().positive().optional(),
  recipient: z.object({
    name: z.string().trim().min(1).max(120),
    phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/),
  }).optional(),
  delivery_address: z.string().trim().min(1).max(500).optional(),
  /** The slot start for custom-time delivery (required) or emergency delivery (optional), as an ISO date-time. */
  requested_delivery_at: z.string().datetime({ offset: true }).optional(),
  /** Optional note for the rider, such as "Call when you arrive". */
  delivery_note: z.string().trim().max(300).optional(),
});

const refineDeliveryWindow = (value: { mode: OrderMode; delivery_window: string; requested_delivery_at?: string }, ctx: z.RefinementCtx) => {
  if (value.delivery_window === CUSTOM_WINDOW) {
    const problem = customSlotProblem(value.requested_delivery_at);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['requested_delivery_at'], message: problem });
  }
  if (value.delivery_window === EMERGENCY_WINDOW) {
    const problem = emergencySlotProblem(value.requested_delivery_at);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['requested_delivery_at'], message: problem });
  }
  if (!validDeliveryWindow(value.mode, value.delivery_window)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['delivery_window'],
      message: isDailyDeliveryMode(value.mode)
        ? 'Retail and wholesale orders use a morning or evening delivery window.'
        : 'Bulk orders require a configured delivery timeframe.',
    });
  }
};

const checkoutSchema = checkoutFields.superRefine(refineDeliveryWindow);

const checkoutQuoteSchema = z.object({
  mode: z.enum(['retail', 'wholesale', 'bulk', 'mega_bulk']),
  delivery_window: z.enum(DELIVERY_WINDOW_VALUES),
  items: checkoutFields.shape.items,
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  currency: z.string().regex(/^[A-Za-z]{3}$/).transform((currency) => currency.toUpperCase()).default('TZS'),
  requested_delivery_at: checkoutFields.shape.requested_delivery_at,
  client_platform: z.enum(['mobile', 'web']).optional(),
  promo_code: promoCodeSchema.optional(),
  /** Lets a promo's once-per-customer rule also match guests by phone. */
  phone: z.string().trim().max(32).optional(),
}).superRefine(refineDeliveryWindow);

function normalizedProductName(name: string) {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
}

const checkoutQuoteHandler = async (req: AuthedRequest, res: Response) => {
  const parsed = checkoutQuoteSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { mode: _postedMode, delivery_window: deliveryWindow, items, lat, lng, currency } = parsed.data;
  const channel = priceChannelFor(req);
  const pricing = await loadOnlinePricing();
  const { data: requestedProducts, error: requestedError } = await db
    .from('products')
    .select('id, name, catalog_product_id, wholesale_min_qty')
    .in('id', items.map((item) => item.product_id));
  if (requestedError) {
    console.error('Could not load products for checkout quote:', requestedError.message);
    return res.status(500).json({ error: 'Could not prepare your delivery quote.' });
  }
  if (!requestedProducts || requestedProducts.length !== items.length) {
    return res.status(409).json({ error: 'One or more basket items are no longer available.' });
  }

  const names = [...new Set(requestedProducts.map((product) => product.name))];
  const catalogIds = [...new Set(requestedProducts.map((product) => product.catalog_product_id).filter((id): id is string => !!id))];
  const candidateQueries = await Promise.all([
    db.from('products')
      .select('id, name, catalog_product_id, stock, active, category, retail_price, wholesale_price, wholesale_min_qty, bulk_price, mega_bulk_price, suppliers!inner(latitude, longitude, status)')
      .eq('active', true)
      .gt('stock', 0)
      .in('name', names),
    catalogIds.length
      ? db.from('products')
          .select('id, name, catalog_product_id, stock, active, category, retail_price, wholesale_price, wholesale_min_qty, bulk_price, mega_bulk_price, suppliers!inner(latitude, longitude, status)')
          .eq('active', true)
          .gt('stock', 0)
          .in('catalog_product_id', catalogIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const candidateError = candidateQueries.find((result) => result.error)?.error;
  if (candidateError) {
    console.error('Could not load farm stock for checkout quote:', candidateError.message);
    return res.status(500).json({ error: 'Could not prepare your delivery quote.' });
  }
  const candidates = new Map<string, NonNullable<(typeof candidateQueries)[number]['data']>[number]>();
  for (const result of candidateQueries) {
    for (const candidate of result.data ?? []) candidates.set(candidate.id, candidate);
  }

  let subtotal = 0;
  let distance = 0;
  const quotedItems: {
    requested_product_id: string;
    product_id: string;
    qty: number;
    unit_price: number;
    distance_km: number;
  }[] = [];
  const packagePercentages = await packagePercentagesFor(items);
  if (!packagePercentages) {
    return res.status(503).json({ error: 'Package pricing is not available right now. Choose Essential or try again shortly.' });
  }
  let ratesFor: (productId: string) => PackagePercentages;
  try {
    ratesFor = await packageRatesByProduct(items, [...candidates.keys()], packagePercentages);
  } catch (error) {
    console.error('Could not load product package pricing:', error instanceof Error ? error.message : error);
    return res.status(503).json({ error: 'Package pricing is not available right now. Choose Essential or try again shortly.' });
  }
  const selectedProductsForMode: { wholesale_min_qty: number }[] = [];
  const selectedProductIds = new Set<string>();

  for (const item of items) {
    const requested = requestedProducts.find((product) => product.id === item.product_id)!;
    const matchingCandidates = [...candidates.values()].filter((candidate) =>
      candidate.id === requested.id
      || (requested.catalog_product_id !== null && candidate.catalog_product_id === requested.catalog_product_id)
      || normalizedProductName(candidate.name) === normalizedProductName(requested.name),
    );
    const stockedCandidates = matchingCandidates.filter((candidate) =>
      Number(candidate.stock) >= item.qty,
    );
    if (!stockedCandidates.length) {
      return res.status(409).json({
        error: `No farm currently has enough stock for ${requested.name}. Reduce the quantity or remove it from your basket.`,
      });
    }

    const locatedCandidates = stockedCandidates.flatMap((candidate) => {
        if (lat === undefined || lng === undefined) {
          return [{ product: candidate, distance: 0 }];
        }
        const candidateDistance = distanceToSupplier(candidate, lat, lng);
        return candidateDistance === null ? [] : [{ product: candidate, distance: candidateDistance }];
      });
      if (!locatedCandidates.length) {
        return res.status(409).json({ error: `A stocked farm could not be matched for ${requested.name}.` });
      }

    locatedCandidates.sort((a, b) => a.distance - b.distance || Number(b.product.stock) - Number(a.product.stock));
    const selected = locatedCandidates.find((candidate) => !selectedProductIds.has(candidate.product.id));
    if (!selected) {
      return res.status(409).json({ error: `Your basket contains overlapping listings for ${requested.name}. Combine the quantities in one listing and try again.` });
    }
    selectedProductIds.add(selected.product.id);
    selectedProductsForMode.push({ wholesale_min_qty: Number(selected.product.wholesale_min_qty) });
    const basePrice = priceForQuantity(selected.product, item.qty);
    const unitPrice = basePrice === null ? null : channelPrice(packageUnitPrice(basePrice, item.package, ratesFor(selected.product.id)), channel, pricing, (selected.product as { category?: string | null }).category ?? null);
    if (unitPrice === null) {
      return res.status(409).json({ error: `A price is not configured for ${requested.name}. Remove it from your basket or contact Saplaya.` });
    }
    if (Math.round(unitPrice * item.qty) < MIN_LINE_VALUE_TZS) {
      return res.status(409).json({ error: lineValueMessage(englishName(requested.name)), code: 'line_minimum', product_id: item.product_id });
    }
    quotedItems.push({
      requested_product_id: item.product_id,
      product_id: selected.product.id,
      qty: item.qty,
      unit_price: unitPrice,
      ...(item.package ? { package: item.package } : {}),
      distance_km: Number(selected.distance.toFixed(2)),
    });
    subtotal += Math.round(unitPrice * item.qty);
    distance = Math.max(distance, selected.distance);
  }
  const quoteMinimum = await basketMinimumProblem(quotedItems);
  if (quoteMinimum instanceof Error) {
    console.error('Could not check order minimums for a quote:', quoteMinimum.message);
    return res.status(500).json({ error: 'Could not prepare your delivery quote.' });
  }
  if (quoteMinimum) return res.status(409).json({ error: quoteMinimum, code: 'minimum_order' });
  const mode = basketOrderMode(items, selectedProductsForMode);
  if (!validDeliveryWindow(mode, deliveryWindow)) {
    return res.status(409).json({ error: deliveryWindowMismatch(mode), mode });
  }

  const { data: settings, error: settingsError } = await db
    .from('platform_settings')
    .select('free_radius_km, mid_radius_km, mid_fee, far_fee, delivery_option_fees')
    .eq('id', 'primary')
    .maybeSingle();
  if (settingsError || !settings) {
    console.error('Could not load delivery pricing for checkout quote:', settingsError?.message ?? 'Settings are not initialized.');
    return res.status(503).json({ error: 'Checkout pricing is not configured.' });
  }
  const charge = await deliveryChargeFor(mode, deliveryWindow, distance, quotedItems, settings);
  if (!charge) {
    return res.status(409).json({ error: 'The selected delivery option is not currently available.' });
  }
  const { distance_fee: distanceFee, speed_fee: speedFee } = charge;
  // A code that can't be used never blocks the quote: the reason comes back with it.
  const promo = parsed.data.promo_code
    ? await evaluatePromo(parsed.data.promo_code, req.userId ?? null, parsed.data.phone ?? null, subtotal, distanceFee + speedFee, promoSource(req, parsed.data.client_platform))
    : null;
  const discount = promo?.ok ? promo.discount : 0;
  const amount = subtotal + distanceFee + speedFee - discount;
  const paymentQuoteResult = await paymentQuoteFor(amount, currency, true);
  if ('error' in paymentQuoteResult) {
    return res.status(paymentQuoteResult.status).json({ error: paymentQuoteResult.error });
  }
  const paymentQuote = paymentQuoteResult.quote;
  return res.json({
    mode,
    items: quotedItems,
    subtotal,
    distance_km: Number(distance.toFixed(2)),
    distance_fee: distanceFee,
    speed_fee: speedFee,
    delivery_fee: distanceFee + speedFee,
    discount,
    promo: promo ? (promo.ok ? { code: promo.code, title: promo.title, discount: promo.discount } : { code: parsed.data.promo_code, error: promo.reason }) : null,
    price_channel: channel,
    amount,
    payment_amount: paymentQuote.payment_amount,
    payment_currency: paymentQuote.currency,
    exchange_rate: paymentQuote.exchange_rate,
  });
};
app.post('/checkout/quote', requireUser, checkoutQuoteHandler);
/** Employees place orders for customers from the Claims page with the same checks and prices. */
app.post('/admin/assist/checkout/quote', requirePerm('claims.claim'), checkoutQuoteHandler);

const applicationSchema = z.object({
  farmName: z.string().trim().min(2).max(120),
  contactName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().min(5).max(32),
  location: z.string().trim().min(2).max(240),
  country_code: z.string().regex(/^[A-Z]{2}$/),
  country_name: z.string().trim().min(2).max(100),
  region_code: z.string().trim().min(1).max(100),
  region_name: z.string().trim().min(1).max(100),
  district_code: z.string().trim().min(1).max(100).nullable().default(null),
  district_name: z.string().trim().min(1).max(100).nullable().default(null),
  products: z.string().trim().min(2).max(1000),
}).refine((value) => (value.district_code === null) === (value.district_name === null), {
  message: 'Provide both district code and name, or leave both empty.',
});

function paymentCallbackUrl(transactionRef: string, orderTrackingId: string) {
  const callback = new URL(PAYMENT_APP_CALLBACK_URL);
  callback.searchParams.set('tx_ref', transactionRef);
  callback.searchParams.set('order_tracking_id', orderTrackingId);
  return callback.toString();
}

function webPaymentCallbackUrl(transactionRef: string, orderTrackingId: string) {
  if (!WEB_CHECKOUT_CALLBACK_URL) {
    throw new Error('Web checkout callback URL is not configured.');
  }
  const callback = new URL(WEB_CHECKOUT_CALLBACK_URL);
  callback.searchParams.set('tx_ref', transactionRef);
  callback.searchParams.set('order_tracking_id', orderTrackingId);
  return callback.toString();
}

function normalizedTanzanianPhone(phone: string): string | null {
  const compact = phone.replace(/[\s()-]/g, '');
  if (!/^(?:\+?255|0)?[1-9]\d{8}$/.test(compact)) return null;
  if (compact.startsWith('+255')) return compact;
  if (compact.startsWith('255')) return `+${compact}`;
  if (compact.startsWith('0')) return `+255${compact.slice(1)}`;
  return `+255${compact}`;
}

app.get('/orders', requireUser, async (req: AuthedRequest, res) => {
  if (!req.userId) return res.status(401).json({ error: 'A verified customer identity is required.' });
  const { data, error } = await customerOrders(db, req.userId);
  if (error) return res.status(500).json({ error: 'Could not load order history.' });
  res.json((data ?? []).map((order) => ({
    ...order,
    order_items: (order.order_items ?? []).map((item: any) => (item.products?.name ? { ...item, products: { ...item.products, name: englishName(item.products.name) } } : item)),
  })));
});

const paymentInitializeHandler = async (req: AuthedRequest, res: Response) => {
  const parsed = checkoutSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  if (!publicApiBase) {
    return res.status(503).json({ error: 'Online payment is not configured on the server.' });
  }
  let provider: Awaited<ReturnType<PaymentGateway['select']>>;
  try {
    provider = await paymentGateway.select(parsed.data.currency, parsed.data.payment_provider);
  } catch (error) {
    console.error('Could not load payment provider readiness:', error);
    return res.status(503).json({ error: 'Online payment is temporarily unavailable.' });
  }
  if ('error' in provider) return res.status(provider.status).json({ error: provider.error });
  if (parsed.data.client_platform === 'web' && !WEB_CHECKOUT_CALLBACK_URL) {
    return res.status(503).json({ error: 'Web payment return URL is not configured on the server.' });
  }
  const {
    client_platform: clientPlatform, mode: _postedMode, items, lat, lng, customer, delivery_window: deliveryWindow,
    delivery_fee_accepted: deliveryFeeAccepted, quoted_delivery_fee: quotedDeliveryFee,
    currency, quoted_payment_amount: quotedPaymentAmount, recipient, delivery_address: deliveryAddress,
  } = parsed.data;
  const channel = priceChannelFor(req);
  const locationProblem = orderLocationProblem(channel, parsed.data);
  if (locationProblem) return res.status(409).json({ error: locationProblem, code: 'location_required' });
  const pricing = await loadOnlinePricing();
  const enteredPhone = parsed.data.payment_phone ?? customer.phone;
  const phone = normalizedTanzanianPhone(enteredPhone) ?? enteredPhone;
  if (provider.requiresPhone && !isE164Phone(phone)) {
    return res.status(400).json({ error: 'Enter a valid international phone number in E.164 format (for example, +255700000000).' });
  }
  const pushFlow = parsed.data.payment_flow === 'ussd_push';
  if (pushFlow && (provider.id !== 'snippe' || parsed.data.currency !== 'TZS')) {
    return res.status(400).json({ error: 'Phone prompts are only available for mobile money payments in TZS.' });
  }
  if (pushFlow && !snippePhone(phone)) {
    return res.status(400).json({ error: 'Enter a Tanzanian mobile money number, for example 0712 345 678.' });
  }
  if (currency !== 'TZS' && quotedPaymentAmount === undefined) {
    return res.status(400).json({ error: 'A quoted_payment_amount is required for foreign-currency checkout.' });
  }

  const { data: products, error: productError } = await db
    .from('products')
    .select('id, name, stock, active, category, retail_price, wholesale_price, wholesale_min_qty, bulk_price, mega_bulk_price, suppliers!inner(latitude, longitude, status)')
    .in('id', items.map((item) => item.product_id));
  if (productError) return res.status(500).json({ error: 'Could not validate the basket.' });
  if (!products || products.length !== items.length) {
    return res.status(400).json({ error: 'One or more items are no longer available.' });
  }
  const mode = basketOrderMode(items, items.map((item) => {
    const product = products.find((candidate) => candidate.id === item.product_id);
    return { wholesale_min_qty: Number(product?.wholesale_min_qty ?? 1) };
  }));
  if (!validDeliveryWindow(mode, deliveryWindow)) {
    return res.status(409).json({ error: deliveryWindowMismatch(mode), mode });
  }

  let subtotal = 0;
  let distance = 0;
  const packagePercentages = await packagePercentagesFor(items);
  if (!packagePercentages) {
    return res.status(503).json({ error: 'Package pricing is not available right now. Choose Essential or try again shortly.' });
  }
  let ratesFor: (productId: string) => PackagePercentages;
  try {
    ratesFor = await packageRatesByProduct(items, items.map((item) => item.product_id), packagePercentages);
  } catch (error) {
    console.error('Could not load product package pricing:', error instanceof Error ? error.message : error);
    return res.status(503).json({ error: 'Package pricing is not available right now. Choose Essential or try again shortly.' });
  }
  const pricedItems: { product_id: string; qty: number; unit_price: number; price_channel: PriceChannel; package?: string }[] = [];
  for (const item of items) {
    const product = products.find((candidate) => candidate.id === item.product_id);
    if (!product || !product.active) {
      return res.status(400).json({ error: 'One or more items are no longer available.' });
    }
    if (Number(product.stock) < item.qty) {
      return res.status(400).json({ error: `${product.name} no longer has enough stock.` });
    }
    const basePrice = priceForQuantity(product, item.qty);
    const price = basePrice === null ? null : channelPrice(packageUnitPrice(basePrice, item.package, ratesFor(product.id)), channel, pricing, product.category ?? null);
    if (price === null) {
      return res.status(409).json({ error: `A price is not configured for ${product.name}.` });
    }
    if (Math.round(price * item.qty) < MIN_LINE_VALUE_TZS) {
      return res.status(409).json({ error: lineValueMessage(englishName(product.name)), code: 'line_minimum', product_id: item.product_id });
    }
    const supplierDistance = lat === undefined || lng === undefined
      ? 0
      : distanceToSupplier(product, lat, lng);
    if (supplierDistance === null) {
      return res.status(409).json({ error: `Accurate delivery coordinates are not available for ${product.name}.` });
    }
    distance = Math.max(distance, supplierDistance);
    pricedItems.push({ product_id: item.product_id, qty: item.qty, unit_price: price, price_channel: channel, ...(item.package ? { package: item.package } : {}) });
    subtotal += Math.round(price * item.qty);
  }
  const lineMinimum = await basketMinimumProblem(pricedItems);
  if (lineMinimum instanceof Error) {
    console.error('Could not check order minimums:', lineMinimum.message);
    return res.status(500).json({ error: 'Could not validate the basket.' });
  }
  if (lineMinimum) return res.status(409).json({ error: lineMinimum, code: 'minimum_order' });

  const { data: deliverySettings, error: settingsError } = await db
    .from('platform_settings')
    .select('free_radius_km, mid_radius_km, mid_fee, far_fee, delivery_option_fees')
    .eq('id', 'primary')
    .maybeSingle();
  if (settingsError || !deliverySettings) {
    console.error('Could not load delivery pricing settings:', settingsError?.message ?? 'Settings are not initialized.');
    return res.status(503).json({ error: 'Checkout pricing is not configured.' });
  }
  const charge = await deliveryChargeFor(mode, deliveryWindow, distance, pricedItems, deliverySettings);
  if (!charge) {
    return res.status(409).json({ error: 'The selected delivery option is not currently available.' });
  }
  const configuredSpeedFee = charge.speed_fee;
  const fee = charge.distance_fee + configuredSpeedFee;
  if (parsed.data.quoted_subtotal !== undefined && subtotal !== parsed.data.quoted_subtotal) {
    return res.status(409).json({ error: 'The item prices changed. Review the refreshed quote before continuing.' });
  }
  if (fee !== quotedDeliveryFee) {
    return res.status(409).json({ error: 'The delivery charge changed. Review the refreshed quote before continuing.' });
  }
  if (fee > 0 && !deliveryFeeAccepted) {
    return res.status(409).json({ error: 'Accept the quoted delivery charge before continuing.' });
  }
  const promo = parsed.data.promo_code
    ? await evaluatePromo(parsed.data.promo_code, req.userId ?? null, customer.phone, subtotal, fee, promoSource(req, clientPlatform))
    : null;
  if (promo && !promo.ok) return res.status(409).json({ error: promo.reason, code: 'promo' });
  const discount = promo?.ok ? promo.discount : 0;
  const amount = subtotal + fee - discount;
  const paymentQuoteResult = await paymentQuoteFor(amount, currency);
  if ('error' in paymentQuoteResult) {
    return res.status(paymentQuoteResult.status).json({ error: paymentQuoteResult.error });
  }
  const paymentQuote = paymentQuoteResult.quote;
  if (
    quotedPaymentAmount !== undefined
    && amountInMinorUnits(quotedPaymentAmount, currency)
      !== amountInMinorUnits(paymentQuote.payment_amount, currency)
  ) {
    return res.status(409).json({
      error: 'The payment currency conversion changed. Review the refreshed payment quote before continuing.',
    });
  }
  const transactionRef = `saplaya-${randomUUID()}`;
  const { error: paymentError } = await db.from('checkout_payments').insert({
    transaction_ref: transactionRef,
    provider: provider.id,
    customer_id: req.userId,
    assisted_by: req.member ? req.userId : null,
    mode,
    items: pricedItems,
    delivery_fee: fee,
    delivery_speed_fee: configuredSpeedFee,
    requested_delivery_at: timedDelivery(deliveryWindow) ? parsed.data.requested_delivery_at ?? null : null,
    special_instructions: parsed.data.delivery_note || null,
    distance_km: Number(distance.toFixed(2)),
    dest_lat: lat ?? 0,
    dest_lng: lng ?? 0,
    customer_email: customer.email,
    customer_name: customer.name,
    customer_phone: customer.phone,
    recipient_name: recipient?.name ?? null,
    recipient_phone: recipient?.phone ?? null,
    delivery_address: deliveryAddress ?? null,
    delivery_window: deliveryWindow,
    client_platform: clientPlatform,
    discount,
    promo_code: promo?.ok ? promo.code : null,
    price_channel: channel,
    shopper_lat: parsed.data.shopper_location?.lat ?? null,
    shopper_lng: parsed.data.shopper_location?.lng ?? null,
    shopper_accuracy_m: parsed.data.shopper_location?.accuracy ?? null,
    amount,
    payment_amount: paymentQuote.payment_amount,
    currency: paymentQuote.currency,
    exchange_rate: paymentQuote.exchange_rate,
  });
  if (paymentError) {
    console.error('Could not create checkout payment record:', paymentError.message);
    return res.status(500).json({ error: 'Could not start checkout. Please try again.' });
  }

  let orderTrackingId: string | undefined;
  try {
    const checkout = await provider.createCheckout({
      reference: transactionRef,
      amount: paymentQuote.payment_amount,
      currency: paymentQuote.currency,
      description: `Saplaya order ${transactionRef.slice(8, 16).toUpperCase()}`,
      callbackUrl: `${publicApiBase}/payments/callback`,
      webhookUrl: `${publicApiBase}/api/v1/payments/${provider.id}-webhook`,
      customer: { email: customer.email, phone, name: customer.name },
      deliveryAddress,
      ...(pushFlow ? { flow: 'ussd_push' as const } : {}),
    });
    orderTrackingId = checkout.gatewayId;
    const { data: savedPayment, error: trackingError } = await db
      .from('checkout_payments')
      .update({
        gateway_transaction_id: orderTrackingId,
        ...(provider.id === 'pesapal' ? { redirect_url: checkout.redirectUrl } : {}),
      })
      .eq('transaction_ref', transactionRef)
      .eq('status', 'pending')
      .select('transaction_ref')
      .maybeSingle();
    if (trackingError || !savedPayment) {
      console.error(`${provider.id} checkout was created but its gateway ID could not be saved:`, {
        transactionRef,
        orderTrackingId,
        error: trackingError?.message ?? 'Checkout record was not updated.',
      });
      return res.status(503).json({
        error: 'Payment was created but could not be synchronized. Please contact support before retrying.',
        tx_ref: transactionRef,
      });
    }
    return res.status(201).json({
      payment_url: checkout.redirectUrl,
      ...(checkout.awaiting ? { awaiting: checkout.awaiting, payment_phone_masked: `${phone.slice(0, 4)}•••••${phone.slice(-3)}` } : {}),
      payment_provider: provider.id,
      tx_ref: transactionRef,
      order_tracking_id: orderTrackingId,
      amount,
      base_amount: amount,
      payment_amount: paymentQuote.payment_amount,
      payment_currency: paymentQuote.currency,
      currency: paymentQuote.currency,
      exchange_rate: paymentQuote.exchange_rate,
      delivery_fee: fee,
      distance_km: Number(distance.toFixed(2)),
      subtotal,
      discount,
      items: pricedItems,
    });
  } catch (error) {
    if (!orderTrackingId) {
      const { error: updateError } = await db
        .from('checkout_payments')
        .update({ status: 'failed' })
        .eq('transaction_ref', transactionRef)
        .eq('status', 'pending');
      if (updateError) console.error(`Could not mark failed ${provider.id} initialization:`, updateError.message);
    }
    console.error(`${provider.id} payment initialization failed:`, error);
    return res.status(502).json({ error: 'Could not open secure payment checkout. Please try again.' });
  }
};
app.post('/payments/initialize', requireUser, paymentInitializeHandler);
/** Employees place orders for customers from the Claims page with the same checks and prices. */
app.post('/admin/assist/payments/initialize', requirePerm('claims.claim'), paymentInitializeHandler);

const cashCheckoutSchema = checkoutFields.extend({
  request_key: z.string().min(16).max(120),
}).superRefine(refineDeliveryWindow);

const cashOrderHandler = async (req: AuthedRequest, res: Response) => {
  const parsed = cashCheckoutSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const {
    mode: _postedMode, items, lat, lng, customer, delivery_window: deliveryWindow,
    delivery_fee_accepted: deliveryFeeAccepted, quoted_delivery_fee: quotedDeliveryFee, request_key: requestKey,
    currency, recipient, delivery_address: deliveryAddress,
  } = parsed.data;
  if (currency !== 'TZS') {
    return res.status(400).json({ error: 'Cash on delivery is only available in TZS.' });
  }
  const channel = priceChannelFor(req);
  const locationProblem = orderLocationProblem(channel, parsed.data);
  if (locationProblem) return res.status(409).json({ error: locationProblem, code: 'location_required' });
  const pricing = await loadOnlinePricing();

  const { data: products, error: productError } = await db
    .from('products')
    .select('id, name, stock, active, category, retail_price, wholesale_price, wholesale_min_qty, bulk_price, mega_bulk_price, suppliers!inner(latitude, longitude, status)')
    .in('id', items.map((item) => item.product_id));
  if (productError) {
    console.error('Could not validate cash-on-delivery basket:', productError.message);
    return res.status(500).json({ error: 'Could not validate the basket.' });
  }
  if (!products || products.length !== items.length) {
    return res.status(400).json({ error: 'One or more items are no longer available.' });
  }
  const mode = basketOrderMode(items, items.map((item) => {
    const product = products.find((candidate) => candidate.id === item.product_id);
    return { wholesale_min_qty: Number(product?.wholesale_min_qty ?? 1) };
  }));
  if (!validDeliveryWindow(mode, deliveryWindow)) {
    return res.status(409).json({ error: deliveryWindowMismatch(mode), mode });
  }

  let subtotal = 0;
  let distance = 0;
  const packagePercentages = await packagePercentagesFor(items);
  if (!packagePercentages) {
    return res.status(503).json({ error: 'Package pricing is not available right now. Choose Essential or try again shortly.' });
  }
  let ratesFor: (productId: string) => PackagePercentages;
  try {
    ratesFor = await packageRatesByProduct(items, items.map((item) => item.product_id), packagePercentages);
  } catch (error) {
    console.error('Could not load product package pricing:', error instanceof Error ? error.message : error);
    return res.status(503).json({ error: 'Package pricing is not available right now. Choose Essential or try again shortly.' });
  }
  const pricedItems: { product_id: string; qty: number; unit_price: number; price_channel: PriceChannel; package?: string }[] = [];
  for (const item of items) {
    const product = products.find((candidate) => candidate.id === item.product_id);
    if (!product || !product.active) {
      return res.status(400).json({ error: 'One or more items are no longer available.' });
    }
    if (Number(product.stock) < item.qty) {
      return res.status(400).json({ error: `${product.name} no longer has enough stock.` });
    }
    const basePrice = priceForQuantity(product, item.qty);
    const price = basePrice === null ? null : channelPrice(packageUnitPrice(basePrice, item.package, ratesFor(product.id)), channel, pricing, product.category ?? null);
    if (price === null) {
      return res.status(409).json({ error: `A price is not configured for ${product.name}.` });
    }
    if (Math.round(price * item.qty) < MIN_LINE_VALUE_TZS) {
      return res.status(409).json({ error: lineValueMessage(englishName(product.name)), code: 'line_minimum', product_id: item.product_id });
    }
    const supplierDistance = lat === undefined || lng === undefined
      ? 0
      : distanceToSupplier(product, lat, lng);
    if (supplierDistance === null) {
      return res.status(409).json({ error: `Accurate delivery coordinates are not available for ${product.name}.` });
    }
    distance = Math.max(distance, supplierDistance);
    pricedItems.push({ product_id: item.product_id, qty: item.qty, unit_price: price, price_channel: channel, ...(item.package ? { package: item.package } : {}) });
    subtotal += Math.round(price * item.qty);
  }
  const lineMinimum = await basketMinimumProblem(pricedItems);
  if (lineMinimum instanceof Error) {
    console.error('Could not check order minimums:', lineMinimum.message);
    return res.status(500).json({ error: 'Could not validate the basket.' });
  }
  if (lineMinimum) return res.status(409).json({ error: lineMinimum, code: 'minimum_order' });

  const { data: deliverySettings, error: settingsError } = await db
    .from('platform_settings')
    .select('free_radius_km, mid_radius_km, mid_fee, far_fee, delivery_option_fees')
    .eq('id', 'primary')
    .maybeSingle();
  if (settingsError || !deliverySettings) {
    console.error('Could not load cash checkout delivery settings:', settingsError?.message ?? 'Settings are not initialized.');
    return res.status(503).json({ error: 'Checkout pricing is not configured.' });
  }
  const charge = await deliveryChargeFor(mode, deliveryWindow, distance, pricedItems, deliverySettings);
  if (!charge) {
    return res.status(409).json({ error: 'The selected delivery option is not currently available.' });
  }
  const configuredSpeedFee = charge.speed_fee;

  const fee = charge.distance_fee + configuredSpeedFee;
  if (parsed.data.quoted_subtotal !== undefined && subtotal !== parsed.data.quoted_subtotal) {
    return res.status(409).json({ error: 'The item prices changed. Review the refreshed quote before placing your order.' });
  }
  if (fee !== quotedDeliveryFee) {
    return res.status(409).json({ error: 'The delivery charge changed. Review the refreshed quote before placing your order.' });
  }
  if (fee > 0 && !deliveryFeeAccepted) {
    return res.status(409).json({ error: 'Accept the quoted delivery charge before placing your order.' });
  }
  // The promo is checked again and recorded inside the same transaction as the order.
  const { data: orderId, error: orderError } = await db.rpc('place_cash_order_v2', {
    p_promo_code: parsed.data.promo_code || null,
    p_source: promoSource(req, parsed.data.client_platform),
    p_shopper: parsed.data.shopper_location ?? null,
    p_customer: req.userId,
    p_request_key: requestKey,
    p_mode: mode,
    p_items: pricedItems,
    p_fee: fee,
    p_distance: Number(distance.toFixed(2)),
    p_lat: lat ?? 0,
    p_lng: lng ?? 0,
    p_delivery_window: deliveryWindow,
    p_customer_name: customer.name,
    p_customer_email: customer.email,
    p_customer_phone: customer.phone,
    p_recipient_name: recipient?.name ?? null,
    p_recipient_phone: recipient?.phone ?? null,
    p_delivery_address: deliveryAddress ?? null,
  });
  if (orderError || !orderId) {
    console.error('Could not place cash-on-delivery order:', orderError?.message ?? 'Order ID was not returned.');
    const message = orderError?.message ?? '';
    if (message.includes('Checkout request key was reused')) {
      return res.status(409).json({ error: 'Your basket changed while the order was being placed. Review it and try again.' });
    }
    if (message.startsWith('Promo code: ')) {
      return res.status(409).json({ error: message.slice('Promo code: '.length), code: 'promo' });
    }
    if (/not enough stock|no longer available|price .* changed|wholesale minimum|delivery charge has changed|order mode|refresh checkout|delivery window|delivery timeframe|delivery option|recipient details|delivery address/i.test(message)) {
      return res.status(409).json({ error: message });
    }
    return res.status(500).json({ error: 'Could not place your order. Please try again.' });
  }

  const requestedAt = timedDelivery(deliveryWindow) ? parsed.data.requested_delivery_at : undefined;
  if (requestedAt || parsed.data.delivery_note) {
    const { error: timeError } = await db.from('orders').update({
      ...(requestedAt ? { requested_delivery_at: requestedAt } : {}),
      ...(parsed.data.delivery_note ? { special_instructions: parsed.data.delivery_note } : {}),
    }).eq('id', orderId);
    if (timeError) console.error('Could not save the delivery time or note:', timeError.message);
  }

  const [{ data: savedOrder, error: savedOrderError }, { data: savedItems, error: savedItemsError }] = await Promise.all([
    db.from('orders')
      .select('id, subtotal, delivery_fee, discount, promo_code, delivery_window, recipient_name, recipient_phone, delivery_address, created_at')
      .eq('id', orderId)
      .eq('customer_id', req.userId)
      .single(),
    db.from('order_items')
      .select('product_id, qty, unit_price')
      .eq('order_id', orderId),
  ]);
  if (savedOrderError || savedItemsError || !savedOrder) {
    console.error('Cash-on-delivery order exists but could not be reloaded:', {
      orderId,
      error: savedOrderError?.message ?? savedItemsError?.message ?? 'Order was not returned.',
    });
    return res.status(503).json({ error: 'Your order was created but could not be displayed. Check your order tracking before retrying.' });
  }

  if (req.member) {
    const { error: assistError } = await db.from('orders').update({ assisted_by: req.userId }).eq('id', orderId);
    if (assistError) console.error('Could not mark assisted order:', assistError.message);
  } else {
    notifyOrderEvent(orderId, 'placed');
  }
  emailOrderDocuments(db, orderId);
  return res.status(201).json({
    order_id: orderId,
    subtotal: Number(savedOrder.subtotal),
    delivery_fee: Number(savedOrder.delivery_fee),
    discount: Number(savedOrder.discount ?? 0),
    promo_code: savedOrder.promo_code ?? null,
    amount: Number(savedOrder.subtotal) + Number(savedOrder.delivery_fee) - Number(savedOrder.discount ?? 0),
    delivery_window: savedOrder.delivery_window,
    recipient: savedOrder.recipient_name ? {
      name: savedOrder.recipient_name,
      phone: savedOrder.recipient_phone,
    } : null,
    delivery_address: savedOrder.delivery_address,
    created_at: savedOrder.created_at,
    items: (savedItems ?? []).map((item) => ({
      product_id: item.product_id,
      qty: Number(item.qty),
      unit_price: Number(item.unit_price),
    })),
  });
};
app.post('/orders/cash', requireUser, cashOrderHandler);
/** Employees place orders for customers from the Claims page with the same checks and prices. */
app.post('/admin/assist/orders/cash', requirePerm('claims.claim'), cashOrderHandler);

const savedPaymentMethodSchema = z.object({
  label: z.string().trim().min(1).max(40),
  phone: z.string().trim().min(5).max(32),
});

app.get('/payment-methods', requireUser, async (req: AuthedRequest, res) => {
  if (req.isAnonymous) return res.status(403).json({ error: 'Sign in to save payment methods.' });
  const { data, error } = await db.from('customer_payment_methods')
    .select('id, label, phone_e164, is_default, created_at')
    .eq('customer_id', req.userId)
    .order('created_at', { ascending: true });
  if (error) {
    console.error('Could not load customer payment methods:', error.message);
    return res.status(500).json({ error: 'Could not load saved payment methods.' });
  }
  return res.json(data);
});

app.post('/payment-methods', requireUser, async (req: AuthedRequest, res) => {
  if (req.isAnonymous) return res.status(403).json({ error: 'Sign in to save payment methods.' });
  const parsed = savedPaymentMethodSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const phone = normalizedTanzanianPhone(parsed.data.phone);
  if (!phone) return res.status(400).json({ error: 'Enter a valid Tanzanian mobile number.' });
  const { data, error } = await db.rpc('save_customer_payment_method', {
    p_customer: req.userId,
    p_label: parsed.data.label,
    p_phone_e164: phone,
  });
  if (error || !data) {
    console.error('Could not save a customer payment method:', error?.message ?? 'No method was returned.');
    return res.status(500).json({ error: 'Could not save this mobile money number.' });
  }
  return res.status(201).json(data);
});

app.delete('/payment-methods/:id', requireUser, async (req: AuthedRequest, res) => {
  if (req.isAnonymous) return res.status(403).json({ error: 'Sign in to manage payment methods.' });
  const methodId = z.string().uuid().safeParse(req.params.id);
  if (!methodId.success) return res.status(400).json({ error: 'Invalid payment method.' });
  const { data, error } = await db.rpc('delete_customer_payment_method', {
    p_customer: req.userId,
    p_method_id: methodId.data,
  });
  if (error) {
    console.error('Could not remove a customer payment method:', error.message);
    return res.status(500).json({ error: 'Could not remove this payment method.' });
  }
  if (!data) return res.status(404).json({ error: 'Payment method not found.' });
  return res.status(204).send();
});

const pushTokenSchema = z.object({
  token: z.string().trim().min(20).max(4096),
  platform: z.enum(['android', 'ios', 'web']),
});

app.post('/devices/push-token', requireUser, async (req: AuthedRequest, res) => {
  if (req.isAnonymous) return res.status(403).json({ error: 'Sign in to enable notifications.' });
  const parsed = pushTokenSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { error } = await db.from('customer_push_tokens').upsert({
    customer_id: req.userId,
    token: parsed.data.token,
    platform: parsed.data.platform,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'token' });
  if (error) {
    console.error('Could not save customer notification token:', error.message);
    return res.status(500).json({ error: 'Could not enable notifications.' });
  }
  return res.json({ registered: true });
});

/**
 * Account deletion (Google Play requires it in the app and on the web). Orders and payments are
 * kept for the books but moved to one placeholder "Deleted account" user with personal details
 * removed; the account and everything linked to it is then deleted (see close_customer_account).
 */
const DELETED_ACCOUNTS_EMAIL = 'deleted-accounts@saplaya.invalid';
const deleteAccountSchema = z.object({ confirm: z.literal('DELETE'), source: z.enum(['app', 'web']).default('app') });
const ACCOUNT_DELETE_REFUSALS: Record<string, { status: number; error: string }> = {
  open_orders: { status: 409, error: 'You have an order on its way. Delete your account after it is delivered or cancelled.' },
  staff_account: { status: 409, error: 'This is a Saplaya team account. Ask an administrator to close it.' },
  not_found: { status: 404, error: 'This account no longer exists.' },
  not_a_customer: { status: 403, error: 'This account cannot be deleted here.' },
};

async function deletedAccountsUserId(): Promise<string> {
  const { data, error } = await db.from('platform_settings').select('deleted_account_user_id').eq('id', 'primary').maybeSingle();
  if (error) throw new Error(error.message);
  if (data?.deleted_account_user_id) return data.deleted_account_user_id as string;
  // First deletion: create the placeholder owner of kept orders. It is banned and has no password.
  const created = await db.auth.admin.createUser({
    email: DELETED_ACCOUNTS_EMAIL, email_confirm: true, ban_duration: '876000h',
    app_metadata: { system: 'deleted-accounts' }, user_metadata: { full_name: 'Deleted account' },
  });
  let id = created.data.user?.id;
  if (!id) {
    // Another request may have created it a moment ago.
    const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
    id = list?.users.find((user) => user.email === DELETED_ACCOUNTS_EMAIL)?.id;
  }
  if (!id) throw new Error(created.error?.message ?? 'Could not create the deleted-accounts placeholder.');
  const { error: saveError } = await db.from('platform_settings').update({ deleted_account_user_id: id }).eq('id', 'primary');
  if (saveError) throw new Error(saveError.message);
  return id;
}

app.delete('/me', requireUser, async (req: AuthedRequest, res) => {
  if (req.isAnonymous) return res.status(403).json({ error: 'Guest sessions have no account to delete.' });
  const parsed = deleteAccountSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Type DELETE to confirm.' });
  try {
    await deletedAccountsUserId();
    const { data: identities } = await db.from('firebase_auth_identities').select('firebase_uid').eq('auth_user_id', req.userId!);
    const { data, error } = await db.rpc('close_customer_account', { p_user: req.userId, p_source: parsed.data.source });
    if (error) {
      const refusal = Object.entries(ACCOUNT_DELETE_REFUSALS).find(([code]) => error.message.includes(code));
      if (refusal) return res.status(refusal[1].status).json({ error: refusal[1].error, code: refusal[0] });
      throw new Error(error.message);
    }
    // Phone sign-in lives in Firebase too; remove it so the number can start fresh.
    for (const uid of (identities ?? []).map((row) => row.firebase_uid).filter(Boolean) as string[]) {
      try { await getFirebaseAdminAuth().deleteUser(uid); } catch (firebaseError) {
        console.warn('Firebase user was not removed:', firebaseError instanceof Error ? firebaseError.message : 'unknown');
      }
    }
    return res.json({ deleted: true, orders_kept: (data as { orders_kept?: number } | null)?.orders_kept ?? 0 });
  } catch (deleteError) {
    console.error('Account deletion failed:', deleteError instanceof Error ? deleteError.message : 'unknown');
    return res.status(500).json({ error: 'Could not delete the account. Please try again or contact support.' });
  }
});

async function notifyCustomerOrderStatus(orderId: string, status: string) {
  const { data: order, error: orderError } = await db.from('orders')
    .select('customer_id')
    .eq('id', orderId)
    .maybeSingle();
  if (orderError) throw new Error(`Could not look up order notification recipient: ${orderError.message}`);
  if (!order?.customer_id) return;

  const statusLabels: Record<string, string> = {
    pending: 'Order received',
    packing: 'Your order is being prepared',
    en_route: 'Your order is on the way',
    delivered: 'Your order has been delivered',
    cancelled: 'Your order was cancelled',
  };
  // In-app row + push to Android, iOS and web; mobile keeps reading data.order_id and data.status.
  await notifyCustomer(order.customer_id, {
    type: 'order_status',
    subject: 'Saplaya order update',
    body: statusLabels[status] ?? 'Your order status has changed',
    link: `/orders?tab=track&order=${orderId}`,
    data: { order_id: orderId, status },
    dedupeKey: `order:${orderId}:status:${status}`,
  });
}

app.get('/payments/callback', async (req, res) => {
  const transactionRef = String(req.query.OrderMerchantReference ?? req.query.tx_ref ?? '');
  const returnedGatewayId = String(req.query.OrderTrackingId ?? req.query.order_tracking_id ?? req.query.token ?? '');
  if (!/^saplaya-[0-9a-f-]{36}$/i.test(transactionRef) || returnedGatewayId.length > 200) {
    return res.redirect(302, paymentCallbackUrl('', ''));
  }
  const { data: payment, error } = await db.from('checkout_payments')
    .select('client_platform, gateway_transaction_id')
    .eq('transaction_ref', transactionRef)
    .maybeSingle();
  if (error) {
    console.error('Could not resolve payment callback destination:', error.message);
    return res.status(503).send('Payment return is temporarily unavailable. Contact support with your payment reference.');
  }
  // Snippe cannot template its session ID into the return URL, so fall back to the stored gateway ID.
  const orderTrackingId = payment?.gateway_transaction_id ?? '';
  if (!payment || !orderTrackingId || (returnedGatewayId && returnedGatewayId !== orderTrackingId)) {
    return res.redirect(302, paymentCallbackUrl('', ''));
  }
  if (payment.client_platform === 'web') {
    if (!WEB_CHECKOUT_CALLBACK_URL) {
      return res.status(503).send('Web payment return URL is not configured. Contact support with your payment reference.');
    }
    return res.redirect(302, webPaymentCallbackUrl(transactionRef, orderTrackingId));
  }
  return res.redirect(302, paymentCallbackUrl(transactionRef, orderTrackingId));
});

app.get('/payments/pesapal/checkout-session', requireUser, async (req: AuthedRequest, res) => {
  const transactionRef = String(req.query.tx_ref ?? '');
  const returnedGatewayId = String(req.query.order_tracking_id ?? '');
  if (!/^saplaya-[0-9a-f-]{36}$/i.test(transactionRef) || returnedGatewayId.length > 200) {
    return res.status(400).json({ error: 'Invalid payment session.' });
  }
  const { data: payment, error } = await db
    .from('checkout_payments')
    .select('provider, customer_id, gateway_transaction_id, redirect_url, status')
    .eq('transaction_ref', transactionRef)
    .eq('customer_id', req.userId!)
    .maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not load the payment session.' });
  if (!payment || payment.provider !== 'pesapal' || payment.status !== 'pending'
    || payment.gateway_transaction_id !== returnedGatewayId
    || typeof payment.redirect_url !== 'string') {
    return res.status(404).json({ error: 'Payment session was not found or is no longer active.' });
  }
  let redirectUrl: URL;
  try {
    redirectUrl = new URL(payment.redirect_url);
  } catch {
    return res.status(409).json({ error: 'The payment session is invalid.' });
  }
  const allowedOrigins = new Set(['cybqa.pesapal.com', 'pay.pesapal.com']);
  if (redirectUrl.protocol !== 'https:' || !allowedOrigins.has(redirectUrl.hostname)) {
    return res.status(409).json({ error: 'The payment session uses an untrusted destination.' });
  }
  res.set('Cache-Control', 'no-store');
  return res.json({
    redirect_url: redirectUrl.toString(),
    tx_ref: transactionRef,
    order_tracking_id: returnedGatewayId,
  });
});

// The Saplaya payment page mounts Stripe Elements from this. The unguessable tx_ref is the capability,
// because the mobile in-app browser that opens the page carries no Saplaya session.
app.get('/payments/stripe/elements-session', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const transactionRef = String(req.query.tx_ref ?? '');
  if (!/^saplaya-[0-9a-f-]{36}$/i.test(transactionRef)) return res.status(400).json({ error: 'Invalid payment reference.' });
  const stripe = paymentGateway.get('stripe');
  if (!(stripe instanceof StripeProvider)) return res.status(404).json({ error: 'Card payments are not enabled.' });
  const { data: payment, error } = await db.from('checkout_payments')
    .select('provider, status, gateway_transaction_id, payment_amount, currency, order_id')
    .eq('transaction_ref', transactionRef)
    .maybeSingle();
  if (error) {
    console.error('Could not load Stripe checkout:', error.message);
    return res.status(503).json({ error: 'Payment is temporarily unavailable.' });
  }
  if (!payment || payment.provider !== 'stripe' || !payment.gateway_transaction_id) {
    return res.status(404).json({ error: 'Payment was not found.' });
  }
  const returnUrl = new URL(`${publicApiBase}/payments/callback`);
  returnUrl.searchParams.set('tx_ref', transactionRef);
  returnUrl.searchParams.set('order_tracking_id', payment.gateway_transaction_id);
  if (payment.status !== 'pending') {
    return res.json({ status: payment.status, return_url: returnUrl.toString() });
  }
  try {
    const session = await stripe.elementsSession(payment.gateway_transaction_id);
    if (session.reference !== transactionRef || session.currency !== String(payment.currency).toUpperCase()
      || !paymentAmountsMatch(Number(payment.payment_amount), session.amount, session.currency)) {
      console.error('Stripe PaymentIntent does not match stored checkout:', transactionRef);
      return res.status(409).json({ error: 'This payment no longer matches your order. Please start checkout again.' });
    }
    if (session.state !== 'pending') {
      return res.json({ status: session.state, return_url: returnUrl.toString() });
    }
    return res.json({
      status: 'pending',
      intent_status: session.status,
      publishable_key: session.publishableKey,
      client_secret: session.clientSecret,
      amount: session.amount,
      currency: session.currency,
      return_url: returnUrl.toString(),
    });
  } catch (stripeError) {
    console.error('Could not prepare Stripe Elements session:', (stripeError as Error).message);
    return res.status(502).json({ error: 'Card payment is temporarily unavailable. Please try again.' });
  }
});

const confirmPaymentSchema = z.object({
  tx_ref: z.string().regex(/^saplaya-[0-9a-f-]{36}$/i),
  order_tracking_id: z.string().min(1).max(200),
});

const pushResends = new Map<string, { count: number; last: number }>();
const resendSchema = z.object({ tx_ref: z.string().regex(/^saplaya-[0-9a-f-]{36}$/i) });

/** Sends the mobile money PIN prompt again for the customer's own pending payment. */
app.post('/payments/push/resend', requireUser, async (req: AuthedRequest, res) => {
  const parsed = resendSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Payment reference is missing.' });
  const { data: payment, error } = await db.from('checkout_payments')
    .select('provider, gateway_transaction_id, status')
    .eq('transaction_ref', parsed.data.tx_ref)
    .eq('customer_id', req.userId!)
    .maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not find this payment.' });
  if (!payment || payment.provider !== 'snippe' || !String(payment.gateway_transaction_id ?? '').startsWith(SNIPPE_PUSH_PREFIX)) {
    return res.status(404).json({ error: 'This payment cannot send a new prompt.' });
  }
  if (payment.status !== 'pending') return res.status(409).json({ error: 'This payment is no longer waiting for approval.' });
  const now = Date.now();
  const entry = pushResends.get(parsed.data.tx_ref) ?? { count: 0, last: 0 };
  if (entry.count >= 3) return res.status(429).json({ error: 'Too many prompts. Start the payment again from checkout.' });
  if (now - entry.last < 30_000) return res.status(429).json({ error: 'Please wait 30 seconds before asking for another prompt.' });
  const provider = paymentGateway.get('snippe');
  if (!provider?.resendPush) return res.status(503).json({ error: 'Mobile money prompts are unavailable right now.' });
  try {
    await provider.resendPush(String(payment.gateway_transaction_id));
    pushResends.set(parsed.data.tx_ref, { count: entry.count + 1, last: now });
    if (pushResends.size > 5000) pushResends.clear();
    return res.json({ sent: true });
  } catch (cause) {
    console.error('Could not resend the Snippe prompt:', cause instanceof Error ? cause.message : cause);
    return res.status(502).json({ error: 'Could not send a new prompt. Please try again.' });
  }
});

app.post('/payments/confirm', requireUser, async (req: AuthedRequest, res) => {
  const parsed = confirmPaymentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { tx_ref: transactionRef, order_tracking_id: orderTrackingId } = parsed.data;
  const { data: payment, error: paymentError } = await db
    .from('checkout_payments')
    .select(STORED_PAYMENT_COLUMNS)
    .eq('transaction_ref', transactionRef)
    .eq('customer_id', req.userId!)
    .maybeSingle();
  if (paymentError) return res.status(500).json({ error: 'Could not verify this checkout.' });
  if (!payment) return res.status(404).json({ error: 'Payment reference was not found for this account.' });
  if (payment.gateway_transaction_id !== orderTrackingId) {
    return res.status(400).json({ error: 'Payment tracking details do not match this checkout.' });
  }

  try {
    const result = await settlePayment(paymentGateway, settlementStore, payment as StoredPayment);
    if (result.outcome === 'paid') return res.json({ order_id: result.orderId });
    if (result.outcome === 'pending') {
      return res.status(202).json({ status: 'pending', message: 'Payment has not been confirmed yet.' });
    }
    if (result.outcome === 'failed') {
      return res.status(402).json({ error: 'The payment provider confirmed that this payment was not completed.' });
    }
    console.error('Verified payment does not match checkout:', transactionRef, result.reason);
    return res.status(409).json({ error: 'Payment details do not match this checkout. Please contact support.' });
  } catch (error) {
    console.error('Payment verification failed:', error);
    if (error instanceof PaymentProviderError) {
      return res.status(502).json({ error: 'Could not verify the payment right now. Please try again.' });
    }
    return res.status(409).json({ error: 'Payment was received, but the order could not be completed. Please contact support with your payment reference.' });
  }
});

app.post('/admin/payments/pesapal/register-ipn', requirePerm('settings.manage'), async (_req, res) => {
  if (!paymentGateway.get('pesapal') || !publicApiBase) {
    return res.status(503).json({ error: 'Pesapal credentials and PUBLIC_API_URL must be configured.' });
  }
  const { data: existing, error: lookupError } = await db
    .from('payment_provider_config')
    .select('ipn_id')
    .eq('provider', 'pesapal')
    .maybeSingle();
  if (lookupError) {
    console.error('Could not load Pesapal IPN configuration:', lookupError.message);
    return res.status(500).json({ error: 'Could not check existing Pesapal notification configuration.' });
  }

  try {
    const ipnUrl = `${publicApiBase}/api/v1/payments/pesapal-ipn`;
    const registrations = await getRegisteredIpns();
    const matchingRegistration = registrations.find((registration) => registration.url === ipnUrl);
    const ipnId = matchingRegistration?.ipn_id ?? await registerIpn(ipnUrl);
    const { error: saveError } = await db.from('payment_provider_config').upsert({
      provider: 'pesapal',
      ipn_id: ipnId,
      updated_at: new Date().toISOString(),
    });
    if (saveError) {
      console.error('Pesapal IPN was registered but could not be saved:', { ipnId, error: saveError.message });
      return res.status(500).json({ error: 'IPN was registered but could not be saved. Contact support before registering again.' });
    }
    const alreadyRegistered = Boolean(matchingRegistration);
    const replaced = Boolean(existing?.ipn_id && existing.ipn_id !== ipnId);
    console.info('Pesapal IPN configuration verified:', { alreadyRegistered, replaced });
    return res.status(alreadyRegistered ? 200 : 201).json({
      ipn_id: ipnId,
      already_registered: alreadyRegistered,
      replaced,
    });
  } catch (error) {
    console.error('Pesapal IPN registration failed:', error);
    return res.status(502).json({ error: 'Could not verify or configure the payment notification URL.' });
  }
});

app.get('/api/v1/payments/pesapal-ipn', async (req, res) => {
  const orderTrackingId = String(req.query.OrderTrackingId ?? req.query.orderTrackingId ?? '');
  const merchantReference = String(req.query.OrderMerchantReference ?? req.query.merchant_reference ?? '');
  const notificationType = String(req.query.OrderNotificationType ?? req.query.orderNotificationType ?? 'IPNCHANGE');
  const acknowledge = (status: 200 | 500) => ipnAcknowledgement(notificationType, orderTrackingId, merchantReference, status);
  if (!orderTrackingId) return res.status(400).json({ error: 'Missing Pesapal order tracking ID.' });

  if (!paymentGateway.get('pesapal')) return res.status(404).json(acknowledge(500));

  // Pro passes are their own payments.
  if (PRO_REF.test(merchantReference)) {
    try {
      const { data: pro } = await db.from('subscription_payments').select('gateway_transaction_id').eq('transaction_ref', merchantReference).maybeSingle();
      if (!pro || pro.gateway_transaction_id !== orderTrackingId) return res.status(409).json(acknowledge(500));
      await settleProPayment(db, paymentGateway.get('pesapal'), merchantReference);
      return res.status(200).json(acknowledge(200));
    } catch (error) {
      console.error('Pesapal IPN for Pro failed:', error instanceof Error ? error.message : error);
      return res.status(503).json(acknowledge(500));
    }
  }

  const { data: payment, error: lookupError } = await db
    .from('checkout_payments')
    .select(STORED_PAYMENT_COLUMNS)
    .eq('provider', 'pesapal')
    .eq('gateway_transaction_id', orderTrackingId)
    .maybeSingle();
  if (lookupError) {
    console.error('Could not find checkout for Pesapal IPN:', lookupError.message);
    return res.status(503).json(acknowledge(500));
  }
  if (!payment) {
    console.warn('Could not find checkout for Pesapal IPN tracking ID:', orderTrackingId);
    return res.status(503).json(acknowledge(500));
  }
  if (merchantReference && merchantReference !== payment.transaction_ref) {
    console.error('Pesapal IPN merchant reference did not match its tracking ID:', orderTrackingId);
    return res.status(409).json(acknowledge(500));
  }

  try {
    const result = await settlePayment(paymentGateway, settlementStore, payment as StoredPayment);
    if (result.outcome === 'mismatch') {
      console.error('Pesapal notified payment did not match its checkout:', payment.transaction_ref, result.reason);
      return res.status(409).json(acknowledge(500));
    }
    return res.status(200).json(acknowledge(200));
  } catch (error) {
    console.error('Pesapal IPN settlement failed:', error);
    return res.status(503).json(acknowledge(500));
  }
});

app.post('/supplier-applications', requireUser, async (req: AuthedRequest, res) => {
  const parsed = applicationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { data, error } = await db.from('supplier_applications').insert({
    customer_id: req.userId,
    farm_name: parsed.data.farmName,
    contact_name: parsed.data.contactName,
    email: parsed.data.email,
    phone: parsed.data.phone,
    location: parsed.data.location,
    region: parsed.data.region_name,
    country_code: parsed.data.country_code,
    country_name: parsed.data.country_name,
    region_code: parsed.data.region_code,
    region_name: parsed.data.region_name,
    district_code: parsed.data.district_code,
    district_name: parsed.data.district_name,
    products: parsed.data.products,
  }).select('id, status, created_at').single();
  if (error) {
    console.error('Could not save supplier application:', error.message);
    return res.status(500).json({ error: 'Could not submit your application. Please try again.' });
  }
  return res.status(201).json(data);
});


// ======================================================================
// Public: "Become a supplier" form on the landing page
// ======================================================================
const applySchema = z.object({
  farm_name: z.string().min(2).max(120),
  contact_name: z.string().min(2).max(120),
  email: z.string().email(),
  phone: z.string().min(5).max(40),
  country_code: z.string().regex(/^[A-Z]{2}$/),
  country_name: z.string().trim().min(2).max(100),
  region_code: z.string().trim().min(1).max(100),
  region_name: z.string().trim().min(1).max(100),
  district_code: z.string().trim().min(1).max(100).nullable().default(null),
  district_name: z.string().trim().min(1).max(100).nullable().default(null),
  location: z.string().trim().min(2).max(240),
  produce: z.string().min(2).max(300),
  farm_size: z.string().min(2).max(60),
}).refine((value) => (value.district_code === null) === (value.district_name === null), {
  message: 'Provide both district code and name, or leave both empty.',
});

app.post('/apply', async (req: Request, res: Response) => {
  const parsed = applySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { data, error } = await db.from('supplier_applications').insert({
    customer_id: null,
    farm_name: parsed.data.farm_name,
    contact_name: parsed.data.contact_name,
    email: parsed.data.email,
    phone: parsed.data.phone,
    location: parsed.data.location,
    region: parsed.data.region_name,
    country_code: parsed.data.country_code,
    country_name: parsed.data.country_name,
    region_code: parsed.data.region_code,
    region_name: parsed.data.region_name,
    district_code: parsed.data.district_code,
    district_name: parsed.data.district_name,
    farm_size: parsed.data.farm_size,
    products: parsed.data.produce,
  }).select('id').single();
  if (error) {
    console.error('Could not save public supplier application:', error.message);
    return res.status(500).json({ error: 'Could not submit your application. Please try again.' });
  }
  return res.status(201).json({ ok: true, id: data.id });
});

// ======================================================================
// Public: "Sell at the market" form for Market to door vendors
// ======================================================================
const vendorApplySchema = z.object({
  business_name: z.string().trim().min(2).max(120),
  contact_name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().min(5).max(40),
  market_name: z.string().trim().min(2).max(120),
  stall_number: z.string().trim().max(40).optional().default(''),
  hub_id: z.string().uuid().nullable().optional().default(null),
  country_code: z.string().regex(/^[A-Z]{2}$/),
  country_name: z.string().trim().min(2).max(100),
  region_code: z.string().trim().min(1).max(100),
  region_name: z.string().trim().min(1).max(100),
  district_code: z.string().trim().min(1).max(100).nullable().default(null),
  district_name: z.string().trim().min(1).max(100).nullable().default(null),
  goods: z.string().trim().min(2).max(300),
}).refine((value) => (value.district_code === null) === (value.district_name === null), {
  message: 'Provide both district code and name, or leave both empty.',
});

app.post('/vendors/apply', async (req: Request, res: Response) => {
  const parsed = vendorApplySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const value = parsed.data;
  const { data, error } = await db.from('supplier_applications').insert({
    customer_id: null,
    channel: 'market',
    farm_name: value.business_name,
    contact_name: value.contact_name,
    email: value.email,
    phone: value.phone,
    market_name: value.market_name,
    stall_number: value.stall_number || null,
    hub_id: value.hub_id,
    location: [value.stall_number ? `Stall ${value.stall_number}` : null, value.market_name, value.district_name, value.region_name].filter(Boolean).join(', '),
    region: value.region_name,
    country_code: value.country_code,
    country_name: value.country_name,
    region_code: value.region_code,
    region_name: value.region_name,
    district_code: value.district_code,
    district_name: value.district_name,
    products: value.goods,
  }).select('id').single();
  if (error) {
    console.error('Could not save vendor application:', error.message);
    return res.status(500).json({ error: 'Could not submit your application. Please try again.' });
  }
  return res.status(201).json({ ok: true, id: data.id });
});

// ======================================================================
// Admin: who am I
// ======================================================================
app.get('/admin/me', requirePerm(), (req: AuthedRequest, res: Response) => {
  const m = req.member!;
  res.json({
    ...m,
    avatar_path: m.avatar_url,
    avatar_url: m.avatar_url
      ? db.storage.from('team-avatars').getPublicUrl(m.avatar_url).data.publicUrl
      : null,
  });
});

app.get('/admin/memberships', requirePerm(), async (req: AuthedRequest, res: Response) => {
  const { data: memberships, error } = await db
    .from('team_members')
    .select('id, supplier_id, full_name, email, role, status')
    .eq('user_id', req.userId!)
    .in('status', ['active', 'invited'])
    .limit(100);
  if (error) return res.status(503).json({ error: 'Could not load your role memberships.' });
  const roleKeys = [...new Set((memberships ?? []).map((membership) => membership.role))];
  const { data: roles } = await db
    .from('team_roles')
    .select('role_key, name, scope')
    .in('role_key', roleKeys);
  const roleByKey = new Map((roles ?? []).map((role) => [role.role_key, role]));
  // Which seller each role belongs to, so the portals can pick the matching role.
  const sellerIds = [...new Set((memberships ?? []).map((membership) => membership.supplier_id).filter((id): id is string => !!id))];
  const { data: sellers } = sellerIds.length
    ? await db.from('suppliers').select('id, name, channel').in('id', sellerIds)
    : { data: [] as { id: string; name: string; channel: string }[] };
  const sellerById = new Map((sellers ?? []).map((seller) => [seller.id, seller]));
  return res.json((memberships ?? []).map((membership) => {
    const seller = membership.supplier_id ? sellerById.get(membership.supplier_id) : undefined;
    return {
      ...membership,
      role_label: roleByKey.get(membership.role)?.name ?? membership.role,
      role_scope: roleByKey.get(membership.role)?.scope ?? 'platform',
      supplier_name: seller?.name ?? null,
      supplier_channel: membership.supplier_id ? (seller?.channel === 'market' ? 'market' : 'farm') : null,
    };
  }));
});

app.patch('/admin/me', requirePerm(), async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({ full_name: z.string().trim().min(2).max(120) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const m = req.member!;
  const { data, error } = await db
    .from('team_members')
    .update({ full_name: parsed.data.full_name })
    .eq('id', m.id)
    .eq('user_id', req.userId!)
    .select('id, user_id, supplier_id, full_name, email, role, status')
    .maybeSingle();
  if (error) {
    console.error('Could not update the signed-in team member profile:', error.message);
    return res.status(500).json({ error: 'Could not save your profile.' });
  }
  if (!data) return res.status(404).json({ error: 'Your team profile could not be found.' });
  req.member = { ...m, full_name: data.full_name };
  return res.json(req.member);
});

app.get('/admin/dashboard-analytics', requirePerm('dashboard.view'), async (req: AuthedRequest, res: Response) => {
  const m = req.member!;
  const now = new Date();
  const to = req.query.to ? new Date(String(req.query.to)) : now;
  const from = req.query.from ? new Date(String(req.query.from)) : new Date(to.getTime() - 30 * 86_400_000);
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from >= to) {
    return res.status(400).json({ error: 'Choose a valid analytics date range.' });
  }
  if (to.getTime() - from.getTime() > 366 * 86_400_000) {
    return res.status(400).json({ error: 'Analytics date ranges cannot exceed one year.' });
  }

  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(m);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  const { data: analytics, error } = allowedSupplierIds === null
    ? await db.rpc('admin_dashboard_analytics', {
      p_from: from.toISOString(),
      p_to: to.toISOString(),
      p_supplier_id: null,
    })
    : await db.rpc('admin_dashboard_analytics_scoped', {
      p_from: from.toISOString(),
      p_to: to.toISOString(),
      p_supplier_ids: allowedSupplierIds,
    });
  if (error || !analytics) {
    console.error('Could not load aggregated dashboard analytics:', error?.message ?? 'Analytics result was empty.');
    return res.status(500).json({ error: 'Could not load dashboard analytics.' });
  }

  const permissions = new Set(m.permissions);
  const result: Record<string, unknown> = {
    range: { from: from.toISOString(), to: to.toISOString() },
    operations: permissions.has('dashboard.view') ? analytics.summary : undefined,
    finance: permissions.has('finance.view') ? {
      summary: analytics.summary,
      payments: analytics.payments,
      daily: analytics.daily,
      reporting_note: 'Delivered order value is an operational estimate, not a payment settlement or accounting ledger.',
    } : undefined,
    marketing: permissions.has('marketing.view') ? {
      summary: analytics.summary,
      top_products: analytics.top_products,
      categories: analytics.categories,
      modes: analytics.modes,
      daily: analytics.daily,
      reporting_note: 'Campaign attribution and advertising spend are not collected by the current platform.',
    } : undefined,
    stores: permissions.has('stores.view') ? {
      summary: analytics.summary,
      farms: analytics.farms,
    } : undefined,
  };

  if (permissions.has('system.view')) {
    if (allowedSupplierIds !== null) {
      if (allowedSupplierIds.length === 0) {
        result.system = { farms: 0, products: 0, open_applications: 0 };
        return res.json(result);
      }
      const [{ count: farmCount, error: farmError }, { count: productCount, error: productError }, { data: applications, error: applicationError }] = await Promise.all([
        db.from('suppliers').select('id', { count: 'exact', head: true }).eq('status', 'active').in('id', allowedSupplierIds),
        db.from('products').select('id', { count: 'exact', head: true }).in('supplier_id', allowedSupplierIds),
        db.from('supplier_applications').select('country_code, region_code, district_code').in('status', ['new', 'pending', 'reviewing']),
      ]);
      if (farmError || productError || applicationError) {
        console.error('Could not load scoped system dashboard metrics:', farmError?.message ?? productError?.message ?? applicationError?.message);
        return res.status(500).json({ error: 'Could not load scoped system dashboard metrics.' });
      }
      result.system = {
        farms: farmCount ?? 0,
        products: productCount ?? 0,
        open_applications: (applications ?? []).filter((application) => (
          typeof application.country_code === 'string'
          && typeof application.region_code === 'string'
          && memberCanAccessLocation(m, {
            country_code: application.country_code,
            region_code: application.region_code,
            district_code: application.district_code ?? null,
          })
        )).length,
      };
      return res.json(result);
    }
    const counts = await Promise.all([
      db.from('suppliers').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      db.from('products').select('id', { count: 'exact', head: true }),
      db.from('team_members').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      db.from('supplier_applications').select('id', { count: 'exact', head: true }).in('status', ['new', 'pending', 'reviewing']),
      db.from('catalog_products').select('id', { count: 'exact', head: true }).eq('price_approved', false),
      db.from('team_departments').select('id', { count: 'exact', head: true }),
      db.from('team_roles').select('role_key', { count: 'exact', head: true }),
    ]);
    const failedCount = counts.find((count) => count.error);
    if (failedCount?.error) {
      console.error('Could not load system dashboard metrics:', failedCount.error.message);
      return res.status(500).json({ error: 'Could not load system dashboard metrics.' });
    }
    result.system = {
      farms: counts[0].count ?? 0,
      products: counts[1].count ?? 0,
      team_members: counts[2].count ?? 0,
      open_applications: counts[3].count ?? 0,
      pending_catalog_products: counts[4].count ?? 0,
      departments: counts[5].count ?? 0,
      roles: counts[6].count ?? 0,
    };
  }

  return res.json(result);
});

// ======================================================================
// Admin: orders. Platform roles see all farms; farm roles only their own.
// ======================================================================
app.get('/admin/orders', requirePerm('orders.view'), async (req: AuthedRequest, res: Response) => {
  const m = req.member!;
  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(m);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  if (allowedSupplierIds?.length === 0) return res.json([]);
  let q = db
    .from('supplier_orders')
    .select('id, order_id, supplier_id, status, updated_at, orders!supplier_orders_order_id_fkey(id, mode, created_at, delivery_fee, dest_lat, dest_lng, customer_id, delivery_window, requested_delivery_at, special_instructions, payment_method, contact_name, contact_phone, recipient_name, recipient_phone, delivery_address, discount, promo_code, price_channel, shopper_lat, shopper_lng, shopper_accuracy_m, shopper_located_at), order_items!order_items_supplier_order_id_fkey(id, product_id, qty, unit_price, products(name, unit)), supplier_order_assignments(team_member_id, team_members!supplier_order_assignments_team_member_id_fkey(full_name))')
    .order('updated_at', { ascending: false })
    .limit(300);
  if (allowedSupplierIds) q = q.in('supplier_id', allowedSupplierIds);
  if (m.role === 'driver') q = q.in('status', ['packing', 'en_route', 'delivered']);
  const { data, error } = await q;
  if (error) return res.status(500).json({ error: publicErrorMessage(error) });
  const customerIds = [...new Set((data ?? [])
    .flatMap((row) => Array.isArray(row.orders) ? row.orders : row.orders ? [row.orders] : [])
    .map((order) => order.customer_id)
    .filter(Boolean))];
  const orderIds = [...new Set((data ?? []).map((row) => row.order_id).filter(Boolean))];
  const mayViewCustomerContact = !m.supplier_id;
  const [{ data: customers, error: customerError }, { data: paymentContacts, error: paymentContactError }] = mayViewCustomerContact
    ? await Promise.all([
      customerIds.length
        ? db.from('customer_profiles').select('customer_id, full_name, phone').in('customer_id', customerIds)
        : Promise.resolve({ data: [], error: null }),
      orderIds.length
        ? db.from('checkout_payments').select('order_id, customer_name, customer_phone').in('order_id', orderIds)
        : Promise.resolve({ data: [], error: null }),
    ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (customerError || paymentContactError) {
    console.error('Could not load admin order customer details:', customerError?.message ?? paymentContactError?.message);
    return res.status(500).json({ error: 'Could not load orders.' });
  }
  const customerById = new Map((customers ?? []).map((customer) => [customer.customer_id, customer]));
  const paymentContactByOrderId = new Map((paymentContacts ?? []).map((payment) => [payment.order_id, payment]));
  res.json((data ?? []).map((row) => {
    const order = Array.isArray(row.orders) ? row.orders[0] : row.orders;
    const customer = order ? customerById.get(order.customer_id) : undefined;
    const paymentContact = paymentContactByOrderId.get(row.order_id);
    const assignment = relationRecord(row.supplier_order_assignments);
    const assignee = relationRecord(assignment?.team_members);
    // Farms see a first name and an area. Only the farm driver carrying this order sees how to reach the door.
    const deliveryAccess = !m.supplier_id
      || (m.role === 'driver' && assignment?.team_member_id === m.id && ['packing', 'en_route'].includes(String(row.status)));
    const delivery = orderDeliveryDetails(
      order,
      { name: customer?.full_name, phone: customer?.phone },
      { name: paymentContact?.customer_name, phone: paymentContact?.customer_phone },
      { mayViewBuyerContact: mayViewCustomerContact, supplierScoped: Boolean(m.supplier_id), deliveryAccess },
    );
    const orderForResponse = !order ? order
      : !m.supplier_id ? order
      : {
        id: order.id, mode: order.mode, created_at: order.created_at, delivery_window: order.delivery_window,
        requested_delivery_at: order.requested_delivery_at, special_instructions: order.special_instructions,
        payment_method: order.payment_method, delivery_fee: order.delivery_fee,
        contact_name: null, contact_phone: null,
        ...(deliveryAccess ? {
          dest_lat: order.dest_lat, dest_lng: order.dest_lng, delivery_address: order.delivery_address,
          recipient_name: order.recipient_name, recipient_phone: order.recipient_phone,
        } : {}),
      };
    return {
      id: row.id,
      order_id: row.order_id,
      supplier_id: row.supplier_id,
      status: row.status,
      updated_at: row.updated_at,
      code: row.order_id.slice(0, 8).toUpperCase(),
      order: orderForResponse,
      ...delivery,
      assignee_id: typeof assignment?.team_member_id === 'string' ? assignment.team_member_id : null,
      assignee_name: typeof assignee?.full_name === 'string' ? assignee.full_name : null,
      items: (row.order_items ?? []).map((item) => ({
        id: item.id,
        product_id: item.product_id,
        qty: item.qty,
        unit_price: item.unit_price,
        product: item.products,
      })),
    };
  }));
});

const adminOrderItemSchema = z.object({
  product_id: z.string().uuid(),
  qty: z.number().positive().max(10000),
});

const adminCreateOrderSchema = z.object({
  customer_name: z.string().trim().min(2).max(120),
  /** Optional: empty when the customer has no email. */
  customer_email: z.string().trim().max(254).optional().default('')
    .refine((email) => email === '' || z.string().email().safeParse(email).success, 'Enter a valid email address or leave it empty.'),
  customer_phone: z.string().trim().min(5).max(32),
  recipient_name: z.string().trim().min(1).max(120).optional(),
  recipient_phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/).optional(),
  delivery_address: z.string().trim().min(1).max(500).optional(),
  delivery_window: z.enum(['morning', 'evening', '12h', '24h', '48h', '72h', '7d', '10d', '14d']),
  mode: z.enum(['retail', 'wholesale', 'bulk', 'mega_bulk']).default('retail'),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  items: z.array(adminOrderItemSchema).min(1).max(100).superRefine((items, ctx) => {
    const ids = new Set<string>();
    items.forEach((item, index) => {
      if (ids.has(item.product_id)) ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [index, 'product_id'],
        message: 'Each product can only appear once.',
      });
      ids.add(item.product_id);
    });
  }),
}).refine((value) => (value.recipient_name == null) === (value.recipient_phone == null), {
  message: 'Provide both recipient name and recipient phone.',
  path: ['recipient_phone'],
});

type AdminBasketLine = {
  product_id: string; name: string; unit: string; qty: number; unit_price: number;
  tier: 'retail' | 'wholesale' | 'bulk' | 'mega_bulk'; line_total: number;
};
type AdminBasketPlan =
  | { ok: false; status: number; error: string }
  | {
    ok: true; mode: OrderMode; lines: AdminBasketLine[]; distance: number;
    window_ok: boolean; windows: string[]; distance_fee: number | null; speed_fee: number | null;
  };

/**
 * Prices a staff-entered basket the same way the database will check it: every line at its own
 * quantity tier, the highest tier decides the delivery options, and the charge is distance plus timeframe.
 */
async function planAdminBasket(
  member: NonNullable<AuthedRequest['member']>,
  items: { product_id: string; qty: number }[],
  window: string | undefined,
  lat: number | undefined,
  lng: number | undefined,
): Promise<AdminBasketPlan> {
  const { data: products, error: productError } = await db
    .from('products')
    .select('id, name, unit, supplier_id, stock, active, retail_price, wholesale_price, wholesale_min_qty, bulk_price, mega_bulk_price, suppliers(latitude, longitude, status)')
    .in('id', items.map((item) => item.product_id));
  if (productError) return { ok: false, status: 500, error: 'Could not check the selected products.' };
  const ordered = items.map((item) => (products ?? []).find((candidate) => candidate.id === item.product_id));
  if (ordered.some((product) => !product)) {
    return { ok: false, status: 400, error: 'One or more selected products are no longer available.' };
  }
  let distance = 0;
  const lines: AdminBasketLine[] = [];
  for (const [index, item] of items.entries()) {
    const product = ordered[index]!;
    if (!product.active) return { ok: false, status: 409, error: `${product.name} is not on sale right now.` };
    if (product.supplier_id && member.supplier_id && product.supplier_id !== member.supplier_id) {
      return { ok: false, status: 403, error: 'You can only add orders for your own farm.' };
    }
    if (Number(product.stock) < item.qty) {
      return { ok: false, status: 409, error: `${product.name} has only ${Number(product.stock)} ${product.unit ?? ''} in stock.`.replace(/ +\./, '.') };
    }
    const unitPrice = priceForQuantity(product, item.qty);
    if (unitPrice === null) return { ok: false, status: 409, error: `A price is missing for ${product.name}.` };
    const tier = deriveOrderMode([{ qty: item.qty, product: { wholesale_min_qty: Number(product.wholesale_min_qty ?? 1) } }], 'retail');
    lines.push({
      product_id: item.product_id, name: product.name, unit: product.unit ?? '', qty: item.qty,
      unit_price: unitPrice, tier, line_total: Math.round(unitPrice * item.qty),
    });
    if (lat !== undefined && lng !== undefined) {
      const supplier = relationRecord(product.suppliers);
      if (supplier?.latitude != null && supplier?.longitude != null) {
        distance = Math.max(distance, haversineKm(lat, lng, Number(supplier.latitude), Number(supplier.longitude)));
      }
    }
  }
  const mode = basketOrderMode(items, ordered as { wholesale_min_qty: number }[]);
  const windows = isDailyDeliveryMode(mode)
    ? ['morning', ...(isDailyDeliveryWindowAvailable('evening') ? ['evening'] : [])]
    : DELIVERY_ETAS.map((option) => option.value as string);
  const windowOk = window !== undefined && validDeliveryWindow(mode, window) && window !== EMERGENCY_WINDOW && window !== CUSTOM_WINDOW;
  let distanceFee: number | null = null;
  let speedFee: number | null = null;
  if (windowOk) {
    const { data: settings, error: settingsError } = await db
      .from('platform_settings')
      .select('free_radius_km, mid_radius_km, mid_fee, far_fee, delivery_option_fees')
      .eq('id', 'primary')
      .maybeSingle();
    if (settingsError || !settings) return { ok: false, status: 503, error: 'Delivery pricing is not configured.' };
    const charge = await deliveryChargeFor(mode, window!, distance, items, settings);
    if (!charge) return { ok: false, status: 409, error: 'This delivery timeframe has no price set yet. Choose another one.' };
    distanceFee = charge.distance_fee;
    speedFee = charge.speed_fee;
  }
  return { ok: true, mode, lines, distance, window_ok: windowOk, windows, distance_fee: distanceFee, speed_fee: speedFee };
}

const adminQuoteSchema = z.object({
  delivery_window: z.string().max(20).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  items: z.array(adminOrderItemSchema).min(1).max(100),
});

/** Read-only: prices a staff-entered basket so the form can show tiers, delivery options and the total. */
app.post('/admin/orders/quote', requirePerm('orders.view'), async (req: AuthedRequest, res: Response) => {
  const parsed = adminQuoteSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Check the products and quantities.' });
  const plan = await planAdminBasket(req.member!, parsed.data.items, parsed.data.delivery_window, parsed.data.lat, parsed.data.lng);
  if (!plan.ok) return res.status(plan.status).json({ error: plan.error });
  const subtotal = plan.lines.reduce((sum, line) => sum + line.line_total, 0);
  const deliveryFee = plan.window_ok ? (plan.distance_fee ?? 0) + (plan.speed_fee ?? 0) : null;
  return res.json({
    mode: plan.mode,
    lines: plan.lines,
    windows: plan.windows,
    window_ok: plan.window_ok,
    subtotal,
    delivery_fee: deliveryFee,
    total: deliveryFee === null ? null : subtotal + deliveryFee,
  });
});

app.post('/admin/orders', requirePerm('orders.view'), async (req: AuthedRequest, res: Response) => {
  const parsed = adminCreateOrderSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const member = req.member!;

  // Price and check the basket before touching any customer account.
  const plan = await planAdminBasket(member, parsed.data.items, parsed.data.delivery_window, parsed.data.lat, parsed.data.lng);
  if (!plan.ok) return res.status(plan.status).json({ error: plan.error });
  if (!plan.window_ok) return res.status(400).json({ error: deliveryWindowMismatch(plan.mode) });
  const deliveryFee = (plan.distance_fee ?? 0) + (plan.speed_fee ?? 0);

  const normalizedEmail = parsed.data.customer_email.toLowerCase();
  // With an email the order goes to that customer's account (created if new). Without one there is
  // no account to match safely, so the order is recorded as placed by this employee for the customer.
  let customer: { id: string } | undefined;
  if (normalizedEmail) {
    const { data: users, error: listError } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (listError) return res.status(503).json({ error: 'Could not look up the customer account.' });
    customer = (users.users ?? []).find((user) =>
      typeof user.email === 'string' && user.email.trim().toLowerCase() === normalizedEmail
    );
    if (!customer) {
      const created = await db.auth.admin.createUser({
        email: normalizedEmail,
        email_confirm: true,
        user_metadata: { full_name: parsed.data.customer_name },
      });
      if (created.error || !created.data.user) {
        return res.status(409).json({ error: 'Could not create or find this customer account.' });
      }
      customer = created.data.user;
    }
    await db.from('customer_profiles').upsert({
      customer_id: customer.id,
      full_name: parsed.data.customer_name,
      phone: parsed.data.customer_phone,
    });
  } else {
    customer = { id: req.userId! };
  }
  const assistedWithoutAccount = !normalizedEmail;
  const requestKey = `admin-${randomUUID()}`;

  const { data: orderId, error: orderError } = await db.rpc('place_cash_on_delivery_order', {
    p_customer: customer.id,
    p_request_key: requestKey,
    p_mode: plan.mode,
    p_items: plan.lines.map((line) => ({ product_id: line.product_id, qty: line.qty, unit_price: line.unit_price, price_channel: 'office' })),
    p_fee: deliveryFee,
    p_distance: Number(plan.distance.toFixed(2)),
    p_lat: parsed.data.lat ?? 0,
    p_lng: parsed.data.lng ?? 0,
    p_delivery_window: parsed.data.delivery_window,
    p_customer_name: parsed.data.customer_name,
    p_customer_email: normalizedEmail,
    p_customer_phone: parsed.data.customer_phone,
    p_recipient_name: parsed.data.recipient_name ?? null,
    p_recipient_phone: parsed.data.recipient_phone ?? null,
    p_delivery_address: parsed.data.delivery_address ?? null,
  });
  if (orderError || !orderId) {
    const message = orderError?.message ?? '';
    console.error('Could not create admin order:', message || 'Order ID was not returned.');
    if (/not enough stock|no longer available|price .* changed|delivery charge has changed|order mode|refresh checkout|delivery window|delivery timeframe|delivery option|recipient details|delivery address|contact details/i.test(message)) {
      return res.status(409).json({ error: message });
    }
    return res.status(409).json({ error: 'Could not create this order. Check product stock and prices, then try again.' });
  }
  if (assistedWithoutAccount) {
    const { error: assistError } = await db.from('orders').update({ assisted_by: req.userId }).eq('id', orderId);
    if (assistError) console.error('Could not mark assisted order:', assistError.message);
  }
  emailOrderDocuments(db, orderId);
  return res.status(201).json({ order_id: orderId, delivery_fee: deliveryFee, mode: plan.mode });
});

const statusSchema = z.object({ status: z.enum(['pending', 'packing', 'en_route', 'delivered', 'cancelled']) });

// Updating supplier_orders fires the DB trigger -> orders.status -> Supabase Realtime
// -> the customer's tracking screen glows in the new colour.
// Remove single items from a cash-on-delivery order before it leaves. Stock returns and a record is kept.
app.post('/admin/orders/:id/items/remove', requirePerm('orders.update_status'), async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({ item_ids: z.array(z.string().uuid()).min(1).max(80), reason: z.string().trim().max(200).optional() }).safeParse(req.body);
  const orderId = z.string().uuid().safeParse(req.params.id);
  if (!parsed.success || !orderId.success) return res.status(400).json({ error: 'Choose the items to remove.' });
  const m = req.member!;
  if (m.role === 'driver') return res.status(403).json({ error: 'Drivers cannot change order items.' });
  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(m);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  const { data: items, error: itemsError } = await db.from('order_items').select('id, supplier_id').eq('order_id', orderId.data).in('id', parsed.data.item_ids);
  if (itemsError) return res.status(500).json({ error: publicErrorMessage(itemsError) });
  if ((items ?? []).length !== parsed.data.item_ids.length) return res.status(404).json({ error: 'One of these items is no longer on the order. Refresh.' });
  if (allowedSupplierIds && (items ?? []).some((item) => !allowedSupplierIds!.includes(item.supplier_id))) return res.status(403).json({ error: 'You can only change items from your own farms.' });
  const { data, error } = await db.rpc('remove_order_items', {
    p_order: orderId.data, p_items: parsed.data.item_ids, p_actor: m.id, p_actor_name: m.full_name || 'Team member', p_reason: parsed.data.reason ?? null, p_channel: 'admin',
  });
  if (error) {
    const known = removalError(error.message);
    if (known instanceof EofficeHttpError) return res.status(known.status).json({ error: known.message });
    console.error('Could not remove order items:', error.message);
    return res.status(500).json({ error: 'Could not remove these items. Try again.' });
  }
  const { data: quote } = await db.from('eoffice_quotes').select('id, code, hub_id').eq('order_id', orderId.data).maybeSingle();
  if (quote) {
    await db.from('audit_trails').insert({
      actor_id: req.userId ?? null, actor_name: m.full_name || 'Team member', action: 'quote.items_removed', entity: 'quote', entity_id: quote.id, hub_id: quote.hub_id,
      detail: { code: quote.code, order: orderId.data.slice(0, 8).toUpperCase(), items: (data as { removed: unknown }).removed, reason: parsed.data.reason ?? null, channel: 'online' },
    }).then(({ error: auditError }) => { if (auditError) console.error('Could not write the item removal to the audit trail:', auditError.message); });
  }
  res.json(data);
});

app.patch('/admin/supplier-orders/:id/status', requirePerm('orders.update_status'), async (req: AuthedRequest, res: Response) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const m = req.member!;
  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(m);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  if (allowedSupplierIds?.length === 0) return res.status(404).json({ error: 'Not found' });
  if (m.role === 'driver' && !DRIVER_STATUSES.includes(parsed.data.status)) {
    return res.status(403).json({ error: 'Drivers can only mark orders On the way or Delivered' });
  }
  let currentQuery = db.from('supplier_orders').select('status').eq('id', req.params.id);
  if (allowedSupplierIds) currentQuery = currentQuery.in('supplier_id', allowedSupplierIds);
  const { data: current, error: currentError } = await currentQuery.maybeSingle();
  if (currentError) return res.status(500).json({ error: publicErrorMessage(currentError) });
  if (!current) return res.status(404).json({ error: 'Not found' });

  let q = db
    .from('supplier_orders')
    .update({ status: parsed.data.status, updated_at: new Date().toISOString(), status_updated_by: m.id })
    .eq('id', req.params.id);
  if (allowedSupplierIds) q = q.in('supplier_id', allowedSupplierIds);
  const { data, error } = await q.select().maybeSingle();
  if (error) return res.status(500).json({ error: publicErrorMessage(error) });
  if (!data) return res.status(404).json({ error: 'Not found' });
  if (current.status !== data.status) {
    void notifyCustomerOrderStatus(data.order_id, data.status).catch((notificationError: unknown) => {
      console.error('Could not send customer order status notification:', notificationError);
    });
  }
  res.json(data);
});

// ======================================================================
// Admin: products, inventory
// ======================================================================
app.get('/admin/products', requirePerm('products.view'), async (req: AuthedRequest, res: Response) => {
  const m = req.member!;
  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(m);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  if (allowedSupplierIds?.length === 0) return res.json([]);
  let q = db.from('products').select('*').order('name');
  if (allowedSupplierIds) q = q.in('supplier_id', allowedSupplierIds);
  const { data, error } = await q;
  if (error) return res.status(500).json({ error: publicErrorMessage(error) });
  const catalogIds = [...new Set((data ?? [])
    .map((product) => product.catalog_product_id)
    .filter((id): id is string => typeof id === 'string'))];
  const catalogs = catalogIds.length
    ? await db.from('catalog_products').select('id, price_approved').in('id', catalogIds)
    : { data: [], error: null };
  if (catalogs.error) {
    console.error('Could not load catalog approval status for product listings:', catalogs.error.message);
    return res.status(500).json({ error: 'Could not load product approval status.' });
  }
  const approvals = new Map((catalogs.data ?? []).map((catalog) => [catalog.id, catalog.price_approved]));
  res.json((data ?? []).map((product) => {
    const { bulk_price, mega_bulk_price, ...safeProduct } = product;
    return {
      ...safeProduct,
      ...(canViewTierPricing(m) ? { bulk_price, mega_bulk_price } : {}),
      approval_status: !product.catalog_product_id
        ? 'unlinked'
        : approvals.get(product.catalog_product_id) ? 'approved' : 'pending',
    };
  }));
});

const productSchema = z.object({
  name: z.string().min(2), category: z.string().optional(), unit: z.string().default('kg'),
  retail_price: z.number().int().min(2), wholesale_price: z.number().int().positive(),
  wholesale_min_qty: z.number().int().positive().default(100), stock: z.number().min(0).default(0),
  low_stock_at: z.number().min(0).default(10),
  image_url: z.string().url().nullable().optional(), active: z.boolean().default(true),
});
const productCreateSchema = productSchema.extend({ supplier_id: z.string().uuid().optional() });

app.post('/admin/products', requirePerm('products.edit'), async (req: AuthedRequest, res: Response) => {
  const parsed = productCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const m = req.member!;
  const supplierId = m.supplier_id ?? parsed.data.supplier_id;
  if (!supplierId) return res.status(400).json({ error: 'Choose a farm for this product.' });
  if (m.supplier_id && supplierId !== m.supplier_id) {
    return res.status(403).json({ error: 'You can only add products to your own farm.' });
  }
  try {
    if (!await memberCanAccessSupplier(m, supplierId)) return res.status(404).json({ error: 'Farm not found.' });
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  const { data, error } = await db.rpc('create_product_with_stock', {
    p_supplier_id: supplierId,
    p_name: parsed.data.name,
    p_category: parsed.data.category ?? null,
    p_unit: parsed.data.unit,
    p_retail_price: parsed.data.retail_price,
    p_wholesale_price: parsed.data.wholesale_price,
    p_wholesale_min_qty: parsed.data.wholesale_min_qty,
    p_stock: parsed.data.stock,
    p_low_stock_at: parsed.data.low_stock_at,
    p_image_url: parsed.data.image_url ?? null,
    p_active: parsed.data.active,
  });
  if (error?.code === '23505') {
    return res.status(409).json({ error: 'A listing with this product name already exists at your farm. Update that listing or choose it from the approved catalog.' });
  }
  if (error) {
    console.error('Could not create farm product:', error.message);
    return res.status(500).json({ error: 'Could not create this product.' });
  }
  res.status(201).json(data);
});

app.patch('/admin/products/:id', requirePerm('products.edit'), async (req: AuthedRequest, res: Response) => {
  const parsed = productSchema.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const m = req.member!;
  const { data: current, error: currentError } = await db.from('products')
    .select('supplier_id')
    .eq('id', req.params.id)
    .maybeSingle();
  if (currentError) return res.status(500).json({ error: 'Could not load this product.' });
  if (!current || (m.supplier_id && current.supplier_id !== m.supplier_id)) return res.status(404).json({ error: 'Product not found.' });
  try {
    if (!await memberCanAccessSupplier(m, current.supplier_id)) return res.status(404).json({ error: 'Product not found.' });
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  const { stock: _ignored, ...safe } = parsed.data; // stock only changes via /admin/restock so every change is logged
  const { data, error } = await db.from('products').update(safe).eq('id', req.params.id).eq('supplier_id', current.supplier_id).select().maybeSingle();
  if (error?.code === '23505') {
    return res.status(409).json({ error: 'A listing with this product name already exists at your farm. Update that listing or choose it from the approved catalog.' });
  }
  if (error) return res.status(500).json({ error: publicErrorMessage(error) });
  if (!data) return res.status(404).json({ error: 'Not found' });
  res.json(data);
});

app.post('/admin/products/:id/merge', requirePerm('suppliers.manage'), async (req: AuthedRequest, res: Response) => {
  if (!isPlatformAdministrator(req.member!)) return res.status(403).json({ error: 'Only platform owners and administrators can merge products.' });
  const sourceId = z.string().uuid().safeParse(req.params.id);
  const target = z.object({ target_product_id: z.string().uuid() }).safeParse(req.body);
  if (!sourceId.success || !target.success) {
    return res.status(400).json({ error: target.success ? 'Invalid source product ID.' : target.error.flatten() });
  }
  const { data, error } = await db.rpc('merge_farm_products', {
    p_source_product_id: sourceId.data,
    p_target_product_id: target.data.target_product_id,
  });
  if (error) {
    console.error('Could not merge farm product records:', error.message);
    return res.status(409).json({ error: publicErrorMessage(error) });
  }
  return res.json(data);
});

app.delete('/admin/products/:id', requirePerm('products.edit'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid product ID.' });

  const { data: product, error: productError } = await db.from('products')
    .select('supplier_id')
    .eq('id', id.data)
    .maybeSingle();
  if (productError) {
    console.error('Could not load farm product before removal:', productError.message);
    return res.status(500).json({ error: 'Could not load this product.' });
  }
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  try {
    if (!await memberCanAccessSupplier(req.member!, product.supplier_id)) {
      return res.status(404).json({ error: 'Product not found.' });
    }
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }

  const { data, error } = await db.rpc('archive_farm_product', { p_product_id: id.data });
  if (error) {
    console.error('Could not remove farm product:', error.message);
    return res.status(409).json({ error: publicErrorMessage(error) });
  }
  return res.json(data);
});

app.get('/admin/stockable-catalog', requirePerm('products.view'), async (req: AuthedRequest, res: Response) => {
  const m = req.member!;
  let supplierId = m.supplier_id;
  if (!supplierId) {
    if (m.supplier_id) return res.status(403).json({ error: 'Choose a farm for shared-catalog stock.' });
    const parsedSupplierId = z.string().uuid().safeParse(req.query.supplier_id);
    if (!parsedSupplierId.success) return res.status(400).json({ error: 'Choose a farm first.' });
    supplierId = parsedSupplierId.data;
  }
  try {
    if (!await memberCanAccessSupplier(m, supplierId)) return res.status(404).json({ error: 'Farm not found.' });
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }

  const [{ data: items, error: catalogError }, { data: listings, error: listingsError }] = await Promise.all([
    db.from('catalog_products')
      .select('id, name, category, unit, retail_price, wholesale_price, wholesale_min_qty, image_url, price_approved')
      .eq('price_approved', true).order('category').order('name'),
    db.from('products')
      .select('id, catalog_product_id, name, stock, active')
      .eq('supplier_id', supplierId)
      .order('name'),
  ]);
  if (catalogError || listingsError) {
    console.error('Could not load shared catalog stocking data:', catalogError?.message ?? listingsError?.message);
    return res.status(500).json({ error: 'Could not load shared products for this farm.' });
  }
  return res.json({ items, listings });
});

const stockCatalogSchema = z.object({
  supplier_id: z.string().uuid().optional(),
  qty: z.number().positive().max(10000).default(10),
});

app.post('/admin/catalog/:id/stock', requirePerm('stock.adjust'), async (req: AuthedRequest, res: Response) => {
  const catalogProductId = z.string().uuid().safeParse(req.params.id);
  const parsed = stockCatalogSchema.safeParse(req.body);
  if (!catalogProductId.success || !parsed.success) {
    return res.status(400).json({ error: parsed.success ? 'Invalid shared product ID.' : parsed.error.flatten() });
  }
  const m = req.member!;
  let supplierId = m.supplier_id;
  if (!supplierId) {
    if (m.supplier_id || !parsed.data.supplier_id) {
      return res.status(400).json({ error: 'Choose a farm for this shared product.' });
    }
    supplierId = parsed.data.supplier_id;
  } else if (parsed.data.supplier_id && parsed.data.supplier_id !== supplierId) {
    return res.status(403).json({ error: 'You can only add stock to your own farm.' });
  }
  try {
    if (!await memberCanAccessSupplier(m, supplierId)) return res.status(404).json({ error: 'Farm not found.' });
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }

  const { data, error } = await db.rpc('stock_catalog_product_for_farm', {
    p_catalog_product_id: catalogProductId.data,
    p_supplier_id: supplierId,
    p_qty: parsed.data.qty,
  });
  if (error) {
    console.error('Could not stock a shared catalog product:', error.message);
    const status = error.message.includes('not found') ? 404
      : error.message.includes('not been approved') || error.message.includes('active farm') ? 409
        : 500;
    return res.status(status).json({
      error: status === 409 ? 'This shared product is not available for this action.'
        : status === 404 ? 'This shared product could not be found.' : 'Could not add stock to this farm.',
    });
  }
  return res.json(data);
});

app.post('/admin/catalog/:id/publish', requirePerm('stock.adjust'), async (req: AuthedRequest, res: Response) => {
  const catalogProductId = z.string().uuid().safeParse(req.params.id);
  const parsed = z.object({ supplier_id: z.string().uuid().optional() }).safeParse(req.body);
  if (!catalogProductId.success || !parsed.success) {
    return res.status(400).json({ error: parsed.success ? 'Invalid shared product ID.' : parsed.error.flatten() });
  }
  const m = req.member!;
  let supplierId = m.supplier_id;
  if (!supplierId) {
    if (m.supplier_id || !parsed.data.supplier_id) {
      return res.status(400).json({ error: 'Choose a farm for this shared product.' });
    }
    supplierId = parsed.data.supplier_id;
  } else if (parsed.data.supplier_id && parsed.data.supplier_id !== supplierId) {
    return res.status(403).json({ error: 'You can only publish products for your own farm.' });
  }
  try {
    if (!await memberCanAccessSupplier(m, supplierId)) return res.status(404).json({ error: 'Farm not found.' });
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }

  const { data, error } = await db.rpc('publish_catalog_product_for_farm', {
    p_catalog_product_id: catalogProductId.data,
    p_supplier_id: supplierId,
  });
  if (error) {
    console.error('Could not make a shared product available:', error.message);
    const status = error.message.includes('not found') ? 404 : error.message.includes('not been approved') ? 409 : 500;
    return res.status(status).json({
      error: status === 409 ? 'This shared product is not available for this action.'
        : status === 404 ? 'This shared product is not ready to be shown.' : 'Could not make this product available.',
    });
  }
  return res.json(data);
});

app.get('/admin/catalog', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(req.member!);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  const proposalQuery = allowedSupplierIds?.length === 0
    ? Promise.resolve({ data: [], error: null })
    : (() => {
      let query = db.from('catalog_price_proposals')
        .select('id, catalog_product_id, supplier_id, product_id, retail_price, wholesale_price, status, created_at')
        .eq('status', 'pending')
        .order('created_at');
      if (allowedSupplierIds) query = query.in('supplier_id', allowedSupplierIds);
      return query;
    })();
  const [{ data: items, error: catalogError }, { data: proposals, error: proposalError }] = await Promise.all([
    db.from('catalog_products').select('*').order('category').order('name'),
    proposalQuery,
  ]);
  if (catalogError || proposalError) {
    console.error('Could not load the central product catalog:', catalogError?.message ?? proposalError?.message);
    return res.status(500).json({ error: 'Could not load the product catalog.' });
  }
  const safeItems = (items ?? []).map((item) => {
    const { bulk_price, mega_bulk_price, ...safeItem } = item;
    return {
      ...safeItem,
      ...(canViewTierPricing(req.member!) ? { bulk_price, mega_bulk_price } : {}),
    };
  });
  return res.json({ items: safeItems, proposals });
});

const catalogCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(80),
  unit: z.string().trim().min(1).max(24),
  retail_price: z.number().int().min(2),
  wholesale_price: z.number().int().positive(),
  wholesale_min_qty: z.number().int().positive(),
  bulk_price: z.number().int().positive().nullable().default(null),
  mega_bulk_price: z.number().int().positive().nullable().default(null),
  image_url: z.string().url().nullable(),
  price_approved: z.boolean().default(false),
}).refine((value) => value.wholesale_price < value.retail_price, {
  message: 'Wholesale price must be lower than retail price.',
  path: ['wholesale_price'],
}).refine((value) => (
  (value.bulk_price === null || value.bulk_price <= value.wholesale_price)
  && (value.mega_bulk_price === null || (value.bulk_price !== null && value.mega_bulk_price <= value.bulk_price))
), {
  message: 'Set a bulk price no higher than wholesale, and a mega-bulk price no higher than bulk.',
  path: ['bulk_price'],
});

app.post('/admin/catalog', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = catalogCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  if (!canViewTierPricing(req.member!) && (parsed.data.bulk_price !== null || parsed.data.mega_bulk_price !== null)) {
    return res.status(403).json({ error: 'Only farm owners and platform administrators can set confidential volume prices.' });
  }
  const { data, error } = await db.from('catalog_products').insert(parsed.data).select('*').single();
  if (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'A catalog product with this name already exists.' });
    console.error('Could not add a shared catalog product:', error.message);
    return res.status(500).json({ error: 'Could not add this catalog product.' });
  }
  const { bulk_price, mega_bulk_price, ...safeData } = data;
  return res.status(201).json({
    ...safeData,
    ...(canViewTierPricing(req.member!) ? { bulk_price, mega_bulk_price } : {}),
  });
});

const catalogUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(80),
  unit: z.string().trim().min(1).max(24),
  retail_price: z.number().int().min(2),
  wholesale_price: z.number().int().positive(),
  wholesale_min_qty: z.number().int().positive(),
  bulk_price: z.number().int().positive().nullable(),
  mega_bulk_price: z.number().int().positive().nullable(),
  image_url: z.string().url().nullable(),
  price_approved: z.boolean(),
}).refine((value) => value.wholesale_price < value.retail_price, {
  message: 'Wholesale price must be lower than retail price.',
  path: ['wholesale_price'],
}).refine((value) => (
  (value.bulk_price === null || value.bulk_price <= value.wholesale_price)
  && (value.mega_bulk_price === null || (value.bulk_price !== null && value.mega_bulk_price <= value.bulk_price))
), {
  message: 'Set a bulk price no higher than wholesale, and a mega-bulk price no higher than bulk.',
  path: ['bulk_price'],
});

app.patch('/admin/catalog/:id', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = catalogUpdateSchema.safeParse(req.body);
  if (!id.success || !parsed.success) {
    return res.status(400).json({ error: parsed.success ? 'Invalid catalog product ID.' : parsed.error.flatten() });
  }
  const { bulk_price: _bulkPrice, mega_bulk_price: _megaBulkPrice, ...publicUpdates } = parsed.data;
  const { data, error } = await db.from('catalog_products')
    .update(canViewTierPricing(req.member!) ? parsed.data : publicUpdates)
    .eq('id', id.data)
    .select()
    .maybeSingle();
  if (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'This name conflicts with an existing catalog or farm listing.' });
    }
    console.error('Could not update central catalog pricing:', error.message);
    return res.status(500).json({ error: 'Could not update this catalog product.' });
  }
  if (!data) return res.status(404).json({ error: 'Catalog product not found.' });
  const { bulk_price, mega_bulk_price, ...safeData } = data;
  return res.json({
    ...safeData,
    ...(canViewTierPricing(req.member!) ? { bulk_price, mega_bulk_price } : {}),
  });
});

app.delete('/admin/catalog/:id', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid catalog product ID.' });

  const { data, error } = await db.from('catalog_products')
    .update({ price_approved: false })
    .eq('id', id.data)
    .select('id')
    .maybeSingle();
  if (error) {
    console.error('Could not remove a product from the approved catalog:', error.message);
    return res.status(500).json({ error: 'Could not remove this approved product.' });
  }
  if (!data) return res.status(404).json({ error: 'Catalog product not found.' });
  return res.json({ id: data.id, removed: true });
});

/* Cabinets (product families), drawer settings and tier minimums. */
app.get('/admin/families', requirePerm('catalog.manage'), async (_req: AuthedRequest, res: Response) => {
  const [{ data: families, error }, { data: settings, error: settingsError }] = await Promise.all([
    db.from('product_families').select('*').order('name'),
    db.from('platform_settings').select('tier_min_order_value').eq('id', 'primary').maybeSingle(),
  ]);
  if (error || settingsError) {
    console.error('Could not load product families:', error?.message ?? settingsError?.message);
    return res.status(500).json({ error: 'Could not load product families.' });
  }
  return res.json({ items: families ?? [], tier_min_order_value: tierMinimumsFrom(settings?.tier_min_order_value) });
});

app.post('/admin/families', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = familySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { data, error } = await db.from('product_families').insert(parsed.data).select('*').single();
  if (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'A product family with this name already exists.' });
    console.error('Could not add a product family:', error.message);
    return res.status(500).json({ error: 'Could not add this product family.' });
  }
  return res.status(201).json(data);
});

app.patch('/admin/families/:id', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = familySchema.partial().safeParse(req.body);
  if (!id.success || !parsed.success) {
    return res.status(400).json({ error: parsed.success ? 'Invalid product family ID.' : parsed.error.flatten() });
  }
  const { data, error } = await db.from('product_families')
    .update({ ...parsed.data, updated_at: new Date().toISOString() })
    .eq('id', id.data).select('*').maybeSingle();
  if (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'A product family with this name already exists.' });
    console.error('Could not update a product family:', error.message);
    return res.status(500).json({ error: 'Could not update this product family.' });
  }
  if (!data) return res.status(404).json({ error: 'Product family not found.' });
  return res.json(data);
});

/** A product's base price; every option priced by percentage is repriced with it. */
app.put('/admin/families/:id/base-price', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = familyBasePriceSchema.safeParse(req.body);
  if (!id.success || !parsed.success) {
    return res.status(400).json({ error: parsed.success ? 'Invalid product family ID.' : parsed.error.flatten() });
  }
  const { data: repriced, error } = await db.rpc('set_family_base_price', {
    p_family: id.data,
    p_base: parsed.data.base_retail_price,
    p_unit: parsed.data.base_unit ?? null,
  });
  if (error) {
    if (error.code === 'P0002') return res.status(404).json({ error: 'Product family not found.' });
    if (error.code === '22023') return res.status(400).json({ error: error.message });
    console.error('Could not set a base price:', error.message);
    return res.status(500).json({ error: 'Could not set this base price.' });
  }
  const { data: family } = await db.from('product_families').select('*').eq('id', id.data).maybeSingle();
  return res.json({ family, repriced: Number(repriced) || 0 });
});

/** A product's own Classic / Premium percentages; null for a level uses the platform percentage. */
app.put('/admin/families/:id/package-percentages', requirePerm('settings.manage'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const level = z.number().int().min(0).max(MAX_PACKAGE_PERCENT).nullable();
  const parsed = z.object({ classic: level, premium: level }).strict().safeParse(req.body);
  if (!id.success || !parsed.success) {
    return res.status(400).json({ error: parsed.success ? 'Invalid product family ID.' : parsed.error.flatten() });
  }
  const value = Object.fromEntries(Object.entries(parsed.data).filter(([, percent]) => percent !== null));
  const { data, error } = await db.from('product_families')
    .update({ package_percentages: Object.keys(value).length ? value : null, updated_at: new Date().toISOString() })
    .eq('id', id.data).select('*').maybeSingle();
  if (error) {
    console.error('Could not save product package percentages:', error.message);
    return res.status(500).json({ error: 'Could not save these percentages.' });
  }
  if (!data) return res.status(404).json({ error: 'Product family not found.' });
  packageRates = null;
  return res.json(data);
});

/** Drawer settings for one catalog product: family, attributes, pack sizes and minimum order. */
app.patch('/admin/catalog/:id/variant', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = variantUpdateSchema.safeParse(req.body);
  if (!id.success || !parsed.success) {
    return res.status(400).json({ error: parsed.success ? 'Invalid catalog product ID.' : parsed.error.flatten() });
  }
  const { price_percent: pricePercent, ...fields } = parsed.data;
  const columns = 'id, name, unit, family_id, retail_price, price_percent, color, variety, tier, grade, origin, size_class, cultivation, condition, ripeness, custom_options, min_order_qty, pack_options';
  const { data, error } = Object.keys(fields).length
    ? await db.from('catalog_products').update(fields).eq('id', id.data).select(columns).maybeSingle()
    : await db.from('catalog_products').select(columns).eq('id', id.data).maybeSingle();
  if (error) {
    if (error.code === '23503') return res.status(400).json({ error: 'That product family does not exist.' });
    console.error('Could not update drawer settings:', error.message);
    return res.status(500).json({ error: 'Could not update this product.' });
  }
  if (!data) return res.status(404).json({ error: 'Catalog product not found.' });
  if (pricePercent === undefined) return res.json(data);
  // The option's price follows its percentage; wholesale, bulk and farm listings follow the price.
  const priced = await db.rpc('set_option_price', { p_id: id.data, p_percent: pricePercent });
  if (priced.error) {
    if (priced.error.code === '22023') return res.status(400).json({ error: priced.error.message });
    console.error('Could not set an option price:', priced.error.message);
    return res.status(500).json({ error: 'Could not set this option price.' });
  }
  const { data: updated } = await db.from('catalog_products').select(columns).eq('id', id.data).maybeSingle();
  return res.json(updated ?? data);
});

app.put('/admin/tier-minimums', requirePerm('settings.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({
    essential: z.number().int().min(0).max(100_000_000).optional(),
    classic: z.number().int().min(0).max(100_000_000).optional(),
    premium: z.number().int().min(0).max(100_000_000).optional(),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const value = tierMinimumsFrom(parsed.data);
  const { error } = await db.from('platform_settings').update({ tier_min_order_value: value }).eq('id', 'primary');
  if (error) {
    console.error('Could not save tier minimums:', error.message);
    return res.status(500).json({ error: 'Could not save tier minimums.' });
  }
  return res.json({ tier_min_order_value: value });
});

app.post('/admin/catalog-proposals/:id/review', requirePerm('catalog.manage'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = z.object({ approve: z.boolean() }).safeParse(req.body);
  if (!id.success || !parsed.success) {
    return res.status(400).json({ error: parsed.success ? 'Invalid price proposal ID.' : parsed.error.flatten() });
  }
  const { data: proposal, error: proposalError } = await db.from('catalog_price_proposals')
    .select('supplier_id')
    .eq('id', id.data)
    .maybeSingle();
  if (proposalError) return res.status(500).json({ error: 'Could not load this price proposal.' });
  if (!proposal) return res.status(404).json({ error: 'Price proposal not found.' });
  try {
    if (!await memberCanAccessSupplier(req.member!, proposal.supplier_id)) return res.status(404).json({ error: 'Price proposal not found.' });
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  const { data, error } = await db.rpc('review_catalog_price_proposal', {
    p_proposal_id: id.data,
    p_approve: parsed.data.approve,
  });
  if (error || !data) {
    console.error('Could not review catalog price proposal:', error?.message ?? 'Proposal was not found.');
    return res.status(error?.message.includes('not found') ? 404 : 409).json({ error: 'Could not review this price proposal.' });
  }
  return res.json({ catalog_product_id: data, status: parsed.data.approve ? 'approved' : 'rejected' });
});

app.get('/admin/inventory-movements', requirePerm('inventory.view'), async (req: AuthedRequest, res: Response) => {
  const m = req.member!;
  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(m);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  if (allowedSupplierIds?.length === 0) return res.json([]);
  let q = db
    .from('inventory_movements')
    .select('id, supplier_id, product_id, kind, qty_change, stock_after, created_at, order_id, products(name, unit, image_url), suppliers(name)')
    .order('created_at', { ascending: false })
    .limit(200);
  if (allowedSupplierIds) q = q.in('supplier_id', allowedSupplierIds);
  const { data, error } = await q;
  if (error) return res.status(500).json({ error: publicErrorMessage(error) });
  res.json((data ?? []).map((movement) => {
    const product = relationRecord(movement.products);
    const supplier = relationRecord(movement.suppliers);
    return {
      ...movement,
      product_name: typeof product?.name === 'string' ? product.name : null,
      product_unit: typeof product?.unit === 'string' ? product.unit : null,
      product_image: typeof product?.image_url === 'string' ? product.image_url : null,
      farm_name: typeof supplier?.name === 'string' ? supplier.name : null,
    };
  }));
});

const restockSchema = z.object({ product_id: z.string().uuid(), qty: z.number().positive().max(10000) });

app.post('/admin/restock', requirePerm('stock.adjust'), async (req: AuthedRequest, res: Response) => {
  const parsed = restockSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const m = req.member!;
  let supplierId = m.supplier_id;
  if (!supplierId) {
    if (m.supplier_id) return res.status(403).json({ error: 'Choose a farm product to add stock.' });
    const { data: product, error: productError } = await db.from('products')
      .select('supplier_id')
      .eq('id', parsed.data.product_id)
      .maybeSingle();
    if (productError) {
      console.error('Could not find the farm for this product restock:', productError.message);
      return res.status(500).json({ error: 'Could not load this product.' });
    }
    if (!product) return res.status(404).json({ error: 'Product not found.' });
    supplierId = product.supplier_id;
    if (!supplierId) return res.status(404).json({ error: 'Product not found.' });
    try {
      if (!await memberCanAccessSupplier(m, supplierId)) return res.status(404).json({ error: 'Product not found.' });
    } catch (scopeError) {
      return res.status(503).json({ error: publicErrorMessage(scopeError) });
    }
  }
  const { data: stockAfter, error } = await db.rpc('restock_product', {
    p_product_id: parsed.data.product_id,
    p_qty: parsed.data.qty,
    p_supplier_id: supplierId,
  });
  if (error) {
    console.error('Could not restock product:', error.message);
    return res.status(error.message.includes('not found') ? 404 : 500).json({ error: 'Could not update product stock.' });
  }
  return res.json({ stock: stockAfter });
});

// ======================================================================
// Market to door: monitoring vendors, and every seller's own dashboard
// ======================================================================
type SellerSummaryRow = Record<string, unknown> & { id: string };

async function sellerSummaries(channel: SellerChannel | null, supplierId: string | null): Promise<SellerSummaryRow[]> {
  const { data, error } = await db.rpc('seller_activity_summary', { p_channel: channel, p_supplier: supplierId });
  if (error) throw new Error(error.message);
  return (data ?? []) as SellerSummaryRow[];
}

/** Recent things a seller did or received: order updates, listing changes and best sellers. */
async function sellerActivity(supplierId: string) {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const [ordersResult, listingsResult, linesResult] = await Promise.all([
    db.from('supplier_orders').select('id, order_id, status, updated_at').eq('supplier_id', supplierId)
      .order('updated_at', { ascending: false, nullsFirst: false }).limit(15),
    db.from('products').select('id, name, unit, retail_price, stock, active, low_stock_at, updated_at, created_at').eq('supplier_id', supplierId)
      .order('updated_at', { ascending: false, nullsFirst: false }).limit(15),
    db.from('order_items').select('product_id, qty, unit_price, orders!inner(created_at, status)').eq('supplier_id', supplierId)
      .gte('orders.created_at', since).neq('orders.status', 'cancelled').limit(2000),
  ]);
  const failure = ordersResult.error ?? listingsResult.error ?? linesResult.error;
  if (failure) throw new Error(failure.message);
  const orderIds = (ordersResult.data ?? []).map((row) => row.order_id);
  const { data: orderRows, error: orderError } = orderIds.length
    ? await db.from('orders').select('id, created_at, subtotal, status').in('id', orderIds)
    : { data: [], error: null };
  if (orderError) throw new Error(orderError.message);
  const orderById = new Map((orderRows ?? []).map((row) => [row.id, row]));
  const totals = new Map<string, { qty: number; value: number }>();
  for (const line of linesResult.data ?? []) {
    const current = totals.get(line.product_id) ?? { qty: 0, value: 0 };
    current.qty += Number(line.qty) || 0;
    current.value += Math.round((Number(line.qty) || 0) * (Number(line.unit_price) || 0));
    totals.set(line.product_id, current);
  }
  const topIds = [...totals.entries()].sort((a, b) => b[1].value - a[1].value).slice(0, 5).map(([id]) => id);
  const { data: topRows, error: topError } = topIds.length
    ? await db.from('products').select('id, name, unit').in('id', topIds)
    : { data: [], error: null };
  if (topError) throw new Error(topError.message);
  const nameById = new Map((topRows ?? []).map((row) => [row.id, row]));
  return {
    orders: (ordersResult.data ?? []).map((row) => ({
      id: row.id,
      order_id: row.order_id,
      reference: String(row.order_id).slice(0, 8).toUpperCase(),
      status: row.status,
      updated_at: row.updated_at,
      placed_at: orderById.get(row.order_id)?.created_at ?? null,
    })),
    listings: (listingsResult.data ?? []).map((row) => ({
      id: row.id, name: row.name, unit: row.unit, retail_price: row.retail_price, stock: Number(row.stock),
      active: row.active, low: row.low_stock_at !== null && Number(row.stock) <= Number(row.low_stock_at),
      changed_at: row.updated_at ?? row.created_at,
    })),
    top_products: topIds.map((id) => ({
      id, name: nameById.get(id)?.name ?? 'Product', unit: nameById.get(id)?.unit ?? null,
      qty: totals.get(id)!.qty, value: totals.get(id)!.value,
    })),
  };
}

/** Staff list of every market vendor with live figures, plus vendor applications waiting. */
app.get('/admin/vendors', requirePerm('suppliers.view_all'), async (req: AuthedRequest, res: Response) => {
  if (req.member!.supplier_id) return res.status(403).json({ error: 'Only Saplaya staff can monitor vendors.' });
  try {
    const allowed = await scopedSupplierIds(req.member!);
    const rows = (await sellerSummaries('market', null)).filter((row) => !allowed || allowed.includes(row.id));
    const { data: applications, error } = await db.from('supplier_applications')
      .select('id, farm_name, contact_name, phone, email, market_name, stall_number, region_name, district_name, products, status, created_at')
      .eq('channel', 'market').in('status', ['new', 'pending', 'reviewing']).order('created_at', { ascending: false }).limit(100);
    if (error) throw new Error(error.message);
    return res.json({ vendors: rows, applications: applications ?? [] });
  } catch (error) {
    console.error('Could not load vendors:', error instanceof Error ? error.message : error);
    return res.status(503).json({ error: 'Could not load vendors right now.' });
  }
});

app.get('/admin/vendors/:id/activity', requirePerm('suppliers.view_all'), async (req: AuthedRequest, res: Response) => {
  if (req.member!.supplier_id) return res.status(403).json({ error: 'Only Saplaya staff can monitor vendors.' });
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Unknown vendor.' });
  try {
    if (!await memberCanAccessSupplier(req.member!, id.data)) return res.status(404).json({ error: 'Vendor not found.' });
    const [summary] = await sellerSummaries(null, id.data);
    if (!summary) return res.status(404).json({ error: 'Vendor not found.' });
    return res.json({ summary, ...(await sellerActivity(id.data)) });
  } catch (error) {
    console.error('Could not load vendor activity:', error instanceof Error ? error.message : error);
    return res.status(503).json({ error: 'Could not load this vendor right now.' });
  }
});

/** Staff update a vendor's stall details or suspend and reactivate them. */
app.patch('/admin/vendors/:id', requirePerm('suppliers.manage'), async (req: AuthedRequest, res: Response) => {
  if (req.member!.supplier_id) return res.status(403).json({ error: 'Only Saplaya staff can manage vendors.' });
  const id = z.string().uuid().safeParse(req.params.id);
  const body = z.object({
    status: z.enum(['active', 'suspended']).optional(),
    market_name: z.string().trim().min(2).max(120).optional(),
    stall_number: z.string().trim().max(40).nullable().optional(),
  }).strict().safeParse(req.body);
  if (!id.success || !body.success) return res.status(400).json({ error: 'Check the vendor details and try again.' });
  if (!Object.keys(body.data).length) return res.status(400).json({ error: 'Nothing to change.' });
  if (!await memberCanAccessSupplier(req.member!, id.data).catch(() => false)) return res.status(404).json({ error: 'Vendor not found.' });
  const patch: Record<string, unknown> = { ...body.data };
  if (patch.stall_number === '') patch.stall_number = null;
  const { data, error } = await db.from('suppliers').update(patch).eq('id', id.data).eq('channel', 'market')
    .is('merged_into_supplier_id', null).select('id, status, market_name, stall_number').maybeSingle();
  if (error) return res.status(500).json({ error: publicErrorMessage(error) });
  if (!data) return res.status(404).json({ error: 'Vendor not found.' });
  await db.from('audit_logs').insert({
    action: 'vendor.updated', actor_id: req.userId, target_type: 'supplier', target_id: id.data, details: body.data,
  }).then(({ error: auditError }) => { if (auditError) console.error('Could not record vendor change:', auditError.message); });
  return res.json(data);
});

/** A seller's own dashboard: sales, orders, stock and recent activity for their farm or stall. */
app.get('/admin/seller/summary', requirePerm('dashboard.view'), async (req: AuthedRequest, res: Response) => {
  const supplierId = req.member!.supplier_id;
  if (!supplierId) return res.status(400).json({ error: 'This dashboard is for farms and market vendors.' });
  try {
    const [summary] = await sellerSummaries(null, supplierId);
    if (!summary) return res.status(404).json({ error: 'Seller not found.' });
    return res.json({ summary, ...(await sellerActivity(supplierId)) });
  } catch (error) {
    console.error('Could not load seller summary:', error instanceof Error ? error.message : error);
    return res.status(503).json({ error: 'Could not load your figures right now.' });
  }
});

// ======================================================================
// Admin: suppliers and applications (platform roles only)
// ======================================================================
app.get('/admin/suppliers', requirePerm('suppliers.view_all'), async (req: AuthedRequest, res: Response) => {
  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(req.member!);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  if (allowedSupplierIds?.length === 0) return res.json([]);
  let query = db.from('suppliers').select('*').order('name');
  if (allowedSupplierIds) query = query.in('id', allowedSupplierIds);
  const { data, error } = await query;
  if (error) return res.status(500).json({ error: publicErrorMessage(error) });
  res.json(data);
});

app.post('/admin/suppliers/merge', requirePerm('suppliers.manage'), async (req: AuthedRequest, res: Response) => {
  if (!isPlatformAdministrator(req.member!)) return res.status(403).json({ error: 'Only platform owners and administrators can merge farms.' });
  const parsed = z.object({
    source_supplier_ids: z.array(z.string().uuid()).min(1),
    target_supplier_id: z.string().uuid(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { source_supplier_ids: sourceIds, target_supplier_id: targetId } = parsed.data;
  if (new Set(sourceIds).size !== sourceIds.length || sourceIds.includes(targetId)) {
    return res.status(400).json({ error: 'Choose distinct source farms and a different target farm.' });
  }
  try {
    for (const id of [...sourceIds, targetId]) {
      if (!await memberCanAccessSupplier(req.member!, id)) return res.status(404).json({ error: 'Farm not found.' });
    }
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  const { data, error } = await db.rpc('merge_multiple_farm_records', {
    p_source_supplier_ids: sourceIds,
    p_target_supplier_id: targetId,
  });
  if (error) {
    console.error('Could not merge farm records:', error.message);
    return res.status(409).json({ error: publicErrorMessage(error) });
  }
  return res.json(data);
});

app.post('/admin/suppliers/:id/merge', requirePerm('suppliers.manage'), async (req: AuthedRequest, res: Response) => {
  if (!isPlatformAdministrator(req.member!)) return res.status(403).json({ error: 'Only platform owners and administrators can merge farms.' });
  const sourceId = z.string().uuid().safeParse(req.params.id);
  const target = z.object({ target_supplier_id: z.string().uuid() }).safeParse(req.body);
  if (!sourceId.success || !target.success) {
    return res.status(400).json({ error: target.success ? 'Invalid source farm ID.' : target.error.flatten() });
  }
  try {
    if (!await memberCanAccessSupplier(req.member!, sourceId.data)
      || !await memberCanAccessSupplier(req.member!, target.data.target_supplier_id)) {
      return res.status(404).json({ error: 'Farm not found.' });
    }
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  const { data, error } = await db.rpc('merge_farm_records', {
    p_source_supplier_id: sourceId.data,
    p_target_supplier_id: target.data.target_supplier_id,
  });
  if (error) {
    console.error('Could not merge farm records:', error.message);
    return res.status(409).json({ error: publicErrorMessage(error) });
  }
  return res.json(data);
});

app.delete('/admin/suppliers/:id', requirePerm('suppliers.manage'), async (req: AuthedRequest, res: Response) => {
  if (!isPlatformAdministrator(req.member!)) return res.status(403).json({ error: 'Only platform owners and administrators can remove farms.' });
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid farm ID.' });
  try {
    if (!await memberCanAccessSupplier(req.member!, id.data)) return res.status(404).json({ error: 'Farm not found.' });
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  const { data, error } = await db.rpc('archive_farm_record', { p_supplier_id: id.data });
  if (error) {
    console.error('Could not remove farm record:', error.message);
    return res.status(409).json({ error: publicErrorMessage(error) });
  }
  return res.json(data);
});

app.patch('/admin/suppliers/:id', requirePerm('suppliers.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({
    status: z.enum(['pending', 'active', 'suspended']).optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    country_code: z.string().regex(/^[A-Z]{2}$/).optional(),
    country_name: z.string().trim().min(2).max(100).optional(),
    region_code: z.string().trim().min(1).max(100).optional(),
    region_name: z.string().trim().min(1).max(100).optional(),
    district_code: z.string().trim().min(1).max(100).nullable().optional(),
    district_name: z.string().trim().min(1).max(100).nullable().optional(),
  }).refine((value) => (
    (value.latitude === undefined) === (value.longitude === undefined)
    && (value.country_code === undefined) === (value.country_name === undefined)
    && (value.region_code === undefined) === (value.region_name === undefined)
    && (value.district_code === undefined) === (value.district_name === undefined)
    && (value.district_code === undefined || (value.district_code === null) === (value.district_name === null))
    && Object.values(value).some((entry) => entry !== undefined)
  ), {
    message: 'Provide matching country, region and district details, both coordinates, or a farm status.',
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const member = req.member!;
  try {
    if (!await memberCanAccessSupplier(member, req.params.id)) return res.status(404).json({ error: 'Farm not found.' });
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  const { data: current, error: currentError } = await db.from('suppliers')
    .select('country_code, region_code, district_code')
    .eq('id', req.params.id)
    .maybeSingle();
  if (currentError) return res.status(500).json({ error: 'Could not load this farm.' });
  if (!current) return res.status(404).json({ error: 'Farm not found.' });
  const updatedLocation = {
    country_code: parsed.data.country_code ?? current.country_code,
    region_code: parsed.data.region_code ?? current.region_code,
    district_code: parsed.data.district_code === undefined ? current.district_code : parsed.data.district_code,
  };
  if (updatedLocation.country_code && updatedLocation.region_code
    && !memberCanAccessLocation(member, updatedLocation as OperationScope)) {
    return res.status(403).json({ error: 'You cannot move a farm outside your operation areas.' });
  }
  const updateData = {
    ...parsed.data,
    ...(parsed.data.region_name ? { region: parsed.data.region_name } : {}),
  };
  const { data, error } = await db.from('suppliers').update(updateData).eq('id', req.params.id).select().maybeSingle();
  if (error) return res.status(500).json({ error: publicErrorMessage(error) });
  res.json(data);
});

const supplierSchema = z.object({
  name: z.string().min(2).max(120),
  country_code: z.string().regex(/^[A-Z]{2}$/),
  country_name: z.string().trim().min(2).max(100),
  region_code: z.string().trim().min(1).max(100),
  region_name: z.string().trim().min(1).max(100),
  district_code: z.string().trim().min(1).max(100).nullable().default(null),
  district_name: z.string().trim().min(1).max(100).nullable().default(null),
  contact_name: z.string().min(2).max(120),
  contact_email: z.string().email(),
  contact_phone: z.string().min(5).max(40),
}).refine((value) => (value.district_code === null) === (value.district_name === null), {
  message: 'Provide both district code and name, or leave both empty.',
});

app.post('/admin/suppliers', requirePerm('suppliers.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = supplierSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const redirectTo = teamInvitationRedirect(process.env.TEAM_WEB_ORIGIN);
  if (!redirectTo) return res.status(503).json({ error: 'Team invitation redirect is not configured.' });
  if (!memberCanAccessLocation(req.member!, parsed.data)) {
    return res.status(403).json({ error: 'You cannot add a farm outside your operation areas.' });
  }
  const { data: supplier, error: supplierError } = await db.from('suppliers').insert({
    name: parsed.data.name,
    region: parsed.data.region_name,
    country_code: parsed.data.country_code,
    country_name: parsed.data.country_name,
    region_code: parsed.data.region_code,
    region_name: parsed.data.region_name,
    district_code: parsed.data.district_code,
    district_name: parsed.data.district_name,
    contact_name: parsed.data.contact_name,
    contact_email: parsed.data.contact_email,
    contact_phone: parsed.data.contact_phone,
    status: 'active',
  }).select('id').single();
  if (supplierError?.code === '23505') {
    return res.status(409).json({ error: 'A farm with this name and region already exists.' });
  }
  if (supplierError) {
    console.error('Could not create farm:', supplierError.message);
    return res.status(500).json({ error: 'Could not create the farm.' });
  }

  const invited = await db.auth.admin.inviteUserByEmail(parsed.data.contact_email, { redirectTo });
  if (invited.error || !invited.data.user) {
    await db.from('suppliers').delete().eq('id', supplier.id);
    return res.status(502).json({ error: publicErrorMessage(invited.error) });
  }
  const { data: member, error: memberError } = await db.from('team_members').insert({
    user_id: invited.data.user.id,
    supplier_id: supplier.id,
    full_name: parsed.data.contact_name,
    email: parsed.data.contact_email,
    role: 'supplier_owner',
    status: 'invited',
  }).select().single();
  if (memberError) {
    await db.from('suppliers').delete().eq('id', supplier.id);
    return res.status(500).json({ error: 'The farm owner invitation could not be saved.' });
  }
  return res.status(201).json({ supplier_id: supplier.id, team_member: member });
});

app.get('/admin/applications', requirePerm('suppliers.manage'), async (req: AuthedRequest, res: Response) => {
  const member = req.member!;
  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(member);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  const { data, error } = await db.from('supplier_applications').select('*').order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: publicErrorMessage(error) });
  if (allowedSupplierIds === null) return res.json(data);
  return res.json((data ?? []).filter((application) => (
    typeof application.country_code === 'string'
    && typeof application.region_code === 'string'
    && memberCanAccessLocation(member, {
      country_code: application.country_code,
      region_code: application.region_code,
      district_code: application.district_code ?? null,
    })
  )));
});

app.delete('/admin/applications/:id', requirePerm('settings.manage'), async (req: AuthedRequest, res: Response) => {
  const member = req.member!;
  if (member.supplier_id || !member.permissions.includes('suppliers.manage')) {
    return res.status(403).json({ error: 'Only platform administrators with farm management access can delete declined applications.' });
  }
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid application ID.' });
  const { data: application, error: loadError } = await db.from('supplier_applications')
    .select('id, country_code, region_code, district_code')
    .eq('id', id.data)
    .in('status', ['declined', 'rejected'])
    .maybeSingle();
  if (loadError) {
    console.error('Could not load declined application:', loadError.message);
    return res.status(500).json({ error: 'Could not load this declined application.' });
  }
  if (!application) return res.status(404).json({ error: 'Declined application not found.' });
  const hasStructuredLocation = typeof application.country_code === 'string'
    && typeof application.region_code === 'string';
  if (member.operation_scope_mode === 'restricted'
    && (!hasStructuredLocation || !memberCanAccessLocation(member, {
      country_code: application.country_code,
      region_code: application.region_code,
      district_code: application.district_code ?? null,
    }))) {
    return res.status(404).json({ error: 'Declined application not found.' });
  }
  const { data, error } = await db.from('supplier_applications')
    .delete()
    .eq('id', id.data)
    .in('status', ['declined', 'rejected'])
    .select('id')
    .maybeSingle();
  if (error) {
    console.error('Could not delete declined application:', error.message);
    return res.status(500).json({ error: 'Could not delete this declined application.' });
  }
  if (!data) return res.status(404).json({ error: 'Declined application not found.' });
  return res.json({ ok: true });
});

// Approve = create the farm + invite its owner by email. Reject = just close it.
app.post('/admin/applications/:id/:decision', requirePerm('suppliers.manage'), async (req: AuthedRequest, res: Response) => {
  const decision = req.params.decision;
  if (decision !== 'approve' && decision !== 'reject') return res.status(400).json({ error: 'Use approve or reject' });
  const { data: a } = await db.from('supplier_applications').select('*').eq('id', req.params.id).maybeSingle();
  if (!a || !['pending', 'reviewing', 'new'].includes(a.status)) {
    return res.status(404).json({ error: 'Application not found or already handled' });
  }
  const hasStructuredLocation = typeof a.country_code === 'string'
    && typeof a.region_code === 'string';
  if ((!hasStructuredLocation && req.member!.operation_scope_mode === 'restricted')
    || (hasStructuredLocation && !memberCanAccessLocation(req.member!, {
      country_code: a.country_code,
      region_code: a.region_code,
      district_code: a.district_code ?? null,
    }))) {
    return res.status(404).json({ error: 'Application not found.' });
  }

  if (decision === 'reject') {
    const { error } = await db.from('supplier_applications').update({ status: 'declined' }).eq('id', a.id);
    if (error) return res.status(500).json({ error: publicErrorMessage(error) });
    return res.json({ ok: true });
  }

  const redirectTo = teamInvitationRedirect(process.env.TEAM_WEB_ORIGIN);
  if (!redirectTo) return res.status(503).json({ error: 'Team invitation redirect is not configured.' });
  const { data: s, error: se } = await db.from('suppliers').insert({
    name: a.farm_name, status: 'active', region: a.region ?? a.location,
    country_code: a.country_code,
    country_name: a.country_name,
    region_code: a.region_code,
    region_name: a.region_name,
    district_code: a.district_code,
    district_name: a.district_name,
    contact_name: a.contact_name, contact_email: a.email, contact_phone: a.phone,
    channel: a.channel === 'market' ? 'market' : 'farm',
    market_name: a.channel === 'market' ? a.market_name ?? null : null,
    stall_number: a.channel === 'market' ? a.stall_number ?? null : null,
    hub_id: a.channel === 'market' ? a.hub_id ?? null : null,
  }).select().single();
  if (se?.code === '23505') {
    return res.status(409).json({ error: 'A farm with this name and region already exists. Review the existing farm instead.' });
  }
  if (se) return res.status(500).json({ error: publicErrorMessage(se) });

  const invited = await db.auth.admin.inviteUserByEmail(a.email, { redirectTo });
  if (invited.error || !invited.data.user) {
    const { error: cleanupError } = await db.from('suppliers').delete().eq('id', s.id);
    if (cleanupError) {
      console.error('Could not roll back farm after invitation failure:', cleanupError.message);
      return res.status(500).json({ error: 'The invitation failed and the farm needs manual review.' });
    }
    return res.status(502).json({ error: 'Could not invite the farm owner.' });
  }
  const { error: memberError } = await db.from('team_members').insert({
    user_id: invited.data.user.id, supplier_id: s.id, full_name: a.contact_name,
    email: a.email, role: 'supplier_owner', status: 'invited',
  });
  if (memberError) {
    console.error('Could not save farm owner invitation:', memberError.message);
    const { error: cleanupError } = await db.from('suppliers').delete().eq('id', s.id);
    if (cleanupError) console.error('Could not roll back farm after team invitation failure:', cleanupError.message);
    // The invite may refer to a pre-existing Auth user; do not delete that account.
    return res.status(500).json({ error: 'The farm owner invitation could not be saved and needs manual review.' });
  }
  const { data: approved, error: approvalError } = await db.from('supplier_applications')
    .update({ status: 'approved' }).eq('id', a.id)
    .in('status', ['pending', 'reviewing', 'new'])
    .select('id').maybeSingle();
  if (approvalError || !approved) {
    console.error('Could not mark the farm application approved:', approvalError?.message ?? 'Application status changed.');
    return res.status(500).json({ error: 'The farm and invitation were created, but the application needs manual review.' });
  }
  res.json({ ok: true, supplier_id: s.id });
});

// ======================================================================
// Admin: team and roles
// ======================================================================
app.get('/admin/team', requirePerm('team.view'), async (req: AuthedRequest, res: Response) => {
  const m = req.member!;
  let q = db.from('team_members').select('id, supplier_id, full_name, email, role, status').order('full_name');
  if (m.supplier_id) q = q.eq('supplier_id', m.supplier_id); // a farm only sees its own people
  const { data, error } = await q;
  if (error) return res.status(500).json({ error: publicErrorMessage(error) });
  let visibleMembers = data ?? [];
  let visibleProfiles: { team_member_id: string; phone: string | null; age: number | null; job_title: string | null; bio: string | null; avatar_url: string | null; operation_scope_mode: string }[] = [];
  let visibleScopes: { team_member_id: string; country_code: string; country_name: string; region_code: string; region_name: string; district_code: string | null; district_name: string | null }[] = [];
  if (!m.supplier_id) {
    const [{ data: profiles, error: profileError }, { data: scopes, error: scopesError }] = await Promise.all([
      db.from('team_member_profiles').select('team_member_id, phone, age, job_title, bio, avatar_url, operation_scope_mode'),
      db.from('team_member_operation_scopes').select('team_member_id, country_code, country_name, region_code, region_name, district_code, district_name'),
    ]);
    if (profileError || scopesError) {
      console.error('Could not load scoped team profiles:', profileError?.message ?? scopesError?.message);
      return res.status(500).json({ error: 'Could not load team details for your operation areas.' });
    }
    visibleProfiles = profiles ?? [];
    visibleScopes = scopes ?? [];
  }
  if (!m.supplier_id && m.operation_scope_mode === 'restricted') {
    let allowedSupplierIds: string[];
    try {
      allowedSupplierIds = await scopedSupplierIds(m) ?? [];
    } catch (scopeError) {
      return res.status(503).json({ error: publicErrorMessage(scopeError) });
    }
    const profileById = new Map(visibleProfiles.map((profile) => [profile.team_member_id, profile]));
    const scopesById = new Map<string, OperationScope[]>();
    for (const scope of visibleScopes) {
      const entries = scopesById.get(scope.team_member_id) ?? [];
      entries.push(scope);
      scopesById.set(scope.team_member_id, entries);
    }
    visibleMembers = visibleMembers.filter((teamMember) => {
      if (teamMember.id === m.id) return true;
      if (teamMember.supplier_id) return allowedSupplierIds.includes(teamMember.supplier_id);
      const profile = profileById.get(teamMember.id);
      if (profile?.operation_scope_mode !== 'restricted') return false;
      return (scopesById.get(teamMember.id) ?? []).some((candidate) =>
        m.operation_scopes.some((scope) => operationScopesOverlap(scope, candidate)));
    });
  }
  const roleKeys = [...new Set(visibleMembers.map((member) => member.role))];
  const { data: roleRows, error: roleError } = await db.from('team_roles')
    .select('role_key, name, department_id, scope, permissions')
    .in('role_key', roleKeys);
  if (roleError) {
    console.error('Could not load roles for the team directory:', roleError.message);
    return res.status(500).json({ error: 'Could not load team role details.' });
  }
  const departmentIds = [...new Set((roleRows ?? []).map((role) => role.department_id))];
  const { data: departmentRows, error: departmentError } = departmentIds.length
    ? await db.from('team_departments').select('id, name, theme_color').in('id', departmentIds)
    : { data: [], error: null };
  if (departmentError) {
    console.error('Could not load departments for the team directory:', departmentError.message);
    return res.status(500).json({ error: 'Could not load team department details.' });
  }
  const roleByKey = new Map((roleRows ?? []).map((role) => [role.role_key, role]));
  const departmentById = new Map((departmentRows ?? []).map((department) => [department.id, department]));
  const profilesByMemberId = new Map(visibleProfiles.map((profile) => [profile.team_member_id, profile]));
  res.json(visibleMembers.map((member) => {
    const role = roleByKey.get(member.role);
    const department = role ? departmentById.get(role.department_id) : null;
    const profile = profilesByMemberId.get(member.id);
    return {
      ...member,
      role_label: role?.name ?? member.role,
      role_scope: role?.scope ?? (member.supplier_id ? 'farm' : 'platform'),
      permissions: role?.permissions ?? [],
      department_id: role?.department_id ?? '',
      department: department?.name ?? 'Unassigned',
      department_theme: department?.theme_color ?? '#6B7A6C',
      phone: profile?.phone ?? null,
      age: profile?.age ?? null,
      job_title: profile?.job_title ?? null,
      bio: profile?.bio ?? null,
      avatar_url: profile?.avatar_url
        ? db.storage.from('team-avatars').getPublicUrl(profile.avatar_url).data.publicUrl
        : null,
      operation_scope_mode: profile?.operation_scope_mode ?? 'global',
      operation_scopes: visibleScopes.filter((scope) => scope.team_member_id === member.id),
    };
  }));
});

app.get('/admin/role-config', requirePerm('team.view'), async (req: AuthedRequest, res: Response) => {
  const m = req.member!;
  const [{ data: departments, error: departmentError }, { data: roles, error: roleError }] = await Promise.all([
    db.from('team_departments').select('id, name, description, theme_color').order('name'),
    db.from('team_roles').select('role_key, name, department_id, scope, permissions, is_builtin').order('name'),
  ]);
  if (departmentError || roleError) {
    console.error('Could not load department and role configuration:', departmentError?.message ?? roleError?.message);
    return res.status(500).json({ error: 'Could not load departments and roles.' });
  }
  const assignable = (roles ?? []).filter((role) =>
    (!m.supplier_id || role.scope === 'farm')
    && role.permissions.every((permission: string) => m.permissions.includes(permission as Perm)),
  );
  return res.json({
    departments: departments ?? [],
    roles: assignable,
    can_manage_roles: !m.supplier_id && m.permissions.includes('team.roles.manage'),
  });
});

const departmentSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_-]{1,39}$/),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).default(''),
  theme_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#2E7D32'),
});

app.post('/admin/departments', requirePerm('team.roles.manage'), async (req: AuthedRequest, res: Response) => {
  if (req.member!.supplier_id) {
    return res.status(403).json({ error: 'Only platform team members can create departments.' });
  }
  const parsed = departmentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { data, error } = await db.from('team_departments').insert(parsed.data)
    .select('id, name, description, theme_color').single();
  if (error?.code === '23505') return res.status(409).json({ error: 'A department with this ID already exists.' });
  if (error) {
    console.error('Could not create department:', error.message);
    return res.status(500).json({ error: 'Could not create this department.' });
  }
  return res.status(201).json(data);
});

const roleSchema = z.object({
  role_key: z.string().regex(/^[a-z][a-z0-9_-]{1,59}$/),
  name: z.string().trim().min(2).max(80),
  department_id: z.string().regex(/^[a-z][a-z0-9_-]{1,39}$/),
  scope: z.enum(['platform', 'farm']),
  permissions: z.array(z.string().refine((permission): permission is Perm => ALL.includes(permission as Perm))).max(ALL.length),
}).refine((role) => (
  !role.permissions.some((permission) => ['finance.view', 'marketing.view', 'stores.view', 'system.view'].includes(permission))
  || role.permissions.includes('dashboard.view')
), {
  message: 'Department dashboard access also requires the home dashboard permission.',
  path: ['permissions'],
});

app.post('/admin/roles', requirePerm('team.roles.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = roleSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const m = req.member!;
  if (m.supplier_id) {
    return res.status(403).json({ error: 'Only platform team members can create roles.' });
  }
  if (!parsed.data.permissions.every((permission) => m.permissions.includes(permission))) {
    return res.status(403).json({ error: 'A new role cannot grant permissions you do not have.' });
  }
  const { data, error } = await db.from('team_roles').insert({
    ...parsed.data,
    permissions: [...new Set(parsed.data.permissions)],
    is_builtin: false,
  }).select('role_key, name, department_id, scope, permissions, is_builtin').single();
  if (error?.code === '23505') return res.status(409).json({ error: 'A role with this ID already exists.' });
  if (error?.code === '23503') return res.status(400).json({ error: 'Choose an existing department.' });
  if (error) {
    console.error('Could not create team role:', error.message);
    return res.status(500).json({ error: 'Could not create this role.' });
  }
  return res.status(201).json(data);
});

const operationScopeSchema = z.object({
  country_code: z.string().regex(/^[A-Z]{2}$/),
  country_name: z.string().trim().min(2).max(100),
  region_code: z.string().trim().min(1).max(100),
  region_name: z.string().trim().min(1).max(100),
  district_code: z.string().trim().min(1).max(100).nullable(),
  district_name: z.string().trim().min(1).max(100).nullable(),
}).refine((scope) => (scope.district_code === null) === (scope.district_name === null), {
  message: 'Provide both district code and name, or leave both empty.',
});

const inviteSchema = z.object({
  full_name: z.string().min(2),
  email: z.string().email(),
  role: z.string().regex(/^[a-z][a-z0-9_-]{1,59}$/),
  supplier_id: z.string().uuid().optional(),
  operation_scope_mode: z.enum(['global', 'restricted']).optional(),
  operation_scopes: z.array(operationScopeSchema).max(100).optional(),
});

type TeamChangeTarget = {
  id: string;
  user_id: string | null;
  supplier_id: string | null;
  full_name: string;
  email: string;
  role: string;
  status: 'invited' | 'active' | 'suspended';
};
type TeamChangeAuth =
  | { ok: true; target: TeamChangeTarget; targetRole: { scope: 'platform' | 'farm'; permissions: string[] } }
  | { ok: false; status: number; error: string };

/** Shared guard for changing or re-inviting a team member: farm isolation, operation areas and permission subsets. */
async function authorizeTeamMemberChange(m: Member, targetId: string): Promise<TeamChangeAuth> {
  let targetQuery = db.from('team_members')
    .select('id, user_id, supplier_id, full_name, email, role, status')
    .eq('id', targetId);
  if (m.supplier_id) targetQuery = targetQuery.eq('supplier_id', m.supplier_id);
  const { data: target, error: targetError } = await targetQuery.maybeSingle();
  if (targetError) {
    console.error('Could not load team member for a team update:', targetError.message);
    return { ok: false, status: 500, error: 'Could not load this team member.' };
  }
  if (!target) return { ok: false, status: 404, error: 'Not found' };
  if (!m.supplier_id && m.operation_scope_mode === 'restricted') {
    if (target.supplier_id) {
      try {
        if (!await memberCanAccessSupplier(m, target.supplier_id)) return { ok: false, status: 404, error: 'Not found' };
      } catch (scopeError) {
        return { ok: false, status: 503, error: publicErrorMessage(scopeError) };
      }
    } else {
      const [{ data: targetProfile, error: targetProfileError }, { data: targetScopes, error: targetScopesError }] = await Promise.all([
        db.from('team_member_profiles').select('operation_scope_mode').eq('team_member_id', target.id).maybeSingle(),
        db.from('team_member_operation_scopes').select('country_code, region_code, district_code').eq('team_member_id', target.id),
      ]);
      if (targetProfileError || targetScopesError) {
        console.error('Could not validate team member operation areas:', targetProfileError?.message ?? targetScopesError?.message);
        return { ok: false, status: 500, error: 'Could not validate this team member’s operation areas.' };
      }
      if (targetProfile?.operation_scope_mode !== 'restricted'
        || !targetScopes?.some((scope) => m.operation_scopes.some((actorScope) => operationScopesOverlap(actorScope, scope)))) {
        return { ok: false, status: 404, error: 'Not found' };
      }
    }
  }
  const { data: targetRole, error: targetRoleError } = await db.from('team_roles')
    .select('scope, permissions')
    .eq('role_key', target.role)
    .maybeSingle();
  if (targetRoleError) {
    console.error('Could not load role for a team update:', targetRoleError.message);
    return { ok: false, status: 500, error: 'Could not validate this team member role.' };
  }
  if (!targetRole) return { ok: false, status: 409, error: 'This team member has an invalid role configuration.' };
  if (m.supplier_id && targetRole.scope !== 'farm') {
    return { ok: false, status: 403, error: 'Farm administrators can only manage farm team members.' };
  }
  if (!targetRole.permissions.every((permission: string) => m.permissions.includes(permission as Perm))) {
    return { ok: false, status: 403, error: 'You cannot change a team member with permissions you do not have.' };
  }
  return {
    ok: true,
    target: target as TeamChangeTarget,
    targetRole: { scope: targetRole.scope as 'platform' | 'farm', permissions: targetRole.permissions as string[] },
  };
}

app.post('/admin/team', requirePerm('team.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = inviteSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const m = req.member!;
  const { data: role, error: roleError } = await db.from('team_roles')
    .select('role_key, scope, permissions')
    .eq('role_key', parsed.data.role)
    .maybeSingle();
  if (roleError) return res.status(500).json({ error: 'Could not validate this team role.' });
  if (!role) return res.status(400).json({ error: 'Choose an available role.' });
  if (!role.permissions.every((permission: string) => m.permissions.includes(permission as Perm))) {
    return res.status(403).json({ error: 'You cannot assign a role with permissions you do not have.' });
  }

  let supplier_id: string | null = null;
  if (role.scope === 'farm') {
    supplier_id = m.supplier_id ?? parsed.data.supplier_id ?? null;
    if (!supplier_id) return res.status(400).json({ error: 'Choose which farm this person belongs to.' });
    if (m.supplier_id && supplier_id !== m.supplier_id) {
      return res.status(403).json({ error: 'You can only invite staff to your own farm.' });
    }
  } else if (m.supplier_id) {
    return res.status(403).json({ error: 'Farm administrators can only invite farm-scoped roles.' });
  }

  // Resolve the new member's operation areas before any account is created.
  let scopeMode: 'global' | 'restricted' = 'global';
  let scopes: z.infer<typeof operationScopeSchema>[] = [];
  if (role.scope === 'platform') {
    const requestedMode = parsed.data.operation_scope_mode;
    const requestedScopes = parsed.data.operation_scopes ?? [];
    if (m.operation_scope_mode === 'restricted') {
      if (requestedMode === 'global') {
        return res.status(403).json({ error: 'Only team members with global access can grant global operation access.' });
      }
      scopeMode = 'restricted';
      scopes = requestedScopes.length ? requestedScopes : m.operation_scopes.map((scope) => ({
        country_code: scope.country_code,
        country_name: scope.country_name ?? scope.country_code,
        region_code: scope.region_code,
        region_name: scope.region_name ?? scope.region_code,
        district_code: scope.district_code,
        district_name: scope.district_name ?? scope.district_code ?? null,
      }));
      if (!scopes.every((candidate) => m.operation_scopes.some((scope) => operationScopesOverlap(scope, candidate)))) {
        return res.status(403).json({ error: 'You cannot grant access beyond your own operation areas.' });
      }
      if (!scopes.length) {
        return res.status(400).json({ error: 'Choose at least one operation area for this account.' });
      }
    } else {
      scopeMode = requestedMode ?? 'global';
      scopes = scopeMode === 'restricted' ? requestedScopes : [];
      if (scopeMode === 'restricted' && !scopes.length) {
        return res.status(400).json({ error: 'Choose at least one operation area for a restricted account.' });
      }
    }
  } else if (parsed.data.operation_scope_mode || parsed.data.operation_scopes?.length) {
    return res.status(400).json({ error: 'Operation areas apply to platform roles only.' });
  }

  const redirectTo = teamInvitationRedirect(process.env.TEAM_WEB_ORIGIN);
  if (!redirectTo) return res.status(503).json({ error: 'Team invitation redirect is not configured.' });
  const invited = await db.auth.admin.inviteUserByEmail(parsed.data.email, { redirectTo });
  if (invited.error) return res.status(500).json({ error: publicErrorMessage(invited.error) });
  const { data, error } = await db.from('team_members').insert({
    user_id: invited.data.user.id, supplier_id,
    full_name: parsed.data.full_name, email: parsed.data.email, role: role.role_key, status: 'invited',
  }).select().single();
  if (error) {
    console.error('Could not save invited team member:', error.message);
    return res.status(500).json({ error: 'Could not save the team invitation.' });
  }
  if (role.scope === 'platform' && scopeMode === 'restricted') {
    const { error: scopeError } = await db.rpc('save_team_member_management_profile', {
      p_team_member_id: data.id,
      p_profile: { operation_scope_mode: 'restricted' },
      p_scopes: scopes,
    });
    if (scopeError) {
      console.error('Could not apply the inviter’s operation scopes to a new team member:', scopeError.message);
      const { error: memberCleanupError } = await db.from('team_members').delete().eq('id', data.id);
      if (memberCleanupError) console.error('Could not remove team member after scope assignment failed:', memberCleanupError.message);
      return res.status(500).json({ error: 'Could not save the team invitation with its operation-area restrictions.' });
    }
  }
  res.status(201).json(data);
});

const memberUpdateSchema = z.object({
  status: z.enum(['active', 'suspended']).optional(),
  full_name: z.string().trim().min(2).max(120).optional(),
  role: z.string().regex(/^[a-z][a-z0-9_-]{1,59}$/).optional(),
  supplier_id: z.string().uuid().optional(),
  operation_scope_mode: z.enum(['global', 'restricted']).optional(),
  operation_scopes: z.array(operationScopeSchema).max(100).optional(),
}).refine((patch) => Object.values(patch).some((value) => value !== undefined), {
  message: 'Provide at least one change.',
});

app.patch('/admin/team/:id', requirePerm('team.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = memberUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const m = req.member!;
  if (req.params.id === m.id) return res.status(400).json({ error: 'You cannot change your own access' });
  const auth = await authorizeTeamMemberChange(m, req.params.id);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
  const { target, targetRole } = auth;

  let nextRole = targetRole;
  let nextSupplierId = target.supplier_id;
  if (parsed.data.role && parsed.data.role !== target.role) {
    const { data: newRole, error: newRoleError } = await db.from('team_roles')
      .select('role_key, scope, permissions')
      .eq('role_key', parsed.data.role)
      .maybeSingle();
    if (newRoleError) return res.status(500).json({ error: 'Could not validate this team role.' });
    if (!newRole) return res.status(400).json({ error: 'Choose an available role.' });
    if (!newRole.permissions.every((permission: string) => m.permissions.includes(permission as Perm))) {
      return res.status(403).json({ error: 'You cannot assign a role with permissions you do not have.' });
    }
    if (m.supplier_id && newRole.scope !== 'farm') {
      return res.status(403).json({ error: 'Farm administrators can only assign farm-scoped roles.' });
    }
    nextRole = { scope: newRole.scope as 'platform' | 'farm', permissions: newRole.permissions as string[] };
  }
  if (parsed.data.role || parsed.data.supplier_id) {
    if (nextRole.scope === 'farm') {
      nextSupplierId = parsed.data.supplier_id ?? target.supplier_id ?? m.supplier_id ?? null;
      if (!nextSupplierId) return res.status(400).json({ error: 'Choose which farm this person belongs to.' });
      if (m.supplier_id && nextSupplierId !== m.supplier_id) {
        return res.status(403).json({ error: 'You can only manage staff on your own farm.' });
      }
      if (!m.supplier_id && nextSupplierId !== target.supplier_id) {
        try {
          if (!await memberCanAccessSupplier(m, nextSupplierId)) {
            return res.status(403).json({ error: 'That farm is outside your operation areas.' });
          }
        } catch (scopeError) {
          return res.status(503).json({ error: publicErrorMessage(scopeError) });
        }
      }
    } else {
      if (parsed.data.supplier_id) return res.status(400).json({ error: 'Platform roles are not linked to a single farm.' });
      nextSupplierId = null;
    }
  }

  const scopeMode = parsed.data.operation_scope_mode;
  const scopes = parsed.data.operation_scopes ?? [];
  if (scopeMode) {
    if (nextRole.scope !== 'platform') {
      return res.status(400).json({ error: 'Operation areas apply to platform team members only.' });
    }
    if (scopeMode === 'restricted' && scopes.length === 0) {
      return res.status(400).json({ error: 'Choose at least one operation area for a restricted account.' });
    }
    if (scopeMode === 'global' && scopes.length > 0) {
      return res.status(400).json({ error: 'Remove individual operation areas before granting global access.' });
    }
    if (!isPlatformAdministrator(m)) {
      if (scopeMode === 'global') {
        return res.status(403).json({ error: 'Only platform administrators can grant global operation access.' });
      }
      if (!scopes.every((candidate) => m.operation_scopes.some((scope) => operationScopesOverlap(scope, candidate)))) {
        return res.status(403).json({ error: 'You cannot grant access beyond your own operation areas.' });
      }
    }
  } else if (parsed.data.operation_scopes) {
    return res.status(400).json({ error: 'Choose an operation access mode for these areas.' });
  }

  const update: Record<string, unknown> = {};
  if (parsed.data.status) update.status = parsed.data.status;
  if (parsed.data.full_name) update.full_name = parsed.data.full_name;
  if (parsed.data.role) update.role = parsed.data.role;
  if (parsed.data.role || parsed.data.supplier_id) update.supplier_id = nextSupplierId;

  let updated: Record<string, unknown> | null = null;
  if (Object.keys(update).length) {
    let q = db.from('team_members').update(update).eq('id', req.params.id);
    if (m.supplier_id) q = q.eq('supplier_id', m.supplier_id);
    const { data, error } = await q.select().maybeSingle();
    if (error) {
      console.error('Could not update team member access:', error.message);
      return res.status(500).json({ error: 'Could not update this team member.' });
    }
    if (!data) return res.status(404).json({ error: 'Not found' });
    updated = data;
  }

  if (scopeMode) {
    const { data: profile, error: profileError } = await db.from('team_member_profiles')
      .select('phone, age, job_title, bio, avatar_url')
      .eq('team_member_id', target.id)
      .maybeSingle();
    if (profileError) {
      console.error('Could not load the current team profile:', profileError.message);
      return res.status(500).json({ error: 'Could not update this team member’s operation areas.' });
    }
    const { error: scopeError } = await db.rpc('save_team_member_management_profile', {
      p_team_member_id: target.id,
      p_profile: {
        phone: profile?.phone ?? null,
        age: profile?.age ?? null,
        job_title: profile?.job_title ?? null,
        bio: profile?.bio ?? null,
        avatar_url: profile?.avatar_url ?? null,
        operation_scope_mode: scopeMode,
      },
      p_scopes: scopes,
    });
    if (scopeError) {
      console.error('Could not save the team member operation areas:', scopeError.message);
      return res.status(400).json({ error: 'Could not save this team member’s operation areas.' });
    }
  }

  res.json(updated ?? { ok: true });
});

// Sends a fresh, active sign-in link. Expired invitations are replaced; established accounts get a password set-up link.
app.post('/admin/team/:id/reinvite', requirePerm('team.manage'), async (req: AuthedRequest, res: Response) => {
  const m = req.member!;
  if (req.params.id === m.id) return res.status(400).json({ error: 'You cannot re-invite yourself.' });
  const auth = await authorizeTeamMemberChange(m, req.params.id);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
  const { target } = auth;
  if (target.status === 'suspended') {
    return res.status(400).json({ error: 'Turn this team member back on before sending a new sign-in link.' });
  }
  const redirectTo = teamInvitationRedirect(process.env.TEAM_WEB_ORIGIN);
  if (!redirectTo) return res.status(503).json({ error: 'Team invitation redirect is not configured.' });

  const sendFreshInvite = async () => {
    const invited = await db.auth.admin.inviteUserByEmail(target.email, { redirectTo });
    if (invited.error || !invited.data.user) {
      console.error('Could not re-invite team member:', invited.error?.message ?? 'No user returned.');
      return res.status(502).json({ error: publicErrorMessage(invited.error ?? new Error('Could not send the invitation.')) });
    }
    const { error: linkError } = await db.from('team_members')
      .update({ user_id: invited.data.user.id, status: 'invited' })
      .eq('id', target.id);
    if (linkError) {
      console.error('Could not link the fresh team invitation:', linkError.message);
      return res.status(500).json({ error: 'The invitation email was sent but could not be linked. Try again.' });
    }
    return res.json({ ok: true, sent: 'invitation' });
  };

  if (!target.user_id) return sendFreshInvite();

  const { data: authUser, error: authUserError } = await db.auth.admin.getUserById(target.user_id);
  if (authUserError || !authUser?.user) {
    // The linked sign-in account no longer exists; a fresh invitation recreates it.
    return sendFreshInvite();
  }
  if (!authUser.user.email_confirmed_at && !authUser.user.last_sign_in_at) {
    // Preserve the Auth identity because it may also own customer or other team memberships.
    return sendFreshInvite();
  }
  const { error: recoveryError } = await db.auth.resetPasswordForEmail(target.email, { redirectTo });
  if (recoveryError) {
    console.error('Could not send a password set-up link:', recoveryError.message);
    return res.status(502).json({ error: publicErrorMessage(recoveryError) });
  }
  return res.json({ ok: true, sent: 'password_reset' });
});

app.get('/admin/management/commission-policy', requirePerm('management.view'), async (_req: AuthedRequest, res: Response) => {
  const [{ data: policy, error: policyError }, { data: tiers, error: tiersError }] = await Promise.all([
    db.from('team_commission_settings').select('margin_pool_pct, incentive_budget_pct, bonus_rate_pct, period').eq('id', 'primary').maybeSingle(),
    db.from('team_commission_tiers').select('id, target_sales_tzs, commission_rate_pct').order('target_sales_tzs'),
  ]);
  if (policyError || tiersError || !policy) {
    console.error('Could not load weekly commission policy:', policyError?.message ?? tiersError?.message ?? 'Policy is not initialized.');
    return res.status(503).json({ error: 'Could not load the commission policy.' });
  }
  return res.json({ ...policy, tiers: tiers ?? [] });
});

app.put('/admin/management/commission-policy', requirePerm('management.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({
    margin_pool_pct: z.number().min(0).max(100),
    incentive_budget_pct: z.number().min(0).max(1),
    bonus_rate_pct: z.number().min(0).max(1),
    tiers: z.array(z.object({
      target_sales_tzs: z.number().int().positive(),
      commission_rate_pct: z.number().min(0.2).max(0.5),
    })).max(30),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const tiers = [...parsed.data.tiers].sort((a, b) => a.target_sales_tzs - b.target_sales_tzs);
  if (new Set(tiers.map((tier) => tier.target_sales_tzs)).size !== tiers.length) {
    return res.status(400).json({ error: 'Each weekly sales target must be unique.' });
  }
  if (tiers.some((tier, index) => index > 0 && tier.commission_rate_pct < tiers[index - 1].commission_rate_pct)) {
    return res.status(400).json({ error: 'Higher sales targets cannot have a lower commission rate.' });
  }
  if (parsed.data.bonus_rate_pct > parsed.data.incentive_budget_pct
    || (tiers.at(-1)?.commission_rate_pct ?? 0) + parsed.data.bonus_rate_pct > parsed.data.incentive_budget_pct) {
    return res.status(400).json({ error: 'The highest commission tier plus bonus must fit within the incentive budget.' });
  }
  const { error } = await db.rpc('save_team_commission_policy', {
    p_margin_pool_pct: parsed.data.margin_pool_pct,
    p_incentive_budget_pct: parsed.data.incentive_budget_pct,
    p_bonus_rate_pct: parsed.data.bonus_rate_pct,
    p_tiers: tiers,
  });
  if (error) {
    console.error('Could not save weekly commission policy:', error.message);
    return res.status(400).json({ error: 'Could not save this commission policy. Check that the tiers fit within the incentive budget.' });
  }
  return res.json({ ok: true });
});

app.get('/admin/management/commission-summary', requirePerm('management.view'), async (req: AuthedRequest, res: Response) => {
  const member = req.member!;
  const range = z.enum(['week', 'fortnight', 'month']).catch('week').parse(req.query.range ?? 'week');
  const now = new Date();
  let { start, end } = weekBoundsUtc(now);
  if (range === 'fortnight') {
    start = new Date(start);
    start.setUTCDate(start.getUTCDate() - 7);
  } else if (range === 'month') {
    start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  }
  const canManage = member.permissions.includes('management.manage');
  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(member);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  const [{ data: sales, error: salesError }, { data: policy, error: policyError }, { data: tiers, error: tiersError }] = await Promise.all([
    allowedSupplierIds?.length === 0
      ? Promise.resolve({ data: [], error: null })
      : db.rpc('get_weekly_team_commission_sales', {
        p_from: start.toISOString(),
        p_to: end.toISOString(),
        p_team_member_id: canManage ? null : member.id,
        p_supplier_ids: allowedSupplierIds,
      }),
    db.from('team_commission_settings').select('margin_pool_pct, incentive_budget_pct, bonus_rate_pct').eq('id', 'primary').maybeSingle(),
    db.from('team_commission_tiers').select('target_sales_tzs, commission_rate_pct').order('target_sales_tzs'),
  ]);
  if (salesError || policyError || tiersError || !policy) {
    console.error('Could not calculate weekly commissions:', salesError?.message ?? policyError?.message ?? tiersError?.message ?? 'Policy is not initialized.');
    return res.status(503).json({ error: 'Could not calculate commission details.' });
  }
  const commissionTiers: CommissionTier[] = (tiers ?? []).map((tier) => ({
    target_sales_tzs: Number(tier.target_sales_tzs),
    commission_rate_pct: Number(tier.commission_rate_pct),
  }));
  type WeeklySalesRow = {
    team_member_id: string;
    full_name: string;
    email: string;
    sales_value_tzs: number;
    delivered_supplier_orders: number;
  };
  const salesRows = (sales ?? []) as WeeklySalesRow[];
  const rows = canManage
    ? salesRows
    : salesRows.filter((entry) => entry.team_member_id === member.id);
  return res.json({
    period: { start: start.toISOString(), end: end.toISOString() },
    tiers: commissionTiers,
    members: rows.map((entry) => ({
      team_member_id: entry.team_member_id,
      full_name: entry.full_name,
      email: entry.email,
      delivered_supplier_orders: Number(entry.delivered_supplier_orders),
      ...calculateWeeklyCommission(Number(entry.sales_value_tzs), {
        margin_pool_pct: Number(policy.margin_pool_pct),
        incentive_budget_pct: Number(policy.incentive_budget_pct),
        bonus_rate_pct: Number(policy.bonus_rate_pct),
      }, commissionTiers),
    })),
  });
});

app.get('/admin/claims/available', requirePerm('claims.view'), async (req: AuthedRequest, res: Response) => {
  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(req.member!);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  if (allowedSupplierIds?.length === 0) return res.json([]);
  let query = db
    .from('supplier_orders')
    .select('id, order_id, supplier_id, status, updated_at, suppliers(name), order_items(qty, unit_price, products(name, image_url)), supplier_order_assignments(team_member_id)')
    .in('status', ['pending', 'packing', 'en_route'])
    .order('updated_at', { ascending: false })
    .limit(300);
  if (allowedSupplierIds) query = query.in('supplier_id', allowedSupplierIds);
  const { data, error } = await query;
  if (error) {
    console.error('Could not load available claim orders:', error.message);
    return res.status(500).json({ error: 'Could not load claimable orders.' });
  }
  return res.json((data ?? []).filter((order) => !relationRecord(order.supplier_order_assignments)?.team_member_id).map((order) => {
    const items = (Array.isArray(order.order_items) ? order.order_items : []).map((item: Record<string, unknown>) => {
      const product = relationRecord(item.products);
      return {
        name: typeof product?.name === 'string' ? product.name : 'Item',
        image_url: typeof product?.image_url === 'string' ? product.image_url : null,
        qty: Number(item.qty),
        unit_price: Number(item.unit_price),
      };
    });
    return {
      id: order.id,
      code: String(order.order_id).slice(0, 8).toUpperCase(),
      supplier_id: order.supplier_id,
      supplier_name: relationRecord(order.suppliers)?.name ?? 'Farm',
      status: order.status,
      updated_at: order.updated_at,
      items,
      item_count: items.reduce((total, item) => total + item.qty, 0),
      basket_total: items.reduce((total, item) => total + item.qty * item.unit_price, 0),
    };
  }));
});

app.get('/admin/claims/my', requirePerm('claims.view'), async (req: AuthedRequest, res: Response) => {
  const member = req.member!;
  const { data, error } = await db
    .from('supplier_order_assignments')
    .select('supplier_order_id, assigned_at, supplier_orders(id, order_id, supplier_id, status, updated_at, suppliers(name), order_items(qty, unit_price, products(name, image_url)))')
    .eq('team_member_id', member.id)
    .order('assigned_at', { ascending: false })
    .limit(300);
  if (error) {
    console.error('Could not load employee claims:', error.message);
    return res.status(500).json({ error: 'Could not load your claims.' });
  }
  return res.json((data ?? []).map((claim) => {
    const order = relationRecord(claim.supplier_orders);
    const supplier = relationRecord(order?.suppliers);
    const items = (Array.isArray(order?.order_items) ? order.order_items : []).map((item: Record<string, unknown>) => {
      const product = relationRecord(item.products);
      return {
        name: typeof product?.name === 'string' ? product.name : 'Item',
        image_url: typeof product?.image_url === 'string' ? product.image_url : null,
        qty: Number(item.qty),
        unit_price: Number(item.unit_price),
      };
    });
    return {
      id: claim.supplier_order_id,
      code: typeof order?.order_id === 'string' ? order.order_id.slice(0, 8).toUpperCase() : claim.supplier_order_id.slice(0, 8).toUpperCase(),
      supplier_name: typeof supplier?.name === 'string' ? supplier.name : 'Farm',
      status: typeof order?.status === 'string' ? order.status : 'pending',
      claimed_at: claim.assigned_at,
      updated_at: typeof order?.updated_at === 'string' ? order.updated_at : claim.assigned_at,
      items,
      item_count: items.reduce((total, item) => total + item.qty, 0),
      basket_total: items.reduce((total, item) => total + item.qty * item.unit_price, 0),
    };
  }));
});

app.post('/admin/claims/:id/claim', requirePerm('claims.claim'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid order ID.' });
  const member = req.member!;
  const { data: order, error: orderError } = await db
    .from('supplier_orders')
    .select('id, supplier_id, status')
    .eq('id', id.data)
    .in('status', ['pending', 'packing', 'en_route'])
    .maybeSingle();
  if (orderError) return res.status(500).json({ error: 'Could not check this order.' });
  if (!order) return res.status(404).json({ error: 'This order is no longer available to claim.' });
  try {
    if (!await memberCanAccessSupplier(member, order.supplier_id)) return res.status(404).json({ error: 'This order is outside your work area.' });
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  const { data: existing, error: existingError } = await db
    .from('supplier_order_assignments')
    .select('team_member_id')
    .eq('supplier_order_id', id.data)
    .maybeSingle();
  if (existingError) return res.status(500).json({ error: 'Could not check claim availability.' });
  if (existing) return res.status(409).json({ error: 'Another employee already claimed this order.' });
  const { data, error } = await db
    .from('supplier_order_assignments')
    .upsert({
      supplier_order_id: id.data,
      team_member_id: member.id,
      assigned_by: member.id,
      assigned_at: new Date().toISOString(),
    })
    .select('supplier_order_id, team_member_id, assigned_at')
    .single();
  if (error) {
    console.error('Could not claim supplier order:', error.message);
    return res.status(409).json({ error: 'This order could not be claimed. It may have been claimed by someone else.' });
  }
  return res.status(201).json(data);
});

app.post('/admin/claims/bulk', requirePerm('claims.claim'), async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({
    refs: z.array(z.string().trim().min(1).max(100)).min(1).max(500),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Provide between 1 and 500 order references.' });

  const member = req.member!;
  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(member);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  if (allowedSupplierIds?.length === 0) return res.json({ claimed: 0, skipped: parsed.data.refs.length, failures: [] });

  let query = db
    .from('supplier_orders')
    .select('id, order_id, supplier_id, status')
    .in('status', ['pending', 'packing', 'en_route'])
    .limit(1000);
  if (allowedSupplierIds) query = query.in('supplier_id', allowedSupplierIds);
  const { data: candidates, error: candidateError } = await query;
  if (candidateError) return res.status(500).json({ error: 'Could not load available orders.' });

  const claimed: string[] = [];
  const skipped: string[] = [];
  const failures: { ref: string; reason: string }[] = [];
  for (const rawRef of [...new Set(parsed.data.refs)].map((ref) => ref.trim())) {
    const normalized = rawRef.toLowerCase();
    const match = (candidates ?? []).find((candidate) =>
      candidate.id.toLowerCase() === normalized
      || candidate.order_id.toLowerCase() === normalized
      || candidate.order_id.toLowerCase().slice(0, 8) === normalized.slice(0, 8),
    );
    if (!match) {
      skipped.push(rawRef);
      continue;
    }
    const { data: existing } = await db
      .from('supplier_order_assignments')
      .select('team_member_id')
      .eq('supplier_order_id', match.id)
      .maybeSingle();
    if (existing) {
      skipped.push(rawRef);
      continue;
    }
    const { error } = await db.from('supplier_order_assignments').upsert({
      supplier_order_id: match.id,
      team_member_id: member.id,
      assigned_by: member.id,
      assigned_at: new Date().toISOString(),
    });
    if (error) {
      failures.push({ ref: rawRef, reason: 'The order could not be claimed.' });
      continue;
    }
    claimed.push(match.order_id.slice(0, 8).toUpperCase());
  }
  return res.json({ claimed: claimed.length, codes: claimed, skipped: skipped.length, failures });
});

app.post('/admin/claims/:id/release', requirePerm('claims.claim'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid order ID.' });
  const member = req.member!;
  const { data: claim, error: claimError } = await db
    .from('supplier_order_assignments')
    .select('team_member_id')
    .eq('supplier_order_id', id.data)
    .maybeSingle();
  if (claimError) return res.status(500).json({ error: 'Could not check this claim.' });
  if (!claim) return res.json({ ok: true });
  if (claim.team_member_id !== member.id) return res.status(403).json({ error: 'Only the employee who claimed this order can release it.' });
  const { error } = await db.from('supplier_order_assignments').delete().eq('supplier_order_id', id.data);
  if (error) return res.status(500).json({ error: 'Could not release this claim.' });
  return res.json({ ok: true });
});

app.get('/admin/management/assignable-orders', requirePerm('management.manage'), async (req: AuthedRequest, res: Response) => {
  let allowedSupplierIds: string[] | null;
  try {
    allowedSupplierIds = await scopedSupplierIds(req.member!);
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  if (allowedSupplierIds?.length === 0) return res.json([]);
  let query = db.from('supplier_orders')
    .select('id, order_id, supplier_id, status, updated_at, suppliers(name, country_code, country_name, region_code, region_name, district_code, district_name), supplier_order_assignments(team_member_id, team_members!supplier_order_assignments_team_member_id_fkey(full_name))')
    .in('status', ['pending', 'packing', 'en_route', 'delivered'])
    .order('updated_at', { ascending: false })
    .limit(300);
  if (allowedSupplierIds) query = query.in('supplier_id', allowedSupplierIds);
  const { data, error } = await query;
  if (error) {
    console.error('Could not load orders for sales assignment:', error.message);
    return res.status(500).json({ error: 'Could not load assignable orders.' });
  }
  return res.json((data ?? []).map((order) => {
    const supplier = relationRecord(order.suppliers);
    const assignment = relationRecord(order.supplier_order_assignments);
    const assignee = relationRecord(assignment?.team_members);
    return {
      id: order.id,
      code: order.order_id.slice(0, 8).toUpperCase(),
      supplier_id: order.supplier_id,
      supplier_name: typeof supplier?.name === 'string' ? supplier.name : 'Farm',
      country_code: typeof supplier?.country_code === 'string' ? supplier.country_code : '',
      country_name: typeof supplier?.country_name === 'string' ? supplier.country_name : '',
      region_code: typeof supplier?.region_code === 'string' ? supplier.region_code : '',
      region_name: typeof supplier?.region_name === 'string' ? supplier.region_name : '',
      district_code: typeof supplier?.district_code === 'string' ? supplier.district_code : '',
      district_name: typeof supplier?.district_name === 'string' ? supplier.district_name : '',
      status: order.status,
      updated_at: order.updated_at,
      team_member_id: typeof assignment?.team_member_id === 'string' ? assignment.team_member_id : null,
      team_member_name: typeof assignee?.full_name === 'string' ? assignee.full_name : null,
    };
  }));
});

app.get('/admin/management/members', requirePerm('management.manage'), async (req: AuthedRequest, res: Response) => {
  const [{ data: members, error: memberError }, { data: roles, error: roleError }, { data: profiles, error: profileError }, { data: scopes, error: scopeError }] = await Promise.all([
    db.from('team_members').select('id, supplier_id, full_name, email, role, status').is('supplier_id', null).order('full_name'),
    db.from('team_roles').select('role_key, name, scope, permissions'),
    db.from('team_member_profiles').select('team_member_id, phone, age, job_title, job_description, bio, avatar_url, operation_scope_mode'),
    db.from('team_member_operation_scopes').select('id, team_member_id, country_code, country_name, region_code, region_name, district_code, district_name'),
  ]);
  if (memberError || roleError || profileError || scopeError) {
    console.error('Could not load management team profiles:', memberError?.message ?? roleError?.message ?? profileError?.message ?? scopeError?.message);
    return res.status(503).json({ error: 'Could not load team management details.' });
  }
  const roleByKey = new Map((roles ?? []).map((role) => [role.role_key, role]));
  const profileById = new Map((profiles ?? []).map((profile) => [profile.team_member_id, profile]));
  const member = req.member!;
  const restrictedActor = !isPlatformAdministrator(member);
  return res.json((members ?? []).flatMap((teamMember) => {
    const role = roleByKey.get(teamMember.role);
    if (!role) return [];
    const profile = profileById.get(teamMember.id);
    const memberScopes = (scopes ?? []).filter((scope) => scope.team_member_id === teamMember.id);
    if (restrictedActor && (
      profile?.operation_scope_mode !== 'restricted'
      || !memberScopes.some((candidate) => member.operation_scopes.some((scope) => operationScopesOverlap(scope, candidate)))
    )) return [];
    return [{
      ...teamMember,
      role_label: role.name,
      role_scope: role.scope,
      commission_eligible: role.permissions.includes('management.view'),
      phone: profile?.phone ?? null,
      age: profile?.age ?? null,
      job_title: profile?.job_title ?? null,
      job_description: profile?.job_description ?? null,
      bio: profile?.bio ?? null,
      avatar_url: profile?.avatar_url
        ? db.storage.from('team-avatars').getPublicUrl(profile.avatar_url).data.publicUrl
        : null,
      operation_scope_mode: profile?.operation_scope_mode ?? 'global',
      operation_scopes: memberScopes,
    }];
  }));
});

app.put('/admin/management/members/:id', requirePerm('management.manage'), async (req: AuthedRequest, res: Response) => {
  const memberId = z.string().uuid().safeParse(req.params.id);
  const parsed = z.object({
    phone: z.string().trim().max(40).nullable(),
    age: z.number().int().min(16).max(120).nullable(),
    job_title: z.string().trim().max(100).nullable(),
    job_description: z.string().trim().max(4000).nullable().optional(),
    bio: z.string().trim().max(1000).nullable(),
    operation_scope_mode: z.enum(['global', 'restricted']),
    operation_scopes: z.array(operationScopeSchema).max(100),
  }).safeParse(req.body);
  if (!memberId.success || !parsed.success) {
    return res.status(400).json({ error: parsed.success ? 'Invalid team member ID.' : parsed.error.flatten() });
  }
  const actor = req.member!;
  if (memberId.data === actor.id) return res.status(400).json({ error: 'Use My account to update your own personal details.' });
  const { data: target, error: targetError } = await db.from('team_members')
    .select('id, role, supplier_id')
    .eq('id', memberId.data)
    .maybeSingle();
  if (targetError || !target) {
    if (targetError) console.error('Could not load target team member:', targetError.message);
    return res.status(targetError ? 500 : 404).json({ error: 'Could not load this team member.' });
  }
  if (['platform_owner', 'administrator', 'platform_admin'].includes(target.role)) {
    return res.status(403).json({ error: 'Owner accounts cannot be changed through employee management.' });
  }
  if (target.supplier_id) return res.status(400).json({ error: 'Farm team profiles are managed by the farm team.' });
  if (!isPlatformAdministrator(actor)) {
    const [{ data: targetProfile, error: targetProfileError }, { data: targetScopes, error: targetScopesError }] = await Promise.all([
      db.from('team_member_profiles').select('operation_scope_mode').eq('team_member_id', memberId.data).maybeSingle(),
      db.from('team_member_operation_scopes').select('country_code, region_code, district_code').eq('team_member_id', memberId.data),
    ]);
    if (targetProfileError || targetScopesError) {
      console.error('Could not validate target operation scopes:', targetProfileError?.message ?? targetScopesError?.message);
      return res.status(500).json({ error: 'Could not validate this team member’s operation areas.' });
    }
    if (targetProfile?.operation_scope_mode !== 'restricted'
      || !targetScopes?.some((scope) => actor.operation_scopes.some((actorScope) => operationScopesOverlap(actorScope, scope)))) {
      return res.status(403).json({ error: 'You cannot manage an employee outside your operation areas.' });
    }
  }
  if (parsed.data.operation_scope_mode === 'restricted' && parsed.data.operation_scopes.length === 0) {
    return res.status(400).json({ error: 'Choose at least one operation area for a restricted account.' });
  }
  if (parsed.data.operation_scope_mode === 'global' && parsed.data.operation_scopes.length > 0) {
    return res.status(400).json({ error: 'Remove individual operation areas before granting global access.' });
  }
  if (!isPlatformAdministrator(actor)) {
    if (parsed.data.operation_scope_mode === 'global') {
      return res.status(403).json({ error: 'Only platform administrators can grant global operation access.' });
    }
    if (!parsed.data.operation_scopes.every((candidate) => actor.operation_scopes.some((scope) => operationScopesOverlap(scope, candidate)))) {
      return res.status(403).json({ error: 'You cannot grant access beyond your own operation areas.' });
    }
  }
  const { error } = await db.rpc('save_team_member_management_profile', {
    p_team_member_id: memberId.data,
    p_profile: {
      phone: parsed.data.phone,
      age: parsed.data.age,
      job_title: parsed.data.job_title,
      bio: parsed.data.bio,
      operation_scope_mode: parsed.data.operation_scope_mode,
    },
    p_scopes: parsed.data.operation_scopes,
  });
  if (error) {
    console.error('Could not save team management profile:', error.message);
    return res.status(400).json({ error: 'Could not save this team profile and its operation areas.' });
  }
  if (parsed.data.job_description !== undefined) {
    // Kept outside the profile function so that function stays unchanged; the row exists after it.
    const { error: describeError } = await db.from('team_member_profiles')
      .update({ job_description: parsed.data.job_description || null }).eq('team_member_id', memberId.data);
    if (describeError) {
      console.error('Could not save the job description:', describeError.message);
      return res.status(400).json({ error: 'The profile was saved, but the job description was not. Try again.' });
    }
  }
  return res.json({ ok: true });
});

app.post('/admin/management/my-avatar-upload', requirePerm(), async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({ content_type: z.enum(['image/jpeg', 'image/png', 'image/webp']) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const extension = parsed.data.content_type === 'image/jpeg' ? 'jpg' : parsed.data.content_type.slice('image/'.length);
  const path = `${req.member!.id}/${randomUUID()}.${extension}`;
  const { data, error } = await db.storage.from('team-avatars').createSignedUploadUrl(path, { upsert: false });
  if (error) {
    console.error('Could not create team avatar upload URL:', error.message);
    return res.status(503).json({ error: 'Could not prepare your profile photo upload.' });
  }
  return res.json({ path: data.path, token: data.token, public_url: db.storage.from('team-avatars').getPublicUrl(data.path).data.publicUrl });
});

app.post('/admin/catalog-photo-upload', requirePerm(), async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({ content_type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/heic']) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const extension = parsed.data.content_type === 'image/jpeg'
    ? 'jpg'
    : parsed.data.content_type === 'image/heic' ? 'heic' : parsed.data.content_type.slice('image/'.length);
  const path = `catalog/${req.member!.id}/${randomUUID()}.${extension}`;
  const { data, error } = await db.storage.from('catalog-product-images').createSignedUploadUrl(path, { upsert: false });
  if (error) {
    console.error('Could not create catalog photo upload URL:', error.message);
    return res.status(503).json({ error: 'Could not prepare the product photo upload.' });
  }
  return res.json({ path: data.path, token: data.token, public_url: db.storage.from('catalog-product-images').getPublicUrl(data.path).data.publicUrl });
});

app.patch('/admin/management/my-profile', requirePerm(), async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({
    phone: z.string().trim().max(40).nullable(),
    age: z.number().int().min(16).max(120).nullable(),
    job_title: z.string().trim().max(100).nullable(),
    bio: z.string().trim().max(1000).nullable(),
    avatar_url: z.string().max(200).nullable(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const member = req.member!;
  if (parsed.data.avatar_url && !parsed.data.avatar_url.startsWith(`${member.id}/`)) {
    return res.status(400).json({ error: 'The profile photo must be uploaded to your own account.' });
  }
  const { error } = await db.from('team_member_profiles').upsert({
    team_member_id: member.id,
    phone: parsed.data.phone,
    age: parsed.data.age,
    job_title: parsed.data.job_title,
    bio: parsed.data.bio,
    avatar_url: parsed.data.avatar_url,
    operation_scope_mode: member.operation_scope_mode,
    updated_at: new Date().toISOString(),
  });
  if (error) {
    console.error('Could not update the signed-in team member profile:', error.message);
    return res.status(500).json({ error: 'Could not save your profile.' });
  }
  return res.json({
    ...member,
    ...parsed.data,
    avatar_path: parsed.data.avatar_url,
    avatar_url: parsed.data.avatar_url
      ? db.storage.from('team-avatars').getPublicUrl(parsed.data.avatar_url).data.publicUrl
      : null,
  });
});

app.get('/admin/management/my-activity', requirePerm(), async (req: AuthedRequest, res: Response) => {
  const member = req.member!;
  const { start, end } = weekBoundsUtc(new Date());
  const { data: assignments, error: assignmentError } = await db.from('supplier_order_assignments')
    .select('supplier_order_id')
    .eq('team_member_id', member.id)
    .limit(2000);
  if (assignmentError) {
    console.error('Could not load employee order assignments:', assignmentError.message);
    return res.status(503).json({ error: 'Could not load your weekly activities.' });
  }
  const orderIds = (assignments ?? []).map((assignment) => assignment.supplier_order_id);
  const [ordersResult, updatesResult] = await Promise.all([
    orderIds.length
      ? db.from('supplier_orders').select('id, status')
        .in('id', orderIds).gte('updated_at', start.toISOString()).lt('updated_at', end.toISOString())
      : Promise.resolve({ data: [], error: null }),
    db.from('supplier_orders').select('id', { count: 'exact', head: true })
      .eq('status_updated_by', member.id)
      .gte('updated_at', start.toISOString())
      .lt('updated_at', end.toISOString()),
  ]);
  if (ordersResult.error || updatesResult.error) {
    console.error('Could not calculate employee weekly activities:', ordersResult.error?.message ?? updatesResult.error?.message);
    return res.status(503).json({ error: 'Could not load your weekly activities.' });
  }
  const statuses = (ordersResult.data ?? []).reduce<Record<string, number>>((summary, order) => {
    summary[order.status] = (summary[order.status] ?? 0) + 1;
    return summary;
  }, {});
  return res.json({
    period: { start: start.toISOString(), end: end.toISOString() },
    assigned_orders: (ordersResult.data ?? []).length,
    delivered_orders: statuses.delivered ?? 0,
    active_orders: (statuses.pending ?? 0) + (statuses.packing ?? 0) + (statuses.en_route ?? 0),
    status_updates: updatesResult.count ?? 0,
    statuses,
  });
});

app.post('/admin/management/supplier-orders/:id/assign', requirePerm('management.manage'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = z.object({ team_member_id: z.string().uuid().nullable() }).safeParse(req.body);
  if (!id.success || !parsed.success) {
    return res.status(400).json({ error: parsed.success ? 'Invalid supplier order ID.' : parsed.error.flatten() });
  }
  const member = req.member!;
  const { data: supplierOrder, error: orderError } = await db.from('supplier_orders')
    .select('id, supplier_id')
    .eq('id', id.data)
    .maybeSingle();
  if (orderError || !supplierOrder) {
    if (orderError) console.error('Could not load supplier order for commission assignment:', orderError.message);
    return res.status(orderError ? 500 : 404).json({ error: 'Order not found.' });
  }
  try {
    if (!await memberCanAccessSupplier(member, supplierOrder.supplier_id)) return res.status(404).json({ error: 'Order not found.' });
  } catch (scopeError) {
    return res.status(503).json({ error: publicErrorMessage(scopeError) });
  }
  if (parsed.data.team_member_id === null) {
    const { error } = await db.from('supplier_order_assignments').delete().eq('supplier_order_id', id.data);
    if (error) {
      console.error('Could not clear supplier order assignment:', error.message);
      return res.status(500).json({ error: 'Could not clear the order assignment.' });
    }
    return res.json({ ok: true, team_member_id: null });
  }
  const { data, error } = await db.from('supplier_order_assignments').upsert({
    supplier_order_id: id.data,
    team_member_id: parsed.data.team_member_id,
    assigned_by: member.id,
    assigned_at: new Date().toISOString(),
  }).select('supplier_order_id, team_member_id, assigned_at').single();
  if (error) {
    console.error('Could not assign supplier order:', error.message);
    return res.status(400).json({ error: 'Could not assign this order. Check that the employee is active and authorized for this area.' });
  }
  return res.json(data);
});

const deliveryRatesSchema = z.object({
  base_fee: z.number().int().nonnegative().max(10_000_000),
  per_km: z.number().int().nonnegative().max(1_000_000),
  per_kg: z.number().int().nonnegative().max(1_000_000),
  min_fee: z.number().int().nonnegative().max(10_000_000),
});

const settingsSchema = z.object({
  hub_name: z.string().min(2).max(120),
  free_radius_km: z.number().min(0).max(100),
  mid_radius_km: z.number().positive().max(200),
  mid_fee: z.number().int().nonnegative(),
  far_fee: z.number().int().nonnegative(),
  commission_pct: z.number().min(0).max(40),
  wholesale_min_default: z.number().int().positive(),
  tier_price_percentages: z.object({
    wholesale: z.number().finite().min(1).max(99),
    bulk: z.number().finite().min(1).max(99),
    mega_bulk: z.number().finite().min(1).max(99),
  }).refine((value) => value.wholesale > value.bulk && value.bulk > value.mega_bulk, {
    message: 'Tier percentages must descend from wholesale to bulk to mega-bulk.',
  }),
  delivery_option_fees: z.object({
    '12h': z.number().int().nonnegative().nullable(),
    '24h': z.number().int().nonnegative().nullable(),
    '48h': z.number().int().nonnegative().nullable(),
    '72h': z.number().int().nonnegative().nullable(),
    '7d': z.number().int().nonnegative().nullable(),
    '10d': z.number().int().nonnegative().nullable(),
    '14d': z.number().int().nonnegative().nullable(),
  }),
  /** Optional so older admin builds that do not send it keep working. */
  package_percentages: z.object({
    classic: z.number().int().min(0).max(MAX_PACKAGE_PERCENT),
    premium: z.number().int().min(0).max(MAX_PACKAGE_PERCENT),
  }).optional(),
  emergency_delivery: deliveryRatesSchema.optional(),
  custom_delivery: deliveryRatesSchema.optional(),
}).refine((settings) => settings.mid_radius_km > settings.free_radius_km, {
  message: 'The standard delivery distance must exceed the free distance.',
  path: ['mid_radius_km'],
}).refine((settings) => settings.far_fee >= settings.mid_fee, {
  message: 'Far delivery cannot cost less than standard delivery.',
  path: ['far_fee'],
});

app.get('/admin/settings', requirePerm('settings.manage'), async (_req: AuthedRequest, res: Response) => {
  const { data, error } = await db.from('platform_settings').select('*').eq('id', 'primary').maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not load platform settings.' });
  if (!data) return res.status(503).json({ error: 'Platform settings have not been initialized.' });
  return res.json(data);
});

app.put('/admin/settings', requirePerm('settings.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { data, error } = await db.from('platform_settings').upsert({
    id: 'primary',
    hub_name: parsed.data.hub_name,
    free_radius_km: parsed.data.free_radius_km,
    mid_radius_km: parsed.data.mid_radius_km,
    mid_fee: parsed.data.mid_fee,
    far_fee: parsed.data.far_fee,
    commission_pct: parsed.data.commission_pct,
    wholesale_min_default: parsed.data.wholesale_min_default,
    tier_price_percentages: parsed.data.tier_price_percentages,
    delivery_option_fees: parsed.data.delivery_option_fees,
    ...(parsed.data.package_percentages
      ? { package_percentages: { essential: 0, ...parsed.data.package_percentages } }
      : {}),
    ...(parsed.data.emergency_delivery ? { emergency_delivery: parsed.data.emergency_delivery } : {}),
    ...(parsed.data.custom_delivery ? { custom_delivery: parsed.data.custom_delivery } : {}),
    updated_at: new Date().toISOString(),
  }, { onConflict: 'id' }).select().single();
  if (error) return res.status(500).json({ error: 'Could not save platform settings.' });
  return res.json(data);
});

// The old orders/agents module (src/orders-agents.ts) is not served. Nothing in the website or the
// apps uses it, and it trusted user-editable account metadata for admin checks and listed open orders
// with customer contact details to any signed-in account. Agent, deletion and wipe features live in
// the admin API behind team permissions.
void ordersAgentsRouter;

/* ---------- Online pricing and promo codes (Admin > Pricing) ---------- */

/** Store and online price of every live listing under the given settings, biggest jumps first. */
async function pricingPreview(pricing: OnlinePricing) {
  const { data, error } = await db.from('products')
    .select('id, name, category, unit, retail_price')
    .eq('active', true).gt('stock', 0).order('name').limit(1000);
  if (error) throw new Error(error.message);
  const seen = new Set<string>();
  const rows = (data ?? []).flatMap((row) => {
    const name = englishName(String(row.name));
    const key = `${name}|${row.unit}|${row.retail_price}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const store = Number(row.retail_price);
    const online = onlineUnitPrice(store, pricing, row.category as string | null);
    return [{ id: row.id as string, name, category: String(row.category ?? ''), unit: String(row.unit ?? ''), store, online, change_pct: store > 0 ? Math.round(((online - store) / store) * 1000) / 10 : 0 }];
  });
  const categories = [...new Set(rows.map((row) => row.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return { categories, rows: rows.sort((a, b) => b.change_pct - a.change_pct || a.name.localeCompare(b.name)) };
}

app.get('/admin/pricing', requirePerm('settings.manage'), async (_req: AuthedRequest, res: Response) => {
  try {
    const pricing = await loadOnlinePricing(true);
    return res.json({ online_pricing: pricing, ...(await pricingPreview(pricing)) });
  } catch (error) {
    console.error('Could not load pricing:', error instanceof Error ? error.message : error);
    return res.status(500).json({ error: 'Could not load pricing.' });
  }
});

/** Preview unsaved settings: the same table, nothing stored. */
app.post('/admin/pricing/preview', requirePerm('settings.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = onlinePricingSchema.safeParse(req.body?.online_pricing);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check the pricing settings.' });
  try {
    return res.json(await pricingPreview(parsed.data as OnlinePricing));
  } catch (error) {
    console.error('Could not preview pricing:', error instanceof Error ? error.message : error);
    return res.status(500).json({ error: 'Could not preview pricing.' });
  }
});

app.put('/admin/pricing', requirePerm('settings.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = onlinePricingSchema.safeParse(req.body?.online_pricing);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check the pricing settings.' });
  const { error } = await db.from('platform_settings')
    .update({ online_pricing: parsed.data, updated_at: new Date().toISOString() }).eq('id', 'primary');
  if (error) {
    console.error('Could not save online pricing:', error.message);
    return res.status(500).json({ error: 'Could not save pricing.' });
  }
  const pricing = await loadOnlinePricing(true);
  console.info(`Online pricing changed by ${req.member?.full_name ?? 'an admin'}: markup ${pricing.markup.enabled ? `${pricing.markup.percent}%` : 'off'}, season ${pricing.season.enabled ? `${pricing.season.percent}%` : 'off'}, offer ${pricing.offer.enabled ? `${pricing.offer.percent}%` : 'off'}.`);
  return res.json({ online_pricing: pricing });
});

/** The running offer, for a banner on the website and in the app. Never shows the markup. */
app.get('/pricing/offer', async (_req, res) => {
  const offer = publicOffer(await loadOnlinePricing());
  res.set('Cache-Control', 'public, max-age=60');
  return res.json({ offer });
});

const promoCodeFields = z.object({
  code: z.string().trim().transform((code) => code.toUpperCase().replace(/\s+/g, '')).pipe(z.string().regex(/^[A-Z0-9]{3,20}$/, 'Codes are 3 to 20 letters and numbers.')),
  title: z.string().trim().min(2).max(80),
  notes: z.string().trim().max(500).nullable().default(null),
  kind: z.enum(['percent', 'amount', 'free_delivery']),
  value: z.number().int().min(0).max(100_000_000),
  max_discount: z.number().int().positive().max(100_000_000).nullable().default(null),
  min_subtotal: z.number().int().min(0).max(100_000_000).default(0),
  starts_at: z.string().datetime({ offset: true }).nullable().default(null),
  ends_at: z.string().datetime({ offset: true }).nullable().default(null),
  max_uses: z.number().int().positive().max(1_000_000).nullable().default(null),
  per_customer_limit: z.number().int().min(1).max(100).default(1),
  first_order_only: z.boolean().default(false),
  channels: z.array(z.enum(['web', 'app', 'assisted'])).min(1).max(3).default(['web', 'app']),
  active: z.boolean().default(true),
});
const promoRules = (value: z.infer<typeof promoCodeFields>, ctx: z.RefinementCtx) => {
  if (value.kind === 'percent' && (value.value < 1 || value.value > 90)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['value'], message: 'A percentage code takes 1 to 90 percent off.' });
  if (value.kind === 'amount' && value.value < 100) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['value'], message: 'A fixed code takes at least 100 TZS off.' });
  if (value.starts_at && value.ends_at && Date.parse(value.ends_at) <= Date.parse(value.starts_at)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ends_at'], message: 'The code must end after it starts.' });
};
const promoRecordSchema = promoCodeFields.superRefine(promoRules);

app.get('/admin/promo-codes', requirePerm('settings.manage'), async (_req: AuthedRequest, res: Response) => {
  const [{ data: codes, error }, { data: redemptions, error: redemptionError }] = await Promise.all([
    db.from('promo_codes').select('*').order('created_at', { ascending: false }).limit(500),
    db.from('promo_redemptions').select('promo_id, discount, orders!inner(status)').limit(10000),
  ]);
  if (error || redemptionError) {
    console.error('Could not load promo codes:', error?.message ?? redemptionError?.message);
    return res.status(500).json({ error: 'Could not load promo codes.' });
  }
  const stats = new Map<string, { uses: number; given: number }>();
  for (const row of redemptions ?? []) {
    const order = relationRecord(row.orders);
    if (order?.status === 'cancelled') continue;
    const entry = stats.get(row.promo_id as string) ?? { uses: 0, given: 0 };
    entry.uses += 1;
    entry.given += Number(row.discount) || 0;
    stats.set(row.promo_id as string, entry);
  }
  return res.json((codes ?? []).map((code) => ({ ...code, uses: stats.get(code.id)?.uses ?? 0, discount_given: stats.get(code.id)?.given ?? 0 })));
});

app.post('/admin/promo-codes', requirePerm('settings.manage'), async (req: AuthedRequest, res: Response) => {
  const parsed = promoRecordSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check the promo code.' });
  const { data, error } = await db.from('promo_codes').insert({
    ...parsed.data,
    value: parsed.data.kind === 'free_delivery' ? 0 : parsed.data.value,
    created_by: req.userId ?? null,
    created_by_name: req.member?.full_name ?? null,
  }).select('*').single();
  if (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'That code already exists. Choose another.' });
    console.error('Could not create a promo code:', error.message);
    return res.status(500).json({ error: 'Could not save the promo code.' });
  }
  return res.status(201).json({ ...data, uses: 0, discount_given: 0 });
});

app.patch('/admin/promo-codes/:id', requirePerm('settings.manage'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: 'Promo code not found.' });
  const { data: current, error: currentError } = await db.from('promo_codes').select('*').eq('id', id.data).maybeSingle();
  if (currentError) return res.status(500).json({ error: 'Could not load the promo code.' });
  if (!current) return res.status(404).json({ error: 'Promo code not found.' });
  // The code itself never changes once made: orders and receipts refer to it.
  const parsed = promoRecordSchema.safeParse({ ...current, ...req.body, code: current.code });
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Check the promo code.' });
  const { code: _code, ...changes } = parsed.data;
  const { data, error } = await db.from('promo_codes')
    .update({ ...changes, value: changes.kind === 'free_delivery' ? 0 : changes.value, updated_at: new Date().toISOString() })
    .eq('id', id.data).select('*').single();
  if (error) {
    console.error('Could not update a promo code:', error.message);
    return res.status(500).json({ error: 'Could not save the promo code.' });
  }
  return res.json(data);
});

/** Unused codes can be deleted; used ones are switched off so their orders keep the record. */
app.delete('/admin/promo-codes/:id', requirePerm('settings.manage'), async (req: AuthedRequest, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(404).json({ error: 'Promo code not found.' });
  const { count, error: countError } = await db.from('promo_redemptions').select('id', { count: 'exact', head: true }).eq('promo_id', id.data);
  if (countError) return res.status(500).json({ error: 'Could not check the promo code.' });
  if ((count ?? 0) > 0) {
    const { error } = await db.from('promo_codes').update({ active: false, updated_at: new Date().toISOString() }).eq('id', id.data);
    if (error) return res.status(500).json({ error: 'Could not switch the promo code off.' });
    return res.json({ deleted: false, deactivated: true });
  }
  const { error } = await db.from('promo_codes').delete().eq('id', id.data);
  if (error) return res.status(500).json({ error: 'Could not delete the promo code.' });
  return res.json({ deleted: true });
});

app.get('/admin/payments/attention', requirePerm('orders.view'), async (_req, res) => {
  const { data, error } = await db.from('checkout_payments')
    .select('transaction_ref, provider, amount, currency, customer_name, customer_phone, customer_email, delivery_address, items, created_at, verified_paid_at, settlement_error, assisted_by')
    .eq('status', 'pending')
    .not('settlement_error', 'is', null)
    .order('verified_paid_at', { ascending: false })
    .limit(100);
  if (error) return res.status(500).json({ error: 'Could not load payments that need attention.' });
  res.json({ items: data ?? [] });
});

const attentionRef = z.string().regex(/^saplaya-[0-9a-f-]{36}$/i);

/** Try again to turn a paid payment into an order, for example after restocking. */
app.post('/admin/payments/:ref/retry', requirePerm('orders.update_status'), async (req, res) => {
  const ref = attentionRef.safeParse(req.params.ref);
  if (!ref.success) return res.status(404).json({ error: 'Payment not found.' });
  const { data: payment, error } = await db.from('checkout_payments').select(STORED_PAYMENT_COLUMNS).eq('transaction_ref', ref.data).maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not load the payment.' });
  if (!payment) return res.status(404).json({ error: 'Payment not found.' });
  try {
    const result = await settlePayment(paymentGateway, settlementStore, payment as StoredPayment);
    if (result.outcome !== 'paid') return res.status(409).json({ error: `The provider reports this payment as ${result.outcome}.` });
    await db.from('checkout_payments').update({ settlement_error: null }).eq('transaction_ref', ref.data);
    return res.json({ order_id: result.orderId });
  } catch (retryError) {
    const message = retryError instanceof Error ? retryError.message.replace(/^Verified payment could not be converted to an order: /, '') : 'Unknown error';
    return res.status(409).json({ error: `The order still could not be created: ${message}` });
  }
});

const refundSchema = z.object({ note: z.string().trim().min(3).max(300) });

/** Record that the customer was refunded outside Saplaya; the payment leaves the attention list. */
app.post('/admin/payments/:ref/refunded', requirePerm('orders.update_status'), async (req: AuthedRequest, res) => {
  const ref = attentionRef.safeParse(req.params.ref);
  const body = refundSchema.safeParse(req.body);
  if (!ref.success || !body.success) return res.status(400).json({ error: 'Add a short refund note.' });
  const { data, error } = await db.from('checkout_payments')
    .update({ status: 'failed', settlement_error: `Refunded: ${body.data.note}`.slice(0, 500) })
    .eq('transaction_ref', ref.data)
    .eq('status', 'pending')
    .is('order_id', null)
    .select('transaction_ref')
    .maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not record the refund.' });
  if (!data) return res.status(409).json({ error: 'This payment is no longer waiting for attention.' });
  res.json({ refunded: true });
});

app.listen(Number(PORT), () => console.log(`Saplaya API on :${PORT}`));
if (PAYMENT_PROVIDER_IDS.some((id) => paymentGateway.get(id))) {
  startPaymentSafetyNet({ db, gateway: paymentGateway, settle: (payment) => settlePayment(paymentGateway, settlementStore, payment) });
}
