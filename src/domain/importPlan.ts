/**
 * Turns a parsed workout file (src/domain/workoutImport.ts) and the person's
 * exercise matches into what rpc_import_workouts (migration 0062) takes, in
 * chunks it accepts. Pure.
 *
 * Every set is stored the way the app stores one logged by hand (see
 * src/domain/loadType.ts and app/set/new.tsx): `weight` is the load moved,
 * so a bodyweight exercise is bodyweight plus what was added, an assisted
 * one bodyweight minus the assistance, and a hold one rep of its time with
 * only the added weight. Strong and Hevy write only what was added or the
 * assistance, so those use the bodyweight on the profile now. A Rust
 * Strength file already has the load moved and is kept as it was.
 */

import { assistedLoad, bodyweightLoad, type LoadType } from './loadType';
import {
  addSkip,
  exerciseKey,
  type RawSet,
  type RawWorkout,
  type SkipCounts,
  type WeightUnit,
} from './workoutImport';

/** The exercise an imported name goes to, or null to leave its sets out. */
export interface ExerciseChoice {
  exerciseId: string;
  loadType: LoadType;
}

export interface ImportSetPayload {
  exercise_id: string;
  weight: number;
  reps: number;
  rpe: number | null;
  is_warmup: boolean;
  is_bodyweight: boolean;
  added_weight: number | null;
  assist_weight: number | null;
  duration_seconds: number | null;
  performed_at?: string;
}

export interface ImportWorkoutPayload {
  started_at: string;
  ended_at: string;
  /** RawWorkout.localStart: what the server knows a zoneless workout by. */
  local_start?: string | null;
  name: string | null;
  note: string | null;
  sets: ImportSetPayload[];
}

export interface ImportPlan {
  workouts: ImportWorkoutPayload[];
  sets: number;
  /** Sets left out, by reason. */
  skipped: SkipCounts;
}

/** The server's per-call limits (migration 0062). */
export const CHUNK_WORKOUTS = 50;
export const CHUNK_SETS = 3000;

/** The heaviest weight the server takes, in each unit. */
export const MAX_IMPORT_WEIGHT: Record<WeightUnit, number> = { kg: 1000, lb: 2200 };

const round2 = (n: number) => Math.round(n * 100) / 100;

type SetResult = { set: ImportSetPayload } | { skip: keyof SkipCounts };

function planSet(raw: RawSet, choice: ExerciseChoice, bodyWeight: number | null, unit: WeightUnit): SetResult {
  const max = MAX_IMPORT_WEIGHT[unit];
  const w = raw.weight ?? 0;
  const base = {
    exercise_id: choice.exerciseId,
    rpe: raw.rpe,
    is_warmup: raw.isWarmup,
  };
  // Rounded first, so 0.4 reps is no reps rather than a 0 the server refuses.
  const atLeastOne = (n: number | null) => (n != null && Math.round(n) >= 1 ? Math.round(n) : null);
  const seconds = atLeastOne(raw.seconds);
  const reps = atLeastOne(raw.reps);
  if (reps != null && reps > 1000) return { skip: 'badNumber' };
  if (seconds != null && seconds > 86_400) return { skip: 'badNumber' };

  // Exported here: the set as it was stored.
  if (raw.stored) {
    const { isBodyweight, addedWeight, assistWeight } = raw.stored;
    if (w < 0 || w > max || (addedWeight ?? 0) < 0 || (assistWeight ?? 0) < 0) return { skip: 'badNumber' };
    if ((addedWeight ?? 0) > max || (assistWeight ?? 0) > max) return { skip: 'badNumber' };
    if (seconds != null) {
      return {
        set: { ...base, weight: w, reps: 1, is_bodyweight: isBodyweight, added_weight: addedWeight, assist_weight: assistWeight, duration_seconds: seconds },
      };
    }
    if (reps == null) return { skip: 'needsReps' };
    return {
      set: { ...base, weight: w, reps, is_bodyweight: isBodyweight, added_weight: addedWeight, assist_weight: assistWeight, duration_seconds: null },
    };
  }

  if (Math.abs(w) > max) return { skip: 'badNumber' };

  if (choice.loadType === 'timed') {
    if (seconds == null) return { skip: 'needsTime' };
    const added = round2(Math.max(0, w));
    return {
      set: { ...base, weight: bodyweightLoad(null, added), reps: 1, is_bodyweight: true, added_weight: added, assist_weight: null, duration_seconds: seconds },
    };
  }

  if (reps == null) return { skip: 'needsReps' };

  // Strong writes assistance as a negative weight; an assisted exercise's
  // weight is the assistance in any app.
  if (w < 0 || choice.loadType === 'assisted') {
    if (choice.loadType === 'weighted') return { skip: 'badNumber' };
    const assist = round2(Math.abs(w));
    if (bodyWeight == null || bodyWeight <= 0) return { skip: 'needsBodyweight' };
    if (assist >= bodyWeight) return { skip: 'badNumber' };
    const load = assistedLoad(bodyWeight, assist);
    if (load > max) return { skip: 'badNumber' };
    return {
      set: { ...base, weight: load, reps, is_bodyweight: true, added_weight: null, assist_weight: assist, duration_seconds: null },
    };
  }

  if (choice.loadType === 'bodyweight') {
    const added = round2(w);
    const load = bodyweightLoad(bodyWeight, added);
    // Bodyweight plus the added load is what the server checks against the cap.
    if (load > max) return { skip: 'badNumber' };
    return {
      set: { ...base, weight: load, reps, is_bodyweight: true, added_weight: added, assist_weight: null, duration_seconds: null },
    };
  }

  return {
    set: { ...base, weight: round2(w), reps, is_bodyweight: false, added_weight: null, assist_weight: null, duration_seconds: null },
  };
}

/**
 * The workouts to send. `choices` is keyed by exerciseKey(name); a name with
 * no choice, or null, is left out. `bodyWeight` is in the file's `unit`.
 * A workout left with no sets is dropped.
 */
export function planImport(
  workouts: readonly RawWorkout[],
  opts: {
    choices: Readonly<Record<string, ExerciseChoice | null | undefined>>;
    bodyWeight: number | null;
    unit: WeightUnit;
    now?: Date;
  },
): ImportPlan {
  const now = (opts.now ?? new Date()).getTime();
  const skipped: SkipCounts = {};
  const out: ImportWorkoutPayload[] = [];
  let total = 0;
  for (const w of workouts) {
    const sets: ImportSetPayload[] = [];
    for (const raw of w.sets) {
      const choice = opts.choices[exerciseKey(raw.exerciseName)];
      if (!choice) {
        addSkip(skipped, 'skippedExercise');
        continue;
      }
      const r = planSet(raw, choice, opts.bodyWeight, opts.unit);
      if ('skip' in r) {
        addSkip(skipped, r.skip);
        continue;
      }
      sets.push(setTimeFits(raw.performedAt, w, now) ? { ...r.set, performed_at: raw.performedAt! } : r.set);
    }
    if (sets.length === 0) continue;
    total += sets.length;
    out.push({ started_at: w.startedAt, ended_at: w.endedAt, local_start: w.localStart ?? null, name: w.name, note: w.note, sets });
  }
  return { workouts: out, sets: total, skipped };
}

const DAY_MS = 86_400_000;

/** A set's own time is kept when the server would take it: within a day of its workout, not ahead of now. */
function setTimeFits(at: string | null | undefined, w: RawWorkout, now: number): boolean {
  if (!at) return false;
  const t = Date.parse(at);
  return (
    !Number.isNaN(t) &&
    t >= Date.parse(w.startedAt) - DAY_MS &&
    t <= Date.parse(w.endedAt) + DAY_MS &&
    t <= now
  );
}

/** Workouts in chunks the server takes: at most 50 workouts and 3,000 sets each. */
export function chunkWorkouts<T extends { sets: readonly unknown[] }>(workouts: readonly T[]): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [];
  let sets = 0;
  for (const w of workouts) {
    if (current.length > 0 && (current.length >= CHUNK_WORKOUTS || sets + w.sets.length > CHUNK_SETS)) {
      chunks.push(current);
      current = [];
      sets = 0;
    }
    current.push(w);
    sets += w.sets.length;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}
