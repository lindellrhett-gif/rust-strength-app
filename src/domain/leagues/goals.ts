/**
 * The weekly goals: what each kind counts, how its numbers read, and the few
 * sums the server also does, so a goal can be moved without asking it. The
 * server's answer always wins.
 */
import type Ionicons from '@expo/vector-icons/Ionicons';

import { METERS_PER, type RunDistanceUnit } from '../running/units';
import {
  GOAL_PROGRESS_POINTS,
  LEVEL_BONUS,
  LINEUP_GOALS,
  LINEUP_STARTERS,
  PUSH_AT,
  STARTER_MAX_POINTS,
  STRETCH_AT,
  type GoalKind,
  type GoalLevel,
  type GoalOption,
  type LineupGoal,
} from './types';

export type LeagueIcon = keyof typeof Ionicons.glyphMap;

/** In the order screens list them. */
export const GOAL_KINDS: GoalKind[] = ['workouts', 'sets', 'muscles', 'cardio', 'distance', 'steps', 'rest'];

const TITLE: Record<GoalKind, string> = {
  workouts: 'Workout days',
  sets: 'Working sets',
  muscles: 'Muscles trained',
  cardio: 'Cardio minutes',
  distance: 'Distance run',
  steps: 'Steps',
  rest: 'Rest days',
};

export function goalTitle(kind: GoalKind): string {
  return TITLE[kind];
}

const HELP: Record<GoalKind, string> = {
  workouts: 'Days with a finished workout that has at least one working set.',
  sets: 'Working sets in your finished workouts, on any exercise.',
  muscles: 'Muscle groups that get 3 or more working sets during the week.',
  cardio: 'Minutes of any activity you log, from runs and rides to games and classes.',
  distance: 'How far you run over the week, added up from every run you log.',
  steps: 'Your daily steps, added up over the week. It needs your daily steps to be shared.',
  rest: 'Rest days you plan in the app and log nothing else on.',
};

export function goalHelp(kind: GoalKind): string {
  return HELP[kind];
}

const ICON: Record<GoalKind, LeagueIcon> = {
  workouts: 'barbell-outline',
  sets: 'layers-outline',
  muscles: 'body-outline',
  cardio: 'timer-outline',
  distance: 'map-outline',
  steps: 'footsteps-outline',
  rest: 'bed-outline',
};

export function goalIcon(kind: GoalKind): LeagueIcon {
  return ICON[kind];
}

/**
 * Rounded down, so "5 km" never shows beside a 5 km goal that isn't quite
 * met. The small allowance keeps 3 miles, stored as 4,828 whole metres, at 3.
 */
function floorTo(value: number, decimals: 0 | 1): number {
  const scale = decimals === 1 ? 10 : 1;
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  return Math.floor(safe * scale + 0.005) / scale;
}

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** A usual or an amount done: "3 days", "90 min", "5 km", "49,000 steps". For a target, see formatGoalTarget. */
export function formatGoalAmount(kind: GoalKind, value: number, distanceUnit: RunDistanceUnit): string {
  switch (kind) {
    case 'workouts':
    case 'rest':
      return count(floorTo(value, 1), 'day');
    case 'sets':
      return count(floorTo(value, 1), 'set');
    case 'muscles':
      return count(floorTo(value, 1), 'muscle');
    case 'cardio':
      return `${floorTo(value, 0).toLocaleString('en-US')} min`;
    case 'distance':
      return `${floorTo(value / METERS_PER[distanceUnit], 1).toLocaleString('en-US')} ${distanceUnit}`;
    case 'steps':
      return count(floorTo(value, 0), 'step');
  }
}

/**
 * A target. Rounded up where an amount done is rounded down, so doing what it
 * says is always enough: 4,800 m is "3 mi", since 2.9 mi would fall short.
 * Only a distance has anything to round.
 */
export function formatGoalTarget(kind: GoalKind, target: number, distanceUnit: RunDistanceUnit): string {
  if (kind !== 'distance') return formatGoalAmount(kind, target, distanceUnit);
  return `${distanceToRun(target, distanceUnit).toLocaleString('en-US')} ${distanceUnit}`;
}

/** With the same small allowance as rounding down, for miles kept as whole metres. */
function distanceToRun(meters: number, unit: RunDistanceUnit): number {
  return Math.max(0, Math.ceil((meters / METERS_PER[unit]) * 10 - 0.005)) / 10;
}

/** "3 of 4 days". A distance that's met never shows as less than its target, however the two were rounded. */
export function formatGoalProgress(
  { kind, actual, target }: { kind: GoalKind; actual: number; target: number },
  distanceUnit: RunDistanceUnit,
): string {
  const met = kind === 'distance' && actual >= target;
  const enough = met && floorTo(actual / METERS_PER[distanceUnit], 1) < distanceToRun(target, distanceUnit);
  const [done] = (enough ? formatGoalTarget : formatGoalAmount)(kind, enough ? target : actual, distanceUnit).split(' ');
  return `${done} of ${formatGoalTarget(kind, target, distanceUnit)}`;
}

/** A target as something to do: "Train on 3 days", "Run 5 km", "49,000 steps (7,000 a day)". */
export function goalTargetLine(kind: GoalKind, target: number, distanceUnit: RunDistanceUnit): string {
  const amount = formatGoalTarget(kind, target, distanceUnit);
  switch (kind) {
    case 'workouts':
      return `Train on ${amount}`;
    case 'sets':
      return `Do ${count(floorTo(target, 1), 'working set')}`;
    case 'muscles':
      return `Train ${count(floorTo(target, 1), 'muscle group')}`;
    case 'cardio':
      return `Do ${count(floorTo(target, 0), 'minute')} of cardio`;
    case 'distance':
      return `Run ${amount}`;
    case 'steps':
      return `${amount} (${perDay(target)} a day)`;
    case 'rest':
      return `Take ${count(floorTo(target, 1), 'rest day')}`;
  }
}

function perDay(steps: number): string {
  if (steps % 7 === 0) return (steps / 7).toLocaleString('en-US');
  return `about ${(Math.round(steps / 700) * 100).toLocaleString('en-US')}`;
}

/** Room for float noise: 50 × 1.1 comes out a hair over 55, and 55 is a push. */
const NOISE = 1e-6;

/**
 * How hard a target is next to the usual. Rest is always steady: resting more
 * than usual isn't harder. With no usual there is nothing to be harder than.
 */
export function levelOf(kind: GoalKind, target: number, usual: number): GoalLevel {
  if (kind === 'rest' || !(usual > 0)) return 'steady';
  if (target >= usual * STRETCH_AT - NOISE) return 'stretch';
  return target >= usual * PUSH_AT - NOISE ? 'push' : 'steady';
}

const LEVEL_TITLE: Record<GoalLevel, string> = { steady: 'Steady', push: 'Push', stretch: 'Stretch' };

export function levelTitle(level: GoalLevel): string {
  return LEVEL_TITLE[level];
}

/** What a goal at this level is worth once it's met. */
export function maxGoalPoints(level: GoalLevel): number {
  return GOAL_PROGRESS_POINTS + LEVEL_BONUS[level];
}

/** The server's sum: progress up to the target, plus the level's bonus for meeting it, to one decimal. */
export function goalPoints(level: GoalLevel, target: number, actual: number): number {
  if (!(target > 0) || !(actual > 0)) return 0;
  if (actual >= target) return maxGoalPoints(level);
  // In tenths, and multiplied before dividing: 15 × (actual ÷ target) picks up
  // float noise that would send an exact half the wrong way.
  return Math.round((GOAL_PROGRESS_POINTS * 10 * actual) / target) / 10;
}

/** What one tap of the stepper moves a target by. Metres for distance: half a mile or half a kilometre. */
export function targetStep(kind: GoalKind, distanceUnit: RunDistanceUnit): number {
  switch (kind) {
    case 'workouts':
    case 'sets':
    case 'muscles':
    case 'rest':
      return 1;
    case 'cardio':
      return 5;
    case 'distance':
      return METERS_PER[distanceUnit] / 2;
    case 'steps':
      // 500 a day.
      return 3500;
  }
}

/**
 * One tap up or down. It lands on the next round amount that way (57 minutes
 * goes to 60, not 62), whole, and inside what this week allows.
 */
export function stepTarget(
  option: GoalOption,
  target: number,
  direction: 1 | -1,
  distanceUnit: RunDistanceUnit,
): number {
  const step = targetStep(option.kind, distanceUnit);
  const at = target / step;
  const nearest = Math.round(at);
  // Miles are kept as whole metres, so "on the step" allows for that rounding.
  const onStep = Math.abs(at - nearest) * step <= 0.5;
  const next = onStep ? nearest + direction : direction > 0 ? Math.ceil(at) : Math.floor(at);
  return Math.min(option.max, Math.max(option.min, Math.round(next * step)));
}

/** A goal in the lineup the server holds, with the usual it was set against. */
export type SavedGoal = LineupGoal & { level: GoalLevel; usual: number };

/**
 * The saved goal this one still is, if it hasn't been changed. The server
 * keeps such a goal exactly as it was, level and usual too, even when a
 * workout that arrived late has moved the usual and the limits since.
 */
export function keptGoal(goal: LineupGoal, saved: readonly SavedGoal[]): SavedGoal | undefined {
  return saved.find((g) => g.kind === goal.kind && g.target === goal.target);
}

/** How hard a goal in the lineup is: as it was saved while it's unchanged, and against today's usual once it has moved. */
export function goalLevel(goal: LineupGoal, options: GoalOption[], saved: readonly SavedGoal[]): GoalLevel {
  const usual = options.find((o) => o.kind === goal.kind)?.usual ?? 0;
  return keptGoal(goal, saved)?.level ?? levelOf(goal.kind, goal.target, usual);
}

/**
 * Why these goals can't be saved, or null when they can. `saved` is the lineup
 * as the server has it: a goal still the same as there isn't held to this
 * week's limits, so changing only a starter always saves.
 */
export function lineupProblem(
  goals: LineupGoal[],
  options: GoalOption[],
  saved: readonly SavedGoal[] = [],
): string | null {
  if (goals.length !== LINEUP_GOALS) return `Pick ${LINEUP_GOALS} goals`;
  if (new Set(goals.map((g) => g.kind)).size !== goals.length) return `Pick ${LINEUP_GOALS} different goals`;
  for (const goal of goals) {
    const title = goalTitle(goal.kind);
    const option = options.find((o) => o.kind === goal.kind);
    if (!option?.available) {
      return goal.kind === 'steps'
        ? 'Share your daily steps to use a steps goal, or pick another'
        : `${title} can't be a goal this week, so pick another`;
    }
    if (keptGoal(goal, saved)) continue;
    // Written so that a target that isn't a number fails too.
    if (!(goal.target >= option.min)) return `The target for ${title.toLowerCase()} is too low this week`;
    if (!(goal.target <= option.max)) return `The target for ${title.toLowerCase()} is too high this week`;
  }
  return null;
}

/** The most points a lineup can score: every goal met, every starter full. */
export function lineupMax(goals: { level: GoalLevel }[], starters: number): number {
  const fromGoals = goals.reduce((sum, g) => sum + maxGoalPoints(g.level), 0);
  return fromGoals + Math.min(LINEUP_STARTERS, starters) * STARTER_MAX_POINTS;
}
