/**
 * Referral rewards (migration 0056): how long a granted month runs. Pure,
 * shared by the referral-rewards Edge Function and its tests.
 */

/** One reward: 30 days of Pro. */
export const REWARD_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When a newly granted month ends: 30 days after the later of now and the
 * date the run said it starts from (the end of a granted month still
 * running), so two months earned together run one after the other.
 */
export function rewardEndMs(startsFrom: string | null | undefined, now: Date): number {
  const from = startsFrom ? Date.parse(startsFrom) : NaN;
  const start = Number.isFinite(from) ? Math.max(from, now.getTime()) : now.getTime();
  return start + REWARD_DAYS * DAY_MS;
}

/** RevenueCat's v1 endpoint that grants a promotional entitlement. */
export function grantUrl(userId: string, entitlement: string): string {
  return `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}/entitlements/${encodeURIComponent(
    entitlement,
  )}/promotional`;
}
