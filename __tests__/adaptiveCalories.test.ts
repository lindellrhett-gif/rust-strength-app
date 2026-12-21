import {
  adaptiveEstimate,
  checkinDayFor,
  checkinDue,
  checkinHistoryLine,
  checkinRecord,
  countsAsLogged,
  explainCheckin,
  intakeDays,
  macrosFor,
  MAX_EXPENDITURE_STEP_KCAL,
  noDeficitReason,
  previousEstimate,
  safeRate,
  weekdayOf,
  weightLine,
  type AdaptiveInput,
  type AdaptiveSettings,
  type IntakeDay,
} from '../src/domain/nutrition/adaptive';
import { LB_PER_KG } from '../src/domain/nutrition/body';
import type { WeighIn } from '../src/domain/nutrition/settings';
import type { NutritionGoal } from '../src/domain/nutrition/totals';
import { addDays } from '../src/domain/stats';

const TODAY = '2026-12-21'; // a Monday

const ADULT: AdaptiveSettings = {
  heightCm: 180,
  birthYear: 1990,
  sex: 'male',
  activity: 'moderate',
  weeklyChangeKg: -0.5,
  goalWeightKg: null,
  addExercise: false,
};

const goal = (kcal: number, extra: Partial<NutritionGoal> = {}): NutritionGoal => ({
  startsOn: '2026-11-01',
  kcal,
  proteinG: 150,
  carbsG: 300,
  fatG: 80,
  targets: { fiberG: 30 },
  mealSplit: null,
  macroMode: 'percent',
  ...extra,
});

/** `n` days of food ending yesterday, `kcal` each (or from a function of the day index, oldest first). */
function days(n: number, kcal: number | ((i: number) => number), extra: Partial<IntakeDay> = {}): IntakeDay[] {
  return Array.from({ length: n }, (_, i) => ({
    day: addDays(TODAY, -n + i),
    kcal: typeof kcal === 'function' ? kcal(i) : kcal,
    complete: false,
    exerciseKcal: 0,
    ...extra,
  }));
}

/** Weigh-ins every `every` days over the window, on a straight line ending at `endKg` today, plus `noise(i)`. */
function weighIns(opts: { endKg: number; perWeek: number; every?: number; span?: number; noise?: (i: number) => number }): WeighIn[] {
  const every = opts.every ?? 1;
  const span = opts.span ?? 28;
  const out: WeighIn[] = [];
  for (let back = span, i = 0; back >= 0; back -= every, i += 1) {
    out.push({
      id: `w${i}`,
      measuredOn: addDays(TODAY, -back),
      kg: opts.endKg - (opts.perWeek * back) / 7 + (opts.noise?.(i) ?? 0),
    });
  }
  return out;
}

const input = (over: Partial<AdaptiveInput> = {}): AdaptiveInput => ({
  today: TODAY,
  days: days(28, 2450),
  weighIns: weighIns({ endKg: 85, perWeek: -0.3 }),
  settings: ADULT,
  currentGoal: goal(2400),
  previous: { checkinOn: addDays(TODAY, -7), expenditureKcal: 2750 },
  ...over,
});

describe('adaptiveEstimate: the energy balance', () => {
  it('works out what you burn from what you ate and how your weight moved', () => {
    const r = adaptiveEstimate(input());
    expect(r.status).toBe('suggestion');
    expect(r.loggedDays).toBe(28);
    expect(r.avgIntakeKcal).toBe(2450);
    expect(r.trendKgPerWeek).toBeCloseTo(-0.3, 2);
    // 2,450 + 0.3 × 7,700 / 7 = 2,780.
    expect(r.dataExpenditureKcal).toBe(2780);
    expect(r.confidence).toBe(1);
    expect(r.expenditureKcal).toBe(2780);
    // To lose 0.5 kg a week: 2,780 − 550 = 2,230.
    expect(r.rateKg).toBe(-0.5);
    expect(r.suggestedKcal).toBe(2230);
    expect(r.goal?.kcal).toBe(2230);
    expect(r.goal?.startsOn).toBe(TODAY);
    expect(r.unchanged).toBe(false);
  });

  it('reads like the example, in kg and kcal', () => {
    const lines = explainCheckin(adaptiveEstimate(input()), { weightUnit: 'kg', energyUnit: 'kcal' });
    expect(lines[0]).toBe(
      'You averaged 2,450 kcal on 28 logged days and your trend weight fell 0.3 kg a week, so you’re burning about 2,780 kcal a day.',
    );
    expect(lines[lines.length - 1]).toBe('To lose 0.5 kg a week, eat about 2,230 kcal a day.');
  });

  it('a gain shows as burning less than you eat', () => {
    const r = adaptiveEstimate(input({ weighIns: weighIns({ endKg: 70, perWeek: 0.25 }), settings: { ...ADULT, weeklyChangeKg: 0 } }));
    // 2,450 − 0.25 × 1,100 = 2,175 → clamped to 250 under last week's 2,750.
    expect(r.dataExpenditureKcal).toBe(2175);
    expect(r.expenditureKcal).toBe(2500);
    expect(r.notes).toContain('step_capped');
    expect(r.suggestedKcal).toBe(2500);
  });

  it('a plateau: steady weight means you burn what you eat', () => {
    const r = adaptiveEstimate(input({ weighIns: weighIns({ endKg: 85, perWeek: 0 }), previous: null, days: days(28, 2600) }));
    expect(r.trendKgPerWeek).toBeCloseTo(0, 2);
    expect(r.dataExpenditureKcal).toBe(2600);
    const lines = explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' });
    expect(lines[0]).toContain('your trend weight held steady');
  });

  it('a plateau after weeks of loss comes down a step at a time', () => {
    // Last week said 2,750; this month's food and flat weight say 2,000.
    const r = adaptiveEstimate(input({ weighIns: weighIns({ endKg: 85, perWeek: 0 }), days: days(28, 2000) }));
    expect(r.expenditureKcal).toBe(2750 - MAX_EXPENDITURE_STEP_KCAL);
    expect(r.notes).toContain('step_capped');
    expect(r.suggestedKcal).toBe(2500 - 550);
  });

  it('water-weight noise mostly washes out', () => {
    // ±1.2 kg swings morning to morning around a steady 0.5 kg a week loss.
    const noisy = weighIns({ endKg: 90, perWeek: -0.5, noise: (i) => (i % 2 === 0 ? 1.2 : -1.2) * (i % 3 === 0 ? 0.5 : 1) });
    const r = adaptiveEstimate(input({ weighIns: noisy, previous: null }));
    expect(r.trendKgPerWeek!).toBeGreaterThan(-0.6);
    expect(r.trendKgPerWeek!).toBeLessThan(-0.4);
  });

  it('a whoosh of water on the last morning moves the line only a little', () => {
    const w = weighIns({ endKg: 85, perWeek: 0 });
    w[w.length - 1] = { ...w[w.length - 1], kg: 83.5 };
    const r = adaptiveEstimate(input({ weighIns: w, previous: null, days: days(28, 2500) }));
    expect(Math.abs(r.trendKgPerWeek!)).toBeLessThan(0.15);
    expect(Math.abs((r.dataExpenditureKcal ?? 0) - 2500)).toBeLessThan(170);
  });

  it('a mistyped weigh-in far off the line is left out', () => {
    const w = weighIns({ endKg: 85, perWeek: -0.3 });
    w[10] = { ...w[10], kg: 58 }; // 85-ish typed as 58
    const r = adaptiveEstimate(input({ weighIns: w }));
    expect(r.notes).toContain('outliers_dropped');
    expect(r.trendKgPerWeek).toBeCloseTo(-0.3, 1);
    expect(r.dataExpenditureKcal).toBe(2780);
    expect(explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' }).join(' ')).toContain('A weigh-in far off the rest was left out.');
  });

  it('uses the latest weigh-in of a day and ignores impossible ones and future ones', () => {
    const w = weighIns({ endKg: 85, perWeek: -0.3 });
    w.push({ id: 'bad', measuredOn: addDays(TODAY, -3), kg: 5000 });
    w.push({ id: 'future', measuredOn: addDays(TODAY, 3), kg: 40 });
    const r = adaptiveEstimate(input({ weighIns: w }));
    expect(r.weighIns).toBe(29);
    expect(r.dataExpenditureKcal).toBe(2780);
  });
});

describe('adaptiveEstimate: thin and missing data', () => {
  it('with too few logged days there is no suggestion, and it says what is missing', () => {
    const r = adaptiveEstimate(input({ days: days(28, 2400).filter((_, i) => i % 4 === 0) }));
    expect(r.status).toBe('not_enough_data');
    expect(r.loggedDays).toBe(7);
    expect(r.suggestedKcal).toBeNull();
    expect(r.goal).toBeNull();
    const lines = explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' });
    expect(lines[0]).toContain('log your food on at least 10 days (7 so far)');
    expect(lines[0]).not.toContain('weigh in');
    expect(lines).toContain('Your goal stays as it is.');
  });

  it('with too few weigh-ins there is no suggestion', () => {
    const r = adaptiveEstimate(input({ weighIns: weighIns({ endKg: 85, perWeek: -0.3, every: 10 }) }));
    expect(r.weighIns).toBe(3);
    expect(r.status).toBe('not_enough_data');
    expect(explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' })[0]).toContain('weigh in at least 4 times across 10 days or more (3 so far)');
  });

  it('weigh-ins bunched into a few days are not enough, however many', () => {
    const r = adaptiveEstimate(input({ weighIns: weighIns({ endKg: 85, perWeek: -0.3, span: 6 }) }));
    expect(r.weighIns).toBe(7);
    expect(r.weighInSpanDays).toBe(6);
    expect(r.status).toBe('not_enough_data');
  });

  it('no data at all', () => {
    const r = adaptiveEstimate(input({ days: [], weighIns: [] }));
    expect(r.status).toBe('not_enough_data');
    expect(r.avgIntakeKcal).toBeNull();
    expect(r.trendKg).toBeNull();
    expect(explainCheckin(r, { weightUnit: 'lb', energyUnit: 'kcal' })[0]).toContain('(0 so far) and weigh in');
  });

  it('missing days are unknown, not zero: the average is over the days logged', () => {
    const some = days(28, 2450).filter((_, i) => i % 2 === 0); // 14 days
    const r = adaptiveEstimate(input({ days: some, previous: null }));
    expect(r.loggedDays).toBe(14);
    expect(r.avgIntakeKcal).toBe(2450);
  });

  it('a short day is left out unless it was marked complete', () => {
    const d = days(28, 2450);
    d[3] = { ...d[3], kcal: 300 };
    d[4] = { ...d[4], kcal: 600, complete: true };
    const r = adaptiveEstimate(input({ days: d, previous: null }));
    expect(r.loggedDays).toBe(27);
    expect(r.avgIntakeKcal).toBe(round10((2450 * 26 + 600) / 27));
    expect(countsAsLogged({ kcal: 799, complete: false })).toBe(false);
    expect(countsAsLogged({ kcal: 800, complete: false })).toBe(true);
    expect(countsAsLogged({ kcal: 0, complete: true })).toBe(true);
    expect(countsAsLogged({ kcal: NaN, complete: true })).toBe(false);
  });

  it('a mistyped 50,000 kcal day counts as 10,000 at most', () => {
    const d = days(28, 2450);
    d[0] = { ...d[0], kcal: 50_000 };
    const r = adaptiveEstimate(input({ days: d, previous: null }));
    expect(r.avgIntakeKcal).toBe(round10((2450 * 27 + 10_000) / 28));
  });

  it('thin data is blended with last check-in’s estimate', () => {
    // 12 days logged, every other day weighed.
    const d = days(28, 2450).filter((_, i) => i >= 16);
    const r = adaptiveEstimate(input({ days: d, weighIns: weighIns({ endKg: 85, perWeek: -0.3, every: 2 }) }));
    expect(r.status).toBe('suggestion');
    expect(r.loggedDays).toBe(12);
    expect(r.confidence).toBeCloseTo(12 / 21, 2);
    expect(r.notes).toContain('blended');
    expect(r.prior).toEqual({ kind: 'previous', kcal: 2750 });
    // Between the data (2,780) and last week (2,750).
    expect(r.expenditureKcal).toBeGreaterThanOrEqual(2750);
    expect(r.expenditureKcal).toBeLessThanOrEqual(2780);
    expect(explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' })[1]).toContain('last check-in’s estimate (2,750 kcal)');
  });

  it('the first time, thin data leans on the calculator', () => {
    const d = days(28, 2450).filter((_, i) => i >= 16);
    const r = adaptiveEstimate(input({ days: d, previous: null }));
    expect(r.prior?.kind).toBe('formula');
    expect(r.formulaKcal).toBeGreaterThan(2500);
    expect(explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' })[1]).toContain('your height, age and activity');
  });

  it('a check-in more than six weeks old is not a starting point', () => {
    const r = adaptiveEstimate(input({ previous: { checkinOn: addDays(TODAY, -60), expenditureKcal: 1800 } }));
    expect(r.prior?.kind).toBe('formula');
  });

  it('without a calculator or earlier estimate, enough data stands on its own', () => {
    const r = adaptiveEstimate(input({ previous: null, settings: { ...ADULT, heightCm: null, activity: null } }));
    expect(r.prior).toBeNull();
    expect(r.formulaKcal).toBeNull();
    expect(r.expenditureKcal).toBe(2780);
  });

  it('only counts food from the first weigh-in on, so the scale covers it', () => {
    const d = days(28, (i) => (i < 14 ? 4000 : 2450));
    const r = adaptiveEstimate(input({ days: d, weighIns: weighIns({ endKg: 85, perWeek: -0.3, span: 14 }), previous: null }));
    expect(r.from).toBe(addDays(TODAY, -14));
    expect(r.avgIntakeKcal).toBe(2450);
  });

  it('food and scale that don’t add up give no suggestion', () => {
    // 900 kcal a day logged while gaining half a kilo a week: meals missing.
    const r = adaptiveEstimate(input({ days: days(28, 900, { complete: true }), weighIns: weighIns({ endKg: 85, perWeek: 0.5 }) }));
    expect(r.status).toBe('inconsistent');
    expect(r.suggestedKcal).toBeNull();
    expect(explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' })[0]).toContain('don’t add up');
  });

  it('an impossibly high burn is also not used', () => {
    const r = adaptiveEstimate(input({ days: days(28, 5000), weighIns: weighIns({ endKg: 100, perWeek: -2 }) }));
    expect(r.status).toBe('inconsistent');
  });
});

describe('adaptiveEstimate: guardrails', () => {
  it('nobody under 18 gets a deficit, even with a loss rate saved', () => {
    const teen: AdaptiveSettings = { ...ADULT, birthYear: 2010, weeklyChangeKg: -0.5 };
    const r = adaptiveEstimate(input({ settings: teen }));
    expect(r.status).toBe('suggestion');
    expect(r.rateKg).toBe(0);
    expect(r.notes).toContain('no_loss_under_18');
    expect(r.suggestedKcal!).toBeGreaterThanOrEqual(r.expenditureKcal!);
    const lines = explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' });
    expect(lines.join(' ')).toContain('Weight-loss goals are for adults');
    expect(lines.join(' ')).not.toContain('lose');
  });

  it('turning 18 this year still counts as under 18 (the lower age)', () => {
    expect(noDeficitReason(2008, TODAY)).toBe('under_18');
    expect(noDeficitReason(2007, TODAY)).toBeNull();
    expect(noDeficitReason(null, TODAY)).toBe('age_unknown');
  });

  it('without a birth year, no deficit either', () => {
    const r = adaptiveEstimate(input({ settings: { ...ADULT, birthYear: null } }));
    expect(r.rateKg).toBe(0);
    expect(r.notes).toContain('no_loss_age_unknown');
    expect(r.suggestedKcal!).toBeGreaterThanOrEqual(r.expenditureKcal!);
    expect(explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' }).join(' ')).toContain('Add your birth year');
  });

  it('under 18 with exercise added back: never below what they burn without it', () => {
    const teen: AdaptiveSettings = { ...ADULT, birthYear: 2011, weeklyChangeKg: -1, addExercise: true };
    const r = adaptiveEstimate(input({ settings: teen, days: days(28, 2455, { exerciseKcal: 333 }) }));
    expect(r.suggestedKcal! % 10).toBe(0);
    expect(r.suggestedKcal!).toBeGreaterThanOrEqual(r.expenditureKcal! - r.avgExerciseKcal);
  });

  it('a teen gaining is fine, within the gain cap', () => {
    const r = adaptiveEstimate(input({ settings: { ...ADULT, birthYear: 2010, weeklyChangeKg: 0.25 } }));
    expect(r.rateKg).toBe(0.25);
    expect(r.suggestedKcal).toBe(r.expenditureKcal! + 280);
  });

  it('never suggests below the calorie floor', () => {
    const small: AdaptiveSettings = { ...ADULT, sex: 'female', heightCm: 155, weeklyChangeKg: -0.5 };
    const r = adaptiveEstimate(
      input({ settings: small, days: days(28, 1500), weighIns: weighIns({ endKg: 55, perWeek: 0 }), previous: null, currentGoal: goal(1400) }),
    );
    // 1,500 − 550 would be 950.
    expect(r.suggestedKcal).toBe(1200);
    expect(r.notes).toContain('floor');
    expect(explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' }).join(' ')).toContain('as low as the app suggests (1,200 kcal)');
  });

  it('the floor is 1,500 for men and 1,200 without a sex given', () => {
    // No calculator inputs, so the data stands on its own: 1,700 − 550 = 1,150.
    const lean = { days: days(28, 1700), weighIns: weighIns({ endKg: 60, perWeek: 0 }), previous: null };
    const noCalc = { ...ADULT, heightCm: null, weeklyChangeKg: -0.5 };
    expect(adaptiveEstimate(input({ ...lean, settings: noCalc })).suggestedKcal).toBe(1500);
    expect(adaptiveEstimate(input({ ...lean, settings: { ...noCalc, sex: null } })).suggestedKcal).toBe(1200);
    expect(adaptiveEstimate(input({ ...lean, settings: { ...noCalc, sex: 'female' } })).suggestedKcal).toBe(1200);
  });

  it('caps loss at 1% of bodyweight a week', () => {
    const r = adaptiveEstimate(input({ settings: { ...ADULT, weeklyChangeKg: -1 }, weighIns: weighIns({ endKg: 60, perWeek: -0.3 }), previous: null, days: days(28, 2300) }));
    expect(r.notes).toContain('rate_capped');
    expect(r.rateKg).toBe(-0.6);
    const lines = explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' });
    expect(lines.join(' ')).toContain('1 kg a week is more than 1% of your weight, so this aims for 0.6 kg.');
  });

  it('caps gain at 0.5% of bodyweight a week', () => {
    const { rateKg, notes } = safeRate(1, { birthYear: 1990, today: TODAY, weightKg: 70, goalWeightKg: null });
    expect(rateKg).toBe(0.35);
    expect(notes).toEqual(['rate_capped']);
    expect(safeRate(0.25, { birthYear: 1990, today: TODAY, weightKg: 70, goalWeightKg: null })).toEqual({ rateKg: 0.25, notes: [] });
  });

  it('never more than 1 kg a week, even for a very heavy body', () => {
    expect(safeRate(-5, { birthYear: 1990, today: TODAY, weightKg: 250, goalWeightKg: null }).rateKg).toBe(-1);
  });

  it('aims to maintain once the goal weight is reached', () => {
    const r = adaptiveEstimate(input({ settings: { ...ADULT, goalWeightKg: 86 } }));
    expect(r.rateKg).toBe(0);
    expect(r.notes).toContain('goal_weight_reached');
    expect(r.suggestedKcal).toBe(r.expenditureKcal);
    expect(safeRate(0.25, { birthYear: 1990, today: TODAY, weightKg: 80, goalWeightKg: 78 }).notes).toContain('goal_weight_reached');
  });

  it('logged exercise comes out of the goal when the diary adds it back', () => {
    const r = adaptiveEstimate(input({ settings: { ...ADULT, addExercise: true }, days: days(28, 2450, { exerciseKcal: 300 }) }));
    expect(r.avgExerciseKcal).toBe(300);
    expect(r.notes).toContain('exercise_added_back');
    expect(r.suggestedKcal).toBe(2780 - 300 - 550);
    const lines = explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' });
    expect(lines.join(' ')).toContain('About 300 kcal a day of that is logged exercise');
    expect(lines[lines.length - 1]).toBe('To lose 0.5 kg a week, eat about 1,930 kcal a day, plus your logged exercise.');
  });

  it('…and stays in when it doesn’t', () => {
    const r = adaptiveEstimate(input({ days: days(28, 2450, { exerciseKcal: 300 }) }));
    expect(r.suggestedKcal).toBe(2230);
    expect(r.notes).not.toContain('exercise_added_back');
  });

  it('a suggestion within 20 kcal of the goal is no change', () => {
    expect(adaptiveEstimate(input({ currentGoal: goal(2240) })).unchanged).toBe(true);
    expect(adaptiveEstimate(input({ currentGoal: goal(2260) })).unchanged).toBe(false);
    expect(adaptiveEstimate(input({ currentGoal: null })).unchanged).toBe(false);
  });

  it('handles extreme bodies without breaking the rules', () => {
    for (const endKg of [35, 200, 390]) {
      const r = adaptiveEstimate(
        input({ weighIns: weighIns({ endKg, perWeek: -0.2 }), days: days(28, 2200), previous: null, settings: { ...ADULT, weeklyChangeKg: -1 } }),
      );
      if (r.status !== 'suggestion') continue;
      expect(r.suggestedKcal!).toBeGreaterThanOrEqual(1500);
      expect(Math.abs(r.rateKg)).toBeLessThanOrEqual(Math.min(1, endKg * 0.01) + 1e-9);
    }
  });
});

describe('macros follow the goal’s own rule', () => {
  it('percent: the same split for the new calories', () => {
    // 150 g protein, 300 g carbs, 80 g fat: 600 + 1,200 + 720 = 2,520 kcal, 24 / 47 / 29 % as whole percents.
    const m = macrosFor(2000, goal(2520));
    expect(m).toEqual({ proteinG: 120, carbsG: 235, fatG: 64 });
  });

  it('grams: protein stays, carbs and fat scale', () => {
    const m = macrosFor(2000, goal(2520, { macroMode: 'grams' }));
    expect(m.proteinG).toBe(150);
    expect(m.carbsG! * 4 + m.fatG! * 9).toBeCloseTo(2000 - 600, -1);
    expect(m.carbsG! / m.fatG!).toBeCloseTo(300 / 80, 1);
  });

  it('grams with protein alone over the goal: left as they are', () => {
    expect(macrosFor(500, goal(2520, { macroMode: 'grams' }))).toEqual({ proteinG: 150, carbsG: 300, fatG: 80 });
  });

  it('no goal yet: the goal screen’s starting split', () => {
    expect(macrosFor(2000, null)).toEqual({ proteinG: 100, carbsG: 250, fatG: 67 });
  });

  it('macros never set: still not set', () => {
    expect(macrosFor(2000, goal(2000, { proteinG: null, carbsG: null, fatG: null }))).toEqual({ proteinG: null, carbsG: null, fatG: null });
  });

  it('the new goal keeps the other targets and meal split', () => {
    const r = adaptiveEstimate(input({ currentGoal: goal(2400, { mealSplit: [25, 25, 40, 10] }) }));
    expect(r.goal?.targets).toEqual({ fiberG: 30 });
    expect(r.goal?.mealSplit).toEqual([25, 25, 40, 10]);
    expect(r.goal?.macroMode).toBe('percent');
  });
});

describe('units', () => {
  it('pounds: the same estimate, said in pounds', () => {
    // 0.7 lb a week is 0.3175 kg.
    const perWeek = 0.7 / LB_PER_KG;
    const r = adaptiveEstimate(
      input({ weighIns: weighIns({ endKg: 185 / LB_PER_KG, perWeek: -perWeek }), settings: { ...ADULT, weeklyChangeKg: -(1 / LB_PER_KG) } }),
    );
    const lines = explainCheckin(r, { weightUnit: 'lb', energyUnit: 'kcal' });
    expect(lines[0]).toContain('fell 0.7 lb a week');
    expect(lines[lines.length - 1]).toMatch(/^To lose 1 lb a week, eat about [\d,]+ kcal a day\.$/);
    // 0.4536 kg a week × 1,100 = 499 kcal under what you burn.
    expect(r.expenditureKcal! - r.suggestedKcal!).toBeGreaterThanOrEqual(490);
    expect(r.expenditureKcal! - r.suggestedKcal!).toBeLessThanOrEqual(510);
  });

  it('kilojoules, to the nearest 10', () => {
    const lines = explainCheckin(adaptiveEstimate(input()), { weightUnit: 'kg', energyUnit: 'kj' });
    expect(lines[0]).toContain('10,250 kJ'); // 2,450 kcal
    expect(lines[0]).toContain('11,630 kJ'); // 2,780 kcal
    expect(lines[lines.length - 1]).toContain('9,330 kJ'); // 2,230 kcal
  });

  it('small changes in kg keep two decimals', () => {
    const r = adaptiveEstimate(input({ weighIns: weighIns({ endKg: 85, perWeek: -0.07 }), previous: null }));
    expect(explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' })[0]).toContain('fell 0.07 kg a week');
  });
});

describe('weightLine', () => {
  it('fits a straight line and reports today’s trend weight', () => {
    const line = weightLine(weighIns({ endKg: 80, perWeek: -0.7 }), addDays(TODAY, -28), TODAY)!;
    expect(line.slopePerDay * 7).toBeCloseTo(-0.7, 6);
    expect(line.kgToday).toBeCloseTo(80, 6);
    expect(line.count).toBe(29);
    expect(line.spanDays).toBe(28);
  });

  it('null with one weigh-in or all on one day', () => {
    expect(weightLine([{ id: 'a', measuredOn: TODAY, kg: 80 }], addDays(TODAY, -28), TODAY)).toBeNull();
    expect(weightLine([], addDays(TODAY, -28), TODAY)).toBeNull();
  });

  it('leaves out weigh-ins outside the window', () => {
    const w = [...weighIns({ endKg: 80, perWeek: 0 }), { id: 'old', measuredOn: addDays(TODAY, -40), kg: 100 }];
    expect(weightLine(w, addDays(TODAY, -28), TODAY)!.count).toBe(29);
  });
});

describe('the weekly check-in', () => {
  it('knows the weekday of a date', () => {
    expect(weekdayOf('2026-12-21')).toBe(1);
    expect(weekdayOf('2026-12-27')).toBe(0);
  });

  it('this week’s check-in day is the latest one on or before today', () => {
    expect(checkinDayFor('2026-12-21', 1)).toBe('2026-12-21');
    expect(checkinDayFor('2026-12-23', 1)).toBe('2026-12-21');
    expect(checkinDayFor('2026-12-21', 2)).toBe('2026-12-15');
    expect(checkinDayFor('2026-12-27', 0)).toBe('2026-12-27');
  });

  it('due from the chosen day until answered', () => {
    expect(checkinDue('2026-12-21', 1, [])).toBe(true);
    expect(checkinDue('2026-12-21', 1, [{ checkinOn: '2026-12-14' }])).toBe(true);
    expect(checkinDue('2026-12-21', 1, [{ checkinOn: '2026-12-21' }])).toBe(false);
    // Missed Monday: still there on Wednesday, gone once answered.
    expect(checkinDue('2026-12-23', 1, [{ checkinOn: '2026-12-14' }])).toBe(true);
    expect(checkinDue('2026-12-23', 1, [{ checkinOn: '2026-12-22' }])).toBe(false);
    // A clock set back can't close next week's.
    expect(checkinDue('2026-12-21', 1, [{ checkinOn: '2026-12-29' }])).toBe(true);
  });

  it('at most once a week: moving the day later doesn’t bring a second one', () => {
    // Answered Monday the 21st, then the day moved to Wednesday.
    expect(checkinDue('2026-12-23', 3, [{ checkinOn: '2026-12-21' }])).toBe(false);
    // The Wednesday after, it's due.
    expect(checkinDue('2026-12-30', 3, [{ checkinOn: '2026-12-21' }])).toBe(true);
  });

  it('a missing or odd stored weekday is Monday', () => {
    expect(checkinDayFor('2026-12-23', undefined as unknown as 1)).toBe('2026-12-21');
    expect(checkinDue('2026-12-21', 9 as unknown as 1, [])).toBe(true);
  });

  it('starts from the latest earlier estimate', () => {
    const history = [
      { checkinOn: '2026-12-07', expenditureKcal: 2600 },
      { checkinOn: '2026-12-14', expenditureKcal: null },
      { checkinOn: '2026-12-10', expenditureKcal: 2700 },
      { checkinOn: '2026-12-21', expenditureKcal: 2900 },
    ];
    expect(previousEstimate(history, '2026-12-21')).toEqual({ checkinOn: '2026-12-10', expenditureKcal: 2700 });
    expect(previousEstimate([], '2026-12-21')).toBeNull();
  });

  it('records what was shown and what was chosen', () => {
    const r = adaptiveEstimate(input());
    const lines = explainCheckin(r, { weightUnit: 'kg', energyUnit: 'kcal' });
    const rec = checkinRecord(r, 'accepted', TODAY, lines);
    expect(rec).toMatchObject({
      checkinOn: TODAY,
      decision: 'accepted',
      status: 'suggestion',
      previousKcal: 2400,
      suggestedKcal: 2230,
      expenditureKcal: 2780,
      avgIntakeKcal: 2450,
      loggedDays: 28,
      rateKg: -0.5,
    });
    expect(rec.explanation.split('\n')).toEqual(lines);
  });

  it('with no suggestion, nothing can be accepted', () => {
    const r = adaptiveEstimate(input({ days: [] }));
    expect(checkinRecord(r, 'accepted', TODAY, []).decision).toBe('kept');
  });
});

describe('intakeDays', () => {
  it('turns diary totals into days, skipping days with nothing', () => {
    const totals = new Map([
      ['2026-12-18', 2100],
      ['2026-12-20', 1900],
    ]);
    const out = intakeDays(totals, new Set(['2026-12-19']), (d) => (d === '2026-12-20' ? 250 : 0), '2026-12-17', '2026-12-20');
    expect(out).toEqual([
      { day: '2026-12-18', kcal: 2100, complete: false, exerciseKcal: 0 },
      { day: '2026-12-19', kcal: 0, complete: true, exerciseKcal: 0 },
      { day: '2026-12-20', kcal: 1900, complete: false, exerciseKcal: 250 },
    ]);
  });
});

function round10(n: number) {
  return Math.round(n / 10) * 10;
}

describe('checkinHistoryLine', () => {
  const kcal = (n: number) => `${n.toLocaleString('en-US')} kcal`;
  const base = checkinRecord(adaptiveEstimate(input()), 'accepted', TODAY, []);
  it('says what was chosen, against what', () => {
    expect(checkinHistoryLine(base, kcal)).toBe('Accepted 2,230 kcal (was 2,400 kcal). Burning about 2,780 kcal');
    expect(checkinHistoryLine({ ...base, decision: 'kept' }, kcal)).toBe('Kept 2,400 kcal (suggested 2,230 kcal). Burning about 2,780 kcal');
    expect(checkinHistoryLine({ ...base, decision: 'kept', previousKcal: null }, kcal)).toBe(
      'Kept your goal (suggested 2,230 kcal). Burning about 2,780 kcal',
    );
  });
  it('and why there was nothing to choose', () => {
    expect(checkinHistoryLine({ ...base, status: 'not_enough_data' }, kcal)).toBe('No suggestion: not enough logged yet');
    expect(checkinHistoryLine({ ...base, status: 'inconsistent' }, kcal)).toContain('didn’t add up');
  });
});

describe('review fixes', () => {
  it('food starts from the first weigh-in kept, not one dropped as a typo', () => {
    const w = weighIns({ endKg: 85, perWeek: -0.3, span: 14 });
    w.push({ id: 'typo', measuredOn: addDays(TODAY, -27), kg: 58 });
    const d = days(28, (i) => (i < 14 ? 4000 : 2450));
    const r = adaptiveEstimate(input({ days: d, weighIns: w, previous: null }));
    expect(r.notes).toContain('outliers_dropped');
    expect(r.from).toBe(addDays(TODAY, -14));
    expect(r.avgIntakeKcal).toBe(2450);
  });

  it('a wild slope without a suggestion isn’t kept in the history', () => {
    // Four weigh-ins, one typed in the wrong unit: too few to drop it.
    const w: WeighIn[] = [
      { id: 'a', measuredOn: addDays(TODAY, -12), kg: 81 },
      { id: 'b', measuredOn: addDays(TODAY, -8), kg: 81 },
      { id: 'c', measuredOn: addDays(TODAY, -4), kg: 80.5 },
      { id: 'd', measuredOn: TODAY, kg: 180 },
    ];
    const r = adaptiveEstimate(input({ weighIns: w }));
    expect(r.status).toBe('inconsistent');
    expect(Math.abs(r.trendKgPerWeek!)).toBeGreaterThan(10);
    expect(checkinRecord(r, 'kept', TODAY, []).trendKgPerWeek).toBeNull();
  });

  it('a calculator estimate below what a body plausibly burns isn’t a starting point', () => {
    // 20 kg, 50 cm, 120 years old: the equation goes below zero.
    const r = adaptiveEstimate(
      input({ previous: null, settings: { ...ADULT, heightCm: 50, birthYear: 1906, sex: 'female' }, weighIns: weighIns({ endKg: 21, perWeek: 0 }) }),
    );
    expect(r.prior).toBeNull();
  });
});
