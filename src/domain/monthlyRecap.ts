/**
 * The monthly recap: a calendar month of training in a few numbers, shown on
 * its own screen (app/recap.tsx) and as a story-sized card to share
 * (buildRecapCard in ./shareCard.ts). Pure, no I/O; src/data/monthlyRecap.ts
 * fetches the month and hands it in.
 *
 * WHAT COUNTS. The recap is your own, but its card is made to be posted, so
 * it shows training done in the app that month and nothing else, the same
 * "earned" side of the line migration 0062 drew for the feed, streaks, XP and
 * trophies:
 *   - workouts: finished ones logged in the app. Imported workouts (Strong,
 *     Hevy, a Rust Strength CSV) are left out, as is a workout still open.
 *   - sets, reps and volume: working sets of those workouts, warm-ups left
 *     out, as on the workout summary and the feed (Σ weight × reps, in the
 *     profile's unit, which every weight is stored in).
 *   - records: a lift counts once if its heaviest weight or its best
 *     estimated 1RM this month beat everything before the month, the same
 *     test as a workout's records (rpc_workout_summary, extractRecords).
 *     Imported history counts against it, up to the end of the month: an
 *     import can only make a record harder to set, never easier, as on the
 *     feed (rpc_bests_before, migration 0063).
 *   - days trained and time: those workouts plus any activity (runs, sports,
 *     classes), the days the streak counts.
 * A month belongs to the phone's time zone, like the calendar and streak: a
 * workout started at 11:30 pm on the 31st is in that month wherever the
 * server is.
 */

import { elapsedSeconds } from './duration';
import { MUSCLE_GROUPS, type MuscleGroup } from './stats';
import { extractRecords, type PersonalRecord, type SummaryExerciseRow } from './workoutSummary';

/** A calendar month, `YYYY-MM`. */
export type MonthKey = string;

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function isMonthKey(value: unknown): value is MonthKey {
  return typeof value === 'string' && MONTH_RE.test(value);
}

/** The month a local `YYYY-MM-DD` date is in. */
export function monthOf(date: string): MonthKey {
  return date.slice(0, 7);
}

function parts(month: MonthKey): [number, number] {
  const [y, m] = month.split('-').map(Number);
  return [y, m];
}

/** `month` moved by `n` months (may be negative). */
export function shiftMonth(month: MonthKey, n: number): MonthKey {
  const [y, m] = parts(month);
  const total = y * 12 + (m - 1) + n;
  const year = Math.floor(total / 12);
  const mon = total - year * 12 + 1;
  return `${String(year).padStart(4, '0')}-${String(mon).padStart(2, '0')}`;
}

/** The month before the one `today` (`YYYY-MM-DD`) is in. */
export function previousMonth(today: string): MonthKey {
  return shiftMonth(monthOf(today), -1);
}

export function daysInMonth(month: MonthKey): number {
  const [y, m] = parts(month);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** "November". */
export function monthName(month: MonthKey): string {
  return MONTH_NAMES[parts(month)[1] - 1] ?? month;
}

/** "Nov". */
export function monthShort(month: MonthKey): string {
  return monthName(month).slice(0, 3);
}

/** "November 2026". */
export function monthTitle(month: MonthKey): string {
  return `${monthName(month)} ${parts(month)[0]}`;
}

/**
 * The instants a month starts and ends at, end excluded: local midnight on
 * the 1st and on the 1st of the next month. `startOfDay` gives local
 * midnight of a `YYYY-MM-DD` date in the time zone the month is read in
 * (the phone's, in the app), so a month across a clock change is the right
 * number of hours long.
 */
export function monthBounds(month: MonthKey, startOfDay: (date: string) => Date): { from: Date; to: Date } {
  return { from: startOfDay(`${month}-01`), to: startOfDay(`${shiftMonth(month, 1)}-01`) };
}

/** The months with any of these local dates in them, newest first, none after `latest`. */
export function monthsWithData(dates: readonly string[], latest: MonthKey): MonthKey[] {
  const months = new Set<MonthKey>();
  for (const d of dates) {
    if (!DATE_RE.test(d)) continue;
    const m = monthOf(d);
    if (m <= latest) months.add(m);
  }
  return [...months].sort().reverse();
}

/** The nearest month with data either side of `month`, from monthsWithData. */
export function adjacentMonths(
  months: readonly MonthKey[],
  month: MonthKey,
): { older: MonthKey | null; newer: MonthKey | null } {
  let older: MonthKey | null = null;
  let newer: MonthKey | null = null;
  for (const m of months) {
    if (m < month && (older == null || m > older)) older = m;
    if (m > month && (newer == null || m < newer)) newer = m;
  }
  return { older, newer };
}

// --- The month's numbers ----------------------------------------------------

export interface RecapWorkout {
  id: string;
  startedAt: string;
  endedAt: string | null;
  /** Set on an imported workout (migration 0062); null or absent for one logged in the app. */
  importSource?: string | null;
}

export interface RecapSet {
  workoutId: string;
  exerciseId: string;
  exerciseName: string;
  muscleGroup: MuscleGroup | null;
  /** The load moved, in the profile's unit. */
  weight: number;
  reps: number;
  e1rm: number;
  isWarmup: boolean;
  /** A hold's time; null for a set of reps. */
  durationSeconds: number | null;
  /**
   * The weight is the person's bodyweight plus or minus what was added or
   * assisted (private.reveals_bodyweight, migration 0037), so it isn't shown
   * on a card anyone else may see.
   */
  revealsBodyweight: boolean;
}

export interface RecapActivity {
  kind: string;
  performedAt: string;
  durationSeconds: number | null;
  /** Metres, for a run; null when there's no distance. */
  distanceM: number | null;
}

/** The best marks on an exercise from before the month began. */
export interface PriorBest {
  exerciseId: string;
  bestWeight: number | null;
  bestE1rm: number | null;
}

export interface BestLift {
  exerciseId: string;
  exerciseName: string;
  weight: number;
  reps: number;
  e1rm: number;
}

export interface MonthlyRecap {
  month: MonthKey;
  /** Finished workouts logged in the app. */
  workouts: number;
  /** Workouts and activities together. */
  trainingSeconds: number;
  /** Working sets. */
  sets: number;
  reps: number;
  /** Σ weight × reps of the working sets, rounded, in the profile's unit. */
  volume: number;
  /**
   * The same without bodyweight lifts, whose weight is the person's
   * bodyweight give or take: what a card others see shows, as friends'
   * totals leave them out (migration 0037).
   */
  volumeWithoutBodyweight: number;
  /** Days with a workout or an activity. */
  daysTrained: number;
  exerciseCount: number;
  /** Records set this month, biggest first; empty while the earlier bests are unknown. */
  records: PersonalRecord[];
  /** False when the earlier bests couldn't be read, so no record is claimed. */
  recordsKnown: boolean;
  /** Exercises whose weight gives bodyweight away (see RecapSet). */
  bodyweightExercises: string[];
  /** The working set with the best estimated 1RM, bodyweight lifts and holds left out. */
  bestLift: BestLift | null;
  setsByMuscle: Partial<Record<MuscleGroup, number>>;
  topMuscle: MuscleGroup | null;
  runs: number;
  runDistanceM: number;
  /** Activities other than runs. */
  otherActivities: number;
  /** Nothing at all logged this month. */
  empty: boolean;
}

export interface MonthlyRecapInput {
  month: MonthKey;
  workouts: readonly RecapWorkout[];
  sets: readonly RecapSet[];
  activities: readonly RecapActivity[];
  /** Null when they couldn't be read: the recap then claims no records. */
  priorBests: readonly PriorBest[] | null;
  /** The local `YYYY-MM-DD` of an instant, in the time zone the month is read in. */
  dateOf: (iso: string) => string;
}

function num(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

/** Whether a workout counts toward the recap: finished, logged in the app, in the month. */
export function countsTowardRecap(w: RecapWorkout, month: MonthKey, dateOf: (iso: string) => string): boolean {
  return w.endedAt != null && !w.importSource && monthOf(dateOf(w.startedAt)) === month;
}

export function buildMonthlyRecap(input: MonthlyRecapInput): MonthlyRecap {
  const { month, dateOf } = input;

  const workouts = input.workouts.filter((w) => countsTowardRecap(w, month, dateOf));
  const workoutIds = new Set(workouts.map((w) => w.id));
  const activities = input.activities.filter((a) => monthOf(dateOf(a.performedAt)) === month);
  const working = input.sets.filter((s) => workoutIds.has(s.workoutId) && !s.isWarmup);

  // An exercise with any set whose weight gives bodyweight away is treated
  // as a bodyweight lift throughout.
  const bodyweight = new Set(working.filter((s) => s.revealsBodyweight).map((s) => s.exerciseId));

  // Per exercise: what the workout summary's rows hold, over the month.
  const rows = new Map<string, SummaryExerciseRow>();
  const setsByMuscle: Partial<Record<MuscleGroup, number>> = {};
  let volume = 0;
  let bodyweightVolume = 0;
  let reps = 0;
  let bestLift: BestLift | null = null;

  for (const s of working) {
    const weight = num(s.weight);
    const r = num(s.reps);
    const e1rm = num(s.e1rm);
    volume += weight * r;
    if (bodyweight.has(s.exerciseId)) bodyweightVolume += weight * r;
    reps += r;
    if (s.muscleGroup) setsByMuscle[s.muscleGroup] = (setsByMuscle[s.muscleGroup] ?? 0) + 1;

    const row = rows.get(s.exerciseId);
    if (!row) {
      rows.set(s.exerciseId, {
        exerciseId: s.exerciseId,
        exerciseName: s.exerciseName,
        workingSets: 1,
        volume: weight * r,
        bestWeight: weight,
        bestReps: r,
        bestE1rm: e1rm,
        prevBestWeight: null,
        prevBestE1rm: null,
        isWeightPr: false,
        isE1rmPr: false,
      });
    } else {
      row.workingSets += 1;
      row.volume += weight * r;
      row.bestWeight = Math.max(row.bestWeight, weight);
      row.bestReps = Math.max(row.bestReps, r);
      row.bestE1rm = Math.max(row.bestE1rm, e1rm);
    }

    // A lift whose weight is someone's bodyweight, or a hold, isn't a "best lift".
    if (bodyweight.has(s.exerciseId) || s.durationSeconds != null || !(weight > 0) || !(e1rm > 0)) continue;
    if (!bestLift || e1rm > bestLift.e1rm || (e1rm === bestLift.e1rm && weight > bestLift.weight)) {
      bestLift = { exerciseId: s.exerciseId, exerciseName: s.exerciseName, weight, reps: r, e1rm };
    }
  }

  // Records: the month's bests against everything before it.
  const prior = input.priorBests ? new Map(input.priorBests.map((p) => [p.exerciseId, p])) : null;
  let records: PersonalRecord[] = [];
  if (prior) {
    for (const row of rows.values()) {
      const before = prior.get(row.exerciseId);
      row.prevBestWeight = before?.bestWeight ?? null;
      row.prevBestE1rm = before?.bestE1rm ?? null;
      row.isWeightPr = row.prevBestWeight == null || row.bestWeight > row.prevBestWeight;
      row.isE1rmPr = row.prevBestE1rm == null || row.bestE1rm > row.prevBestE1rm;
    }
    records = extractRecords([...rows.values()]);
  }

  let topMuscle: MuscleGroup | null = null;
  for (const g of MUSCLE_GROUPS) {
    const n = setsByMuscle[g] ?? 0;
    if (n > 0 && (topMuscle == null || n > (setsByMuscle[topMuscle] ?? 0))) topMuscle = g;
  }

  const days = new Set<string>();
  let trainingSeconds = 0;
  for (const w of workouts) {
    days.add(dateOf(w.startedAt));
    trainingSeconds += elapsedSeconds(w.startedAt, w.endedAt!);
  }
  let runs = 0;
  let runDistanceM = 0;
  for (const a of activities) {
    days.add(dateOf(a.performedAt));
    trainingSeconds += Math.max(0, num(a.durationSeconds ?? 0));
    if (a.kind === 'run') {
      runs += 1;
      runDistanceM += Math.max(0, num(a.distanceM ?? 0));
    }
  }

  return {
    month,
    workouts: workouts.length,
    trainingSeconds,
    sets: working.length,
    reps,
    volume: Math.round(volume),
    volumeWithoutBodyweight: Math.round(volume - bodyweightVolume),
    daysTrained: days.size,
    exerciseCount: rows.size,
    records,
    recordsKnown: prior != null,
    bodyweightExercises: [...bodyweight],
    bestLift,
    setsByMuscle,
    topMuscle,
    runs,
    runDistanceM,
    otherActivities: activities.length - runs,
    empty: workouts.length === 0 && activities.length === 0,
  };
}

// --- Against the month before -----------------------------------------------

export interface MonthChange {
  /** More or fewer workouts than the month before; null with nothing to compare. */
  workouts: number | null;
  /** Volume up or down as a fraction of the month before; null with nothing to compare. */
  volume: number | null;
  /** The same for volume without bodyweight lifts, which is what the card shows. */
  volumeWithoutBodyweight: number | null;
}

/** Nothing to compare. */
export const NO_CHANGE: MonthChange = { workouts: null, volume: null, volumeWithoutBodyweight: null };

/**
 * The two headline changes. A month before with no workouts gives nothing to
 * compare against (every change would be "new"), and no volume either way
 * gives no volume change.
 */
export function compareMonths(current: MonthlyRecap, previous: MonthlyRecap | null): MonthChange {
  if (!previous || previous.workouts === 0) return NO_CHANGE;
  const fraction = (now: number, before: number) => (before > 0 ? (now - before) / before : null);
  return {
    workouts: current.workouts - previous.workouts,
    volume: fraction(current.volume, previous.volume),
    volumeWithoutBodyweight: fraction(current.volumeWithoutBodyweight, previous.volumeWithoutBodyweight),
  };
}

/** "+3", "−2", "Same": a change in a count. */
export function signedCount(n: number): string {
  if (n === 0) return 'Same';
  return n > 0 ? `+${n}` : `−${Math.abs(n)}`;
}

/** "+12%", "−8%", "Same": a change as a fraction. Under half a percent is the same. */
export function signedPercent(fraction: number): string {
  const pct = Math.round(fraction * 100);
  if (pct === 0) return 'Same';
  return pct > 0 ? `+${pct}%` : `−${Math.abs(pct)}%`;
}

// --- The card on Today --------------------------------------------------------

/** For how many days into a month Today offers the month before's recap. */
export const RECAP_PROMPT_DAYS = 7;

/** Where hiding the Today card is kept on the phone: per account and month. */
export function recapPromptHiddenKey(userId: string, month: MonthKey): string {
  return `recap-prompt-hidden:${userId}:${month}`;
}

/**
 * The month Today offers a recap of: the one before, during the first week
 * of a month, if anything was trained in it (`trainedDates`, local dates of
 * workouts logged in the app and activities). Null otherwise.
 */
export function recapPromptMonth(today: string, trainedDates: readonly string[]): MonthKey | null {
  if (!DATE_RE.test(today)) return null;
  const day = Number(today.slice(8, 10));
  if (day > RECAP_PROMPT_DAYS) return null;
  const month = previousMonth(today);
  return trainedDates.some((d) => DATE_RE.test(d) && monthOf(d) === month) ? month : null;
}
