/**
 * Post-workout summary — the numbers shown on the screen that appears when a
 * session is finished, plus which lifts were personal records.
 *
 * The PR comparison itself is done in SQL (rpc_workout_summary), because only
 * the database knows the user's history before this session. This module
 * shapes those rows into what the screen renders.
 */

import { elapsedSeconds } from './duration';

export interface SummaryExerciseRow {
  exerciseId: string;
  exerciseName: string;
  workingSets: number;
  volume: number;
  bestWeight: number;
  bestReps: number;
  bestE1rm: number;
  prevBestWeight: number | null;
  prevBestE1rm: number | null;
  isWeightPr: boolean;
  isE1rmPr: boolean;
}

export interface PersonalRecord {
  exerciseId: string;
  exerciseName: string;
  kind: 'weight' | 'e1rm';
  value: number;
  previous: number | null;
  /** How much it beat the old mark by, or null for a first-ever record. */
  delta: number | null;
}

export interface WorkoutSummary {
  durationSeconds: number;
  totalVolume: number;
  totalReps: number;
  totalSets: number;
  exerciseCount: number;
  exercises: SummaryExerciseRow[];
  records: PersonalRecord[];
  /** True when the session had no working sets at all. */
  empty: boolean;
}

export interface SummaryTotals {
  totalVolume: number;
  totalReps: number;
  totalSets: number;
}

/** Which record a row reports, if any: the weight one wins (see extractRecords). */
export function recordKind(r: SummaryExerciseRow): PersonalRecord['kind'] | null {
  if (r.bestWeight > 0 && r.isWeightPr) return 'weight';
  if (r.bestE1rm > 0 && r.isE1rmPr) return 'e1rm';
  return null;
}

/**
 * A weight PR is the headline; an e1RM PR is only reported when the weight
 * itself was not a record, so one good set does not produce two near-identical
 * trophies on the same screen.
 */
export function extractRecords(rows: SummaryExerciseRow[]): PersonalRecord[] {
  const records: PersonalRecord[] = [];

  for (const r of rows) {
    const kind = recordKind(r);
    if (kind === 'weight') {
      records.push({
        exerciseId: r.exerciseId,
        exerciseName: r.exerciseName,
        kind: 'weight',
        value: r.bestWeight,
        previous: r.prevBestWeight,
        delta:
          r.prevBestWeight != null
            ? Math.round((r.bestWeight - r.prevBestWeight) * 10) / 10
            : null,
      });
    } else if (kind === 'e1rm') {
      records.push({
        exerciseId: r.exerciseId,
        exerciseName: r.exerciseName,
        kind: 'e1rm',
        value: Math.round(r.bestE1rm * 10) / 10,
        previous: r.prevBestE1rm != null ? Math.round(r.prevBestE1rm * 10) / 10 : null,
        delta:
          r.prevBestE1rm != null
            ? Math.round((r.bestE1rm - r.prevBestE1rm) * 10) / 10
            : null,
      });
    }
  }

  // Biggest jumps first; brand-new lifts (no previous mark) lead.
  return records.sort((a, b) => {
    if (a.previous == null && b.previous != null) return -1;
    if (b.previous == null && a.previous != null) return 1;
    return (b.delta ?? 0) - (a.delta ?? 0);
  });
}

export function buildSummary(
  durationSeconds: number,
  totals: SummaryTotals,
  rows: SummaryExerciseRow[],
): WorkoutSummary {
  return {
    durationSeconds: Math.max(0, durationSeconds),
    totalVolume: Math.round(totals.totalVolume),
    totalReps: totals.totalReps,
    totalSets: totals.totalSets,
    exerciseCount: rows.length,
    exercises: rows,
    records: extractRecords(rows),
    empty: totals.totalSets === 0,
  };
}

/** The columns of a logged set the summary reads. */
export interface SessionSet {
  exercise_id: string;
  is_warmup: boolean;
  weight: number;
  reps: number;
  /** Estimated 1RM, stored with the set. */
  e1rm?: number;
  duration_seconds: number | null;
}

/**
 * The summary of a session from its sets and the server's per-exercise rows.
 * An unfinished session is measured up to `now`, so it still reads sensibly.
 */
export function summarizeSession(
  startedAt: string | null,
  endedAt: string | null,
  sets: readonly SessionSet[],
  rows: SummaryExerciseRow[],
  now: Date = new Date(),
): WorkoutSummary {
  const working = sets.filter((s) => !s.is_warmup);
  return buildSummary(
    startedAt ? elapsedSeconds(startedAt, endedAt ?? now) : 0,
    {
      totalVolume: working.reduce((n, s) => n + s.weight * s.reps, 0),
      totalReps: working.reduce((n, s) => n + s.reps, 0),
      totalSets: working.length,
    },
    rows,
  );
}

/**
 * The longest hold per exercise. A plank's weight and reps would read
 * "0 lb × 1", so its time is shown instead.
 */
export function longestHolds(sets: readonly SessionSet[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of sets) {
    if (s.is_warmup || s.duration_seconds == null) continue;
    out[s.exercise_id] = Math.max(out[s.exercise_id] ?? 0, s.duration_seconds);
  }
  return out;
}

/** The weight and reps of one logged set. */
export interface TopSet {
  weight: number;
  reps: number;
}

/** Per exercise: the heaviest working set, and the one with the best e1RM. */
export interface ExerciseTopSets {
  heaviest: TopSet;
  bestE1rm: TopSet;
  /** The best e1RM itself, to check the sets against the server's row. */
  e1rm: number;
}

/** A row's top set as shown. Reps are null when no logged set can vouch for them. */
export interface ShownTopSet {
  weight: number;
  reps: number | null;
}

/**
 * The top working sets per exercise. Weight and reps always come from the
 * same set, so 290 × 1 after 245 × 6 reads "290 × 1", not "290 × 6" (the
 * server's bests are per column). Heaviest ties go to more reps; e1RM ties to
 * more weight. Holds are skipped (longestHolds).
 */
export function topSets(sets: readonly SessionSet[]): Record<string, ExerciseTopSets> {
  const out: Record<string, ExerciseTopSets> = {};
  for (const s of sets) {
    if (s.is_warmup || s.duration_seconds != null) continue;
    const set = { weight: s.weight, reps: s.reps };
    const e1rm = s.e1rm ?? 0;
    const best = out[s.exercise_id];
    if (!best) {
      out[s.exercise_id] = { heaviest: set, bestE1rm: set, e1rm };
      continue;
    }
    if (s.weight > best.heaviest.weight || (s.weight === best.heaviest.weight && s.reps > best.heaviest.reps)) {
      best.heaviest = set;
    }
    if (e1rm > best.e1rm || (e1rm === best.e1rm && s.weight > best.bestE1rm.weight)) {
      best.bestE1rm = set;
      best.e1rm = e1rm;
    }
  }
  return out;
}

/** Equal, allowing for float rounding between the sets and the server's row. */
function same(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.01;
}

/**
 * The set a row's line shows: the one behind its record when the record is an
 * e1RM, else the heaviest. The sets must agree with the server's row: a
 * stale cache right after an edit, or sets that failed to load, would pair the
 * wrong reps. Then only the weight is shown, since the server's best reps may
 * come from another set. A bodyweight row (best weight 0) keeps its reps: every
 * set was at 0, so the most reps is a real set.
 */
export function topSetOf(top: Record<string, ExerciseTopSets>, row: SummaryExerciseRow): ShownTopSet {
  const sets = top[row.exerciseId];
  if (sets) {
    if (recordKind(row) === 'e1rm') {
      if (same(sets.e1rm, row.bestE1rm)) return sets.bestE1rm;
    } else if (same(sets.heaviest.weight, row.bestWeight)) {
      return sets.heaviest;
    }
  }
  return { weight: row.bestWeight, reps: row.bestWeight > 0 ? null : row.bestReps };
}

/** Working sets per muscle group, for the body figure. Unknown exercises are skipped. */
export function setsByMuscle<G extends string>(
  sets: readonly SessionSet[],
  groupOf: (exerciseId: string) => G | undefined,
): Partial<Record<G, number>> {
  const out: Partial<Record<G, number>> = {};
  for (const s of sets) {
    if (s.is_warmup) continue;
    const group = groupOf(s.exercise_id);
    if (group) out[group] = (out[group] ?? 0) + 1;
  }
  return out;
}

/** A short line for the top of the screen, tuned to how the session went. */
export function summaryHeadline(summary: WorkoutSummary): string {
  if (summary.empty) return 'No sets logged';
  const prs = summary.records.length;
  if (prs >= 3) return `${prs} personal records — huge session`;
  if (prs === 2) return 'Two personal records';
  if (prs === 1) return 'New personal record';
  if (summary.totalSets >= 20) return 'Big volume day';
  return 'Session complete';
}
