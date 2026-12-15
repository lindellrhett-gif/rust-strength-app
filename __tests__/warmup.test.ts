import { DEFAULT_PLATE_SETUP } from '@/domain/plates';
import { freeWeightKind, warmupRamp, type WarmupInput } from '@/domain/warmup';

const barbell = (working: number, extra: Partial<WarmupInput> = {}): WarmupInput => ({
  working,
  kind: 'barbell',
  unit: 'lb',
  setup: DEFAULT_PLATE_SETUP.lb,
  increment: 5,
  ...extra,
});

const pairs = (input: WarmupInput) => warmupRamp(input).map((s) => [s.weight, s.reps]);

describe('warmupRamp, barbell', () => {
  it('ramps from the empty bar to about 80%, on loadable weights', () => {
    // 40% of 225 is 90 (loadable), 60% 135, 80% 180.
    expect(pairs(barbell(225))).toEqual([
      [45, 10],
      [90, 5],
      [135, 3],
      [180, 2],
    ]);
  });

  it('rounds each step to the nearest total the plates make', () => {
    // 40% of 185 = 74 -> 75, 60% = 111 -> 110, 80% = 148 -> 150.
    expect(pairs(barbell(185))).toEqual([
      [45, 10],
      [75, 5],
      [110, 3],
      [150, 2],
    ]);
  });

  it('works in kilograms', () => {
    // 40% of 100 = 40, 60% = 60, 80% = 80, all loadable on a 20 kg bar.
    expect(pairs(barbell(100, { unit: 'kg', setup: DEFAULT_PLATE_SETUP.kg }))).toEqual([
      [20, 10],
      [40, 5],
      [60, 3],
      [80, 2],
    ]);
  });

  it('drops steps at or below the bar', () => {
    // 40% of 95 = 38, below the bar. 60% = 57 -> 55, 80% = 76 -> 75.
    expect(pairs(barbell(95))).toEqual([
      [45, 10],
      [55, 3],
      [75, 2],
    ]);
  });

  it('drops steps that round to the working weight or a weight already listed', () => {
    // 40% of 55 = 22 and 60% = 33 are below the bar; 80% = 44 rounds to 45, the bar itself.
    expect(pairs(barbell(55))).toEqual([[45, 10]]);
    // Only 45s: 40% of 225 (90) ties between 45 and 135 and goes lighter, onto
    // the bar; 60% is 135; 80% (180) ties again and lands on 135, a repeat.
    expect(pairs(barbell(225, { setup: { bar: 45, plates: [45] } }))).toEqual([
      [45, 10],
      [135, 3],
    ]);
    // 80% of 60 = 48 is nearer 50 than 45, and under the working weight.
    expect(pairs(barbell(60))).toEqual([
      [45, 10],
      [50, 2],
    ]);
  });

  it('has no ramp for a weight at or under the bar', () => {
    expect(warmupRamp(barbell(45))).toEqual([]);
    expect(warmupRamp(barbell(30))).toEqual([]);
    expect(warmupRamp(barbell(0))).toEqual([]);
    expect(warmupRamp(barbell(NaN))).toEqual([]);
  });

  it('follows the bar and plates the user has', () => {
    const setup = { bar: 35, plates: [25, 10, 5] };
    const steps = warmupRamp(barbell(135, { setup }));
    expect(steps[0]).toEqual({ weight: 35, reps: 10, percent: 0 });
    // Every total is the bar plus pairs of 25, 10 and 5: a multiple of 10 over 35.
    for (const s of steps.slice(1)) expect((s.weight - 35) % 10).toBe(0);
  });
});

describe('warmupRamp, dumbbell', () => {
  const db = (working: number, extra: Partial<WarmupInput> = {}): WarmupInput => ({
    ...barbell(working),
    kind: 'dumbbell',
    ...extra,
  });

  it('ramps at half and three quarters, rounded to the step', () => {
    expect(pairs(db(80))).toEqual([
      [40, 8],
      [60, 3],
    ]);
    // 50% of 55 = 27.5 -> 30 (5 lb steps), 75% = 41.25 -> 40.
    expect(pairs(db(55))).toEqual([
      [30, 8],
      [40, 3],
    ]);
  });

  it('drops a step that rounds onto another or onto the working weight', () => {
    // 50% of 30 = 15, 75% = 22.5 -> 25 (Math.round of 4.5 is 5).
    expect(pairs(db(30))).toEqual([
      [15, 8],
      [25, 3],
    ]);
    // 2.5 lb steps would differ, 10 lb steps put 75% of 30 on 20.
    expect(pairs(db(30, { increment: 10 }))).toEqual([[20, 8]]);
  });

  it('has no ramp for light dumbbells', () => {
    expect(warmupRamp(db(20))).toEqual([]);
    expect(warmupRamp(db(10, { unit: 'kg' }))).toEqual([]);
    expect(warmupRamp(db(12, { unit: 'kg', increment: 2 })).length).toBeGreaterThan(0);
  });
});

describe('freeWeightKind', () => {
  it('reads the equipment, or the name of an exercise without one', () => {
    expect(freeWeightKind('barbell', 'Bench Press')).toBe('barbell');
    expect(freeWeightKind('dumbbell', 'Curl')).toBe('dumbbell');
    expect(freeWeightKind('machine', 'Barbell-ish Machine')).toBeNull();
    expect(freeWeightKind(null, 'Paused Barbell Row')).toBe('barbell');
    expect(freeWeightKind(null, 'DB Press')).toBe('dumbbell');
    expect(freeWeightKind(null, 'Dumbbells Walk')).toBe('dumbbell');
    expect(freeWeightKind(null, 'Lat Pulldown')).toBeNull();
    expect(freeWeightKind(undefined, 'Cable Fly')).toBeNull();
  });

  it('leaves out lifts filed under barbell that are not a standard, evenly loaded bar', () => {
    for (const name of [
      'EZ-Bar Curl',
      'EZ Bar Preacher Curl',
      'Trap Bar Deadlift',
      'Hex Bar Shrug',
      'Safety Bar Squat',
      'T-Bar Row',
      'Landmine Press',
      'Meadows Row',
      'Plate Front Raise',
    ]) {
      expect(freeWeightKind('barbell', name)).toBeNull();
    }
    expect(freeWeightKind(null, 'Landmine Barbell Row')).toBeNull();
    for (const name of ['Barbell Back Squat', 'Romanian Deadlift', 'Overhead Press', 'Wrist Curl', 'Thruster']) {
      expect(freeWeightKind('barbell', name)).toBe('barbell');
    }
  });
});
