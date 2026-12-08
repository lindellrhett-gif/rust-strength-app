/**
 * Referral rewards (migration 0056): how long a granted month runs, and how
 * to read RevenueCat's answer. Pure, shared by the referral-rewards Edge
 * Function and its tests.
 */
import type { V1Subscriber } from './subscriber.ts';

/** The entitlement Pro buys (PRO_ENTITLEMENT in subscriber.ts, which jest can't import from here by value). */
const PRO = 'rust_strength_pro';

/** One reward: 30 days of Pro. */
export const REWARD_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * RevenueCat treats a promotional grant ending within 2 hours of one already
 * running as the same grant, so an end that close counts as already there.
 */
export const SAME_END_SLACK_MS = 2 * 60 * 60 * 1000;

/**
 * When a newly granted month ends: 30 days after the latest of now, the date
 * the run said it starts from (the end of a granted month still running) and
 * the end of the Pro RevenueCat already has (a month granted by hand, say),
 * so months never overlap and none is swallowed by another.
 */
export function rewardEndMs(startsFrom: string | null | undefined, now: Date, currentEndMs: number | null = null): number {
  const from = startsFrom ? Date.parse(startsFrom) : NaN;
  let start = now.getTime();
  if (Number.isFinite(from)) start = Math.max(start, from);
  if (currentEndMs != null && Number.isFinite(currentEndMs)) start = Math.max(start, currentEndMs);
  return start + REWARD_DAYS * DAY_MS;
}

/**
 * When the Pro RevenueCat holds for this person ends, in ms: Infinity for a
 * lifetime purchase (no end), null if they have none.
 */
export function entitlementEndMs(data: V1Subscriber | null | undefined, entitlement: string): number | null {
  const ent = data?.subscriber?.entitlements?.[entitlement];
  if (!ent) return null;
  const ends = [ent.expires_date, ent.grace_period_expires_date].filter((d): d is string => !!d).map(Date.parse);
  if (!ends.length) return ent.expires_date === null ? Infinity : null;
  const end = Math.max(...ends.filter(Number.isFinite));
  return Number.isFinite(end) ? end : null;
}

/**
 * Whether a promotional grant (not a purchase) already runs to (about)
 * endMs: proof that the referral month itself landed, which a paid plan
 * running past that date is not.
 */
export function grantCovers(data: V1Subscriber | null | undefined, endMs: number): boolean {
  const subs = data?.subscriber?.subscriptions ?? {};
  return Object.values(subs).some((sub) => {
    if (sub?.store !== 'promotional' || !sub.expires_date) return false;
    const end = Date.parse(sub.expires_date);
    return Number.isFinite(end) && end >= endMs - SAME_END_SLACK_MS;
  });
}

/**
 * Whether RevenueCat says this person has Pro through a store purchase right
 * now (a plan, or Lifetime): their month is banked rather than granted, even
 * if the database hasn't heard of the purchase yet.
 */
export function paidProNow(data: V1Subscriber | null | undefined, now: Date): boolean {
  const ent = data?.subscriber?.entitlements?.[PRO];
  if (!ent) return false;
  const end = entitlementEndMs(data, PRO);
  if (end == null || end <= now.getTime()) return false;
  const product = ent.product_identifier ?? '';
  const store =
    data?.subscriber?.subscriptions?.[product]?.store ?? data?.subscriber?.non_subscriptions?.[product]?.at(-1)?.store;
  return store !== 'promotional';
}

/** RevenueCat's v1 subscriber endpoint. */
export function subscriberUrl(userId: string): string {
  return `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`;
}

/** RevenueCat's v1 endpoint that grants a promotional entitlement. */
export function grantUrl(userId: string, entitlement: string): string {
  return `${subscriberUrl(userId)}/entitlements/${encodeURIComponent(entitlement)}/promotional`;
}
