/**
 * The program library: a few proven, generic multi-week programs, as data.
 *
 * Programs live here, in code, rather than in a seeded table. They are fixed
 * content that ships with the app, like the exercise generator's rules, and
 * every screen needs them offline from the first launch. What is the user's
 * own (which program, the training days, where they are and the current
 * weights) is in the user_programs table (migration 0064).
 *
 * Exercises are named as in the catalog (migrations 0011 and 0013) and matched
 * to its rows by name when a session is planned. __tests__/programs.test.ts
 * checks every name against the catalog, so a renamed exercise can't drop out
 * of a program unnoticed. Every exercise here is a weighted one: a program
 * sets weights, and bodyweight and timed sets have their own suggestions.
 *
 * Weights are in pounds and converted for kg accounts (plan.ts). `startLb`
 * is a deliberately light start for someone with no history of the lift;
 * with history, the start comes from their estimated 1RM instead.
 */

import type { Equipment } from '../generator';
import type { TrainingExperience, TrainingGoal } from '../trainingGoal';

/**
 * How an exercise's weight moves from session to session (progression.ts).
 *   linear: the same sets and reps each time; every rep done adds weight.
 *   double: a rep range; reaching the top on every set adds weight.
 *   wave: the program's weekly wave of a training max, a lighter week last.
 */
export type ProgressionRule =
  | { kind: 'linear'; sets: number; reps: number }
  | { kind: 'double'; sets: number; repLow: number; repHigh: number }
  | { kind: 'wave' };

export interface ProgramExercise {
  /** Stable within the program: the same lift in two sessions shares its weight. */
  key: string;
  /** The catalog name. */
  name: string;
  rule: ProgressionRule;
  restSeconds: number;
  /** Added after a successful session (a cycle, for a wave), in lb. Half that in kg. */
  stepLb: number;
  /** A light start with no history of the lift, in lb. A training max for a wave lift. */
  startLb: number;
  /** The least it can be loaded with, in lb: an empty bar for a barbell lift. */
  minLb?: number;
}

export interface ProgramSession {
  key: string;
  name: string;
  exercises: ProgramExercise[];
}

/** One week of a wave: sets of reps at a share of the training max. */
export interface WaveWeek {
  label: string;
  sets: number;
  reps: number;
  /** Of the training max. */
  pct: number;
  /** The lighter week that ends the cycle. */
  deload?: boolean;
}

export interface Program {
  id: string;
  name: string;
  /** One line for the list. */
  summary: string;
  /** A few short paragraphs for the details screen. */
  about: string[];
  /** Days a week it can be run on. */
  dayOptions: number[];
  experience: TrainingExperience[];
  goals: TrainingGoal[];
  /** Equipment its exercises need. */
  equipment: Equipment[];
  /** How long one run of it is meant to last. It carries on after, still progressing. */
  weeks: number;
  /** Done in turn, one per training day. */
  sessions: ProgramSession[];
  /** Wave lifts only. */
  wave?: WaveWeek[];
  /** How the weights move, in a sentence, for the details screen. */
  progressionNote: string;
}

// --- Exercises, shared between programs ----------------------------------------

const BAR = 45;

const linear5x5 = { kind: 'linear', sets: 5, reps: 5 } as const;
const double = (sets: number, repLow: number, repHigh: number): ProgressionRule => ({
  kind: 'double',
  sets,
  repLow,
  repHigh,
});

// --- The programs ----------------------------------------------------------------

const FULL_BODY_5X5: Program = {
  id: 'full-body-5x5',
  name: 'Full Body 5×5',
  summary: 'Three full-body days a week. Add weight every session you get every rep.',
  about: [
    'Two short workouts, A and B, taken in turn three days a week. Each one starts with squats, then a press and a pull, five sets of five.',
    'It suits someone new to the barbell: few exercises, lots of practice on each, and steady small jumps in weight.',
  ],
  dayOptions: [3],
  experience: ['new', 'under_1'],
  goals: ['strength', 'muscle', 'health', 'comeback'],
  equipment: ['barbell'],
  weeks: 12,
  progressionNote:
    'Get all five sets of five and the weight goes up next time: 5 lb (2.5 kg) on presses and rows, 10 lb (5 kg) on squats and deadlifts. Miss three sessions in a row and it drops 10% to build back up.',
  sessions: [
    {
      key: 'a',
      name: 'Workout A',
      exercises: [
        { key: 'squat', name: 'Barbell Back Squat', rule: linear5x5, restSeconds: 180, stepLb: 10, startLb: 75, minLb: BAR },
        { key: 'bench', name: 'Barbell Bench Press', rule: linear5x5, restSeconds: 180, stepLb: 5, startLb: 65, minLb: BAR },
        { key: 'row', name: 'Bent-Over Barbell Row', rule: linear5x5, restSeconds: 150, stepLb: 5, startLb: 65, minLb: BAR },
      ],
    },
    {
      key: 'b',
      name: 'Workout B',
      exercises: [
        { key: 'squat', name: 'Barbell Back Squat', rule: linear5x5, restSeconds: 180, stepLb: 10, startLb: 75, minLb: BAR },
        { key: 'press', name: 'Overhead Press', rule: linear5x5, restSeconds: 180, stepLb: 5, startLb: 45, minLb: BAR },
        {
          key: 'deadlift',
          name: 'Conventional Deadlift',
          rule: { kind: 'linear', sets: 1, reps: 5 },
          restSeconds: 180,
          stepLb: 10,
          startLb: 95,
          minLb: BAR,
        },
      ],
    },
  ],
};

const UPPER_LOWER: Program = {
  id: 'upper-lower-4',
  name: 'Upper/Lower 4-Day',
  summary: 'Two upper and two lower days a week, working in a rep range.',
  about: [
    'Four sessions a week: upper body, lower body, then a second upper and lower day with different lifts. Each heavy lift is trained once a week, each muscle twice.',
    'A good next step after a beginner program, for size and strength together.',
  ],
  dayOptions: [4],
  experience: ['under_1', 'one_to_3', 'over_3'],
  goals: ['muscle', 'strength', 'health', 'sport'],
  equipment: ['barbell', 'dumbbell', 'cable', 'machine'],
  weeks: 10,
  progressionNote:
    'Each exercise has a rep range. Stay on a weight until every set reaches the top of it, then go up a step. Two sessions in a row below the range and it drops 10%.',
  sessions: [
    {
      key: 'upper-a',
      name: 'Upper A',
      exercises: [
        { key: 'bench', name: 'Barbell Bench Press', rule: double(4, 6, 8), restSeconds: 150, stepLb: 5, startLb: 85, minLb: BAR },
        { key: 'row', name: 'Bent-Over Barbell Row', rule: double(4, 6, 8), restSeconds: 150, stepLb: 5, startLb: 75, minLb: BAR },
        { key: 'db-press', name: 'Seated Dumbbell Shoulder Press', rule: double(3, 8, 12), restSeconds: 90, stepLb: 5, startLb: 20 },
        { key: 'pulldown', name: 'Lat Pulldown', rule: double(3, 8, 12), restSeconds: 90, stepLb: 5, startLb: 60 },
        { key: 'curl', name: 'Dumbbell Curl', rule: double(2, 10, 15), restSeconds: 60, stepLb: 5, startLb: 15 },
        { key: 'pushdown', name: 'Triceps Pushdown', rule: double(2, 10, 15), restSeconds: 60, stepLb: 5, startLb: 30 },
      ],
    },
    {
      key: 'lower-a',
      name: 'Lower A',
      exercises: [
        { key: 'squat', name: 'Barbell Back Squat', rule: double(4, 6, 8), restSeconds: 180, stepLb: 10, startLb: 95, minLb: BAR },
        { key: 'rdl', name: 'Romanian Deadlift', rule: double(3, 8, 10), restSeconds: 120, stepLb: 10, startLb: 75, minLb: BAR },
        { key: 'leg-press', name: 'Leg Press', rule: double(3, 10, 12), restSeconds: 120, stepLb: 10, startLb: 120 },
        { key: 'leg-curl', name: 'Lying Leg Curl', rule: double(3, 10, 12), restSeconds: 90, stepLb: 5, startLb: 40 },
        { key: 'calf', name: 'Standing Calf Raise', rule: double(3, 10, 15), restSeconds: 60, stepLb: 10, startLb: 60 },
      ],
    },
    {
      key: 'upper-b',
      name: 'Upper B',
      exercises: [
        { key: 'press', name: 'Overhead Press', rule: double(4, 6, 8), restSeconds: 150, stepLb: 5, startLb: 55, minLb: BAR },
        { key: 'incline', name: 'Incline Dumbbell Press', rule: double(3, 8, 12), restSeconds: 90, stepLb: 5, startLb: 25 },
        { key: 'cable-row', name: 'Seated Cable Row', rule: double(3, 8, 12), restSeconds: 90, stepLb: 5, startLb: 60 },
        { key: 'lateral', name: 'Lateral Raise', rule: double(3, 12, 15), restSeconds: 60, stepLb: 5, startLb: 10 },
        { key: 'hammer', name: 'Hammer Curl', rule: double(2, 10, 12), restSeconds: 60, stepLb: 5, startLb: 15 },
        { key: 'overhead-ext', name: 'Overhead Triceps Extension', rule: double(2, 10, 12), restSeconds: 60, stepLb: 5, startLb: 20 },
      ],
    },
    {
      key: 'lower-b',
      name: 'Lower B',
      exercises: [
        { key: 'deadlift', name: 'Conventional Deadlift', rule: double(3, 4, 6), restSeconds: 180, stepLb: 10, startLb: 135, minLb: BAR },
        { key: 'split-squat', name: 'Bulgarian Split Squat', rule: double(3, 8, 10), restSeconds: 90, stepLb: 5, startLb: 15 },
        { key: 'leg-ext', name: 'Leg Extension', rule: double(3, 10, 15), restSeconds: 60, stepLb: 5, startLb: 40 },
        { key: 'seated-curl', name: 'Seated Leg Curl', rule: double(3, 10, 12), restSeconds: 60, stepLb: 5, startLb: 40 },
        { key: 'seated-calf', name: 'Seated Calf Raise', rule: double(3, 12, 15), restSeconds: 60, stepLb: 5, startLb: 45 },
      ],
    },
  ],
};

const PUSH_PULL_LEGS: Program = {
  id: 'push-pull-legs-6',
  name: 'Push/Pull/Legs 6-Day',
  summary: 'Push, pull and legs, each twice a week, in a rep range.',
  about: [
    'Six sessions a week: pushing muscles (chest, shoulders, triceps), pulling muscles (back, biceps), then legs, and round again.',
    'A lot of training. It suits someone with a year or more behind them who can recover from six days a week.',
  ],
  dayOptions: [6],
  experience: ['one_to_3', 'over_3'],
  goals: ['muscle', 'strength'],
  equipment: ['barbell', 'dumbbell', 'cable', 'machine'],
  weeks: 8,
  progressionNote:
    'Each exercise has a rep range. Stay on a weight until every set reaches the top of it, then go up a step. Two sessions in a row below the range and it drops 10%.',
  sessions: [
    {
      key: 'push',
      name: 'Push',
      exercises: [
        { key: 'bench', name: 'Barbell Bench Press', rule: double(4, 6, 8), restSeconds: 150, stepLb: 5, startLb: 85, minLb: BAR },
        { key: 'press', name: 'Overhead Press', rule: double(3, 8, 10), restSeconds: 120, stepLb: 5, startLb: 50, minLb: BAR },
        { key: 'incline', name: 'Incline Dumbbell Press', rule: double(3, 8, 12), restSeconds: 90, stepLb: 5, startLb: 25 },
        { key: 'lateral', name: 'Lateral Raise', rule: double(3, 12, 15), restSeconds: 60, stepLb: 5, startLb: 10 },
        { key: 'pushdown', name: 'Triceps Pushdown', rule: double(3, 10, 12), restSeconds: 60, stepLb: 5, startLb: 30 },
      ],
    },
    {
      key: 'pull',
      name: 'Pull',
      exercises: [
        { key: 'row', name: 'Bent-Over Barbell Row', rule: double(4, 6, 8), restSeconds: 150, stepLb: 5, startLb: 75, minLb: BAR },
        { key: 'pulldown', name: 'Lat Pulldown', rule: double(3, 8, 12), restSeconds: 90, stepLb: 5, startLb: 60 },
        { key: 'face-pull', name: 'Face Pull', rule: double(3, 12, 15), restSeconds: 60, stepLb: 5, startLb: 25 },
        { key: 'curl', name: 'Barbell Curl', rule: double(3, 8, 12), restSeconds: 60, stepLb: 5, startLb: 35 },
        { key: 'hammer', name: 'Hammer Curl', rule: double(2, 10, 12), restSeconds: 60, stepLb: 5, startLb: 15 },
      ],
    },
    {
      key: 'legs',
      name: 'Legs',
      exercises: [
        { key: 'squat', name: 'Barbell Back Squat', rule: double(4, 6, 8), restSeconds: 180, stepLb: 10, startLb: 95, minLb: BAR },
        { key: 'rdl', name: 'Romanian Deadlift', rule: double(3, 8, 10), restSeconds: 120, stepLb: 10, startLb: 75, minLb: BAR },
        { key: 'leg-press', name: 'Leg Press', rule: double(3, 10, 12), restSeconds: 120, stepLb: 10, startLb: 120 },
        { key: 'leg-curl', name: 'Lying Leg Curl', rule: double(3, 10, 12), restSeconds: 90, stepLb: 5, startLb: 40 },
        { key: 'calf', name: 'Standing Calf Raise', rule: double(4, 10, 15), restSeconds: 60, stepLb: 10, startLb: 60 },
      ],
    },
  ],
};

const STRENGTH_WAVE: Program = {
  id: 'strength-wave-3',
  name: '3-Day Strength Wave',
  summary: 'Squat, bench, deadlift and press on a four-week wave that gets heavier, then lighter.',
  about: [
    'Three days a week, each built around one or two of the main lifts. Their weights come from a training max: a little under your best, so the heavy weeks are hard but doable.',
    'Weeks 1 to 3 get heavier with fewer reps; week 4 is lighter, to recover. Then the cycle starts again from a higher training max.',
  ],
  dayOptions: [3],
  experience: ['one_to_3', 'over_3'],
  goals: ['strength', 'sport'],
  equipment: ['barbell', 'dumbbell', 'cable', 'machine'],
  weeks: 12,
  progressionNote:
    'Main lifts follow the wave. Get every rep in the heaviest week and the training max goes up 5 lb (2.5 kg) on presses, 10 lb (5 kg) on squats and deadlifts, for the next cycle. Miss it two cycles running and it drops 10%. Other exercises work in a rep range.',
  wave: [
    { label: 'Week 1', sets: 3, reps: 5, pct: 0.75 },
    { label: 'Week 2', sets: 3, reps: 3, pct: 0.825 },
    { label: 'Week 3', sets: 3, reps: 2, pct: 0.875 },
    { label: 'Lighter week', sets: 3, reps: 5, pct: 0.6, deload: true },
  ],
  sessions: [
    {
      key: 'squat-day',
      name: 'Squat and press',
      exercises: [
        { key: 'squat', name: 'Barbell Back Squat', rule: { kind: 'wave' }, restSeconds: 180, stepLb: 10, startLb: 135, minLb: BAR },
        { key: 'press', name: 'Overhead Press', rule: { kind: 'wave' }, restSeconds: 150, stepLb: 5, startLb: 75, minLb: BAR },
        { key: 'pulldown', name: 'Lat Pulldown', rule: double(3, 8, 12), restSeconds: 90, stepLb: 5, startLb: 60 },
      ],
    },
    {
      key: 'bench-day',
      name: 'Bench',
      exercises: [
        { key: 'bench', name: 'Barbell Bench Press', rule: { kind: 'wave' }, restSeconds: 180, stepLb: 5, startLb: 115, minLb: BAR },
        { key: 'row', name: 'Bent-Over Barbell Row', rule: double(3, 8, 10), restSeconds: 120, stepLb: 5, startLb: 75, minLb: BAR },
        { key: 'curl', name: 'Dumbbell Curl', rule: double(3, 10, 12), restSeconds: 60, stepLb: 5, startLb: 15 },
      ],
    },
    {
      key: 'deadlift-day',
      name: 'Deadlift',
      exercises: [
        { key: 'deadlift', name: 'Conventional Deadlift', rule: { kind: 'wave' }, restSeconds: 180, stepLb: 10, startLb: 165, minLb: BAR },
        { key: 'incline', name: 'Incline Dumbbell Press', rule: double(3, 8, 12), restSeconds: 90, stepLb: 5, startLb: 25 },
        { key: 'leg-curl', name: 'Lying Leg Curl', rule: double(3, 10, 12), restSeconds: 60, stepLb: 5, startLb: 40 },
      ],
    },
  ],
};

const MINIMAL: Program = {
  id: 'minimal-2-3',
  name: 'Minimal 2–3 Day',
  summary: 'Two short dumbbell workouts for a busy week. Under 45 minutes each.',
  about: [
    'Two workouts, A and B, taken in turn on two or three days a week. Every one trains the whole body with a few dumbbell lifts.',
    'For a busy schedule, a home gym with dumbbells, or getting back into it.',
  ],
  dayOptions: [2, 3],
  experience: ['new', 'under_1', 'one_to_3', 'over_3'],
  goals: ['health', 'comeback', 'muscle', 'strength'],
  equipment: ['dumbbell'],
  weeks: 8,
  progressionNote:
    'Each exercise has a rep range. Stay on a weight until every set reaches the top of it, then go up a step. Two sessions in a row below the range and it drops 10%.',
  sessions: [
    {
      key: 'a',
      name: 'Workout A',
      exercises: [
        { key: 'goblet', name: 'Goblet Squat', rule: double(3, 8, 12), restSeconds: 90, stepLb: 5, startLb: 25 },
        { key: 'db-bench', name: 'Dumbbell Bench Press', rule: double(3, 8, 12), restSeconds: 90, stepLb: 5, startLb: 20 },
        { key: 'db-row', name: 'Single-Arm Dumbbell Row', rule: double(3, 8, 12), restSeconds: 60, stepLb: 5, startLb: 25 },
      ],
    },
    {
      key: 'b',
      name: 'Workout B',
      exercises: [
        { key: 'db-rdl', name: 'Dumbbell Romanian Deadlift', rule: double(3, 8, 12), restSeconds: 90, stepLb: 5, startLb: 25 },
        { key: 'db-press', name: 'Seated Dumbbell Shoulder Press', rule: double(3, 8, 12), restSeconds: 90, stepLb: 5, startLb: 15 },
        { key: 'cs-row', name: 'Chest-Supported Dumbbell Row', rule: double(3, 10, 12), restSeconds: 60, stepLb: 5, startLb: 20 },
        { key: 'lunge', name: 'Reverse Lunge', rule: double(2, 10, 12), restSeconds: 60, stepLb: 5, startLb: 15 },
      ],
    },
  ],
};

/** In the order the list shows them. */
export const PROGRAMS: readonly Program[] = [FULL_BODY_5X5, MINIMAL, UPPER_LOWER, STRENGTH_WAVE, PUSH_PULL_LEGS];

export function programById(id: string | null | undefined): Program | null {
  return PROGRAMS.find((p) => p.id === id) ?? null;
}

/** Every exercise in a program once, by key, in the order first met. */
export function programExercises(program: Program): ProgramExercise[] {
  const seen = new Map<string, ProgramExercise>();
  for (const s of program.sessions) for (const e of s.exercises) if (!seen.has(e.key)) seen.set(e.key, e);
  return [...seen.values()];
}
