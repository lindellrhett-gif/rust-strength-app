/**
 * Editing a finished workout: its length, its name, and the sets in it.
 * Pure, so the arithmetic can be tested without a database.
 */

import { assistProblem } from './loadType';
import { e1rmFromSet } from './recommender';

/** Longest a session can be set to. Anything longer is a forgotten Finish. */
export const MAX_WORKOUT_SECONDS = 12 * 3600;
export const MAX_NAME_LENGTH = 60;

/** Seconds between start and end, rounded to the minute, never negative. */
export function workoutLengthSeconds(startedAt: string, endedAt: string | null): number {
  if (!endedAt) return 0;
  const ms = new Date(endedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.round(ms / 60_000) * 60;
}

/** The end time for a session of `seconds` that began at `startedAt`. */
export function endedAtFor(startedAt: string, seconds: number): string {
  return new Date(new Date(startedAt).getTime() + seconds * 1000).toISOString();
}

/** Why a length cannot be saved, or null when it can. */
export function lengthProblem(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds < 60) return 'A workout has to be at least a minute long.';
  if (seconds > MAX_WORKOUT_SECONDS) return 'A workout can be at most 12 hours long.';
  return null;
}

/** Trimmed name, or null to leave the session unnamed. */
export function normalizeWorkoutName(name: string): string | null {
  const trimmed = name.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LENGTH);
  return trimmed.length > 0 ? trimmed : null;
}

/** How a stored set was logged, read from which columns it filled in. */
export type SetKind = 'weighted' | 'assisted' | 'bodyweight' | 'timed';

export interface StoredSet {
  weight: number;
  reps: number;
  rpe: number | null;
  is_warmup: boolean;
  assist_weight: number | null;
  added_weight: number | null;
  duration_seconds: number | null;
}

export function setKind(s: StoredSet): SetKind {
  if (s.duration_seconds != null) return 'timed';
  if (s.assist_weight != null) return 'assisted';
  if (s.added_weight != null) return 'bodyweight';
  return 'weighted';
}

/**
 * The number the user edits for a set, in the terms they logged it: the
 * weight, the assistance, the weight added on top, or the hold in seconds.
 */
export function editableValue(s: StoredSet): number {
  switch (setKind(s)) {
    case 'timed':
      return s.duration_seconds ?? 0;
    case 'assisted':
      return s.assist_weight ?? 0;
    case 'bodyweight':
      return s.added_weight ?? 0;
    case 'weighted':
      return s.weight;
  }
}

export interface SetEdit {
  value: number;
  reps: number;
}

export type SetPatch = Pick<
  StoredSet,
  'weight' | 'reps' | 'assist_weight' | 'added_weight' | 'duration_seconds'
> & { e1rm: number };

/**
 * The columns to write for an edited set.
 *
 * `weight` stays the load actually moved. The bodyweight used when the set
 * was logged is recovered from the row itself (assisted: load + assistance;
 * bodyweight: load − added), so an edit today does not quietly re-price the
 * set at today's bodyweight.
 */
export function patchForEdit(s: StoredSet, edit: SetEdit): SetPatch {
  const value = Math.max(0, round1(edit.value));
  const reps = Math.max(1, Math.round(edit.reps));
  let patch: Omit<SetPatch, 'e1rm'>;
  const kind = setKind(s);

  // A load left alone keeps its stored precision (a 225 lb set is 102.06 kg),
  // so fixing only the reps or the RPE doesn't nudge the weight.
  if (kind !== 'timed' && !valueChanged(s, edit)) {
    patch = {
      weight: s.weight,
      reps,
      assist_weight: s.assist_weight,
      added_weight: s.added_weight,
      duration_seconds: null,
    };
    return { ...patch, e1rm: e1rmFor(s, patch) };
  }

  switch (kind) {
    case 'timed':
      patch = {
        weight: s.weight,
        reps: 1,
        assist_weight: null,
        added_weight: s.added_weight,
        duration_seconds: Math.max(1, Math.round(value)),
      };
      break;
    case 'assisted': {
      const bodyWeight = s.weight + (s.assist_weight ?? 0);
      patch = {
        weight: Math.max(0, round1(bodyWeight - value)),
        reps,
        assist_weight: value,
        added_weight: null,
        duration_seconds: null,
      };
      break;
    }
    case 'bodyweight': {
      const bodyWeight = Math.max(0, s.weight - (s.added_weight ?? 0));
      patch = {
        weight: round1(bodyWeight + value),
        reps,
        assist_weight: null,
        added_weight: value,
        duration_seconds: null,
      };
      break;
    }
    case 'weighted':
      patch = { weight: value, reps, assist_weight: null, added_weight: null, duration_seconds: null };
      break;
  }

  return { ...patch, e1rm: e1rmFor(s, patch) };
}

function e1rmFor(s: StoredSet, patch: { weight: number; reps: number }): number {
  return s.is_warmup ? 0 : Math.round(e1rmFromSet({ weight: patch.weight, reps: patch.reps, rpe: s.rpe }) * 10) / 10;
}

/**
 * The columns to write when an exercise logged as Weights turns out to be an
 * assisted machine. The number typed into Weight was the assistance, so it
 * moves to `assist_weight` and `weight` becomes the load moved: bodyweight
 * minus that. A set logged with the BW button was bodyweight, no assistance.
 *
 * Today's bodyweight stands in for the bodyweight at the time, which these
 * rows never recorded. Sets already logged another way are left alone (null).
 */
export function patchToAssisted(
  s: StoredSet & { is_bodyweight?: boolean },
  bodyWeight: number,
): (SetPatch & { is_bodyweight: true }) | null {
  if (setKind(s) !== 'weighted' || !(bodyWeight > 0)) return null;
  const assist = s.is_bodyweight ? 0 : Math.max(0, round1(s.weight));
  const weight = s.is_bodyweight ? s.weight : Math.max(0, round1(bodyWeight - assist));
  const e1rm = s.is_warmup ? 0 : Math.round(e1rmFromSet({ weight, reps: s.reps, rpe: s.rpe }) * 10) / 10;
  return {
    weight,
    reps: s.reps,
    assist_weight: assist,
    added_weight: null,
    duration_seconds: null,
    e1rm,
    is_bodyweight: true,
  };
}

/** A set fixed mid-workout from the workout screen: its numbers and its RPE. */
export interface LiveSetEdit extends SetEdit {
  rpe: number | null;
}

/**
 * The columns to write for a set fixed mid-workout. Like patchForEdit, plus
 * the RPE, which feeds the e1RM and the next suggestion. A warmup has none.
 */
export function patchForLiveEdit(s: StoredSet, edit: LiveSetEdit): SetPatch & { rpe: number | null } {
  const rpe = s.is_warmup ? null : edit.rpe;
  return { ...patchForEdit({ ...s, rpe }, edit), rpe };
}

/** Whether a mid-workout edit changes anything worth writing. */
export function isLiveChanged(s: StoredSet, edit: LiveSetEdit): boolean {
  return isChanged(s, edit) || (!s.is_warmup && edit.rpe !== s.rpe);
}

/** The label for the number edited, in the terms the set was logged in. */
export function editValueLabel(kind: SetKind, unit: string): string {
  switch (kind) {
    case 'timed':
      return 'Seconds';
    case 'assisted':
      return `Assist (${unit})`;
    case 'bodyweight':
      return `Added (${unit})`;
    case 'weighted':
      return `Weight (${unit})`;
  }
}

/**
 * Why a fixed set can't be saved, or null when it can. The same rules as the
 * Add set screen: a weighted set needs a weight, and assistance has to be less
 * than the bodyweight the set was logged at (recovered from the row: load +
 * assistance). Only a number that was changed is checked, so an old row can
 * still have its reps or RPE fixed.
 */
export function liveEditProblem(s: StoredSet, edit: SetEdit): string | null {
  switch (setKind(s)) {
    case 'weighted':
      return edit.value > 0 || !valueChanged(s, edit) ? null : 'Enter a weight to save this set.';
    case 'assisted':
      return valueChanged(s, edit) ? assistProblem(s.weight + (s.assist_weight ?? 0), edit.value) : null;
    default:
      return null;
  }
}

/**
 * Compared at the one decimal the field shows, rounded the way it shows it
 * (toFixed), so focusing it and leaving changes nothing.
 */
function valueChanged(s: StoredSet, edit: SetEdit): boolean {
  return Math.abs(shown1(editableValue(s)) - shown1(edit.value)) > 0.001;
}

function shown1(n: number): number {
  return Number(n.toFixed(1));
}

/** Whether an edit changes anything worth writing. */
export function isChanged(s: StoredSet, edit: SetEdit): boolean {
  if (valueChanged(s, edit)) return true;
  return setKind(s) !== 'timed' && Math.round(edit.reps) !== s.reps;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
