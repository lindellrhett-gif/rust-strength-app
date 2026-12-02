/**
 * Uploads the last week's daily step totals while sharing daily steps is on
 * (Profile > Sharing with friends). The phone's motion chip already keeps
 * them, so this only reads seven numbers and sends them; nothing runs in the
 * background. Only steps since this account signed in on this phone count
 * (src/lib/stepsOwner.ts). See src/domain/dailySteps.ts.
 */
import { stepDays, stepDaysSince, stepsPayload } from '@/domain/dailySteps';

import { supabase } from './supabase';
import { getStepAccess, stepsDuring } from './steps';
import { stepsCountFrom } from './stepsOwner';

/** Coming back to the app more often than this doesn't upload again. */
const MIN_GAP_MS = 10 * 60_000;

let lastSync: { userId: string; at: number } | null = null;
/** The upload in progress, and whose it is. */
let running: { userId: string; done: Promise<boolean> } | null = null;

/** The account signed in right now, from the saved session. */
async function signedInUser(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

/**
 * True when totals were uploaded for `userId`. Quietly does nothing without
 * step access, or if another account is signed in by the time the phone has
 * counted them.
 */
export function syncDailySteps(userId: string, opts: { force?: boolean } = {}): Promise<boolean> {
  const now = Date.now();
  // One upload per account at a time. Another account's still going finds
  // it has been signed out and sends nothing.
  if (running?.userId === userId) return running.done;
  if (!opts.force && lastSync?.userId === userId && now - lastSync.at < MIN_GAP_MS) return Promise.resolve(false);
  const run: { userId: string; done: Promise<boolean> } = { userId, done: Promise.resolve(false) };
  running = run;
  run.done = (async () => {
    try {
      if ((await getStepAccess()) !== 'granted') return false;
      const since = await stepsCountFrom(userId, now);
      const days = stepDaysSince(stepDays(new Date(now)), since);
      const counts = await Promise.all(days.map((d) => stepsDuring([[d.start, d.end]])));
      const payload = stepsPayload(days, counts);
      if (payload.length === 0) return false;
      if ((await signedInUser()) !== userId) return false;
      const { error } = await supabase.rpc('rpc_sync_daily_steps', { p_days: payload });
      if (error) return false;
      lastSync = { userId, at: now };
      return true;
    } catch {
      return false;
    } finally {
      if (running === run) running = null;
    }
  })();
  return run.done;
}
