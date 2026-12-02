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

/** When each account last uploaded, so coming back often doesn't upload again. */
const lastSync = new Map<string, number>();
/** Uploads in progress, one per account. */
const running = new Map<string, Promise<boolean>>();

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
  const inFlight = running.get(userId);
  if (inFlight) return inFlight;
  if (!opts.force && now - (lastSync.get(userId) ?? 0) < MIN_GAP_MS) return Promise.resolve(false);
  const done = (async () => {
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
      lastSync.set(userId, now);
      return true;
    } catch {
      return false;
    } finally {
      running.delete(userId);
    }
  })();
  running.set(userId, done);
  return done;
}
