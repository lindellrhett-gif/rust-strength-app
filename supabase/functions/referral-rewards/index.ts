/**
 * Grants the free Pro months earned by inviting friends (migration 0056).
 *
 * Each run first finishes claims a dead run left halfway (rpc_referral_stale):
 * if RevenueCat already has the month it is marked granted, otherwise the
 * same end is granted again, which can't add time twice. Then it asks the
 * database (rpc_referral_run) to count friends who now qualify, add the rungs
 * they reach, bank or skip months for paying and lifetime members, and claim
 * a batch of due months. For each claimed month it reads the person's Pro
 * from RevenueCat (handing the month back to be banked if they turn out to
 * be paying already), records the end it is about to grant (rpc_referral_intend)
 * and grants 30 days of rust_strength_pro starting after any Pro already
 * running, then checks RevenueCat's answer covers it before marking it
 * granted, and saves that answer to public.subscriptions (as the webhook
 * would) so the coach and the server see Pro at once. A grant RevenueCat
 * refuses goes back to due for the next run.
 *
 * Run on a schedule (Supabase dashboard > Integrations > Cron, hourly), as a
 * POST with the header `x-referral-secret: <REFERRAL_CRON_SECRET>`.
 *
 * The secret lives in the vault as 'referral_cron_secret', where the cron
 * job reads it; the function checks the header against it through
 * rpc_referral_cron_ok (migration 0057). A REFERRAL_CRON_SECRET function
 * secret, if set, is used instead. Also needs REVENUECAT_SECRET_API_KEY (the
 * same one the webhook uses).
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
 * Deploy without JWT verification, since the secret is the check:
 *   supabase functions deploy referral-rewards --no-verify-jwt
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

import { entitlementEndMs, grantCovers, grantUrl, rewardEndMs, subscriberUrl } from '../_shared/referral.ts';
import { PRO_ENTITLEMENT, paidProNow, rowFromSubscriber, sameSecret, type V1Subscriber } from '../_shared/subscriber.ts';

const CRON_SECRET = Deno.env.get('REFERRAL_CRON_SECRET');
const REVENUECAT_SECRET = Deno.env.get('REVENUECAT_SECRET_API_KEY');

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Claimed {
  reward_id: string;
  user_id: string;
  starts_from: string;
}

interface Stale {
  reward_id: string;
  user_id: string;
  ends_at: string;
}

/** Whether the cron job's header is the secret: the function secret if set, else the vault's. */
async function cronSecretOk(given: string): Promise<boolean> {
  if (CRON_SECRET) return sameSecret(given, CRON_SECRET);
  if (!given) return false;
  const { data, error } = await admin.rpc('rpc_referral_cron_ok', { p_secret: given });
  return !error && data === true;
}

/** RevenueCat's view of this person, or null if it couldn't be read. */
async function readSubscriber(userId: string): Promise<V1Subscriber | null> {
  try {
    const res = await fetch(subscriberUrl(userId), { headers: { Authorization: `Bearer ${REVENUECAT_SECRET}` } });
    return res.ok ? ((await res.json()) as V1Subscriber) : null;
  } catch {
    return null;
  }
}

/**
 * Grants Pro until endMs. 'refused' means RevenueCat said no, so nothing
 * was granted; 'unknown' means the request may or may not have landed.
 */
async function grant(userId: string, endMs: number): Promise<V1Subscriber | 'refused' | 'unknown'> {
  let res: Response;
  try {
    res = await fetch(grantUrl(userId, PRO_ENTITLEMENT), {
      method: 'POST',
      headers: { Authorization: `Bearer ${REVENUECAT_SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ end_time_ms: endMs }),
    });
  } catch {
    return 'unknown';
  }
  if (res.status >= 500) return 'unknown';
  if (!res.ok) return 'refused';
  try {
    return (await res.json()) as V1Subscriber;
  } catch {
    return 'unknown';
  }
}

/** The mirror the server reads; the webhook would catch up anyway. */
async function mirror(userId: string, data: V1Subscriber) {
  try {
    await admin.from('subscriptions').upsert(rowFromSubscriber(userId, data, new Date()));
  } catch {
    // The next webhook or app sync fixes it.
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  if (!REVENUECAT_SECRET) return reply(500, { error: 'Not configured' });
  if (!(await cronSecretOk(req.headers.get('x-referral-secret') ?? ''))) return reply(401, { error: 'Unauthorized' });

  let granted = 0;
  let failed = 0;
  let stuck = 0;
  let finished = 0;

  // 1. Claims a dead run left after naming their end.
  const stale = await admin.rpc('rpc_referral_stale');
  for (const c of (stale.data ?? []) as Stale[]) {
    const endMs = Date.parse(c.ends_at);
    const now = await readSubscriber(c.user_id);
    if (!now) {
      stuck += 1;
      continue;
    }
    let after: V1Subscriber | 'refused' | 'unknown' = now;
    if (!grantCovers(now, endMs) && entitlementEndMs(now, PRO_ENTITLEMENT) === Infinity) {
      // Never landed, and Pro with no end has been given by hand since: a
      // month adds nothing. Back to due, where the next run skips it.
      await mirror(c.user_id, now);
      await admin.rpc('rpc_referral_grant_failed', { p_reward: c.reward_id });
      failed += 1;
      continue;
    }
    if (!grantCovers(now, endMs)) {
      // Never landed. If they've bought Pro since, back to due, where the
      // next run banks it; otherwise grant the same end, which can't add
      // time twice.
      if (paidProNow(now, new Date())) {
        await mirror(c.user_id, now);
        await admin.rpc('rpc_referral_grant_failed', { p_reward: c.reward_id });
        failed += 1;
        continue;
      }
      after = endMs > Date.now() ? await grant(c.user_id, endMs) : 'refused';
      if (after === 'refused') {
        // Not on the account: back to due, with a fresh start next run.
        await admin.rpc('rpc_referral_grant_failed', { p_reward: c.reward_id });
        failed += 1;
        continue;
      }
    }
    if (after === 'unknown' || !grantCovers(after, endMs)) {
      stuck += 1;
      continue;
    }
    const saved = await admin.rpc('rpc_referral_granted', { p_reward: c.reward_id, p_ends_at: c.ends_at });
    if (saved.error) stuck += 1;
    else finished += 1;
    await mirror(c.user_id, after);
  }

  // 2. New claims, in rung order per person.
  const { data, error } = await admin.rpc('rpc_referral_run');
  if (error) return reply(500, { error: 'Run failed', granted, failed, stuck, finished });
  const byUser = new Map<string, Claimed[]>();
  for (const c of (data ?? []) as Claimed[]) byUser.set(c.user_id, [...(byUser.get(c.user_id) ?? []), c]);

  for (const [userId, claims] of byUser) {
    const back = async () => {
      for (const c of claims) await admin.rpc('rpc_referral_grant_failed', { p_reward: c.reward_id });
      failed += claims.length;
    };
    const current = await readSubscriber(userId);
    if (!current) {
      await back();
      continue;
    }
    if (paidProNow(current, new Date())) {
      // Paying (or Lifetime), though the database didn't know yet: a
      // granted month wouldn't pause their billing. Fix the mirror and hand
      // these back; the next run banks or skips them.
      await mirror(userId, current);
      await back();
      continue;
    }
    let currentEnd = entitlementEndMs(current, PRO_ENTITLEMENT);
    if (currentEnd === Infinity) {
      // Pro with no end, given by hand: a month adds nothing. Fix the mirror
      // (no end date) and hand these back; the next run skips them.
      await mirror(userId, current);
      await back();
      continue;
    }
    let latest = current;
    let from: string | null = claims[0].starts_from;
    for (const [i, c] of claims.entries()) {
      const endMs = rewardEndMs(from, new Date(), currentEnd);
      const ends = new Date(endMs).toISOString();
      const intended = await admin.rpc('rpc_referral_intend', { p_reward: c.reward_id, p_ends_at: ends });
      if (intended.error || intended.data !== true) {
        await admin.rpc('rpc_referral_grant_failed', { p_reward: c.reward_id });
        failed += 1;
        continue;
      }
      const after = await grant(userId, endMs);
      if (after === 'refused') {
        failed += 1;
        await admin.rpc('rpc_referral_grant_failed', { p_reward: c.reward_id });
        continue;
      }
      if (after === 'unknown' || !grantCovers(after, endMs)) {
        // Maybe granted: left 'granting' with its end, for step 1 of a later
        // run. This person's later months wait, so none overlaps it.
        stuck += 1;
        for (const later of claims.slice(i + 1)) {
          await admin.rpc('rpc_referral_grant_failed', { p_reward: later.reward_id });
          failed += 1;
        }
        break;
      }
      latest = after;
      from = ends;
      currentEnd = endMs;
      const saved = await admin.rpc('rpc_referral_granted', { p_reward: c.reward_id, p_ends_at: ends });
      if (saved.error) stuck += 1; // step 1 of a later run sees RevenueCat has it
      else granted += 1;
    }
    if (latest !== current) await mirror(userId, latest);
  }
  return reply(200, { granted, failed, stuck, finished });
});
