/**
 * Turning RevenueCat's records into rows for public.subscriptions. Plain
 * TypeScript with no Deno APIs, so Jest tests it (__tests__/subscriber.test.ts)
 * and both Edge Functions share it.
 */

/** The entitlement Pro's products grant (src/domain/subscription.ts). */
export const PRO_ENTITLEMENT = 'rust_strength_pro';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** RevenueCat customer ids are account ids; anything else (anonymous ids) is ignored. */
export function isAccountId(id: unknown): id is string {
  return typeof id === 'string' && UUID.test(id);
}

/**
 * The accounts a webhook event is about: the customer, plus both sides of a
 * transfer (a purchase restored onto another account moves Pro between them).
 */
export function accountsInEvent(body: unknown): string[] {
  const event = (body as { event?: Record<string, unknown> } | null)?.event;
  if (!event) return [];
  const ids = [
    event.app_user_id,
    event.original_app_user_id,
    ...(Array.isArray(event.transferred_from) ? event.transferred_from : []),
    ...(Array.isArray(event.transferred_to) ? event.transferred_to : []),
  ];
  return [...new Set(ids.filter(isAccountId))];
}

interface V1Entitlement {
  expires_date?: string | null;
  grace_period_expires_date?: string | null;
  product_identifier?: string;
}

interface V1Subscription {
  period_type?: string;
  store?: string;
  expires_date?: string | null;
  grace_period_expires_date?: string | null;
  refunded_at?: string | null;
  is_sandbox?: boolean;
  unsubscribe_detected_at?: string | null;
  billing_issues_detected_at?: string | null;
}

/** A one-time purchase, such as Lifetime. */
interface V1NonSubscription {
  store?: string;
  purchase_date?: string;
  refunded_at?: string | null;
  is_sandbox?: boolean;
}

/** The part of GET /v1/subscribers/{id} that matters here. */
export interface V1Subscriber {
  subscriber?: {
    entitlements?: Record<string, V1Entitlement | undefined>;
    subscriptions?: Record<string, V1Subscription | undefined>;
    non_subscriptions?: Record<string, V1NonSubscription[] | undefined>;
  };
}

export interface SubscriptionRow {
  user_id: string;
  pro_active: boolean;
  product_id: string | null;
  period_type: string | null;
  store: string | null;
  expires_at: string | null;
  will_renew: boolean | null;
  updated_at: string;
}

function later(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return new Date(a) > new Date(b) ? a : b;
}

/** A store purchase giving Pro: a plan, or a one-time purchase such as Lifetime. */
interface PaidPro {
  productId: string;
  sub?: V1Subscription;
  oneTime?: V1NonSubscription;
}

/**
 * The store purchase giving this person Pro right now, if any, as opposed to
 * a promotional grant (a referral month, or one given by hand).
 *
 * RevenueCat names the entitlement's product after whichever grant ends
 * last, so a referral month running past a paid plan's renewal hides the
 * plan there. Then every subscription and one-time purchase is looked at,
 * leaving out free trials and test (sandbox) purchases, which nobody pays.
 * Every product sold grants Pro.
 *
 * Only the referral run uses this, asking RevenueCat itself just before it
 * grants a month. The subscriptions mirror stays as RevenueCat names it, so
 * has_pro and the banking in 0056 read the entitlement's own end: a month
 * claimed while a plan is hidden like this is handed back, and tried again
 * (after up to a day) until the plan has ended.
 */
export function paidPro(data: V1Subscriber | null | undefined, now: Date): PaidPro | null {
  const subscriber = data?.subscriber;
  const productId = subscriber?.entitlements?.[PRO_ENTITLEMENT]?.product_identifier;
  if (productId) {
    const sub = subscriber?.subscriptions?.[productId];
    const oneTime = subscriber?.non_subscriptions?.[productId]?.at(-1);
    const store = sub?.store ?? oneTime?.store;
    const unpaid =
      !!sub?.refunded_at || !!oneTime?.refunded_at || !!sub?.is_sandbox || !!oneTime?.is_sandbox ||
      (sub?.period_type ?? '').toLowerCase() === 'trial';
    if (store && store !== 'promotional' && !unpaid) return { productId, sub, oneTime };
  }
  let best: { productId: string; sub: V1Subscription; end: number } | null = null;
  for (const [id, sub] of Object.entries(subscriber?.subscriptions ?? {})) {
    if (!sub || sub.store === 'promotional' || sub.refunded_at || sub.is_sandbox) continue;
    if ((sub.period_type ?? '').toLowerCase() === 'trial') continue;
    const end = Math.max(
      ...[sub.expires_date, sub.grace_period_expires_date]
        .filter((d): d is string => !!d)
        .map(Date.parse)
        .filter(Number.isFinite),
    );
    if (end > now.getTime() && (!best || end > best.end)) best = { productId: id, sub, end };
  }
  if (best) return { productId: best.productId, sub: best.sub };
  for (const [id, buys] of Object.entries(subscriber?.non_subscriptions ?? {})) {
    const oneTime = buys?.filter((b) => b && b.store !== 'promotional' && !b.refunded_at && !b.is_sandbox).at(-1);
    if (oneTime) return { productId: id, oneTime };
  }
  return null;
}

/**
 * Whether RevenueCat says this person has Pro through a store purchase right
 * now (a plan, or Lifetime): a referral month is banked rather than granted,
 * even if the database hasn't heard of the purchase yet.
 */
export function paidProNow(data: V1Subscriber | null | undefined, now: Date): boolean {
  const ent = data?.subscriber?.entitlements?.[PRO_ENTITLEMENT];
  if (!ent) return false;
  const ends = [ent.expires_date, ent.grace_period_expires_date].filter((d): d is string => !!d).map(Date.parse);
  const active = ends.length ? Math.max(...ends.filter(Number.isFinite)) > now.getTime() : ent.expires_date === null;
  return active && paidPro(data, now) != null;
}

/**
 * Pro is active while the entitlement hasn't expired, counting Apple's
 * billing grace period, during which the person keeps access while Apple
 * retries a failed payment. A Lifetime purchase has no expiry at all; a
 * refunded one simply drops out of the entitlements.
 */
export function rowFromSubscriber(userId: string, data: V1Subscriber, now: Date): SubscriptionRow {
  const ent = data.subscriber?.entitlements?.[PRO_ENTITLEMENT];
  const productId = ent?.product_identifier ?? null;
  const sub = productId ? data.subscriber?.subscriptions?.[productId] : undefined;
  const oneTime = productId ? data.subscriber?.non_subscriptions?.[productId]?.at(-1) : undefined;
  const expiresAt = ent ? later(ent.expires_date, ent.grace_period_expires_date) : null;
  const active = !!ent && (expiresAt == null || new Date(expiresAt) > now);
  return {
    user_id: userId,
    pro_active: active,
    product_id: productId,
    period_type: sub?.period_type ? sub.period_type.toUpperCase() : oneTime ? 'LIFETIME' : null,
    store: sub?.store ?? oneTime?.store ?? null,
    expires_at: expiresAt,
    will_renew: sub ? sub.unsubscribe_detected_at == null && sub.billing_issues_detected_at == null : null,
    updated_at: now.toISOString(),
  };
}

/** Constant-time comparison for the webhook's shared secret. */
export function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * What looking an account up said: it's there, it's gone for good (deleted),
 * or it couldn't be told (the auth service failed or was unreachable). Only
 * a clear "no such user" counts as gone; anything else is worth RevenueCat
 * sending the event again, rather than a purchase, renewal or refund being
 * skipped with a 200 it never retries.
 */
export function accountLookup(result: {
  data: { user: unknown } | null;
  error: { status?: number; code?: string; name?: string } | null;
}): 'found' | 'gone' | 'retry' {
  if (result.data?.user) return 'found';
  const error = result.error;
  if (!error) return 'gone';
  if (error.status === 404 || error.code === 'user_not_found') return 'gone';
  return 'retry';
}
