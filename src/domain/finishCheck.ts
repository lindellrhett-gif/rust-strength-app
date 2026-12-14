/**
 * After Finish, the Review screen only opens when something looks off; a
 * normal session goes straight to the summary (which has Edit workout for
 * anything else). Pure, so the rules can be tested.
 */

import { formatDurationShort } from './duration';

/** A session this long most likely ran on after a forgotten Finish. */
export const LONG_SESSION_SECONDS = 3 * 3600;
/** More reps than this in one set is most likely a typo (12 typed as 120). */
export const MAX_LIKELY_REPS = 50;
/**
 * The heaviest set of an exercise this many times the lightest: past a
 * pyramid or a drop set, and about where a slipped digit lands (225 as 2250
 * or 22).
 */
export const OUTLIER_FACTOR = 3;

export interface FinishSet {
  exerciseId: string;
  exerciseName: string;
  /** The load moved, in the profile's unit. */
  weight: number;
  reps: number;
  isWarmup: boolean;
  durationSeconds?: number | null;
  /** Set for assisted sets, whose load is bodyweight minus this. */
  assistWeight?: number | null;
  /** Set for bodyweight sets, whose load is bodyweight plus this. */
  addedWeight?: number | null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * What looks off about a finished session, one line each, or nothing. Looks
 * at the length and at each working set against the other working sets of
 * the same exercise (warmups are lighter on purpose, holds have no reps).
 */
export function reviewReasons(
  startedAt: string,
  endedAt: string,
  sets: readonly FinishSet[],
  unit: string,
): string[] {
  const reasons: string[] = [];
  const seconds = (new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000;
  if (Number.isFinite(seconds) && seconds >= LONG_SESSION_SECONDS) {
    reasons.push(
      `This workout ran ${formatDurationShort(Math.round(seconds))}. If you forgot to tap Finish, set how long you actually trained.`,
    );
  }

  // Holds have no weight to compare, and assisted and bodyweight loads are
  // worked out from the bodyweight rather than typed (high assistance makes
  // a tiny load), so only reps are checked for those.
  const working = sets.filter((s) => !s.isWarmup && s.durationSeconds == null);
  const typedLoad = (s: FinishSet) => s.assistWeight == null && s.addedWeight == null;
  const byExercise = new Map<string, FinishSet[]>();
  for (const s of working) {
    const list = byExercise.get(s.exerciseId);
    if (list) list.push(s);
    else byExercise.set(s.exerciseId, [s]);
  }

  for (const list of byExercise.values()) {
    const name = list[0].exerciseName;
    const manyReps = list.find((s) => s.reps > MAX_LIKELY_REPS);
    if (manyReps) {
      reasons.push(`${name}: ${manyReps.reps} reps in one set. Check it isn’t a typo.`);
      continue;
    }
    const loaded = list.filter((s) => s.weight > 0 && typedLoad(s));
    if (loaded.length < 2) continue;
    const weights = loaded.map((s) => s.weight);
    if (Math.max(...weights) < Math.min(...weights) * OUTLIER_FACTOR) continue;
    // Two sets give no baseline: either could be the typo.
    if (loaded.length === 2) {
      const [low, high] = [Math.min(...weights), Math.max(...weights)];
      reasons.push(`${name}: ${trim(low)} and ${trim(high)} ${unit} are far apart. Check neither is a typo.`);
      continue;
    }
    // The odd one out is the set furthest from the middle, by ratio.
    const middle = median(weights);
    const odd = loaded.reduce((a, b) =>
      Math.abs(Math.log(b.weight / middle)) > Math.abs(Math.log(a.weight / middle)) ? b : a,
    );
    const typical = median(loaded.filter((s) => s !== odd).map((s) => s.weight));
    reasons.push(
      `${name}: ${trim(odd.weight)} ${unit} looks off next to your other sets (about ${trim(typical)} ${unit}).`,
    );
  }
  return reasons;
}

function trim(n: number): string {
  return String(Math.round(n * 10) / 10);
}
