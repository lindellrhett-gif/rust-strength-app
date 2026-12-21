/**
 * After a program session: next time's weights, from what was actually
 * logged. Pure, no I/O.
 *
 * Each lift is judged on its working sets at (or above) the planned weight:
 *   top: the planned number of sets all reached the top of the reps
 *   inRange: they all reached the bottom (a rep range) but not all the top
 *   missed: something was logged, but not enough sets reached the reps
 *   skipped: nothing logged for it, so nothing changes
 *
 * Then the lift's rule (library.ts) moves its weight:
 *   linear: top adds a step (two if every set felt easy, RPE 7 or less).
 *     Three misses in a row take it down 10%.
 *   double: top adds a step; in range holds, and clears the misses; two
 *     misses in a row take it down 10%.
 *   wave: the training max moves once a cycle, when its lighter last week
 *     is done: up a step if the heaviest week was done in full, held if not,
 *     and down 10% after two such cycles running.
 */

import { roundToIncrement } from '../rounding';
import { programById, type Program, type ProgramExercise, type WaveWeek } from './library';
import {
  fromLb,
  sessionPlanAt,
  stepIn,
  weightStep,
  type LiftTarget,
  type PlannedProgramSet,
  type ProgramState,
} from './plan';

/** Misses in a row before a linear lift drops back. */
export const LINEAR_MISSES_TO_DELOAD = 3;
/** Misses in a row before a rep-range lift drops back. */
export const DOUBLE_MISSES_TO_DELOAD = 2;
/** Cycles in a row short in the heaviest week before a training max drops. */
export const WAVE_MISSES_TO_DELOAD = 2;
/** A drop takes off this share. */
export const DELOAD_FACTOR = 0.9;
/** Every set at or under this RPE, and a linear lift goes up two steps. */
export const EASY_RPE = 7;
/** A set this close under the planned weight still counts as at it. */
const WEIGHT_TOLERANCE = 0.01;

export interface ProgramLoggedSet {
  weight: number;
  reps: number;
  rpe: number | null;
  isWarmup: boolean;
}

export type LiftOutcome = 'top' | 'inRange' | 'missed' | 'skipped';

export interface Judgement {
  outcome: LiftOutcome;
  /** Every counted set had an RPE of EASY_RPE or less. */
  easy: boolean;
}

/**
 * How a lift went against its plan. A set up to `slack` under the planned
 * weight still counts as at it: the set screen rounds the program's weight
 * to the equipment's step (a 10 lb stack puts 65 at 60 or 70), and a set
 * done at the weight suggested mustn't count as a miss.
 */
export function judgeLift(
  item: Pick<PlannedProgramSet, 'sets' | 'repLow' | 'repHigh' | 'weight'>,
  sets: readonly ProgramLoggedSet[],
  slack = 0,
): Judgement {
  const working = sets.filter((s) => !s.isWarmup && s.reps > 0 && s.weight > 0);
  if (working.length === 0) return { outcome: 'skipped', easy: false };
  const least = item.weight - Math.max(item.weight * WEIGHT_TOLERANCE, slack) - 1e-9;
  const atWeight = working.filter((s) => s.weight >= least);
  const reaching = (reps: number) => atWeight.filter((s) => s.reps >= reps);
  const top = reaching(item.repHigh);
  if (top.length >= item.sets) {
    // The sets that did it: the best of them, as many as were planned.
    const counted = [...top].sort((a, b) => b.reps - a.reps).slice(0, item.sets);
    const easy = counted.every((s) => s.rpe != null && s.rpe <= EASY_RPE);
    return { outcome: 'top', easy };
  }
  if (reaching(item.repLow).length >= item.sets) return { outcome: 'inRange', easy: false };
  return { outcome: 'missed', easy: false };
}

function leastLoad(e: ProgramExercise, unit: ProgramState['unit']): number {
  return e.minLb != null ? fromLb(e.minLb, unit, 'nearest') : weightStep(unit);
}

function dropped(weight: number, e: ProgramExercise, unit: ProgramState['unit']): number {
  return Math.max(leastLoad(e, unit), roundToIncrement(weight * DELOAD_FACTOR, weightStep(unit), 'down'));
}

/** The heaviest of the wave's working weeks: the one a cycle is judged on. */
export function heaviestWaveWeek(wave: readonly WaveWeek[]): WaveWeek | null {
  let best: WaveWeek | null = null;
  for (const w of wave) if (!w.deload && (best == null || w.pct > best.pct)) best = w;
  return best;
}

/** One lift's next target. */
export function progressLift(input: {
  exercise: ProgramExercise;
  target: LiftTarget;
  judgement: Judgement;
  unit: ProgramState['unit'];
  /** Wave lifts: the week of the wave this session was, and the wave itself. */
  waveWeek?: WaveWeek | null;
  wave?: readonly WaveWeek[];
}): LiftTarget {
  const { exercise: e, target, judgement, unit } = input;
  const step = stepIn(e.stepLb, unit);
  const moveTo = (weight: number, reason: LiftTarget['reason'], failures: number): LiftTarget => ({
    ...target,
    weight,
    failures,
    reason,
    change: Math.round((weight - target.weight) * 100) / 100,
  });

  switch (e.rule.kind) {
    case 'linear':
    case 'double': {
      const limit = e.rule.kind === 'linear' ? LINEAR_MISSES_TO_DELOAD : DOUBLE_MISSES_TO_DELOAD;
      switch (judgement.outcome) {
        case 'skipped':
          return target;
        case 'top':
          return judgement.easy && e.rule.kind === 'linear'
            ? moveTo(target.weight + 2 * step, 'upEasy', 0)
            : moveTo(target.weight + step, 'up', 0);
        case 'inRange':
          return moveTo(target.weight, 'held', 0);
        case 'missed': {
          const failures = target.failures + 1;
          if (failures >= limit) return moveTo(dropped(target.weight, e, unit), 'deload', 0);
          return moveTo(target.weight, 'missed', failures);
        }
      }
      return target;
    }
    case 'wave': {
      const week = input.waveWeek;
      if (!week) return target;
      const heaviest = heaviestWaveWeek(input.wave ?? []);
      if (week === heaviest && judgement.outcome !== 'skipped') {
        // Judged now, applied when the cycle ends.
        return { ...target, heavyHit: judgement.outcome === 'top' };
      }
      if (!week.deload) return target;
      // The cycle's last week: move the training max for the next one.
      const next = { ...target, heavyHit: null };
      if (target.heavyHit === true) return moveToFrom(next, target.weight + step, 'cycleUp', 0);
      if (target.heavyHit === false) {
        const failures = target.failures + 1;
        if (failures >= WAVE_MISSES_TO_DELOAD) return moveToFrom(next, dropped(target.weight, e, unit), 'cycleDeload', 0);
        return moveToFrom(next, target.weight, 'cycleHeld', failures);
      }
      // The heaviest week wasn't done: held, and not counted as a miss.
      return moveToFrom(next, target.weight, 'cycleHeld', target.failures);
    }
  }
}

function moveToFrom(target: LiftTarget, weight: number, reason: LiftTarget['reason'], failures: number): LiftTarget {
  return { ...target, weight, failures, reason, change: Math.round((weight - target.weight) * 100) / 100 };
}

export interface LiftResult {
  key: string;
  name: string;
  outcome: LiftOutcome;
  before: LiftTarget;
  after: LiftTarget;
}

/**
 * The state after the next program session was done in `workoutId`, with
 * its logged sets by program exercise key. Null when there's nothing to
 * count: this workout was already counted (a Finish sent twice), or none of
 * the session's lifts was logged in it (a workout finished empty doesn't
 * move the program on).
 */
export function advanceProgram(input: {
  state: ProgramState;
  workoutId: string;
  setsByKey: Record<string, readonly ProgramLoggedSet[]>;
  /** The local day it was done, YYYY-MM-DD. */
  today: string;
  program?: Program | null;
}): { state: ProgramState; results: LiftResult[] } | null {
  const { state, workoutId } = input;
  if (state.lastWorkoutId === workoutId) return null;
  const program = input.program ?? programById(state.programId);
  if (!program) return null;
  const plan = sessionPlanAt(program, state, state.completed);
  const session = plan.session;

  const results: LiftResult[] = [];
  const targets = { ...state.targets };
  for (const [i, e] of session.exercises.entries()) {
    const item = plan.items[i];
    // Rounding to a step leaves a set at most half a step under: one step is ample.
    const judgement = judgeLift(item, input.setsByKey[e.key] ?? [], weightStep(state.unit));
    const before = targets[e.key] ?? item.target;
    const after = progressLift({
      exercise: e,
      target: before,
      judgement,
      unit: state.unit,
      waveWeek: plan.waveWeek,
      wave: program.wave,
    });
    targets[e.key] = after;
    results.push({ key: e.key, name: e.name, outcome: judgement.outcome, before, after });
  }
  if (results.every((r) => r.outcome === 'skipped')) return null;

  return {
    state: {
      ...state,
      completed: state.completed + 1,
      lastSessionOn: input.today,
      currentWorkoutId: null,
      lastWorkoutId: workoutId,
      targets,
    },
    results,
  };
}
