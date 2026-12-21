/**
 * The Strength Score and the per-lift levels. Pure, no I/O: the sets come
 * from src/data/strengthScore.ts, the screens are app/strength.tsx and
 * app/share/strength.tsx.
 *
 * THE SCORE is DOTS points for the powerlifting total: the best estimated
 * one-rep max on the squat, the bench press and the deadlift, added up and
 * scaled for bodyweight. DOTS ("Dynamic Objective Team Scoring") is a public
 * formula by Tim Konertz, adopted by the German federation (BVDK) in 2019 and
 * used by OpenPowerlifting and many federations since. Its coefficients are
 * published, and the ones below match OpenPowerlifting's open-source
 * implementation (the `coefficients` crate, dots.rs), bodyweight clamps
 * included. Nothing here is taken from a "strength standards" website.
 *
 * DOTS has one table for men and one for women. The app does not store sex
 * on the server for this, and the person isn't asked for it as such: they
 * may pick which DOTS table to be scored on, and that choice stays on the
 * phone (src/lib/strengthTable.ts). Left unpicked, there is no DOTS score;
 * the headline number is the total as a multiple of bodyweight, which has no
 * sex-specific coefficient in it, and lifts show their bodyweight multiples
 * without a level.
 *
 * THE LEVELS (Beginner to Elite) are bodyweight multiples: round numbers in
 * line with the rules of thumb common in strength coaching ("bench your
 * bodyweight, squat one and a half times it, deadlift twice it" for a lifter
 * a year or two in). They are this app's own rough guides, not copied from a
 * published table, and the screens say so. The women's guides are the men's
 * scaled by the DOTS coefficients at the person's bodyweight, so a level
 * means about the same DOTS points on either table.
 *
 * IMPORTED HISTORY counts: these are the person's best lifts, wherever they
 * were logged (the rule in migration 0062 is that what helps you train uses
 * imports, and this is about you, not a ranking). The share card says
 * "All-time best lifts", so it doesn't claim they were set in the app or
 * recently.
 *
 * OUTLIERS: a typo like 2250 for 225 would otherwise be the best lift for
 * good. A best set has to be backed up by sets within OUTLIER_RATIO below it
 * (one from another workout, or two from its own), and its bodyweight
 * multiple has to be humanly possible (PLAUSIBLE_MAX), which also catches a
 * typo copied to every set of a session. Sets that fail are listed, so the
 * person can fix them.
 */

import { normalize } from './search';

export const LB_PER_KG = 2.20462;

// --- Lift families ---------------------------------------------------------

export type LiftFamily = 'squat' | 'bench' | 'deadlift' | 'press' | 'pullup' | 'row';

/** In the order the screens list them. */
export const LIFT_FAMILIES: readonly LiftFamily[] = ['squat', 'bench', 'deadlift', 'press', 'pullup', 'row'];

/** The three lifts in a powerlifting total, which DOTS scores. */
export const TOTAL_LIFTS: readonly LiftFamily[] = ['squat', 'bench', 'deadlift'];

export const FAMILY_LABEL: Record<LiftFamily, string> = {
  squat: 'Squat',
  bench: 'Bench press',
  deadlift: 'Deadlift',
  press: 'Overhead press',
  pullup: 'Pull-up',
  row: 'Barbell row',
};

/**
 * Exercise names in each family, as `normalize` writes them. The library's
 * names (migrations 0011 and 0013) first, then the usual ways people name
 * their own. Only free-weight versions: a machine's or a Smith machine's
 * numbers aren't comparable with a barbell's, and a dumbbell is one hand's
 * weight. Front, box and safety-bar squats, Romanian and trap-bar deadlifts
 * and push presses move differently and are left out. Imported workouts are
 * matched to library exercises when they come in (src/domain/exerciseMatch.ts),
 * so "Squat (Barbell)" from Strong arrives as the Barbell Back Squat.
 *
 * Pull-ups count the whole load moved, bodyweight included, as sets of a
 * bodyweight exercise store it (migration 0011); assisted ones have the
 * assistance taken off.
 */
const FAMILY_NAMES: Record<LiftFamily, readonly string[]> = {
  squat: ['barbell back squat', 'back squat', 'squat', 'barbell squat', 'low bar squat', 'high bar squat'],
  bench: ['barbell bench press', 'bench press', 'flat bench press', 'flat barbell bench press'],
  deadlift: ['conventional deadlift', 'sumo deadlift', 'deadlift', 'barbell deadlift'],
  press: [
    'overhead press',
    'barbell overhead press',
    'standing overhead press',
    'military press',
    'strict press',
    'ohp',
  ],
  pullup: [
    'pull up',
    'chin up',
    'neutral grip pull up',
    'weighted pull up',
    'weighted chin up',
    'assisted pull up',
    'assisted chin up',
    'band assisted pull up',
    'pullup',
    'chinup',
  ],
  row: ['bent over barbell row', 'barbell row', 'bent over row', 'pendlay row'],
};

const FAMILY_BY_NAME = new Map<string, LiftFamily>(
  LIFT_FAMILIES.flatMap((f) => FAMILY_NAMES[f].map((n) => [n, f] as const)),
);

/** The main lift an exercise counts toward, or null. */
export function liftFamilyOf(exerciseName: string): LiftFamily | null {
  return FAMILY_BY_NAME.get(normalize(exerciseName)) ?? null;
}

// --- DOTS ------------------------------------------------------------------

/** Which DOTS table to score on. Chosen by the person, kept on the phone. */
export type DotsTable = 'men' | 'women';

/**
 * DOTS coefficients, highest power first, and the bodyweight range in kg the
 * formula is defined over (outside it, the nearest end is used). As published
 * with the formula and in OpenPowerlifting's implementation.
 */
const DOTS: Record<DotsTable, { a: number; b: number; c: number; d: number; e: number; minKg: number; maxKg: number }> = {
  men: { a: -0.000001093, b: 0.0007391293, c: -0.1918759221, d: 24.0900756, e: -307.75076, minKg: 40, maxKg: 210 },
  women: { a: -0.0000010706, b: 0.0005158568, c: -0.1126655495, d: 13.6175032, e: -57.96288, minKg: 40, maxKg: 150 },
};

/** 500 / (a·x⁴ + b·x³ + c·x² + d·x + e), x the bodyweight in kg, clamped. */
export function dotsCoefficient(bodyweightKg: number, table: DotsTable): number {
  const k = DOTS[table];
  const x = Math.min(k.maxKg, Math.max(k.minKg, bodyweightKg));
  const denominator = k.a * x ** 4 + k.b * x ** 3 + k.c * x ** 2 + k.d * x + k.e;
  return 500 / denominator;
}

/** DOTS points for a total in kg. */
export function dotsScore(totalKg: number, bodyweightKg: number, table: DotsTable): number {
  if (!(totalKg > 0) || !(bodyweightKg > 0)) return 0;
  return totalKg * dotsCoefficient(bodyweightKg, table);
}

// --- Levels ----------------------------------------------------------------

export type StrengthLevel = 'beginner' | 'novice' | 'intermediate' | 'advanced' | 'elite';

export const LEVELS: readonly StrengthLevel[] = ['beginner', 'novice', 'intermediate', 'advanced', 'elite'];

export const LEVEL_LABEL: Record<StrengthLevel, string> = {
  beginner: 'Beginner',
  novice: 'Novice',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
  elite: 'Elite',
};

/**
 * Where Novice, Intermediate, Advanced and Elite start, as multiples of
 * bodyweight, on the men's table. Below the first is Beginner. Round numbers
 * in line with common gym rules of thumb; see the top of the file.
 */
export const LEVEL_MULTIPLES: Record<LiftFamily, readonly [number, number, number, number]> = {
  squat: [1, 1.5, 2, 2.5],
  bench: [0.75, 1, 1.5, 2],
  deadlift: [1.25, 2, 2.5, 3],
  press: [0.5, 0.75, 1, 1.25],
  // The whole load moved: one strict bodyweight pull-up is 1x.
  pullup: [1, 1.25, 1.5, 1.75],
  row: [0.75, 1, 1.25, 1.5],
};

/**
 * Bodyweight multiples past anything lifted in competition, equipment
 * included. A best above one is a typo, or the bodyweight is wrong.
 */
export const PLAUSIBLE_MAX: Record<LiftFamily, number> = {
  squat: 5,
  bench: 4,
  deadlift: 5.5,
  press: 2.5,
  pullup: 3.5,
  row: 3.5,
};

/**
 * The level thresholds for a lift, as bodyweight multiples. On the women's
 * table they're the men's scaled by the ratio of the DOTS coefficients at
 * this bodyweight: the lift that earns a woman the same DOTS points as the
 * men's threshold earns a man of the same weight.
 */
export function levelThresholds(family: LiftFamily, table: DotsTable, bodyweightKg: number): number[] {
  const base = LEVEL_MULTIPLES[family];
  if (table === 'men') return [...base];
  const scale = dotsCoefficient(bodyweightKg, 'men') / dotsCoefficient(bodyweightKg, 'women');
  return base.map((m) => m * scale);
}

export interface LevelResult {
  level: StrengthLevel;
  /** The next level and the multiple it starts at; null at Elite. */
  next: { level: StrengthLevel; multiple: number } | null;
}

export function levelFor(multiple: number, thresholds: readonly number[]): LevelResult {
  let index = 0;
  // A hair under a threshold rounds to it on screen, so a shade is allowed.
  while (index < thresholds.length && multiple + 1e-9 >= thresholds[index]) index += 1;
  return {
    level: LEVELS[index],
    next: index < thresholds.length ? { level: LEVELS[index + 1], multiple: thresholds[index] } : null,
  };
}

// --- Bodyweight ------------------------------------------------------------

/** Bodyweights outside this, in kg, are treated as a typo. */
export const MIN_BODYWEIGHT_KG = 30;
export const MAX_BODYWEIGHT_KG = 300;

export type BodyweightSource = 'profile' | 'weighIn';

export interface Bodyweight {
  kg: number;
  source: BodyweightSource;
}

/**
 * The bodyweight to score against: the profile's, which the latest weigh-in
 * also updates (a database trigger, src/data/nutrition.ts), and which
 * bodyweight sets are worked out from; else the latest weigh-in. Null when
 * there is neither, or it can't be right.
 */
export function resolveBodyweight(input: {
  profileBodyweight: number | null | undefined;
  unit: 'lb' | 'kg';
  latestWeighInKg: number | null | undefined;
}): Bodyweight | null {
  const fromProfile =
    input.profileBodyweight != null && input.profileBodyweight > 0
      ? input.unit === 'lb'
        ? input.profileBodyweight / LB_PER_KG
        : input.profileBodyweight
      : null;
  const candidates: Bodyweight[] = [];
  if (fromProfile != null) candidates.push({ kg: fromProfile, source: 'profile' });
  if (input.latestWeighInKg != null && input.latestWeighInKg > 0) {
    candidates.push({ kg: input.latestWeighInKg, source: 'weighIn' });
  }
  return candidates.find((c) => c.kg >= MIN_BODYWEIGHT_KG && c.kg <= MAX_BODYWEIGHT_KG) ?? null;
}

// --- Best lifts ------------------------------------------------------------

/** A working set of a main lift, weights in the profile's unit. */
export interface StrengthSet {
  id: string;
  exerciseId: string;
  exerciseName: string;
  workoutId: string;
  weight: number;
  reps: number;
  /** The set's estimated one-rep max, as the server stored it. */
  e1rm: number;
  /** Weight added to a bodyweight exercise, when one was. */
  addedWeight?: number | null;
  /** The exercise's load type and equipment (migration 0011), when known. */
  loadType?: string | null;
  equipment?: string | null;
  performedAt: string;
}

/** A best has to be within this factor of another set to count. */
export const OUTLIER_RATIO = 1.5;
/** Sets of its own workout that back a best up, when there are other workouts. */
export const SAME_WORKOUT_BACKING = 2;

export interface BestPick {
  best: StrengthSet | null;
  /** Higher sets left out as likely typos, highest first. */
  excluded: StrengthSet[];
}

/**
 * Whether an exercise of this name is really the lift: a custom "Squat" made
 * as a bodyweight exercise is air squats, and one on a machine isn't a
 * barbell's numbers. Pull-ups are bodyweight or assisted. Unknown passes.
 */
export function fitsFamily(family: LiftFamily, loadType?: string | null, equipment?: string | null): boolean {
  if (family === 'pullup') return loadType == null || loadType === 'bodyweight' || loadType === 'assisted';
  if (loadType != null && loadType !== 'weighted') return false;
  return equipment == null || equipment === 'barbell';
}

function usable(set: StrengthSet, family: LiftFamily): boolean {
  if (!fitsFamily(family, set.loadType, set.equipment)) return false;
  if (!(set.e1rm > 0) || !Number.isFinite(set.e1rm) || !(set.weight > 0) || !(set.reps > 0)) return false;
  // A bodyweight set logged before a bodyweight was set counts only the
  // weight added: not the load moved.
  if (family === 'pullup' && set.addedWeight != null && set.weight <= set.addedWeight) return false;
  return true;
}

/**
 * The best set of one family that holds up: see OUTLIERS at the top of the
 * file. `bodyweight` is in the sets' unit, or null when unknown (then only
 * the backing-up rule applies).
 */
export function pickBest(sets: readonly StrengthSet[], family: LiftFamily, bodyweight: number | null): BestPick {
  const valid = sets.filter((s) => usable(s, family)).sort((a, b) => b.e1rm - a.e1rm);
  const impossible = (s: StrengthSet) =>
    bodyweight != null && bodyweight > 0 && s.e1rm / bodyweight > PLAUSIBLE_MAX[family];
  // Impossible sets are out first, and back nothing up.
  const excluded = valid.filter(impossible);
  const plausible = valid.filter((s) => !impossible(s));
  for (const candidate of plausible) {
    // Backed up by a set close below it from another workout, or by
    // SAME_WORKOUT_BACKING sets in its own (a big jump done for several sets
    // is real; one stray set beside lighter ones isn't). With no other
    // workout below it, one set of its own is enough. With nothing below it
    // at all, the set stands: the higher ones have already failed.
    const lower = plausible.filter((s) => s !== candidate && s.e1rm <= candidate.e1rm);
    const otherWorkouts = lower.some((s) => s.workoutId !== candidate.workoutId);
    const near = lower.filter((s) => s.e1rm * OUTLIER_RATIO >= candidate.e1rm);
    const nearOwn = near.filter((s) => s.workoutId === candidate.workoutId).length;
    const backed =
      lower.length === 0 ||
      near.some((s) => s.workoutId !== candidate.workoutId) ||
      nearOwn >= (otherWorkouts ? SAME_WORKOUT_BACKING : 1);
    if (backed) return { best: candidate, excluded };
    excluded.push(candidate);
  }
  return { best: null, excluded };
}

// --- The score -------------------------------------------------------------

export interface LiftResult {
  family: LiftFamily;
  /** The set the best came from. */
  set: StrengthSet;
  /** Best estimated one-rep max, in the profile's unit. */
  e1rm: number;
  e1rmKg: number;
  /** e1RM ÷ bodyweight; null without a bodyweight. */
  multiple: number | null;
  /** Null without a bodyweight or a DOTS table. */
  level: LevelResult | null;
  excluded: StrengthSet[];
}

export type ScoreValue =
  | { kind: 'dots'; value: number; table: DotsTable; coefficient: number }
  /** No table chosen: the total as a multiple of bodyweight. */
  | { kind: 'ratio'; value: number };

export interface StrengthScore {
  unit: 'lb' | 'kg';
  bodyweight: Bodyweight | null;
  table: DotsTable | null;
  /** Lifts with a best, in LIFT_FAMILIES order. */
  lifts: LiftResult[];
  /** Families with no usable set. */
  missing: LiftFamily[];
  /** Squat + bench + deadlift, in the profile's unit; null until all three are in. */
  total: number | null;
  totalKg: number | null;
  score: ScoreValue | null;
  /** What's stopping a score: a lift of the total, or the bodyweight. */
  blocker: 'lifts' | 'bodyweight' | null;
  /** Every set left out as a likely typo, across lifts, including lifts left with no best. */
  excluded: StrengthSet[];
}

export interface StrengthScoreInput {
  /** Working sets of the main lifts; others are ignored. */
  sets: readonly StrengthSet[];
  unit: 'lb' | 'kg';
  bodyweight: Bodyweight | null;
  table: DotsTable | null;
}

export function toKg(value: number, unit: 'lb' | 'kg'): number {
  return unit === 'lb' ? value / LB_PER_KG : value;
}

export function fromKg(kg: number, unit: 'lb' | 'kg'): number {
  return unit === 'lb' ? kg * LB_PER_KG : kg;
}

export function computeStrengthScore(input: StrengthScoreInput): StrengthScore {
  const { unit, bodyweight, table } = input;
  const bwInUnit = bodyweight ? fromKg(bodyweight.kg, unit) : null;

  const byFamily = new Map<LiftFamily, StrengthSet[]>();
  for (const s of input.sets) {
    const family = liftFamilyOf(s.exerciseName);
    if (!family) continue;
    const list = byFamily.get(family) ?? [];
    list.push(s);
    byFamily.set(family, list);
  }

  const lifts: LiftResult[] = [];
  const missing: LiftFamily[] = [];
  const allExcluded: StrengthSet[] = [];
  for (const family of LIFT_FAMILIES) {
    const { best, excluded } = pickBest(byFamily.get(family) ?? [], family, bwInUnit);
    allExcluded.push(...excluded);
    if (!best) {
      missing.push(family);
      continue;
    }
    const multiple = bwInUnit ? best.e1rm / bwInUnit : null;
    lifts.push({
      family,
      set: best,
      e1rm: best.e1rm,
      e1rmKg: toKg(best.e1rm, unit),
      multiple,
      level: multiple != null && table && bodyweight ? levelFor(multiple, levelThresholds(family, table, bodyweight.kg)) : null,
      excluded,
    });
  }

  const totalParts = TOTAL_LIFTS.map((f) => lifts.find((l) => l.family === f));
  const complete = totalParts.every((l) => l != null);
  const total = complete ? totalParts.reduce((sum, l) => sum + l!.e1rm, 0) : null;
  const totalKg = total != null ? toKg(total, unit) : null;

  let score: ScoreValue | null = null;
  if (totalKg != null && bodyweight) {
    score = table
      ? {
          kind: 'dots',
          value: dotsScore(totalKg, bodyweight.kg, table),
          table,
          coefficient: dotsCoefficient(bodyweight.kg, table),
        }
      : { kind: 'ratio', value: totalKg / bodyweight.kg };
  }

  return {
    unit,
    bodyweight,
    table,
    lifts,
    missing,
    total,
    totalKg,
    score,
    blocker: score ? null : !complete ? 'lifts' : 'bodyweight',
    excluded: allExcluded,
  };
}

// --- Words -----------------------------------------------------------------

function round1(n: number): string {
  return Number(n.toFixed(1)).toString();
}

/** "1.5×". */
export function formatMultiple(multiple: number): string {
  return `${Number(multiple.toFixed(2)).toString()}×`;
}

/** The headline number as shown: "412" for DOTS, "4.6×" for a ratio. */
export function formatScore(score: ScoreValue): string {
  return score.kind === 'dots' ? String(Math.round(score.value)) : `${round1(score.value)}×`;
}

/** What the headline number is: "DOTS points" or "your bodyweight, total". */
export function scoreLabel(score: ScoreValue): string {
  return score.kind === 'dots' ? 'DOTS points' : 'bodyweight, total';
}

/** "Log a squat and a deadlift to get your score." */
export function blockerMessage(score: StrengthScore): string | null {
  if (score.blocker === 'bodyweight') return 'Add your bodyweight in Profile to get your score.';
  if (score.blocker !== 'lifts') return null;
  const needed = TOTAL_LIFTS.filter((f) => score.missing.includes(f));
  const leftOut = needed.filter((f) => wasLeftOut(score, f));
  if (leftOut.length > 0) {
    return `Your ${listOf(leftOut)} sets look like typos. Check them below, and your bodyweight.`;
  }
  return `Log a ${listOf(needed)} to get your score.`;
}

/** "squat, bench press and deadlift". */
function listOf(families: readonly LiftFamily[]): string {
  const names = families.map((f) => FAMILY_LABEL[f].toLowerCase());
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** A lift with sets logged, every one of them left out as a likely typo. */
export function wasLeftOut(score: StrengthScore, family: LiftFamily): boolean {
  return score.missing.includes(family) && score.excluded.some((s) => liftFamilyOf(s.exerciseName) === family);
}

/** How the score was worked out, in plain lines, for the detail screen. */
export function explainScore(score: StrengthScore): string[] {
  const { unit } = score;
  const lines = [
    'Each lift is your best estimated one-rep max from all your history, imported workouts included.',
  ];
  if (score.total != null) {
    const parts = TOTAL_LIFTS.map((f) => {
      const lift = score.lifts.find((l) => l.family === f)!;
      return `${FAMILY_LABEL[f].toLowerCase()} ${round1(lift.e1rm)}`;
    });
    const kg = unit === 'kg' ? '' : ` (${round1(score.totalKg!)} kg)`;
    lines.push(`Total: ${parts.join(' + ')} = ${round1(score.total)} ${unit}${kg}.`);
  } else {
    lines.push('Total: squat + bench press + deadlift, once all three are logged.');
  }
  if (score.bodyweight) {
    const shown = fromKg(score.bodyweight.kg, unit);
    lines.push(
      `Bodyweight: ${round1(shown)} ${unit}, ${score.bodyweight.source === 'profile' ? 'from your profile' : 'your latest weigh-in'}.`,
    );
  } else {
    lines.push('Bodyweight: not set yet.');
  }
  if (score.score?.kind === 'dots') {
    lines.push(
      `DOTS, ${score.score.table === 'men' ? 'men’s' : 'women’s'} table: total in kg × ${score.score.coefficient.toFixed(4)} (the coefficient for your bodyweight) = ${Math.round(score.score.value)} points.`,
    );
    lines.push('DOTS is a public formula used in powerlifting to compare totals across bodyweights.');
  } else if (score.score?.kind === 'ratio') {
    lines.push(`Without a DOTS table: total ÷ bodyweight = ${round1(score.score.value)}×.`);
  } else if (!score.table) {
    lines.push('Choose a DOTS table to be scored in DOTS points; until then the score is total ÷ bodyweight.');
  }
  lines.push(
    score.table
      ? 'Levels compare each lift with your bodyweight. They are rough guides, not a test result.'
      : 'Lifts show bodyweight multiples. Choose a DOTS table to see rough levels too.',
  );
  return lines;
}

// --- The table choice, as kept on the phone --------------------------------

/** 'none' is "leave it out", chosen: the screen stops asking. */
export type TableChoice = DotsTable | 'none';

export function strengthTableKey(userId: string): string {
  return `strength-table:${userId}`;
}

export function parseTableChoice(raw: string | null): TableChoice | null {
  return raw === 'men' || raw === 'women' || raw === 'none' ? raw : null;
}
