/**
 * Following a program: which program fits, the starting weights, where the
 * user is in it, the next session's sets and weights, and whether that
 * session is due today. Pure, no I/O.
 *
 * The state (ProgramState) is the user's row in user_programs (migration
 * 0064), as the app reads and writes it. Every change is a whole new state,
 * made on the phone and saved in one write, so starting, advancing and
 * pausing all work with no signal (src/data/programs.ts).
 */

import { estimateE1rm, EPLEY_K, MAX_EFFECTIVE_REPS, type LoggedSet } from '../recommender';
import { roundToIncrement } from '../rounding';
import { addDays } from '../stats';
import { WEEKDAY_ORDER, type Weekday } from '../reminders';
import type { TrainingAnswers, TrainingExperience, TrainingGoal } from '../trainingGoal';
import type { Equipment } from '../generator';
import {
  PROGRAMS,
  programExercises,
  type Program,
  type ProgramExercise,
  type ProgramSession,
  type WaveWeek,
} from './library';

export type Unit = 'lb' | 'kg';

export const LB_PER_KG = 2.20462;

/**
 * Why a lift's weight is what it is now: the last thing that set it. Shown
 * under "Why this weight?" on the set screen (src/domain/suggestionWhy.ts).
 */
export type TargetReason =
  | 'startHistory'
  | 'startDefault'
  | 'startEdited'
  | 'up'
  | 'upEasy'
  | 'held'
  | 'missed'
  | 'deload'
  | 'cycleUp'
  | 'cycleHeld'
  | 'cycleDeload';

export interface LiftTarget {
  /** The working weight; for a wave lift, the training max. In ProgramState.unit. */
  weight: number;
  /** Misses in a row: sessions, or for a wave lift, cycles. */
  failures: number;
  reason: TargetReason;
  /** How much the last change moved the weight (+ up, - down), or 0. */
  change: number;
  /** Wave lifts: whether this cycle's heaviest week was done in full; null until it is done. */
  heavyHit?: boolean | null;
}

export type ProgramStatus = 'active' | 'paused';

export interface ProgramState {
  programId: string;
  status: ProgramStatus;
  /** Weekdays to train on, Sunday = 0. */
  trainingDays: Weekday[];
  /** YYYY-MM-DD. */
  startedOn: string;
  /** Program sessions finished so far: the position in the program. */
  completed: number;
  /** The local day the last program session was finished. */
  lastSessionOn: string | null;
  /** The workout started for the next session, until it is finished. */
  currentWorkoutId: string | null;
  /** The last workout counted, so the same one is never counted twice. */
  lastWorkoutId: string | null;
  /** The unit the weights in `targets` are in. */
  unit: Unit;
  /** By the program exercise's key. */
  targets: Record<string, LiftTarget>;
}

// --- Units ---------------------------------------------------------------------

/** Weights land on 5 lb or 2.5 kg: what plates and most stacks allow. */
export function weightStep(unit: Unit): number {
  return unit === 'kg' ? 2.5 : 5;
}

/** A program's pound figure in the user's unit, on a real step. */
export function fromLb(lb: number, unit: Unit, bias: 'down' | 'nearest' = 'down'): number {
  if (unit === 'lb') return roundToIncrement(lb, 5, bias);
  return roundToIncrement(lb / LB_PER_KG, 2.5, bias);
}

/** What one step of progression adds: 5 lb is 2.5 kg, 10 lb is 5 kg. */
export function stepIn(stepLb: number, unit: Unit): number {
  return unit === 'kg' ? Math.max(2.5, roundToIncrement(stepLb / 2, 2.5)) : stepLb;
}

/**
 * The state with its weights in `unit`: a change of unit in Profile converts
 * the logged weights on the server (migration 0052), and this keeps the
 * program's weights with them. Not rounded to a step, so switching units and
 * back loses nothing; the session plan rounds (sessionPlanAt).
 */
export function stateInUnit(state: ProgramState, unit: Unit): ProgramState {
  if (state.unit === unit) return state;
  const factor = unit === 'kg' ? 1 / LB_PER_KG : LB_PER_KG;
  const exact = (n: number) => Math.round(n * factor * 1000) / 1000;
  const targets: Record<string, LiftTarget> = {};
  for (const [key, t] of Object.entries(state.targets)) {
    targets[key] = { ...t, weight: exact(t.weight), change: exact(t.change) };
  }
  return { ...state, unit, targets };
}

// --- Choosing a program ------------------------------------------------------------

export interface ProgramFilter {
  days?: number | null;
  experience?: TrainingExperience | null;
  goal?: TrainingGoal | null;
}

/** Programs that fit every filter given. A filter left out lets everything through. */
export function filterPrograms(filter: ProgramFilter, programs: readonly Program[] = PROGRAMS): Program[] {
  return programs.filter(
    (p) =>
      (filter.days == null || p.dayOptions.includes(filter.days)) &&
      (filter.experience == null || p.experience.includes(filter.experience)) &&
      (filter.goal == null || p.goals.includes(filter.goal)),
  );
}

export interface ProgramPick {
  program: Program;
  score: number;
  /** Short reasons, for "Recommended for you". */
  reasons: string[];
}

const EXPERIENCE_REASON: Record<TrainingExperience, string> = {
  new: 'made for new lifters',
  under_1: 'suits your first year or so',
  one_to_3: 'suits a few years of lifting',
  over_3: 'suits an experienced lifter',
};

const GOAL_REASON: Record<TrainingGoal, string> = {
  strength: 'built for getting stronger',
  muscle: 'built for building muscle',
  health: 'good for general fitness',
  sport: 'strength that carries over to sport',
  comeback: 'an easy way back in',
};

/**
 * The programs ranked for the first-run answers (src/domain/trainingGoal.ts):
 * days a week first, then experience and goal, then equipment. An answer not
 * given counts for nothing either way. Ties keep the library's order.
 */
export function rankPrograms(
  answers: Pick<TrainingAnswers, 'days' | 'experience' | 'goal' | 'equipment'>,
  programs: readonly Program[] = PROGRAMS,
): ProgramPick[] {
  const picks = programs.map((program, index) => {
    let score = 0;
    const reasons: string[] = [];
    if (answers.days != null) {
      if (program.dayOptions.includes(answers.days)) {
        score += 4;
        reasons.push(`fits ${answers.days} days a week`);
      } else if (program.dayOptions.some((d) => d < answers.days!)) {
        // Fewer days than they have is fine; more isn't.
        score += 1;
      } else {
        score -= 4;
      }
    }
    if (answers.experience != null) {
      if (program.experience.includes(answers.experience)) {
        score += 2;
        reasons.push(EXPERIENCE_REASON[answers.experience]);
      } else score -= 2;
    }
    if (answers.goal != null && program.goals.includes(answers.goal)) {
      // A program's first goal is what it's built for; the rest it serves too.
      score += program.goals[0] === answers.goal ? 3 : 2;
      reasons.push(GOAL_REASON[answers.goal]);
    }
    // No equipment picked counts as "a gym", as the generator reads it.
    const has = new Set<Equipment>(answers.equipment as Equipment[]);
    if (has.size > 0 && program.equipment.some((e) => !has.has(e))) score -= 3;
    return { program, score, reasons, index };
  });
  return picks
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ program, score, reasons }) => ({ program, score, reasons }));
}

/** The best fit, or null when nothing was answered. */
export function recommendedProgram(
  answers: Pick<TrainingAnswers, 'days' | 'experience' | 'goal' | 'equipment'> | null,
): ProgramPick | null {
  if (!answers || (answers.days == null && answers.experience == null && answers.goal == null)) return null;
  return rankPrograms(answers)[0] ?? null;
}

// --- Training days --------------------------------------------------------------

/** Spread over the week, Monday first: 3 days is Mon, Wed, Fri. */
export function defaultTrainingDays(days: number): Weekday[] {
  switch (Math.min(6, Math.max(1, Math.round(days)))) {
    case 1:
      return [1];
    case 2:
      return [1, 4];
    case 3:
      return [1, 3, 5];
    case 4:
      return [1, 2, 4, 5];
    case 5:
      return [1, 2, 3, 5, 6];
    default:
      return [1, 2, 3, 4, 5, 6];
  }
}

/** Sorted Monday first, each day once, only real weekdays. */
export function cleanTrainingDays(days: readonly number[]): Weekday[] {
  const set = new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6));
  return WEEKDAY_ORDER.filter((d) => set.has(d));
}

/** Whether this many days can run the program. */
export function daysFit(program: Program, days: readonly number[]): boolean {
  return program.dayOptions.includes(cleanTrainingDays(days).length);
}

function weekday(date: string): Weekday {
  return new Date(`${date}T12:00:00Z`).getUTCDay() as Weekday;
}

// --- Starting weights --------------------------------------------------------------

/** Only sets this recent say what someone can lift now. */
export const START_HISTORY_DAYS = 180;
/** A new linear program starts this far under what the history says, so the first weeks build. */
export const LINEAR_START_FACTOR = 0.9;
/** A wave's training max is this share of the estimated 1RM. */
export const TRAINING_MAX_FACTOR = 0.9;

/** Reps a rule is priced for, with two in reserve: a weight that's hard but not all-out. */
function startReps(e: ProgramExercise, program: Program): number {
  switch (e.rule.kind) {
    case 'linear':
      return e.rule.reps + 2;
    case 'double':
      return Math.round((e.rule.repLow + e.rule.repHigh) / 2) + 2;
    case 'wave':
      return program.wave?.[0]?.reps ?? 5;
  }
}

export interface StartWeight {
  key: string;
  weight: number;
  reason: 'startHistory' | 'startDefault';
  /** The estimate it came from, with history. */
  e1rm: number | null;
}

/**
 * A starting weight for each lift: from the user's estimated 1RM (the
 * recommender's own estimate, src/domain/recommender.ts) where they have
 * sets of it in the last six months, priced for the rule's reps with two
 * in reserve and a little under that, or for a wave lift, a training max of
 * 90% of the estimate. With no recent sets, the program's light default.
 * Never below the lift's least load (an empty bar).
 */
export function startingWeights(input: {
  program: Program;
  /** Sets by the program exercise's key, any order. Warm-ups are ignored. */
  historyByKey: Record<string, LoggedSet[]>;
  unit: Unit;
  now: Date;
}): StartWeight[] {
  const cutoff = input.now.getTime() - START_HISTORY_DAYS * 86_400_000;
  return programExercises(input.program).map((e) => {
    const min = e.minLb != null ? fromLb(e.minLb, input.unit, 'nearest') : weightStep(input.unit);
    const recent = (input.historyByKey[e.key] ?? []).filter((s) => {
      const t = new Date(s.performedAt).getTime();
      return Number.isFinite(t) && t >= cutoff;
    });
    const estimate = estimateE1rm(recent);
    if (estimate.count > 0 && estimate.value > 0) {
      const raw =
        e.rule.kind === 'wave'
          ? estimate.value * TRAINING_MAX_FACTOR
          : (estimate.value / (1 + EPLEY_K * Math.min(startReps(e, input.program), MAX_EFFECTIVE_REPS))) *
            (e.rule.kind === 'linear' ? LINEAR_START_FACTOR : 1);
      return {
        key: e.key,
        weight: Math.max(min, roundToIncrement(raw, weightStep(input.unit), 'down')),
        reason: 'startHistory' as const,
        e1rm: Math.round(estimate.value * 10) / 10,
      };
    }
    return {
      key: e.key,
      weight: Math.max(min, fromLb(e.startLb, input.unit)),
      reason: 'startDefault' as const,
      e1rm: null,
    };
  });
}

/**
 * The state for a program just started. `weights` are the starting weights
 * as shown, by key; one the user changed from what was suggested is marked
 * as their own.
 */
export function startProgram(input: {
  program: Program;
  trainingDays: readonly number[];
  today: string;
  unit: Unit;
  suggested: StartWeight[];
  weights: Record<string, number>;
}): ProgramState {
  const targets: Record<string, LiftTarget> = {};
  for (const s of input.suggested) {
    const chosen = input.weights[s.key];
    const edited = chosen != null && Number.isFinite(chosen) && Math.abs(chosen - s.weight) > 1e-9;
    targets[s.key] = {
      weight: edited ? Math.max(0, chosen) : s.weight,
      failures: 0,
      reason: edited ? 'startEdited' : s.reason,
      change: 0,
      heavyHit: null,
    };
  }
  return {
    programId: input.program.id,
    status: 'active',
    trainingDays: cleanTrainingDays(input.trainingDays),
    startedOn: input.today,
    completed: 0,
    lastSessionOn: null,
    currentWorkoutId: null,
    lastWorkoutId: null,
    unit: input.unit,
    targets,
  };
}

// --- The next session ------------------------------------------------------------

export interface PlannedProgramSet {
  key: string;
  name: string;
  sets: number;
  repLow: number;
  repHigh: number;
  /** The weight for the working sets. */
  weight: number;
  restSeconds: number;
  rule: ProgramExercise['rule']['kind'];
  /** Wave lifts: the training max and this week's share of it. */
  trainingMax?: number;
  pct?: number;
  target: LiftTarget;
}

export interface ProgramSessionPlan {
  session: ProgramSession;
  /** 1-based, counting from the start of the program. */
  week: number;
  /** Which of the training week's sessions this is, 1-based. */
  dayOfWeek: number;
  /** Wave programs: this week of the wave. */
  waveWeek: WaveWeek | null;
  items: PlannedProgramSet[];
}

/** Sessions per week: one per training day. */
function perWeek(state: Pick<ProgramState, 'trainingDays'>): number {
  return Math.max(1, state.trainingDays.length);
}

/** The wave week a session falls in: each run through the sessions is a week of the wave. */
export function waveWeekAt(program: Program, completed: number): WaveWeek | null {
  if (!program.wave || program.wave.length === 0) return null;
  const round = Math.floor(completed / program.sessions.length);
  return program.wave[round % program.wave.length];
}

/** Session number `completed` (0-based): its sets, reps and weights. */
export function sessionPlanAt(program: Program, state: ProgramState, completed: number): ProgramSessionPlan {
  const session = program.sessions[completed % program.sessions.length];
  const wave = waveWeekAt(program, completed);
  const step = weightStep(state.unit);
  const items = session.exercises.map((e): PlannedProgramSet => {
    const target = state.targets[e.key] ?? {
      weight: fromLb(e.startLb, state.unit),
      failures: 0,
      reason: 'startDefault' as const,
      change: 0,
    };
    const base = { key: e.key, name: e.name, restSeconds: e.restSeconds, rule: e.rule.kind, target };
    const onStep = roundToIncrement(target.weight, step);
    switch (e.rule.kind) {
      case 'linear':
        return { ...base, sets: e.rule.sets, repLow: e.rule.reps, repHigh: e.rule.reps, weight: onStep };
      case 'double':
        return { ...base, sets: e.rule.sets, repLow: e.rule.repLow, repHigh: e.rule.repHigh, weight: onStep };
      case 'wave': {
        const w = wave ?? { sets: 3, reps: 5, pct: 0.75, label: '' };
        const min = e.minLb != null ? fromLb(e.minLb, state.unit, 'nearest') : step;
        return {
          ...base,
          sets: w.sets,
          repLow: w.reps,
          repHigh: w.reps,
          weight: Math.max(min, roundToIncrement(target.weight * w.pct, step)),
          trainingMax: target.weight,
          pct: w.pct,
        };
      }
    }
  });
  return {
    session,
    week: Math.floor(completed / perWeek(state)) + 1,
    dayOfWeek: (completed % perWeek(state)) + 1,
    waveWeek: wave,
    items,
  };
}

export function nextSessionPlan(program: Program, state: ProgramState): ProgramSessionPlan {
  return sessionPlanAt(program, state, state.completed);
}

/**
 * A week of the program as it stands: the sessions from the start of the
 * current week, one per training day, with today's weights. Later weeks
 * move on from these as sessions are done.
 */
export function weekView(
  program: Program,
  state: ProgramState,
): { day: Weekday | null; plan: ProgramSessionPlan; done: boolean; next: boolean }[] {
  const n = perWeek(state);
  const weekStart = Math.floor(state.completed / n) * n;
  return Array.from({ length: n }, (_, i) => ({
    day: state.trainingDays[i] ?? null,
    plan: sessionPlanAt(program, state, weekStart + i),
    done: weekStart + i < state.completed,
    next: weekStart + i === state.completed,
  }));
}

// --- Is a session due today? --------------------------------------------------------

/**
 * Whether Start workout on Today loads the program's next session.
 *
 * On a training day, yes. On another day, only if a training day has gone
 * by since the last program session (or since the start) without one: a
 * missed session is made up on the next day trained, as programs go by
 * sessions, not dates. Never while paused, never once a program session
 * was finished today, and, as with a preset planned on the calendar
 * (src/domain/planning.ts), not after a workout was already logged today:
 * a second session that day starts empty.
 */
export function programSessionDue(state: ProgramState | null, today: string, liftedToday: boolean): boolean {
  if (!state || state.status !== 'active' || state.trainingDays.length === 0) return false;
  if (liftedToday || state.lastSessionOn === today) return false;
  if (state.trainingDays.includes(weekday(today))) return true;
  // The day after the last session (or the start day itself), up to yesterday.
  let day = state.lastSessionOn ? addDays(state.lastSessionOn, 1) : state.startedOn;
  for (let i = 0; i < 7 && day < today; i += 1, day = addDays(day, 1)) {
    if (state.trainingDays.includes(weekday(day))) return true;
  }
  // Seven days in a row always hold a training day, so a longer gap returned above.
  return false;
}

/**
 * The day the next session will be due: today when it is due today
 * (`dueToday`, which knows about a workout already logged), else the first
 * day after that it will be, a missed session made up included. Null while
 * paused or with no days.
 */
export function nextDueDay(state: ProgramState | null, today: string, dueToday: boolean): string | null {
  if (!state || state.status !== 'active') return null;
  if (dueToday) return today;
  let day = addDays(today, 1);
  for (let i = 0; i < 7; i += 1, day = addDays(day, 1)) {
    if (programSessionDue(state, day, false)) return day;
  }
  return null;
}

/** The next training day on or after `today`, as YYYY-MM-DD. Null with no days. */
export function nextTrainingDay(state: Pick<ProgramState, 'trainingDays'>, today: string): string | null {
  if (state.trainingDays.length === 0) return null;
  let day = today;
  for (let i = 0; i < 7; i += 1, day = addDays(day, 1)) {
    if (state.trainingDays.includes(weekday(day))) return day;
  }
  return null;
}

// --- Labels -------------------------------------------------------------------------

/** "5×5", "4×6–8". */
export function setsLabel(item: Pick<PlannedProgramSet, 'sets' | 'repLow' | 'repHigh'>): string {
  return item.repLow === item.repHigh
    ? `${item.sets}×${item.repLow}`
    : `${item.sets}×${item.repLow}–${item.repHigh}`;
}

/** "Week 2 · Workout B", with the wave week where there is one. */
export function planHeading(plan: ProgramSessionPlan): string {
  const wave = plan.waveWeek ? ` (${plan.waveWeek.label.toLowerCase()} of the wave)` : '';
  return `Week ${plan.week}${wave} · ${plan.session.name}`;
}

// --- The stored row ------------------------------------------------------------------

/** The user_programs row as stored (migration 0064), less what the server keeps. */
export interface ProgramRow {
  user_id: string;
  program_id: string;
  status: string;
  training_days: number[];
  started_on: string;
  completed: number;
  last_session_on: string | null;
  current_workout_id: string | null;
  last_workout_id: string | null;
  unit: string;
  targets: unknown;
}

const REASONS: readonly TargetReason[] = [
  'startHistory',
  'startDefault',
  'startEdited',
  'up',
  'upEasy',
  'held',
  'missed',
  'deload',
  'cycleUp',
  'cycleHeld',
  'cycleDeload',
];

function parseTarget(value: unknown): LiftTarget | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const weight = Number(v.weight);
  if (!Number.isFinite(weight) || weight < 0) return null;
  const failures = Number(v.failures);
  const change = Number(v.change);
  return {
    weight,
    failures: Number.isInteger(failures) && failures >= 0 ? failures : 0,
    reason: REASONS.includes(v.reason as TargetReason) ? (v.reason as TargetReason) : 'startDefault',
    change: Number.isFinite(change) ? change : 0,
    heavyHit: typeof v.heavyHit === 'boolean' ? v.heavyHit : null,
  };
}

/**
 * The row as the app's state. Null for a program this version of the app
 * doesn't have (one added later, on another phone), or a row it can't read.
 */
export function stateFromRow(row: ProgramRow | null | undefined): ProgramState | null {
  if (!row || !PROGRAMS.some((p) => p.id === row.program_id)) return null;
  if (row.unit !== 'lb' && row.unit !== 'kg') return null;
  const targets: Record<string, LiftTarget> = {};
  if (row.targets && typeof row.targets === 'object' && !Array.isArray(row.targets)) {
    for (const [key, value] of Object.entries(row.targets as Record<string, unknown>)) {
      const t = parseTarget(value);
      if (t) targets[key] = t;
    }
  }
  return {
    programId: row.program_id,
    status: row.status === 'paused' ? 'paused' : 'active',
    trainingDays: cleanTrainingDays(row.training_days ?? []),
    startedOn: row.started_on,
    completed: Math.max(0, Math.floor(Number(row.completed) || 0)),
    lastSessionOn: row.last_session_on,
    currentWorkoutId: row.current_workout_id,
    lastWorkoutId: row.last_workout_id,
    unit: row.unit,
    targets,
  };
}

/** The state as a whole row to write. */
export function rowFromState(
  userId: string,
  state: ProgramState,
): ProgramRow & { status: ProgramStatus; unit: Unit; targets: Record<string, LiftTarget> } {
  return {
    user_id: userId,
    program_id: state.programId,
    status: state.status,
    training_days: [...state.trainingDays],
    started_on: state.startedOn,
    completed: state.completed,
    last_session_on: state.lastSessionOn,
    current_workout_id: state.currentWorkoutId,
    last_workout_id: state.lastWorkoutId,
    unit: state.unit,
    targets: state.targets,
  };
}

/**
 * Each program exercise's id in the catalog, by key, matched by name. The
 * catalog's own row wins over one of the user's with the same name. A name
 * not found is left out (and its sets with it).
 */
export function programExerciseIds(
  program: Program,
  exercises: readonly { id: string; name: string; user_id: string | null }[],
): Record<string, string> {
  const byName = new Map<string, string>();
  for (const e of exercises) {
    const name = e.name.trim().toLowerCase();
    if (e.user_id == null || !byName.has(name)) byName.set(name, e.id);
  }
  const ids: Record<string, string> = {};
  for (const e of programExercises(program)) {
    const id = byName.get(e.name.toLowerCase());
    if (id) ids[e.key] = id;
  }
  return ids;
}
