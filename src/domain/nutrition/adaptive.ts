/**
 * Adaptive calorie goals: what the diary and the scale say you really burn,
 * and the weekly check-in that suggests a goal from it. Pure, no I/O.
 *
 * The idea is energy balance. Over the last four weeks, the food you logged
 * minus the energy that went into (or came out of) your body tissue is what
 * you burned. A kilogram of tissue is about 7,700 kcal (KCAL_PER_KG_CHANGE,
 * the same figure the calculator uses), so
 *
 *   burned a day ≈ average logged intake − (weight change a day × 7,700).
 *
 * The weight change is the slope of a trend line fitted through the
 * window's weigh-ins (least squares, with one pass that drops weigh-ins far
 * off the line, such as a typo). A single heavy morning after a salty
 * dinner moves the line very little, so water swings mostly wash out. The
 * smoothed trend on the Weight screen (weightTrend) is for looking at; it
 * lags about nine days behind a real change, which would make the first
 * few weeks of a diet look slower than they are, so the estimate uses the
 * line instead.
 *
 * Thin data is blended, not trusted: with fewer logged days or weigh-ins
 * than FULL_*, the estimate leans on last week's estimate (or, the first
 * time, the calculator's), and it never moves more than
 * MAX_EXPENDITURE_STEP_KCAL from it in one week. Below MIN_* there is no
 * suggestion at all. A result outside what a body plausibly burns usually
 * means meals went unlogged, and is not used.
 *
 * The suggested goal aims at the person's chosen weekly rate, with the
 * guardrails the rest of the diary has (goals.ts, goalForm.ts):
 *   - Nobody under 18 is given a deficit. Without a birth year the age is
 *     unknown, and the same rule applies. The suggestion never goes below
 *     what they burn.
 *   - Never below the calorie floor (CALORIE_FLOOR: 1,200 kcal, or 1,500
 *     for men). The calculator only warns there; a suggestion the app makes
 *     on its own stops at it.
 *   - Loss at most 1% of bodyweight a week, gain at most 0.5%, and never
 *     more than MAX_WEEKLY_CHANGE_KG either way.
 * Every suggestion comes with plain lines saying how it was worked out
 * (explainCheckin), and nothing changes until the person accepts it.
 */

import { addDays, daysBetween } from '../stats';

import { energyIn } from './nutrients';
import { weightIn, type WeightUnit } from './body';
import { DEFAULT_MACRO_PERCENT, MAX_GOAL_KCAL } from './goalForm';
import {
  ADULT_AGE,
  ageFromBirthYear,
  CALORIE_FLOOR,
  calorieGoal,
  KCAL_PER_KG_CHANGE,
  macrosFromPercent,
  MAX_WEEKLY_CHANGE_KG,
  percentFromMacros,
  type ActivityLevel,
  type MacroGrams,
  type SexForCalculator,
} from './goals';
import { validWeighInKg, type WeighIn } from './settings';
import type { NutritionGoal } from './totals';

// --- Constants -------------------------------------------------------------------

/** How far back the estimate looks: four weeks. */
export const WINDOW_DAYS = 28;

/** Below these there is no suggestion. */
export const MIN_LOGGED_DAYS = 10;
export const MIN_WEIGH_INS = 4;
export const MIN_WEIGH_IN_SPAN_DAYS = 10;

/** At these the data counts in full; between the two, it is blended with the earlier estimate. */
export const FULL_LOGGED_DAYS = 21;
export const FULL_WEIGH_INS = 10;
export const FULL_WEIGH_IN_SPAN_DAYS = 21;

/**
 * A day counts as logged when it is marked complete, or has at least this
 * much logged. Fewer calories than that is usually a day with meals missing,
 * and counting it would make you look like you burn less than you do.
 */
export const MIN_COUNTED_DAY_KCAL = 800;
/** A day's total is taken as at most this much, so one mistyped entry can't swing the average. */
export const MAX_COUNTED_DAY_KCAL = 10_000;

/** The most the estimate moves in one check-in. */
export const MAX_EXPENDITURE_STEP_KCAL = 250;
/** An earlier estimate older than this isn't used as a starting point. */
export const PREVIOUS_ESTIMATE_MAX_AGE_DAYS = 42;

/** What a body plausibly burns in a day; outside it, the log and the scale don't agree. */
export const MIN_PLAUSIBLE_KCAL = 1000;
export const MAX_PLAUSIBLE_KCAL = 6000;

/** The fastest weekly loss and gain suggested, as a share of bodyweight. */
export const MAX_LOSS_SHARE_PER_WEEK = 0.01;
export const MAX_GAIN_SHARE_PER_WEEK = 0.005;

/** A weigh-in this far off the line (or 3% of it, whichever is more) is left out. */
export const OUTLIER_KG = 2.5;
export const OUTLIER_SHARE = 0.03;

/** The largest weekly trend the check-in history keeps (the database's bound). */
export const MAX_STORED_TREND_KG = 10;

/** A suggestion closer than this to the current goal is "no change". */
export const MIN_CHANGE_KCAL = 20;

const round10 = (n: number) => Math.round(n / 10) * 10;
const ceil10 = (n: number) => Math.ceil(n / 10) * 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

// --- Inputs and result ------------------------------------------------------------

export interface IntakeDay {
  /** Local date, YYYY-MM-DD. */
  day: string;
  /** Everything logged that day. */
  kcal: number;
  /** Marked complete in the diary. */
  complete: boolean;
  /** Logged exercise that day (src/domain/exercise.ts). */
  exerciseKcal: number;
}

export interface AdaptiveSettings {
  heightCm: number | null;
  birthYear: number | null;
  sex: SexForCalculator | null;
  activity: ActivityLevel | null;
  /** The chosen rate, kg a week: negative to lose. Null is maintain. */
  weeklyChangeKg: number | null;
  goalWeightKg: number | null;
  /** The diary adds logged exercise to the day's budget. */
  addExercise: boolean;
}

export interface AdaptiveInput {
  /** Local date, YYYY-MM-DD. Today's food is still being logged, so the window ends yesterday. */
  today: string;
  /** The diary's days in (at least) the window. Days missing here weren't logged. */
  days: readonly IntakeDay[];
  weighIns: readonly WeighIn[];
  settings: AdaptiveSettings;
  /** The goal in force today. */
  currentGoal: NutritionGoal | null;
  /** The latest earlier check-in's estimate, to start from and move at most a step. */
  previous: { checkinOn: string; expenditureKcal: number } | null;
}

export type AdaptiveNote =
  /** Data below FULL_*: blended with the earlier estimate. */
  | 'blended'
  /** The estimate moved the most it may in a week. */
  | 'step_capped'
  /** Logged exercise taken out, since the diary adds it back on the day. */
  | 'exercise_added_back'
  /** Under 18: no deficit. */
  | 'no_loss_under_18'
  /** No birth year: no deficit, until there is one. */
  | 'no_loss_age_unknown'
  /** The goal weight is reached: aims to maintain. */
  | 'goal_weight_reached'
  /** The chosen rate is faster than the cap: slowed. */
  | 'rate_capped'
  /** The target stopped at the calorie floor. */
  | 'floor'
  /** Weigh-ins far off the line were left out. */
  | 'outliers_dropped';

export type AdaptiveStatus = 'suggestion' | 'not_enough_data' | 'inconsistent';

export interface AdaptiveResult {
  status: AdaptiveStatus;
  /** First and last day of food counted. */
  from: string;
  to: string;
  /** Days that counted, and how many weigh-ins (outliers left out) over how many days. */
  loggedDays: number;
  weighIns: number;
  weighInSpanDays: number;
  /** Average over the days that counted; null with none. */
  avgIntakeKcal: number | null;
  /** The trend line's slope, kg a week; null without enough weigh-ins. */
  trendKgPerWeek: number | null;
  /** The trend line's value today. */
  trendKg: number | null;
  /** What the diary and the scale alone say you burn. */
  dataExpenditureKcal: number | null;
  /** What the calculator says, when its inputs are set. */
  formulaKcal: number | null;
  /** Where the estimate started from: last check-in, or the calculator. */
  prior: { kind: 'previous' | 'formula'; kcal: number } | null;
  /** 0 to 1: how far the data counts against the prior. */
  confidence: number;
  /** The estimate a suggestion is built on, rounded to 10. */
  expenditureKcal: number | null;
  /** Average logged exercise on the counted days. */
  avgExerciseKcal: number;
  /** The rate chosen, and the rate aimed for after the guardrails. */
  chosenRateKg: number;
  rateKg: number;
  floorKcal: number;
  /** The suggested daily goal, before exercise is added back. */
  suggestedKcal: number | null;
  /** The goal today, for comparison. */
  currentKcal: number | null;
  /** The suggestion is within MIN_CHANGE_KCAL of the current goal. */
  unchanged: boolean;
  /** The goal to save if the suggestion is accepted, starting today. */
  goal: NutritionGoal | null;
  notes: AdaptiveNote[];
}

// --- Pieces -----------------------------------------------------------------------

function dayNumber(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

/** Least squares through points; null when they don't span any time. */
function fitLine(points: readonly { x: number; y: number }[]): { slope: number; intercept: number } | null {
  if (points.length < 2) return null;
  const mx = points.reduce((a, p) => a + p.x, 0) / points.length;
  const my = points.reduce((a, p) => a + p.y, 0) / points.length;
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.x - mx) * (p.y - my);
    den += (p.x - mx) ** 2;
  }
  if (!(den > 0)) return null;
  const slope = num / den;
  return { slope, intercept: my - slope * mx };
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/**
 * A line that a few wild points can't pull (Theil–Sen: the median of the
 * slopes between every pair, through the median point), for finding them.
 */
function robustLine(points: readonly { x: number; y: number }[]): { slope: number; intercept: number } | null {
  const slopes: number[] = [];
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      if (points[j].x !== points[i].x) slopes.push((points[j].y - points[i].y) / (points[j].x - points[i].x));
    }
  }
  if (slopes.length === 0) return null;
  const slope = median(slopes);
  return { slope, intercept: median(points.map((p) => p.y - slope * p.x)) };
}

export interface WeightLine {
  /** kg a day. */
  slopePerDay: number;
  /** The line's value today. */
  kgToday: number;
  /** Weigh-ins used, outliers left out. */
  count: number;
  spanDays: number;
  /** The first weigh-in kept. */
  firstDay: string;
  dropped: number;
}

/**
 * The trend line through the weigh-ins from `from` to `today`: least
 * squares, one weigh-in a day (the last one given for a day wins). With
 * five or more, a weigh-in further than OUTLIER_KG (or OUTLIER_SHARE of the
 * weight, whichever is more) from a robust line through them all is
 * dropped first, as long as enough are left. Null with fewer than two
 * weigh-ins on different days.
 */
export function weightLine(weighIns: readonly WeighIn[], from: string, today: string): WeightLine | null {
  const end = dayNumber(today);
  const start = dayNumber(from);
  const byDay = new Map<string, number>();
  for (const w of weighIns) {
    if (!validWeighInKg(w.kg) || !/^\d{4}-\d{2}-\d{2}$/.test(w.measuredOn)) continue;
    const x = dayNumber(w.measuredOn);
    if (x < start || x > end) continue;
    byDay.set(w.measuredOn, w.kg);
  }
  let points = [...byDay.entries()].map(([day, kg]) => ({ x: dayNumber(day) - end, y: kg }));
  let line = fitLine(points);
  if (!line) return null;
  let dropped = 0;
  const fit = points.length >= MIN_WEIGH_INS + 1 ? robustLine(points) : null;
  if (fit) {
    const kept = points.filter((p) => Math.abs(p.y - (fit.intercept + fit.slope * p.x)) <= Math.max(OUTLIER_KG, OUTLIER_SHARE * p.y));
    const refit = kept.length >= MIN_WEIGH_INS && kept.length < points.length ? fitLine(kept) : null;
    if (refit) {
      dropped = points.length - kept.length;
      points = kept;
      line = refit;
    }
  }
  const xs = points.map((p) => p.x);
  return {
    slopePerDay: line.slope,
    kgToday: line.intercept,
    count: points.length,
    spanDays: Math.max(...xs) - Math.min(...xs),
    firstDay: addDays(today, Math.min(...xs)),
    dropped,
  };
}

/** Whether a day's food counts toward the average. */
export function countsAsLogged(day: Pick<IntakeDay, 'kcal' | 'complete'>): boolean {
  return Number.isFinite(day.kcal) && day.kcal >= 0 && (day.complete || day.kcal >= MIN_COUNTED_DAY_KCAL);
}

/** Under 18, or of unknown age: no deficit. The lower age is used, as on the goal screen. */
export function noDeficitReason(birthYear: number | null, today: string): 'under_18' | 'age_unknown' | null {
  if (birthYear == null || !Number.isInteger(birthYear)) return 'age_unknown';
  return ageFromBirthYear(birthYear, today, true) < ADULT_AGE ? 'under_18' : null;
}

/**
 * The weekly rate to aim for: the one chosen, with the guardrails. Returns
 * the rate in kg a week and the notes on why it differs.
 */
export function safeRate(
  chosenKg: number | null,
  ctx: { birthYear: number | null; today: string; weightKg: number | null; goalWeightKg: number | null },
): { rateKg: number; notes: AdaptiveNote[] } {
  const notes: AdaptiveNote[] = [];
  let rate = chosenKg != null && Number.isFinite(chosenKg) ? chosenKg : 0;
  if (rate < 0) {
    const reason = noDeficitReason(ctx.birthYear, ctx.today);
    if (reason) {
      notes.push(reason === 'under_18' ? 'no_loss_under_18' : 'no_loss_age_unknown');
      rate = 0;
    }
  }
  const w = ctx.weightKg;
  if (rate !== 0 && w != null && ctx.goalWeightKg != null) {
    if ((rate < 0 && w <= ctx.goalWeightKg) || (rate > 0 && w >= ctx.goalWeightKg)) {
      notes.push('goal_weight_reached');
      rate = 0;
    }
  }
  if (rate !== 0) {
    const share = rate < 0 ? MAX_LOSS_SHARE_PER_WEEK : MAX_GAIN_SHARE_PER_WEEK;
    const cap = Math.min(MAX_WEEKLY_CHANGE_KG, w != null ? share * w : MAX_WEEKLY_CHANGE_KG);
    if (Math.abs(rate) > cap + 1e-9) {
      notes.push('rate_capped');
      rate = Math.sign(rate) * Math.floor(cap * 100) / 100;
    }
  }
  return { rateKg: round2(rate) || 0, notes };
}

export type NullableMacros = { [K in keyof MacroGrams]: number | null };

/**
 * Macros for a new calorie goal, by the rules the goal already follows. Set
 * as percentages: the same percentages. Set as grams: protein stays as it
 * is, and carbs and fat scale to make up the rest. With no goal yet, the
 * goal screen's starting split.
 */
export function macrosFor(kcal: number, current: NutritionGoal | null): NullableMacros {
  if (!current) return macrosFromPercent(kcal, DEFAULT_MACRO_PERCENT)!;
  const { proteinG, carbsG, fatG } = current;
  if (proteinG == null || carbsG == null || fatG == null) {
    // Some or none set: leave them as they are.
    return { proteinG, carbsG, fatG };
  }
  if (current.macroMode === 'grams') {
    const rest = carbsG * 4 + fatG * 9;
    const left = kcal - proteinG * 4;
    if (!(rest > 0) || !(left > 0)) return { proteinG, carbsG, fatG };
    const f = left / rest;
    return { proteinG, carbsG: Math.round(carbsG * f), fatG: Math.round(fatG * f) };
  }
  const pct = percentFromMacros({ proteinG, carbsG, fatG }) ?? DEFAULT_MACRO_PERCENT;
  return macrosFromPercent(kcal, pct) ?? { proteinG, carbsG, fatG };
}

// --- The estimate -----------------------------------------------------------------

/** The estimate and the suggestion for a check-in today. */
export function adaptiveEstimate(input: AdaptiveInput): AdaptiveResult {
  const { today, settings, currentGoal } = input;
  const notes: AdaptiveNote[] = [];
  const windowStart = addDays(today, -WINDOW_DAYS);
  const to = addDays(today, -1);

  // Weight: the line through the window's weigh-ins, today's morning included.
  const line = weightLine(input.weighIns, windowStart, today);
  if (line && line.dropped > 0) notes.push('outliers_dropped');
  const weighIns = line?.count ?? 0;
  const spanDays = line?.spanDays ?? 0;
  const weightOk = line != null && weighIns >= MIN_WEIGH_INS && spanDays >= MIN_WEIGH_IN_SPAN_DAYS;
  const trendKg = line ? Math.round(line.kgToday * 100) / 100 : null;

  // Food: from the first weigh-in in the window (so the scale covers it) to yesterday.
  const from = weightOk && line.firstDay > windowStart ? line.firstDay : windowStart;
  const byDay = new Map<string, IntakeDay>();
  for (const d of input.days) if (d.day >= from && d.day <= to) byDay.set(d.day, d);
  const counted = [...byDay.values()].filter(countsAsLogged);
  const loggedDays = counted.length;
  const avgIntake = loggedDays > 0
    ? counted.reduce((a, d) => a + Math.min(MAX_COUNTED_DAY_KCAL, d.kcal), 0) / loggedDays
    : null;
  const avgExercise = loggedDays > 0
    ? counted.reduce((a, d) => a + (Number.isFinite(d.exerciseKcal) && d.exerciseKcal > 0 ? d.exerciseKcal : 0), 0) / loggedDays
    : 0;

  // The calculator, for a first starting point and the plausible range.
  const weightForFormula = trendKg ?? latestKg(input.weighIns, today);
  const formula =
    weightForFormula != null && settings.heightCm != null && settings.birthYear != null && settings.activity != null
      ? calorieGoal({
          weightKg: weightForFormula,
          heightCm: settings.heightCm,
          birthYear: settings.birthYear,
          sex: settings.sex,
          activity: settings.activity,
          weeklyChangeKg: 0,
          today,
        })
      : null;
  const formulaKcal = formula?.maintenance ?? null;

  const prev = input.previous;
  const prevAge = prev ? daysBetween(prev.checkinOn, today) : Infinity;
  const prior: AdaptiveResult['prior'] =
    prev && prevAge > 0 && prevAge <= PREVIOUS_ESTIMATE_MAX_AGE_DAYS && Number.isFinite(prev.expenditureKcal) && prev.expenditureKcal > 0
      ? { kind: 'previous', kcal: prev.expenditureKcal }
      : formulaKcal != null && formulaKcal >= MIN_PLAUSIBLE_KCAL
        ? { kind: 'formula', kcal: formulaKcal }
        : null;

  const floorKcal = CALORIE_FLOOR[settings.sex ?? 'unspecified'];
  const currentKcal = currentGoal?.kcal ?? null;
  const trendKgPerWeek = line && weightOk ? round2(line.slopePerDay * 7) : null;
  const base: AdaptiveResult = {
    status: 'not_enough_data',
    from,
    to,
    loggedDays,
    weighIns,
    weighInSpanDays: spanDays,
    avgIntakeKcal: avgIntake == null ? null : round10(avgIntake),
    trendKgPerWeek,
    trendKg,
    dataExpenditureKcal: null,
    formulaKcal,
    prior,
    confidence: 0,
    expenditureKcal: null,
    avgExerciseKcal: Math.round(avgExercise),
    chosenRateKg: settings.weeklyChangeKg ?? 0,
    rateKg: 0,
    floorKcal,
    suggestedKcal: null,
    currentKcal,
    unchanged: false,
    goal: null,
    notes,
  };

  if (!weightOk || loggedDays < MIN_LOGGED_DAYS || avgIntake == null || !line) return base;

  const data = avgIntake - line.slopePerDay * KCAL_PER_KG_CHANGE;
  const lowest = Math.max(MIN_PLAUSIBLE_KCAL, formula ? formula.resting * 0.85 : 0);
  if (!(data >= lowest && data <= MAX_PLAUSIBLE_KCAL)) {
    return { ...base, status: 'inconsistent', dataExpenditureKcal: Math.round(data) };
  }

  const confidence = Math.min(
    1,
    loggedDays / FULL_LOGGED_DAYS,
    weighIns / FULL_WEIGH_INS,
    spanDays / FULL_WEIGH_IN_SPAN_DAYS,
  );
  let estimate = data;
  if (prior) {
    if (confidence < 1) {
      estimate = confidence * data + (1 - confidence) * prior.kcal;
      notes.push('blended');
    }
    if (Math.abs(estimate - prior.kcal) > MAX_EXPENDITURE_STEP_KCAL) {
      estimate = prior.kcal + Math.sign(estimate - prior.kcal) * MAX_EXPENDITURE_STEP_KCAL;
      notes.push('step_capped');
    }
  }
  const expenditure = round10(Math.min(MAX_PLAUSIBLE_KCAL, Math.max(MIN_PLAUSIBLE_KCAL, estimate)));

  // Logged exercise comes back on the day it happens, so the goal leaves it out.
  const exerciseOut = settings.addExercise ? avgExercise : 0;
  if (exerciseOut >= 10) notes.push('exercise_added_back');
  const baseline = expenditure - exerciseOut;

  const rate = safeRate(settings.weeklyChangeKg, {
    birthYear: settings.birthYear,
    today,
    weightKg: trendKg,
    goalWeightKg: settings.goalWeightKg,
  });
  notes.push(...rate.notes);

  let target = round10(baseline + (rate.rateKg * KCAL_PER_KG_CHANGE) / 7);
  if (target < floorKcal) {
    target = floorKcal;
    if (rate.rateKg < 0) notes.push('floor');
  }
  // No deficit when the rules say so, rounding included.
  if (rate.rateKg >= 0 && noDeficitReason(settings.birthYear, today) && target < baseline) target = ceil10(baseline);
  target = Math.min(MAX_GOAL_KCAL, target);

  const unchanged = currentKcal != null && Math.abs(target - currentKcal) < MIN_CHANGE_KCAL;
  const goal: NutritionGoal = {
    startsOn: today,
    kcal: target,
    ...macrosFor(target, currentGoal),
    targets: { ...(currentGoal?.targets ?? {}) },
    mealSplit: currentGoal?.mealSplit ? [...currentGoal.mealSplit] : null,
    macroMode: currentGoal?.macroMode ?? 'percent',
  };

  return {
    ...base,
    status: 'suggestion',
    dataExpenditureKcal: Math.round(data),
    confidence: Math.round(confidence * 100) / 100,
    expenditureKcal: expenditure,
    rateKg: rate.rateKg,
    suggestedKcal: target,
    unchanged,
    goal,
    notes,
  };
}

function latestKg(weighIns: readonly WeighIn[], today: string): number | null {
  let best: WeighIn | null = null;
  for (const w of weighIns) {
    if (!validWeighInKg(w.kg) || w.measuredOn > today) continue;
    if (best == null || w.measuredOn > best.measuredOn) best = w;
  }
  return best?.kg ?? null;
}

// --- In words -----------------------------------------------------------------------

export interface Units {
  weightUnit: WeightUnit;
  energyUnit: 'kcal' | 'kj';
}

function energy(kcal: number, unit: 'kcal' | 'kj'): string {
  // kJ to the nearest 10 too, so a rounded estimate doesn't read as exact.
  const n = unit === 'kj' ? round10(energyIn(kcal, 'kj')) : Math.round(kcal);
  return `${n.toLocaleString('en-US')} ${unit === 'kj' ? 'kJ' : 'kcal'}`;
}

/** "0.3 kg", "0.7 lb", always positive. Small changes keep two decimals in kg. */
function amount(kg: number, unit: WeightUnit): string {
  const a = Math.abs(kg);
  if (unit === 'lb') return `${weightIn(a, 'lb')} lb`;
  return `${a < 0.1 ? Math.round(a * 100) / 100 : Math.round(a * 10) / 10} kg`;
}

function aimWords(rateKg: number, unit: WeightUnit): string {
  if (rateKg === 0) return 'To keep your weight where it is';
  return `To ${rateKg < 0 ? 'lose' : 'gain'} ${amount(rateKg, unit)} a week`;
}

/**
 * The check-in in plain lines, in the person's units: what was logged, what
 * the scale did, what that says you burn, and what to eat for the rate
 * chosen, with a line for each guardrail that changed it.
 */
export function explainCheckin(r: AdaptiveResult, units: Units): string[] {
  const { weightUnit: wu, energyUnit: eu } = units;
  const lines: string[] = [];

  if (r.status === 'not_enough_data') {
    const need: string[] = [];
    if (r.loggedDays < MIN_LOGGED_DAYS) need.push(`log your food on at least ${MIN_LOGGED_DAYS} days (${r.loggedDays} so far)`);
    if (r.weighIns < MIN_WEIGH_INS || r.weighInSpanDays < MIN_WEIGH_IN_SPAN_DAYS) {
      need.push(`weigh in at least ${MIN_WEIGH_INS} times across ${MIN_WEIGH_IN_SPAN_DAYS} days or more (${r.weighIns} so far)`);
    }
    lines.push(`Not enough to go on yet. Over the last ${WINDOW_DAYS / 7} weeks, ${need.join(' and ')}.`);
    lines.push(`Days with less than ${energy(MIN_COUNTED_DAY_KCAL, eu)} logged only count once you mark them complete.`);
    lines.push('Your goal stays as it is.');
    return lines;
  }

  if (r.status === 'inconsistent') {
    lines.push(
      'Your food log and your weight don’t add up this time, which usually means some meals or drinks weren’t logged.',
    );
    lines.push('Your goal stays as it is. Logging everything for a week or two sorts it out.');
    return lines;
  }

  const t = r.trendKgPerWeek ?? 0;
  const moved =
    Math.abs(t) < 0.05
      ? 'your trend weight held steady'
      : `your trend weight ${t < 0 ? 'fell' : 'rose'} ${amount(t, wu)} a week`;
  lines.push(
    `You averaged ${energy(r.avgIntakeKcal ?? 0, eu)} on ${r.loggedDays} logged days and ${moved}, so you’re burning about ${energy(r.expenditureKcal ?? 0, eu)} a day.`,
  );
  if (r.notes.includes('blended') && r.prior) {
    lines.push(
      `That leans partly on ${r.prior.kind === 'previous' ? 'last check-in’s estimate' : 'the estimate from your height, age and activity'} (${energy(r.prior.kcal, eu)}), since there are only ${r.loggedDays} logged days and ${r.weighIns} weigh-ins to go on.`,
    );
  }
  if (r.notes.includes('step_capped')) {
    lines.push(`It moves at most ${energy(MAX_EXPENDITURE_STEP_KCAL, eu)} a week, so it changes gradually.`);
  }
  if (r.notes.includes('outliers_dropped')) {
    lines.push('A weigh-in far off the rest was left out.');
  }
  if (r.notes.includes('exercise_added_back')) {
    lines.push(
      `About ${energy(r.avgExerciseKcal, eu)} a day of that is logged exercise, which the diary adds back on the days you do it.`,
    );
  }
  if (r.notes.includes('no_loss_under_18')) {
    lines.push('Weight-loss goals are for adults, so this aims to keep your weight steady.');
  } else if (r.notes.includes('no_loss_age_unknown')) {
    lines.push('Weight-loss goals are for adults. Add your birth year on the Goals screen for a weight-loss target.');
  }
  if (r.notes.includes('goal_weight_reached')) {
    lines.push('You’ve reached your goal weight, so this aims to keep it.');
  }
  if (r.notes.includes('rate_capped')) {
    const share = r.chosenRateKg < 0 ? '1%' : '0.5%';
    lines.push(
      `${amount(r.chosenRateKg, wu)} a week is more than ${share} of your weight, so this aims for ${amount(r.rateKg, wu)}.`,
    );
  }
  const exercise = r.notes.includes('exercise_added_back') ? ', plus your logged exercise' : '';
  lines.push(`${aimWords(r.rateKg, wu)}, eat about ${energy(r.suggestedKcal ?? 0, eu)} a day${exercise}.`);
  if (r.notes.includes('floor')) {
    lines.push(`That’s as low as the app suggests (${energy(r.floorKcal, eu)}), so you may lose a little slower than that.`);
  }
  return lines;
}

// --- The weekly check-in ------------------------------------------------------------

/** Weekdays as Date.getDay() numbers them: 0 is Sunday. */
export type CheckinWeekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const DEFAULT_CHECKIN_WEEKDAY: CheckinWeekday = 1;

export function weekdayOf(day: string): CheckinWeekday {
  return new Date(dayNumber(day) * 86_400_000).getUTCDay() as CheckinWeekday;
}

/** This week's check-in date: the latest day on or before `today` that falls on `weekday`. */
export function checkinDayFor(today: string, weekday: CheckinWeekday): string {
  const back = (weekdayOf(today) - checkinWeekday(weekday) + 7) % 7;
  return addDays(today, -back);
}

export type CheckinDecision = 'accepted' | 'kept';

/** A check-in as stored (migration 0066). */
export interface CalorieCheckin {
  /** Local date the check-in was answered. */
  checkinOn: string;
  decision: CheckinDecision;
  status: AdaptiveStatus;
  previousKcal: number | null;
  suggestedKcal: number | null;
  expenditureKcal: number | null;
  avgIntakeKcal: number | null;
  trendKgPerWeek: number | null;
  loggedDays: number;
  weighIns: number;
  rateKg: number;
  confidence: number;
  notes: AdaptiveNote[];
  /** The lines shown, as shown. */
  explanation: string;
}

/** A stored weekday, or Monday for anything else (a missing or out-of-range value). */
export function checkinWeekday(value: unknown): CheckinWeekday {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 6
    ? (value as CheckinWeekday)
    : DEFAULT_CHECKIN_WEEKDAY;
}

/**
 * Whether the check-in card shows today: from the chosen weekday until it is
 * answered, for the rest of that week, and at most once a week. An answer on
 * or after this week's day closes it, and so does any answer in the last six
 * days, so moving the check-in day later can't bring a second one (and a
 * second step in the estimate) in the same week.
 */
export function checkinDue(today: string, weekday: CheckinWeekday, history: readonly Pick<CalorieCheckin, 'checkinOn'>[]): boolean {
  const day = checkinDayFor(today, checkinWeekday(weekday));
  return !history.some((c) => {
    if (c.checkinOn > today) return false;
    return c.checkinOn >= day || daysBetween(c.checkinOn, today) < 7;
  });
}

/** The latest check-in before today with an estimate, to start the next one from. */
export function previousEstimate(
  history: readonly Pick<CalorieCheckin, 'checkinOn' | 'expenditureKcal'>[],
  today: string,
): { checkinOn: string; expenditureKcal: number } | null {
  let best: { checkinOn: string; expenditureKcal: number } | null = null;
  for (const c of history) {
    if (c.checkinOn >= today || c.expenditureKcal == null) continue;
    if (best == null || c.checkinOn > best.checkinOn) best = { checkinOn: c.checkinOn, expenditureKcal: c.expenditureKcal };
  }
  return best;
}

/** What to store for a check-in answered today. */
export function checkinRecord(r: AdaptiveResult, decision: CheckinDecision, today: string, explanation: readonly string[]): CalorieCheckin {
  return {
    checkinOn: today,
    // Nothing to accept without a suggestion.
    decision: r.status === 'suggestion' ? decision : 'kept',
    status: r.status,
    previousKcal: r.currentKcal,
    suggestedKcal: r.suggestedKcal,
    // Without a suggestion the slope can be anything (a typo among four weigh-ins); it isn't kept then.
    trendKgPerWeek:
      r.status === 'suggestion' && r.trendKgPerWeek != null && Math.abs(r.trendKgPerWeek) <= MAX_STORED_TREND_KG ? r.trendKgPerWeek : null,
    expenditureKcal: r.expenditureKcal,
    avgIntakeKcal: r.avgIntakeKcal,
    loggedDays: Math.min(366, r.loggedDays),
    weighIns: Math.min(366, r.weighIns),
    rateKg: r.rateKg,
    confidence: r.confidence,
    notes: [...r.notes],
    explanation: explanation.join('\n').slice(0, 2000),
  };
}

/**
 * One line for a past check-in: "Accepted 2,230 kcal (was 2,400 kcal).
 * Burning about 2,780 kcal", "Kept 2,400 kcal (suggested 2,230 kcal)",
 * "No suggestion: not enough logged yet".
 */
export function checkinHistoryLine(c: CalorieCheckin, energyWords: (kcal: number) => string): string {
  if (c.status === 'not_enough_data') return 'No suggestion: not enough logged yet';
  if (c.status === 'inconsistent') return 'No suggestion: the log and the scale didn’t add up';
  const burned = c.expenditureKcal != null ? `. Burning about ${energyWords(c.expenditureKcal)}` : '';
  if (c.decision === 'accepted' && c.suggestedKcal != null) {
    const was = c.previousKcal != null ? ` (was ${energyWords(c.previousKcal)})` : '';
    return `Accepted ${energyWords(c.suggestedKcal)}${was}${burned}`;
  }
  const kept = c.previousKcal != null ? `Kept ${energyWords(c.previousKcal)}` : 'Kept your goal';
  const suggested = c.suggestedKcal != null ? ` (suggested ${energyWords(c.suggestedKcal)})` : '';
  return `${kept}${suggested}${burned}`;
}

/** The intake days for the estimate, from the diary's day totals and the days marked complete. */
export function intakeDays(
  totals: ReadonlyMap<string, number>,
  completeDays: ReadonlySet<string>,
  exerciseFor: (day: string) => number,
  from: string,
  to: string,
): IntakeDay[] {
  const out: IntakeDay[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const kcal = totals.get(day);
    const complete = completeDays.has(day);
    if (kcal == null && !complete) continue;
    out.push({ day, kcal: Math.max(0, kcal ?? 0), complete, exerciseKcal: Math.max(0, exerciseFor(day)) });
  }
  return out;
}
