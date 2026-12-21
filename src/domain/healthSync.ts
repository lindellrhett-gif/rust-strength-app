/**
 * Apple Health and Health Connect sync: what to write, what to take back,
 * and which weigh-ins to add to the food diary. Pure, no I/O; the phone's
 * health store is behind src/lib/health.ts and the loop around it is
 * src/lib/healthSync.ts.
 *
 * Off until the person turns it on (Profile > Apple Health or Health
 * Connect). Then:
 *
 *   WRITE. Each finished workout becomes a strength training workout (its
 *   start and end, nothing else: the app has no calorie estimate for
 *   lifting, and Apple's rule 5.1.3(ii) is no inaccurate data). Each run
 *   becomes a running workout with its distance, and its active calories
 *   when the app has an estimate (the ACSM figure minus the resting part,
 *   since Health counts resting energy apart). Treadmill runs are marked
 *   indoor. Routes are left out of v1.
 *
 *   NOT WRITTEN. Workouts imported from Strong, Hevy or a CSV file
 *   (workouts.import_source, migration 0062): they were never done with
 *   this app, and the other app may already have written them. Other
 *   activities (classes, rides, swims) are left for later.
 *
 *   KEPT IN STEP. The phone remembers what it wrote (the ledger, on the
 *   phone only). A session edited afterwards (a new end time on the review
 *   screen, a trimmed run) is taken out and written again; one deleted is
 *   taken out. That only works inside the sync window below: an edit to a
 *   session older than that is left as it was written.
 *
 *   READ. Body weight, into the food diary's weigh-ins, one a day, the
 *   last reading of the day, and never over a day that already has one. A
 *   weigh-in added from Health and deleted in the diary stays deleted. On
 *   Android, steps can come from Health Connect too (src/lib/steps.ts); on
 *   iPhone the motion chip already counts them, so HealthKit isn't asked.
 */

import { validWeighInKg } from './nutrition/settings';
import { RESTING_VO2, runVo2 } from './running/calories';

const DAY_MS = 86_400_000;

/** How far back the sync looks each time, and so how far back an edit or delete is followed. */
export const SYNC_WINDOW_DAYS = 30;

/** Turning sync on also writes the sessions from this many days before. */
export const BACKFILL_DAYS = 7;

/** Longer than this is a session left running by mistake, not a workout. */
export const MAX_SESSION_MS = DAY_MS;

/** Shorter than this isn't worth a workout in Health. */
export const MIN_SESSION_MS = 60_000;

/** Ledger entries older than this are dropped, so the record on the phone stays small. */
export const LEDGER_KEEP_DAYS = 90;

export type HealthSessionKind = 'strength' | 'run';

/** One session as it goes to the health store. Times in epoch milliseconds. */
export interface HealthSession {
  id: string;
  kind: HealthSessionKind;
  start: number;
  end: number;
  /** Runs only. */
  distanceM: number | null;
  /** Active calories, never resting ones. Null when the app has no sound estimate. */
  activeKcal: number | null;
  indoor: boolean;
  /** Typed in afterwards rather than timed as it happened (Health Connect asks). */
  typedIn: boolean;
  title: string | null;
}

// --- From the app's rows --------------------------------------------------------

export interface WorkoutRowForHealth {
  id: string;
  name: string | null;
  started_at: string;
  ended_at: string | null;
  /** Absent on a server without migration 0062, which has no imports. */
  import_source?: string | null;
}

export interface RunDetailForHealth {
  source: 'gps' | 'manual' | 'treadmill';
  distance_m: number;
  moving_seconds: number;
  elapsed_seconds: number;
  elevation_gain_m: number | null;
}

export interface RunRowForHealth {
  id: string;
  kind: string;
  name: string | null;
  performed_at: string;
  duration_seconds: number | null;
  distance: number | null;
  distance_unit: string | null;
  calories: number | null;
  /** The run's own row (0015). Null for a run logged as a plain activity. */
  run: RunDetailForHealth | null;
}

const METERS_PER_UNIT: Record<string, number> = { mi: 1609.344, km: 1000, m: 1 };

/** A distance in the units the activity was logged in, in metres. Null for anything unusable. */
export function toMeters(distance: number | null, unit: string | null): number | null {
  if (distance == null || !Number.isFinite(distance) || distance <= 0) return null;
  const per = METERS_PER_UNIT[unit ?? 'mi'];
  return per == null ? null : distance * per;
}

function time(iso: string | null): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

function plausibleSpan(start: number | null, end: number | null): start is number {
  if (start == null || end == null) return false;
  const length = end - start;
  return length >= MIN_SESSION_MS && length <= MAX_SESSION_MS;
}

function cleanTitle(name: string | null): string | null {
  const t = name?.replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, 100) : null;
}

/** A finished workout logged in the app, or null for one that mustn't be written. */
export function workoutToSession(row: WorkoutRowForHealth): HealthSession | null {
  if (row.import_source) return null;
  const start = time(row.started_at);
  const end = time(row.ended_at);
  if (!plausibleSpan(start, end)) return null;
  return {
    id: row.id,
    kind: 'strength',
    start,
    end: end!,
    distanceM: null,
    activeKcal: null,
    indoor: true,
    typedIn: false,
    title: cleanTitle(row.name),
  };
}

/**
 * The active part of a run's calorie estimate: the ACSM equations without
 * the 3.5 ml/kg/min burned at rest (src/domain/running/calories.ts). The
 * share is worked out from speed and grade alone, so it needs no bodyweight.
 */
export function activeRunCalories(
  grossKcal: number | null,
  distanceM: number,
  movingSeconds: number,
  elevationGainM: number | null,
): number | null {
  if (grossKcal == null || !Number.isFinite(grossKcal) || grossKcal <= 0) return null;
  const vo2 = runVo2(distanceM, movingSeconds, elevationGainM ?? 0);
  if (vo2 == null || vo2 <= RESTING_VO2) return null;
  const active = Math.round(grossKcal * ((vo2 - RESTING_VO2) / vo2));
  return active > 0 ? active : null;
}

/**
 * A run, recorded or typed in. A recorded run starts at performed_at and
 * lasts its elapsed time, pauses included, as the watch would show it. A run
 * logged as a plain activity (before running had its own screens) was saved
 * when it ended, so it ends at performed_at; its calories were typed in and
 * may include resting energy, so they're left out.
 */
export function runToSession(row: RunRowForHealth): HealthSession | null {
  if (row.kind !== 'run') return null;
  const at = time(row.performed_at);
  if (at == null) return null;
  const title = cleanTitle(row.name);
  if (row.run) {
    const { distance_m, moving_seconds, elapsed_seconds, elevation_gain_m, source } = row.run;
    const end = at + Math.max(elapsed_seconds, moving_seconds) * 1000;
    if (!plausibleSpan(at, end) || !(distance_m > 0)) return null;
    return {
      id: row.id,
      kind: 'run',
      start: at,
      end,
      distanceM: Math.round(distance_m * 10) / 10,
      activeKcal: activeRunCalories(row.calories, distance_m, moving_seconds, elevation_gain_m),
      indoor: source === 'treadmill',
      typedIn: source !== 'gps',
      title,
    };
  }
  const seconds = row.duration_seconds ?? 0;
  const start = at - seconds * 1000;
  const distanceM = toMeters(row.distance, row.distance_unit);
  if (!plausibleSpan(start, at) || distanceM == null) return null;
  return {
    id: row.id,
    kind: 'run',
    start,
    end: at,
    distanceM: Math.round(distanceM * 10) / 10,
    activeKcal: null,
    indoor: false,
    typedIn: true,
    title,
  };
}

// --- What to write --------------------------------------------------------------

/** Everything about a session that ends up in Health: when it changes, the session is written again. */
export function sessionFingerprint(s: HealthSession): string {
  return [s.kind, s.start, s.end, s.distanceM ?? '', s.activeKcal ?? '', s.indoor ? 1 : 0, s.title ?? ''].join('|');
}

export interface LedgerEntry {
  /** sessionFingerprint when it was written. */
  fp: string;
  /** Session start, epoch ms: tells a deleted session from one outside the window. */
  start: number;
  /** What the health store called the records, for reference. */
  ids: string[];
}

/** What this phone wrote for one account. */
export interface HealthLedger {
  sessions: Record<string, LedgerEntry>;
  /** Days (YYYY-MM-DD) a weigh-in was added from Health, so a deleted one isn't added again. */
  weightDays: Record<string, true>;
}

export const EMPTY_LEDGER: HealthLedger = { sessions: {}, weightDays: {} };

/** A stored ledger, or an empty one for anything unreadable. */
export function parseLedger(raw: string | null): HealthLedger {
  if (!raw) return { sessions: {}, weightDays: {} };
  try {
    const v = JSON.parse(raw) as Partial<HealthLedger> | null;
    const sessions: Record<string, LedgerEntry> = {};
    for (const [id, e] of Object.entries(v?.sessions ?? {})) {
      if (e && typeof e.fp === 'string' && typeof e.start === 'number' && Array.isArray(e.ids)) {
        sessions[id] = { fp: e.fp, start: e.start, ids: e.ids.filter((x): x is string => typeof x === 'string') };
      }
    }
    const weightDays: Record<string, true> = {};
    for (const day of Object.keys(v?.weightDays ?? {})) if (/^\d{4}-\d{2}-\d{2}$/.test(day)) weightDays[day] = true;
    return { sessions, weightDays };
  } catch {
    return { sessions: {}, weightDays: {} };
  }
}

/**
 * The first moment the sync looks at: a week before it was turned on, and
 * never more than 30 days back, so a phone that was off for months doesn't
 * write a season at once and the server is asked for little.
 */
export function syncWindowStart(now: number, enabledAt: number): number {
  return Math.max(now - SYNC_WINDOW_DAYS * DAY_MS, enabledAt - BACKFILL_DAYS * DAY_MS);
}

export interface HealthPlan {
  /**
   * New sessions and changed ones. Each is taken out of Health before it is
   * written (src/data/healthSync.ts), which replaces a changed one and keeps
   * a reinstalled app, with no ledger, from writing a session twice.
   */
  write: HealthSession[];
  /** Ids of sessions to take out of Health: deleted, or no longer to be written. */
  remove: string[];
}

/**
 * What to do, given every session in the window as the server has it now.
 * A ledger entry whose session started inside the window but is gone from
 * the list may have been deleted: it is a removal candidate, which the sync
 * checks with the server before taking it out (an edit can move a session's
 * start out of the window). One that started before the window is left
 * alone, as the list can't say.
 */
export function planHealthWrites(
  sessions: readonly HealthSession[],
  ledger: HealthLedger,
  windowStart: number,
): HealthPlan {
  const write: HealthSession[] = [];
  const remove: string[] = [];
  const seen = new Set<string>();
  for (const s of sessions) {
    if (seen.has(s.id)) continue;
    // Still there, even if an edit moved it out of the window: never taken out.
    seen.add(s.id);
    if (s.start < windowStart) continue;
    const entry = ledger.sessions[s.id];
    if (!entry || entry.fp !== sessionFingerprint(s)) write.push(s);
  }
  for (const [id, entry] of Object.entries(ledger.sessions)) {
    if (!seen.has(id) && entry.start >= windowStart) remove.push(id);
  }
  // Oldest first, so an interrupted sync leaves the gap at the recent end, done next time.
  write.sort((a, b) => a.start - b.start);
  return { write, remove };
}

/** The ledger without entries too old to matter. */
export function pruneLedger(ledger: HealthLedger, now: number): HealthLedger {
  const keepFrom = now - LEDGER_KEEP_DAYS * DAY_MS;
  const sessions: Record<string, LedgerEntry> = {};
  for (const [id, e] of Object.entries(ledger.sessions)) if (e.start >= keepFrom) sessions[id] = e;
  const keepDay = new Date(keepFrom).toISOString().slice(0, 10);
  const weightDays: Record<string, true> = {};
  for (const day of Object.keys(ledger.weightDays)) if (day >= keepDay) weightDays[day] = true;
  return { sessions, weightDays };
}

// --- Weigh-ins from Health ------------------------------------------------------

export interface WeightSample {
  /** Epoch ms of the reading. */
  at: number;
  kg: number;
}

export interface WeighInToAdd {
  day: string;
  kg: number;
}

/**
 * The weigh-ins to add: per local day, the last plausible reading, rounded
 * as the diary saves them, for days with no weigh-in yet and none added
 * from Health before (one the person deleted stays deleted).
 */
export function planWeighIns(
  samples: readonly WeightSample[],
  existingDays: ReadonlySet<string>,
  ledger: HealthLedger,
  localDate: (epochMs: number) => string,
): WeighInToAdd[] {
  const latest = new Map<string, WeightSample>();
  for (const s of samples) {
    if (!Number.isFinite(s.at) || !validWeighInKg(s.kg)) continue;
    const day = localDate(s.at);
    const prev = latest.get(day);
    if (!prev || s.at > prev.at) latest.set(day, s);
  }
  return [...latest.entries()]
    .filter(([day]) => !existingDays.has(day) && !ledger.weightDays[day])
    .map(([day, s]) => ({ day, kg: Math.round(s.kg * 100) / 100 }))
    .sort((a, b) => a.day.localeCompare(b.day));
}

// --- Units ----------------------------------------------------------------------

export const KG_PER_LB = 0.453_592_37;

/** A body-mass reading in the unit a store gave it, in kg. Null for a unit not handled. */
export function massToKg(value: number, unit: string): number | null {
  if (!Number.isFinite(value)) return null;
  switch (unit) {
    case 'kg':
      return value;
    case 'g':
      return value / 1000;
    case 'lb':
      return value * KG_PER_LB;
    default:
      return null;
  }
}

// --- Health Connect records -----------------------------------------------------

/** Health Connect exercise types (androidx ExerciseSessionRecord). */
export const HC_EXERCISE = { STRENGTH_TRAINING: 70, RUNNING: 56, RUNNING_TREADMILL: 57 } as const;

/**
 * The client record id a session's records carry in Health Connect. Health
 * Connect keeps one record per id for this app, so writing a session again
 * after a reinstall replaces it instead of adding a second.
 */
export function hcClientId(sessionId: string, part: 'session' | 'distance' | 'energy'): string {
  return `rust-strength:${sessionId}:${part}`;
}

export type HcRecordType = 'ExerciseSession' | 'Distance' | 'ActiveCaloriesBurned';

export interface HcRecordToWrite {
  recordType: HcRecordType;
  startTime: string;
  endTime: string;
  metadata: { clientRecordId: string; clientRecordVersion: number; recordingMethod: number };
  exerciseType?: number;
  title?: string;
  distance?: { value: number; unit: 'meters' };
  energy?: { value: number; unit: 'kilocalories' };
}

/** androidx Metadata.RECORDING_METHOD_ACTIVELY_RECORDED: the app timed it as it happened. */
const HC_ACTIVELY_RECORDED = 1;
/** androidx Metadata.RECORDING_METHOD_MANUAL_ENTRY. */
const HC_MANUAL_ENTRY = 3;

/**
 * The Health Connect records for a session: the exercise session, and for a
 * run its distance and active calories over the same span (Health Connect
 * keeps those as records of their own). `version` must grow with each
 * write; the time of writing does.
 */
export function healthConnectRecords(s: HealthSession, version: number): HcRecordToWrite[] {
  const startTime = new Date(s.start).toISOString();
  const endTime = new Date(s.end).toISOString();
  const meta = (part: 'session' | 'distance' | 'energy') => ({
    clientRecordId: hcClientId(s.id, part),
    clientRecordVersion: version,
    recordingMethod: s.typedIn ? HC_MANUAL_ENTRY : HC_ACTIVELY_RECORDED,
  });
  const exerciseType =
    s.kind === 'strength' ? HC_EXERCISE.STRENGTH_TRAINING : s.indoor ? HC_EXERCISE.RUNNING_TREADMILL : HC_EXERCISE.RUNNING;
  const out: HcRecordToWrite[] = [
    {
      recordType: 'ExerciseSession',
      startTime,
      endTime,
      exerciseType,
      ...(s.title ? { title: s.title } : {}),
      metadata: meta('session'),
    },
  ];
  if (s.distanceM != null && s.distanceM > 0) {
    out.push({ recordType: 'Distance', startTime, endTime, distance: { value: s.distanceM, unit: 'meters' }, metadata: meta('distance') });
  }
  if (s.activeKcal != null && s.activeKcal > 0) {
    out.push({ recordType: 'ActiveCaloriesBurned', startTime, endTime, energy: { value: s.activeKcal, unit: 'kilocalories' }, metadata: meta('energy') });
  }
  return out;
}

// --- HealthKit workouts ---------------------------------------------------------

/** HKWorkoutActivityType raw values. */
export const HK_ACTIVITY = { TRADITIONAL_STRENGTH_TRAINING: 50, RUNNING: 37 } as const;

/** The metadata key that marks what this app wrote, so it can be found and taken out again. */
export const HK_SESSION_KEY = 'RustStrengthSessionId';

export interface HkWorkoutToWrite {
  activityType: number;
  start: Date;
  end: Date;
  /** Samples added to the workout: they are what Health counts toward the day's distance and energy. */
  quantities: { type: 'HKQuantityTypeIdentifierDistanceWalkingRunning' | 'HKQuantityTypeIdentifierActiveEnergyBurned'; unit: 'm' | 'kcal'; value: number }[];
  metadata: Record<string, string | boolean>;
}

/** The HealthKit workout for a session. `allowed` says which samples Health lets the app write. */
export function healthKitWorkout(
  s: HealthSession,
  allowed: { distance: boolean; energy: boolean },
): HkWorkoutToWrite {
  const quantities: HkWorkoutToWrite['quantities'] = [];
  if (allowed.distance && s.distanceM != null && s.distanceM > 0) {
    quantities.push({ type: 'HKQuantityTypeIdentifierDistanceWalkingRunning', unit: 'm', value: s.distanceM });
  }
  if (allowed.energy && s.activeKcal != null && s.activeKcal > 0) {
    quantities.push({ type: 'HKQuantityTypeIdentifierActiveEnergyBurned', unit: 'kcal', value: s.activeKcal });
  }
  return {
    activityType: s.kind === 'strength' ? HK_ACTIVITY.TRADITIONAL_STRENGTH_TRAINING : HK_ACTIVITY.RUNNING,
    start: new Date(s.start),
    end: new Date(s.end),
    quantities,
    // HKIndoorWorkout, the key without its "MetadataKey" infix, as the library expects.
    metadata: { [HK_SESSION_KEY]: s.id, HKIndoorWorkout: s.indoor },
  };
}

// --- Settings -------------------------------------------------------------------

/** The switches on the Health screen, kept on the phone for each account. All off to begin with. */
export interface HealthSettings {
  /** Save workouts and runs to Health. */
  writeSessions: boolean;
  /** Add weigh-ins from Health to the food diary. */
  readWeight: boolean;
  /** Android: count steps with Health Connect. */
  readSteps: boolean;
  /** When saving sessions was last turned on, epoch ms; the backfill counts from it. */
  writeSince: number | null;
}

export const DEFAULT_HEALTH_SETTINGS: HealthSettings = {
  writeSessions: false,
  readWeight: false,
  readSteps: false,
  writeSince: null,
};

/** Stored settings, or everything off for anything unreadable. */
export function parseHealthSettings(raw: string | null): HealthSettings {
  if (!raw) return { ...DEFAULT_HEALTH_SETTINGS };
  try {
    const v = JSON.parse(raw) as Partial<HealthSettings> | null;
    const writeSessions = v?.writeSessions === true && typeof v.writeSince === 'number';
    return {
      writeSessions,
      readWeight: v?.readWeight === true,
      readSteps: v?.readSteps === true,
      writeSince: writeSessions ? (v!.writeSince as number) : null,
    };
  } catch {
    return { ...DEFAULT_HEALTH_SETTINGS };
  }
}

/** Settings after one switch changes. Turning saving on starts its backfill from `now`. */
export function changeHealthSetting(
  settings: HealthSettings,
  key: 'writeSessions' | 'readWeight' | 'readSteps',
  on: boolean,
  now: number,
): HealthSettings {
  if (key !== 'writeSessions') return { ...settings, [key]: on };
  if (!on) return { ...settings, writeSessions: false, writeSince: null };
  return { ...settings, writeSessions: true, writeSince: settings.writeSessions ? settings.writeSince : now };
}

/** Whether anything is on, for the Profile row. */
export function healthSyncOn(s: HealthSettings): boolean {
  return s.writeSessions || s.readWeight || s.readSteps;
}
