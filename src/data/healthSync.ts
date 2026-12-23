/**
 * The Apple Health / Health Connect sync loop (src/domain/healthSync.ts has
 * the rules). Runs on the phone while the app is open: at launch, when the
 * app comes back, and soon after a workout or run is saved, edited or
 * deleted. Nothing runs in the background.
 *
 * It reads the last few weeks of finished sessions from the server, so an
 * edit or delete made on another phone is followed too, and compares them
 * with what this phone wrote. Any failure leaves things for the next pass:
 * the ledger only records what the health store accepted.
 */
import { useQueryClient, type QueryCache, type QueryCacheNotifyEvent } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { hasFeature } from '@/domain/entitlements';
import {
  MAX_SESSION_MS,
  planHealthWrites,
  planWeighIns,
  pruneLedger,
  runToSession,
  sessionFingerprint,
  syncWindowStart,
  workoutToSession,
  type HealthSession,
  type RunRowForHealth,
  type WorkoutRowForHealth,
} from '@/domain/healthSync';
import { toLocalDateString } from '@/lib/dates';
import { healthAccess, healthStatus, readHealthWeights, removeHealthSession, writeHealthSession } from '@/lib/health';
import { loadHealthLedger, loadHealthSettings, saveHealthLedger, useHealthSettings } from '@/lib/healthSettings';
import { qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';

import { useAccess } from './subscription';

const DAY_MS = 86_400_000;
/** Weigh-ins are looked for this far back: as far as Health Connect lets a new app read. */
const WEIGHT_DAYS = 30;
/** More rows than this in the window means something is off; nothing is taken out then. */
const ROW_LIMIT = 1000;
/** Coming back to the app more often than this doesn't sync again. */
const MIN_GAP_MS = 60_000;
/** A save is followed by a sync this long after, so a burst of changes is one pass. */
const AFTER_CHANGE_MS = 3_000;
/** Passes after changes are at least this far apart. */
const MIN_CHANGE_GAP_MS = 15_000;

export interface HealthSyncResult {
  wrote: number;
  removed: number;
  weighIns: number;
}

const NOTHING: HealthSyncResult = { wrote: 0, removed: 0, weighIns: 0 };

async function signedInUser(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

/**
 * Whether a pass may still write: the same account is signed in and its
 * switch is still on. Checked before each write, so turning a switch off
 * mid-pass stops the rest of it.
 */
async function mayStillWrite(userId: string, which: 'writeSessions' | 'readWeight'): Promise<boolean> {
  if ((await signedInUser()) !== userId) return false;
  return (await loadHealthSettings(userId))[which];
}

const isMissingImportColumn = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === '42703' || !!error.message?.includes('import_source'));

/** Finished workouts started since `from`; null when the server couldn't answer. */
async function fetchWorkouts(from: number): Promise<WorkoutRowForHealth[] | null> {
  const query = (columns: string) =>
    supabase
      .from('workouts')
      .select(columns)
      .gte('started_at', new Date(from).toISOString())
      .not('ended_at', 'is', null)
      .order('started_at', { ascending: true })
      .limit(ROW_LIMIT);
  let { data, error } = await query('id, name, started_at, ended_at, import_source');
  // A server without migration 0062 has no column, and no imports either.
  if (isMissingImportColumn(error)) ({ data, error } = await query('id, name, started_at, ended_at'));
  if (error || !data) return null;
  return data as unknown as WorkoutRowForHealth[];
}

/** Runs logged since `from` (a plain-activity run is stamped at its end, so a day earlier). */
async function fetchRuns(from: number): Promise<RunRowForHealth[] | null> {
  const { data, error } = await supabase
    .from('activities')
    .select(
      'id, kind, name, performed_at, duration_seconds, distance, distance_unit, calories, runs(source, distance_m, moving_seconds, elapsed_seconds, elevation_gain_m)',
    )
    .eq('kind', 'run')
    .gte('performed_at', new Date(from - MAX_SESSION_MS).toISOString())
    .order('performed_at', { ascending: true })
    .limit(ROW_LIMIT);
  if (error || !data) return null;
  type Row = Omit<RunRowForHealth, 'run'> & { runs?: unknown };
  return (data as unknown as Row[]).map(({ runs, ...a }) => {
    // One row, or a list of one from older PostgREST (as in src/data/activities.ts).
    const run = (Array.isArray(runs) ? runs[0] : runs) as RunRowForHealth['run'] | undefined;
    return { ...a, run: run ?? null };
  });
}

/**
 * Which of these session ids the server still has, workouts or activities.
 * An edit can move a session's start out of the window, and the window's
 * list then lacks it, so a session is only taken out of Health once it is
 * really gone. Null when the server couldn't answer.
 */
async function stillOnServer(ids: string[]): Promise<Set<string> | null> {
  if (ids.length === 0) return new Set();
  const [w, a] = await Promise.all([
    supabase.from('workouts').select('id').in('id', ids),
    supabase.from('activities').select('id').in('id', ids),
  ]);
  if (w.error || a.error || !w.data || !a.data) return null;
  return new Set([...w.data, ...a.data].map((r) => r.id));
}

async function syncSessions(userId: string, since: number, now: number): Promise<{ wrote: number; removed: number }> {
  const windowStart = syncWindowStart(now, since);
  const [workouts, runs] = await Promise.all([fetchWorkouts(windowStart), fetchRuns(windowStart)]);
  if (!workouts || !runs) return { wrote: 0, removed: 0 };
  const sessions: HealthSession[] = [
    ...workouts.map(workoutToSession),
    ...runs.map(runToSession),
  ].filter((s): s is HealthSession => s != null);

  const ledger = await loadHealthLedger(userId);
  const plan = planHealthWrites(sessions, ledger, windowStart);
  // A list cut short could make sessions look deleted.
  const candidates = workouts.length >= ROW_LIMIT || runs.length >= ROW_LIMIT ? [] : plan.remove;
  // In the list but no longer to be written (edited to under a minute, say): out at once.
  const fetched = new Set([...workouts.map((w) => w.id), ...runs.map((r) => r.id)]);
  const unwritable = candidates.filter((id) => fetched.has(id));
  // Not in the list: gone, or moved out of the window by an edit. The server says which.
  const missing = candidates.filter((id) => !fetched.has(id));
  const kept = await stillOnServer(missing);
  const removals = [...unwritable, ...(kept ? missing.filter((id) => !kept.has(id)) : [])];

  let wrote = 0;
  let removed = 0;
  for (const id of removals) {
    if (!(await mayStillWrite(userId, 'writeSessions'))) break;
    try {
      await removeHealthSession(id);
      delete ledger.sessions[id];
      removed++;
    } catch {
      // Kept in the ledger, and tried again next time.
    }
  }
  for (const s of plan.write) {
    if (!(await mayStillWrite(userId, 'writeSessions'))) break;
    try {
      // Clears an earlier copy: the session as it was before an edit, or one
      // this phone wrote before a reinstall forgot it.
      await removeHealthSession(s.id);
      const ids = await writeHealthSession(s, Date.now());
      ledger.sessions[s.id] = { fp: sessionFingerprint(s), start: s.start, ids };
      wrote++;
      await saveHealthLedger(userId, ledger);
    } catch {
      // Not written: it is still new next time.
    }
  }
  await saveHealthLedger(userId, pruneLedger(ledger, now));
  return { wrote, removed };
}

async function syncWeighIns(userId: string, now: number): Promise<number> {
  const from = now - WEIGHT_DAYS * DAY_MS;
  const samples = await readHealthWeights(new Date(from), new Date(now));
  if (samples.length === 0) return 0;
  const { data, error } = await supabase
    .from('body_weights')
    .select('measured_on')
    .gte('measured_on', toLocalDateString(from - DAY_MS));
  if (error || !data) return 0;
  const existing = new Set(data.map((r) => r.measured_on));
  const ledger = await loadHealthLedger(userId);
  const toAdd = planWeighIns(samples, existing, ledger, (ms) => toLocalDateString(ms));
  let added = 0;
  for (const w of toAdd) {
    if (!(await mayStillWrite(userId, 'readWeight'))) break;
    // Never over a weigh-in that reached the server in the meantime (typed on another phone).
    const { error: saveError } = await supabase
      .from('body_weights')
      .upsert({ user_id: userId, measured_on: w.day, kg: w.kg }, { onConflict: 'user_id,measured_on', ignoreDuplicates: true });
    if (saveError) break;
    ledger.weightDays[w.day] = true;
    added++;
  }
  if (added > 0) await saveHealthLedger(userId, pruneLedger(ledger, now));
  return added;
}

const running = new Map<string, Promise<HealthSyncResult>>();

/**
 * One pass for `userId`. Does nothing while every switch is off, without the
 * health store, or once another account is signed in. Never throws.
 */
export interface HealthSyncOptions {
  /** Whether weigh-ins may be added: the food diary needs Pro once subscriptions are on (0039). */
  weighIns: boolean;
}

export function syncHealth(userId: string, opts: HealthSyncOptions = { weighIns: true }): Promise<HealthSyncResult> {
  const inFlight = running.get(userId);
  if (inFlight) return inFlight;
  const done = (async (): Promise<HealthSyncResult> => {
    try {
      const settings = await loadHealthSettings(userId);
      if (!settings.writeSessions && !(settings.readWeight && opts.weighIns)) return NOTHING;
      if ((await healthStatus()) !== 'available') return NOTHING;
      if ((await signedInUser()) !== userId) return NOTHING;
      const access = await healthAccess();
      const now = Date.now();
      const sessions =
        settings.writeSessions && settings.writeSince != null && access.write
          ? await syncSessions(userId, settings.writeSince, now)
          : { wrote: 0, removed: 0 };
      // Read again: the switch may have been turned off while sessions synced.
      const readWeight = (await loadHealthSettings(userId)).readWeight;
      const weighIns = opts.weighIns && readWeight && access.weight ? await syncWeighIns(userId, now) : 0;
      return { ...sessions, weighIns };
    } catch {
      return NOTHING;
    } finally {
      running.delete(userId);
    }
  })();
  running.set(userId, done);
  return done;
}

/**
 * A fresh pass, after the one in flight if any: that one read the settings
 * and the server's lists before whatever just changed.
 */
export function syncHealthAfterChange(userId: string, opts: HealthSyncOptions): Promise<HealthSyncResult> {
  const inFlight = running.get(userId);
  return inFlight ? inFlight.then(() => syncHealth(userId, opts)) : syncHealth(userId, opts);
}

/**
 * Watches the query cache for a change to workouts or activities: data
 * under 'workouts' or 'activities' that isn't what that query held before.
 * A first load (a screen opening, such as the adaptive check-in reading a
 * month of activities) and a refetch that brought back the same rows (React
 * Query keeps the same object then) aren't changes, so they start no pass.
 */
export function sessionChangeWatcher(cache: QueryCache): (event: QueryCacheNotifyEvent) => boolean {
  const watched = (key: readonly unknown[]) => key[0] === 'workouts' || key[0] === 'activities';
  const seen = new Map<string, unknown>();
  for (const q of cache.getAll()) if (watched(q.queryKey)) seen.set(q.queryHash, q.state.data);
  return (event) => {
    const { queryHash, queryKey, state } = event.query;
    if (!watched(queryKey)) return false;
    if (event.type === 'removed') {
      seen.delete(queryHash);
      return false;
    }
    if (event.type !== 'added' && event.type !== 'updated') return false;
    const before = seen.get(queryHash);
    seen.set(queryHash, state.data);
    return event.type === 'updated' && event.action.type === 'success' && before !== undefined && before !== state.data;
  };
}

/**
 * Keeps Health up to date while the app is open and a switch is on: at
 * launch, when the app comes back, and a moment after workouts or runs
 * change (their lists refresh after every save, edit and delete).
 */
export function useHealthSync(): void {
  const client = useQueryClient();
  const { userId } = useAuth();
  const settings = useHealthSettings(userId);
  const diary = hasFeature('nutrition', useAccess());
  const on = !!settings && (settings.writeSessions || (settings.readWeight && diary));
  const lastRun = useRef(0);

  useEffect(() => {
    if (!on || !userId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let busy = false;
    let again = false;
    let alive = true;
    const run = () => {
      if (busy) {
        // A change during a pass gets a pass of its own afterwards.
        again = true;
        return;
      }
      busy = true;
      lastRun.current = Date.now();
      // After any pass already under way (one the Health screen started reads
      // the lists from before this change), never joined to it.
      void syncHealthAfterChange(userId, { weighIns: diary }).then((r) => {
        busy = false;
        if (r.weighIns > 0) {
          void client.invalidateQueries({ queryKey: qk.weighIns });
          void client.invalidateQueries({ queryKey: qk.profile });
        }
        if (again && alive) {
          again = false;
          soon();
        }
      });
    };
    // Lists refresh often (every focus); one pass every so often is plenty.
    const soon = () => {
      if (timer) clearTimeout(timer);
      const wait = Math.max(AFTER_CHANGE_MS, lastRun.current + MIN_CHANGE_GAP_MS - Date.now());
      timer = setTimeout(run, wait);
    };
    run();
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active' && Date.now() - lastRun.current >= MIN_GAP_MS) run();
    });
    const changed = sessionChangeWatcher(client.getQueryCache());
    const cache = client.getQueryCache().subscribe((event) => {
      if (changed(event)) soon();
    });
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      appState.remove();
      cache();
    };
  }, [on, userId, client, diary]);
}
