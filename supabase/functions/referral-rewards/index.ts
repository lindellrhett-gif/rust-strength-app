/**
 * Grants the free Pro months earned by inviting friends (migration 0056).
 *
 * Each run asks the database (rpc_referral_run) to count friends who now
 * qualify, add the rungs they reach, bank or skip months for paying and
 * lifetime members, and claim every month that is due. For each claimed
 * month it grants 30 days of rust_strength_pro through RevenueCat, starting
 * after any granted month still running, then saves RevenueCat's answer to
 * public.subscriptions (as the webhook would) so the coach and the server
 * see Pro at once. A grant that fails goes back to due for the next run.
 *
 * Run on a schedule (Supabase dashboard > Integrations > Cron, hourly), as a
 * POST with the header `x-referral-secret: <REFERRAL_CRON_SECRET>`.
 *
 * Secrets: REFERRAL_CRON_SECRET (any long random string, also put in the
 * cron job), REVENUECAT_SECRET_API_KEY (the same one the webhook uses).
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
 * Deploy without JWT verification, since the secret is the check:
 *   supabase functions deploy referral-rewards --no-verify-jwt
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

import { grantUrl, rewardEndMs } from '../_shared/referral.ts';
import { PRO_ENTITLEMENT, rowFromSubscriber, sameSecret } from '../_shared/subscriber.ts';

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

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  if (!CRON_SECRET || !REVENUECAT_SECRET) return reply(500, { error: 'Not configured' });
  if (!sameSecret(req.headers.get('x-referral-secret') ?? '', CRON_SECRET)) return reply(401, { error: 'Unauthorized' });

  const { data, error } = await admin.rpc('rpc_referral_run');
  if (error) return reply(500, { error: 'Run failed' });

  let granted = 0;
  let failed = 0;
  let stuck = 0;
  // Months for the same person, in rung order: each starts where the last ended.
  const endsBy = new Map<string, string>();
  for (const c of (data ?? []) as Claimed[]) {
    const from = endsBy.get(c.user_id) ?? c.starts_from;
    const endMs = rewardEndMs(from, new Date());
    let res: Response;
    try {
      res = await fetch(grantUrl(c.user_id, PRO_ENTITLEMENT), {
        method: 'POST',
        headers: { Authorization: `Bearer ${REVENUECAT_SECRET}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ end_time_ms: endMs }),
      });
    } catch {
      res = new Response(null, { status: 599 });
    }
    if (!res.ok) {
      // Not granted: back to due, tried again next run.
      failed += 1;
      await admin.rpc('rpc_referral_grant_failed', { p_reward: c.reward_id });
      continue;
    }
    const ends = new Date(endMs).toISOString();
    endsBy.set(c.user_id, ends);
    const saved = await admin.rpc('rpc_referral_granted', { p_reward: c.reward_id, p_ends_at: ends });
    if (saved.error) {
      // Granted but not recorded: left as 'granting' for Rhett to check,
      // never granted twice.
      stuck += 1;
      continue;
    }
    granted += 1;
    // The mirror the server reads; the webhook would catch up anyway.
    try {
      await admin.from('subscriptions').upsert(rowFromSubscriber(c.user_id, await res.json(), new Date()));
    } catch {
      // The next webhook or app sync fixes the mirror.
    }
  }
  return reply(200, { granted, failed, stuck });
});
