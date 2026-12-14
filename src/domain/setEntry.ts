/**
 * Small rules for the Add set screen, kept pure so they can be tested.
 */

import type { LoadType } from './loadType';

/** The parts of a logged set these rules read. */
export interface LoggedSetRef {
  exercise_id: string;
  is_warmup: boolean;
  rpe: number | null;
}

/**
 * The RPE of the last working set of this exercise in this workout, or null.
 *
 * The next set of the same exercise usually feels about the same, so the
 * slider starts there instead of empty: one drag to adjust rather than a
 * drag on every set. It is the lifter's own answer from a minute ago, never a
 * made-up default, and a new exercise (or the first set of one) still starts
 * empty. `sets` is in the order they were logged.
 */
export function carriedRpe(sets: readonly LoggedSetRef[], exerciseId: string | null): number | null {
  if (!exerciseId) return null;
  for (let i = sets.length - 1; i >= 0; i--) {
    const s = sets[i];
    if (s.exercise_id === exerciseId && !s.is_warmup) return s.rpe;
  }
  return null;
}

export interface SaveState {
  hasExercise: boolean;
  loadType: LoadType;
  /** Whether the weight, assistance or hold is something that can be saved. */
  loadOk: boolean;
  /** Why the assistance can't be saved, from assistProblem. */
  assistError: string | null;
  reps: number;
  rpe: number | null;
  isWarmup: boolean;
}

/**
 * Why Save is off, in a few words, or null when the set can be saved. Shown
 * above the buttons, because the missing piece (usually RPE) is often below
 * the fold and a greyed-out button alone doesn't say what it's waiting for.
 */
export function saveBlocker(s: SaveState): string | null {
  if (!s.hasExercise) return 'Pick an exercise to save this set.';
  if (!s.loadOk) {
    switch (s.loadType) {
      case 'assisted':
        return s.assistError ?? 'Set the assistance to save this set.';
      case 'timed':
        return 'Time your hold to save this set.';
      case 'weighted':
        return 'Enter the weight to save this set.';
      case 'bodyweight':
        break;
    }
  }
  if (s.loadType !== 'timed' && !(s.reps > 0)) return 'Enter your reps to save this set.';
  if (!s.isWarmup && s.rpe == null) return 'Rate how hard it felt (RPE, below) to save this set.';
  return null;
}

/**
 * Where a new set goes in the workout: after the last one. Not the count of
 * sets, which a deleted set makes smaller, so the next set would share a
 * position with one already logged and the two could swap places.
 */
export function nextOrderIndex(sets: readonly { order_index: number }[]): number {
  let last = -1;
  for (const s of sets) if (s.order_index > last) last = s.order_index;
  return last + 1;
}
