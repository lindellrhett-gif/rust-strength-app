/**
 * Warm-up sets before the first working set of a barbell or dumbbell lift: a
 * short ramp up to the working weight. Pure, no I/O.
 *
 * Each step is rounded to a weight that can really be loaded: plates on the
 * bar (src/domain/plates.ts) or the dumbbell's step. Steps that land at or
 * below the empty bar, at or above the working weight, or on a weight already
 * in the ramp are left out, and a working weight too light to need warming up
 * gets no ramp at all.
 */

import { nearestLoadable, platesOf, type PlateSetup, type PlateUnit } from './plates';
import { roundToIncrement } from './rounding';

export type WarmupKind = 'barbell' | 'dumbbell';

export interface WarmupStep {
  weight: number;
  reps: number;
  /** Share of the working weight aimed at; 0 for the empty bar. */
  percent: number;
}

export interface WarmupInput {
  /** The working weight the ramp leads up to. */
  working: number;
  kind: WarmupKind;
  unit: PlateUnit;
  /** Barbell: the bar and the plates there are. */
  setup: PlateSetup;
  /** Dumbbell: the smallest step between weights. */
  increment: number;
}

/** Reps with the empty bar. */
export const EMPTY_BAR_REPS = 10;
export const BARBELL_RAMP: readonly { percent: number; reps: number }[] = [
  { percent: 0.4, reps: 5 },
  { percent: 0.6, reps: 3 },
  { percent: 0.8, reps: 2 },
];
export const DUMBBELL_RAMP: readonly { percent: number; reps: number }[] = [
  { percent: 0.5, reps: 8 },
  { percent: 0.75, reps: 3 },
];
/** Dumbbells lighter than this go straight to work. */
export const MIN_DUMBBELL_WARMUP: Record<PlateUnit, number> = { lb: 25, kg: 12 };

export function warmupRamp(input: WarmupInput): WarmupStep[] {
  const { working, kind, unit, setup, increment } = input;
  if (!Number.isFinite(working) || working <= 0) return [];

  if (kind === 'dumbbell') {
    if (working < MIN_DUMBBELL_WARMUP[unit]) return [];
    const steps: WarmupStep[] = [];
    for (const { percent, reps } of DUMBBELL_RAMP) {
      const weight = roundToIncrement(working * percent, increment);
      if (weight <= 0 || weight >= working) continue;
      if (steps.some((s) => s.weight === weight)) continue;
      steps.push({ weight, reps, percent });
    }
    return steps;
  }

  const bar = setup.bar;
  if (!(working > bar)) return [];
  const steps: WarmupStep[] = [];
  if (bar > 0) steps.push({ weight: bar, reps: EMPTY_BAR_REPS, percent: 0 });
  const plates = platesOf(setup);
  for (const { percent, reps } of BARBELL_RAMP) {
    const loaded = nearestLoadable(working * percent, bar, plates);
    if (!loaded) continue;
    const weight = loaded.total;
    if (weight <= bar || weight >= working) continue;
    if (steps.some((s) => s.weight === weight)) continue;
    steps.push({ weight, reps, percent });
  }
  return steps;
}

/**
 * Lifts filed under barbell that aren't a standard bar loaded evenly on both
 * ends: an EZ, trap or safety bar weighs something else, and a T-bar or
 * landmine takes plates on one end only. Plate maths and an empty-bar warm-up
 * would be wrong for them, so they get neither.
 */
const NOT_A_STANDARD_BAR = /\bez[- ]?bar\b|\btrap[- ]?bar\b|\bhex[- ]?bar\b|\bsafety[- ]?bar\b|\bt[- ]?bar\b|\blandmine\b|\bmeadows\b|\bplate\b/i;

/**
 * Barbell or dumbbell: from the exercise's equipment, or for the user's own
 * exercises (which have none) from the name, like "Barbell Row" or "DB Press".
 * Null for anything else; the plate button and the warm-up helper skip those.
 */
export function freeWeightKind(equipment: string | null | undefined, name: string): WarmupKind | null {
  if (equipment === 'dumbbell') return 'dumbbell';
  if (equipment === 'barbell') return NOT_A_STANDARD_BAR.test(name) ? null : 'barbell';
  if (equipment != null) return null;
  if (/\bbarbell\b/i.test(name)) return NOT_A_STANDARD_BAR.test(name) ? null : 'barbell';
  if (/\bdumbbells?\b|\bdb\b/i.test(name)) return 'dumbbell';
  return null;
}
