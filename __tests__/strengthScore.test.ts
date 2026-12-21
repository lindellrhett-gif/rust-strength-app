import { buildStrengthCard } from '../src/domain/shareCard';
import {
  LB_PER_KG,
  LEVEL_MULTIPLES,
  OUTLIER_RATIO,
  blockerMessage,
  computeStrengthScore,
  dotsCoefficient,
  dotsScore,
  explainScore,
  formatScore,
  levelFor,
  levelThresholds,
  liftFamilyOf,
  parseTableChoice,
  pickBest,
  resolveBodyweight,
  strengthTableKey,
  wasLeftOut,
  type Bodyweight,
  type StrengthSet,
} from '../src/domain/strengthScore';

let nextId = 0;
function set(exerciseName: string, e1rm: number, workoutId = 'w1', extra: Partial<StrengthSet> = {}): StrengthSet {
  nextId += 1;
  return {
    id: `s${nextId}`,
    exerciseId: exerciseName,
    exerciseName,
    workoutId,
    weight: e1rm,
    reps: 1,
    e1rm,
    performedAt: '2026-11-01T10:00:00Z',
    ...extra,
  };
}

/** A few sessions of each lift, so the bests are backed up. */
function history(name: string, best: number, sessions = 3): StrengthSet[] {
  return Array.from({ length: sessions }, (_, i) => set(name, best - i * 5, `${name}-w${i}`));
}

const BW_90: Bodyweight = { kg: 90, source: 'profile' };

describe('liftFamilyOf', () => {
  it('maps library names to their lift', () => {
    expect(liftFamilyOf('Barbell Back Squat')).toBe('squat');
    expect(liftFamilyOf('Barbell Bench Press')).toBe('bench');
    expect(liftFamilyOf('Conventional Deadlift')).toBe('deadlift');
    expect(liftFamilyOf('Sumo Deadlift')).toBe('deadlift');
    expect(liftFamilyOf('Overhead Press')).toBe('press');
    expect(liftFamilyOf('Pull-Up')).toBe('pullup');
    expect(liftFamilyOf('Chin-Up')).toBe('pullup');
    expect(liftFamilyOf('Assisted Pull-Up')).toBe('pullup');
    expect(liftFamilyOf('Bent-Over Barbell Row')).toBe('row');
    expect(liftFamilyOf('Pendlay Row')).toBe('row');
  });

  it('matches custom names whatever the case and punctuation', () => {
    expect(liftFamilyOf('  bench   PRESS ')).toBe('bench');
    expect(liftFamilyOf('Military Press')).toBe('press');
    expect(liftFamilyOf('Pullup')).toBe('pullup');
  });

  it('leaves out machines, dumbbells and variations', () => {
    for (const name of [
      'Smith Machine Squat',
      'Leg Press',
      'Hack Squat',
      'Front Squat',
      'Dumbbell Bench Press',
      'Incline Barbell Bench Press',
      'Romanian Deadlift',
      'Trap Bar Deadlift',
      'Push Press',
      'Machine Shoulder Press',
      'Lat Pulldown',
      'Seated Cable Row',
    ]) {
      expect(liftFamilyOf(name)).toBeNull();
    }
  });
});

describe('DOTS', () => {
  it('matches the published coefficients', () => {
    // 500 / polynomial: worked by hand from the published constants.
    expect(dotsCoefficient(90, 'men')).toBeCloseTo(0.64661, 4);
    expect(dotsCoefficient(60, 'women')).toBeCloseTo(1.10857, 4);
  });

  it('scores a total in kg', () => {
    // A 700 kg total at 90 kg is a strong national-level lifter: about 450.
    expect(dotsScore(700, 90, 'men')).toBeCloseTo(452.6, 0);
    expect(dotsScore(400, 60, 'women')).toBeCloseTo(443.4, 0);
  });

  it('clamps bodyweight to the range the formula covers', () => {
    expect(dotsCoefficient(30, 'men')).toBe(dotsCoefficient(40, 'men'));
    expect(dotsCoefficient(250, 'men')).toBe(dotsCoefficient(210, 'men'));
    expect(dotsCoefficient(180, 'women')).toBe(dotsCoefficient(150, 'women'));
  });

  it('is zero without a total or a bodyweight', () => {
    expect(dotsScore(0, 90, 'men')).toBe(0);
    expect(dotsScore(500, 0, 'men')).toBe(0);
    expect(dotsScore(Number.NaN, 90, 'men')).toBe(0);
  });
});

describe('levels', () => {
  it('puts a multiple in its band', () => {
    const t = LEVEL_MULTIPLES.bench;
    expect(levelFor(0.5, t)).toEqual({ level: 'beginner', next: { level: 'novice', multiple: 0.75 } });
    expect(levelFor(0.75, t).level).toBe('novice');
    expect(levelFor(1.2, t)).toEqual({ level: 'intermediate', next: { level: 'advanced', multiple: 1.5 } });
    expect(levelFor(2.4, t)).toEqual({ level: 'elite', next: null });
  });

  it('uses the men’s multiples as they are', () => {
    expect(levelThresholds('squat', 'men', 90)).toEqual([1, 1.5, 2, 2.5]);
  });

  it('scales the women’s by DOTS, so a level is about the same points', () => {
    const women = levelThresholds('squat', 'women', 60);
    const men = levelThresholds('squat', 'men', 60);
    women.forEach((w, i) => {
      expect(w).toBeLessThan(men[i]);
      // Same lift as a multiple of 60 kg, the same DOTS points.
      expect(w * 60 * dotsCoefficient(60, 'women')).toBeCloseTo(men[i] * 60 * dotsCoefficient(60, 'men'), 6);
    });
  });
});

describe('resolveBodyweight', () => {
  it('prefers the profile, converted from pounds', () => {
    expect(resolveBodyweight({ profileBodyweight: 198.4, unit: 'lb', latestWeighInKg: 80 })).toEqual({
      kg: 198.4 / LB_PER_KG,
      source: 'profile',
    });
    expect(resolveBodyweight({ profileBodyweight: 82, unit: 'kg', latestWeighInKg: 80 })?.kg).toBe(82);
  });

  it('falls back to the latest weigh-in', () => {
    expect(resolveBodyweight({ profileBodyweight: null, unit: 'lb', latestWeighInKg: 80 })).toEqual({
      kg: 80,
      source: 'weighIn',
    });
  });

  it('is null with neither, or with a weight that cannot be right', () => {
    expect(resolveBodyweight({ profileBodyweight: null, unit: 'lb', latestWeighInKg: null })).toBeNull();
    expect(resolveBodyweight({ profileBodyweight: 0, unit: 'kg', latestWeighInKg: undefined })).toBeNull();
    // 18 lb is a typo; a sane weigh-in wins.
    expect(resolveBodyweight({ profileBodyweight: 18, unit: 'lb', latestWeighInKg: 81 })?.source).toBe('weighIn');
    expect(resolveBodyweight({ profileBodyweight: 900, unit: 'kg', latestWeighInKg: null })).toBeNull();
  });
});

describe('pickBest', () => {
  it('takes the best set when other sessions back it up', () => {
    const sets = [set('Bench', 100, 'a'), set('Bench', 110, 'b'), set('Bench', 120, 'c')];
    expect(pickBest(sets, 'bench', null)).toEqual({ best: sets[2], excluded: [] });
  });

  it('leaves out a one-set typo, ten times the rest', () => {
    const typo = set('Bench', 2250, 'b');
    const sets = [set('Bench', 225, 'a'), set('Bench', 230, 'a'), typo, set('Bench', 225, 'c')];
    const pick = pickBest(sets, 'bench', null);
    expect(pick.best?.e1rm).toBe(230);
    expect(pick.excluded).toEqual([typo]);
  });

  it('isn’t fooled by a typo copied to every set of one session, given a bodyweight', () => {
    const sets = [
      set('Bench', 2250, 'b'),
      set('Bench', 2250, 'b'),
      set('Bench', 2250, 'b'),
      set('Bench', 225, 'a'),
      set('Bench', 220, 'c'),
    ];
    const pick = pickBest(sets, 'bench', 180);
    expect(pick.best?.e1rm).toBe(225);
    expect(pick.excluded).toHaveLength(3);
  });

  it('keeps a real jump done for several sets of one session', () => {
    // A beginner: 95 x 5 one week, 185 x 5 for five sets the next.
    const heavy = Array.from({ length: 5 }, () => set('Squat', 216, 'w2'));
    const pick = pickBest([set('Squat', 111, 'w1'), ...heavy], 'squat', 80);
    expect(pick.best?.e1rm).toBe(216);
    expect(pick.excluded).toEqual([]);
  });

  it('doesn’t let an impossible session make a lone real one look doubtful', () => {
    const typos = [set('Squat', 2250, 'a'), set('Squat', 2250, 'a'), set('Squat', 2250, 'a')];
    const pick = pickBest([...typos, set('Squat', 315, 'b'), set('Squat', 262, 'b')], 'squat', 180);
    expect(pick.best?.e1rm).toBe(315);
    expect(pick.excluded).toEqual(typos);
  });

  it('needs two of its own sets to back a big jump when there are other workouts', () => {
    const stray = set('Squat', 300, 'w2');
    const pick = pickBest([set('Squat', 150, 'w1'), stray, set('Squat', 160, 'w2')], 'squat', null);
    expect(pick.best?.e1rm).toBe(160);
    expect(pick.excluded).toEqual([stray]);
  });

  it('counts only the real lift: not a custom bodyweight squat or a machine', () => {
    const air = set('Squat', 360, 'a', { loadType: 'bodyweight', equipment: 'bodyweight' });
    const machine = set('Squat', 300, 'a', { loadType: 'weighted', equipment: 'machine' });
    const barbell = set('Squat', 200, 'b', { loadType: 'weighted', equipment: 'barbell' });
    expect(pickBest([air, machine, barbell], 'squat', null).best).toBe(barbell);
    const assisted = set('Assisted Pull-Up', 60, 'a', { loadType: 'assisted', equipment: 'machine' });
    expect(pickBest([assisted], 'pullup', null).best).toBe(assisted);
    expect(pickBest([set('Pull-Up', 80, 'a', { loadType: 'weighted' })], 'pullup', null).best).toBeNull();
  });

  it('accepts a real jump within the ratio', () => {
    const sets = [set('Squat', 100, 'a'), set('Squat', 100 * OUTLIER_RATIO, 'b')];
    expect(pickBest(sets, 'squat', null).best?.e1rm).toBe(150);
  });

  it('checks a first workout against itself', () => {
    const typo = set('Squat', 1355, 'only');
    const sets = [set('Squat', 157, 'only'), set('Squat', 160, 'only'), typo];
    const pick = pickBest(sets, 'squat', null);
    expect(pick.best?.e1rm).toBe(160);
    expect(pick.excluded).toEqual([typo]);
  });

  it('keeps a lone set: there is nothing to check it against', () => {
    const only = set('Deadlift', 140, 'a');
    expect(pickBest([only], 'deadlift', null)).toEqual({ best: only, excluded: [] });
  });

  it('leaves out a multiple of bodyweight nobody has lifted', () => {
    // 6x bodyweight, backed up by a second typo: still impossible.
    const sets = [set('Bench', 600, 'a'), set('Bench', 590, 'b'), set('Bench', 120, 'c'), set('Bench', 115, 'd')];
    const pick = pickBest(sets, 'bench', 100);
    expect(pick.best?.e1rm).toBe(120);
    expect(pick.excluded.map((s) => s.e1rm)).toEqual([600, 590]);
  });

  it('ignores empty sets and bodyweight sets logged without a bodyweight', () => {
    const sets = [
      set('Pull-Up', 0, 'a'),
      set('Pull-Up', 20, 'b', { weight: 20, addedWeight: 20 }),
      set('Pull-Up', 105, 'c', { weight: 100, reps: 2, addedWeight: 10 }),
      set('Pull-Up', Number.NaN, 'd'),
    ];
    expect(pickBest(sets, 'pullup', null).best?.e1rm).toBe(105);
  });

  it('is empty with no sets', () => {
    expect(pickBest([], 'row', 80)).toEqual({ best: null, excluded: [] });
  });
});

describe('computeStrengthScore', () => {
  const full = [
    ...history('Barbell Back Squat', 180),
    ...history('Barbell Bench Press', 120),
    ...history('Conventional Deadlift', 220),
    ...history('Overhead Press', 70),
  ];

  it('scores the total in DOTS on the chosen table', () => {
    const s = computeStrengthScore({ sets: full, unit: 'kg', bodyweight: BW_90, table: 'men' });
    expect(s.total).toBe(520);
    expect(s.totalKg).toBe(520);
    expect(s.score).toEqual({
      kind: 'dots',
      value: dotsScore(520, 90, 'men'),
      table: 'men',
      coefficient: dotsCoefficient(90, 'men'),
    });
    expect(s.blocker).toBeNull();
    expect(s.missing).toEqual(['pullup', 'row']);
    expect(s.lifts.map((l) => l.family)).toEqual(['squat', 'bench', 'deadlift', 'press']);
    const squat = s.lifts[0];
    expect(squat.multiple).toBeCloseTo(2, 6);
    expect(squat.level?.level).toBe('advanced');
  });

  it('converts pounds to kilograms for DOTS', () => {
    const lb = full.map((x) => ({ ...x, e1rm: x.e1rm * LB_PER_KG, weight: x.weight * LB_PER_KG }));
    const s = computeStrengthScore({ sets: lb, unit: 'lb', bodyweight: BW_90, table: 'men' });
    expect(s.total).toBeCloseTo(520 * LB_PER_KG, 6);
    expect(s.totalKg).toBeCloseTo(520, 6);
    expect(s.score?.value).toBeCloseTo(dotsScore(520, 90, 'men'), 6);
    expect(s.lifts[0].multiple).toBeCloseTo(2, 6);
  });

  it('without a table, gives the total over bodyweight and no levels', () => {
    const s = computeStrengthScore({ sets: full, unit: 'kg', bodyweight: BW_90, table: null });
    expect(s.score).toEqual({ kind: 'ratio', value: 520 / 90 });
    expect(formatScore(s.score!)).toBe('5.8×');
    expect(s.lifts.every((l) => l.level == null && l.multiple != null)).toBe(true);
  });

  it('women’s table: more points and higher levels for the same lifts', () => {
    const men = computeStrengthScore({ sets: full, unit: 'kg', bodyweight: BW_90, table: 'men' });
    const women = computeStrengthScore({ sets: full, unit: 'kg', bodyweight: BW_90, table: 'women' });
    expect(women.score!.value).toBeGreaterThan(men.score!.value);
    expect(women.lifts[0].level?.level).toBe('elite');
  });

  it('needs all three lifts of the total', () => {
    const s = computeStrengthScore({
      sets: full.filter((x) => x.exerciseName !== 'Conventional Deadlift'),
      unit: 'kg',
      bodyweight: BW_90,
      table: 'men',
    });
    expect(s.total).toBeNull();
    expect(s.score).toBeNull();
    expect(s.blocker).toBe('lifts');
    expect(blockerMessage(s)).toBe('Log a deadlift to get your score.');
    // The lifts it has still get levels.
    expect(s.lifts[0].level?.level).toBe('advanced');
  });

  it('names every missing lift', () => {
    const s = computeStrengthScore({ sets: [], unit: 'kg', bodyweight: BW_90, table: 'men' });
    expect(blockerMessage(s)).toBe('Log a squat, bench press and deadlift to get your score.');
    expect(s.lifts).toEqual([]);
  });

  it('without a bodyweight, lists the lifts with no multiple or level', () => {
    const s = computeStrengthScore({ sets: full, unit: 'kg', bodyweight: null, table: 'men' });
    expect(s.total).toBe(520);
    expect(s.score).toBeNull();
    expect(s.blocker).toBe('bodyweight');
    expect(blockerMessage(s)).toBe('Add your bodyweight in Profile to get your score.');
    expect(s.lifts.every((l) => l.multiple == null && l.level == null)).toBe(true);
  });

  it('takes the best of a family’s exercises', () => {
    const s = computeStrengthScore({
      sets: [...history('Conventional Deadlift', 200), ...history('Sumo Deadlift', 210)],
      unit: 'kg',
      bodyweight: BW_90,
      table: 'men',
    });
    expect(s.lifts[0].set.exerciseName).toBe('Sumo Deadlift');
  });

  it('leaves out a typo and counts it', () => {
    const typo = set('Barbell Bench Press', 1200, 'typo');
    const s = computeStrengthScore({ sets: [...full, typo], unit: 'kg', bodyweight: BW_90, table: 'men' });
    expect(s.lifts[1].e1rm).toBe(120);
    expect(s.lifts[1].excluded).toEqual([typo]);
    expect(s.excluded).toEqual([typo]);
  });

  it('keeps the sets of a lift left with no best, and says so', () => {
    // Bodyweight mistyped as 38 kg: every deadlift is over 5.5x.
    const s = computeStrengthScore({ sets: full, unit: 'kg', bodyweight: { kg: 38, source: 'profile' }, table: 'men' });
    expect(s.missing).toContain('deadlift');
    expect(wasLeftOut(s, 'deadlift')).toBe(true);
    expect(wasLeftOut(s, 'row')).toBe(false);
    expect(s.excluded.filter((x) => x.exerciseName === 'Conventional Deadlift')).toHaveLength(3);
    expect(blockerMessage(s)).toBe('Your deadlift sets look like typos. Check them below, and your bodyweight.');
  });

  it('ignores lifts that are not main lifts', () => {
    const s = computeStrengthScore({ sets: history('Leg Press', 400), unit: 'kg', bodyweight: BW_90, table: 'men' });
    expect(s.lifts).toEqual([]);
  });
});

describe('explainScore', () => {
  it('says how a DOTS score was worked out, in plain lines', () => {
    const s = computeStrengthScore({
      sets: [
        ...history('Barbell Back Squat', 315),
        ...history('Barbell Bench Press', 225),
        ...history('Conventional Deadlift', 405),
      ],
      unit: 'lb',
      bodyweight: { kg: 81.65, source: 'weighIn' },
      table: 'men',
    });
    const lines = explainScore(s);
    expect(lines[0]).toMatch(/imported workouts included/);
    expect(lines[1]).toBe('Total: squat 315 + bench press 225 + deadlift 405 = 945 lb (428.6 kg).');
    expect(lines[2]).toBe('Bodyweight: 180 lb, your latest weigh-in.');
    expect(lines[3]).toMatch(/^DOTS, men’s table: total in kg × 0\.\d{4} .* = \d+ points\.$/);
    expect(lines.at(-1)).toMatch(/rough guides/);
  });

  it('says what is missing', () => {
    const s = computeStrengthScore({ sets: [], unit: 'kg', bodyweight: null, table: null });
    const lines = explainScore(s);
    expect(lines).toContain('Bodyweight: not set yet.');
    expect(lines.join(' ')).toMatch(/Choose a DOTS table/);
  });
});

describe('table choice', () => {
  it('reads back only what it writes', () => {
    expect(parseTableChoice('men')).toBe('men');
    expect(parseTableChoice('women')).toBe('women');
    expect(parseTableChoice('none')).toBe('none');
    expect(parseTableChoice('male')).toBeNull();
    expect(parseTableChoice(null)).toBeNull();
    expect(strengthTableKey('u1')).toBe('strength-table:u1');
  });
});

describe('buildStrengthCard', () => {
  const sets = [
    ...history('Barbell Back Squat', 315),
    ...history('Barbell Bench Press', 225),
    ...history('Conventional Deadlift', 405),
  ];
  const bodyweight: Bodyweight = { kg: 180 / LB_PER_KG, source: 'profile' };

  it('shows the score and levels, and nothing that gives the bodyweight away', () => {
    const score = computeStrengthScore({ sets, unit: 'lb', bodyweight, table: 'men' });
    const card = buildStrengthCard({ score, showLifts: false });
    expect(card.subtitle).toBe('All-time best lifts');
    expect(card.hero).toBe(String(Math.round(score.score!.value)));
    expect(card.heroLabel).toBe('DOTS points');
    expect(card.lifts.map((l) => [l.name, l.levelLabel, l.value])).toEqual([
      ['Squat', 'Intermediate', null],
      ['Bench press', 'Intermediate', null],
      ['Deadlift', 'Intermediate', null],
    ]);
    expect(card.totalLine).toBeNull();
    expect(card.footnote).toMatch(/rough guides/);
    expect(JSON.stringify(card)).not.toMatch(/180/);
  });

  it('shows the lifts and total only when asked, never with multiples', () => {
    const score = computeStrengthScore({ sets, unit: 'lb', bodyweight, table: 'men' });
    const card = buildStrengthCard({ score, showLifts: true });
    expect(card.lifts.map((l) => l.value)).toEqual(['315 lb', '225 lb', '405 lb']);
    expect(card.totalLine).toBe('Total 945 lb');
    expect(JSON.stringify(card)).not.toMatch(/BW/);
  });

  it('without a table: multiples instead of levels, dropped when lifts are shown', () => {
    const score = computeStrengthScore({ sets, unit: 'lb', bodyweight, table: null });
    const hidden = buildStrengthCard({ score, showLifts: false });
    expect(hidden.hero).toBe('5.3×');
    expect(hidden.heroLabel).toBe('bodyweight, total');
    expect(hidden.lifts.map((l) => l.value)).toEqual(['1.75× BW', '1.25× BW', '2.25× BW']);
    expect(hidden.footnote).toBe('');
    const shown = buildStrengthCard({ score, showLifts: true });
    expect(shown.lifts.map((l) => l.value)).toEqual(['315 lb', '225 lb', '405 lb']);
  });

  it('never prints a pull-up’s load, which is mostly bodyweight', () => {
    const withPullups = [...sets, ...history('Pull-Up', 228)];
    const tabled = computeStrengthScore({ sets: withPullups, unit: 'lb', bodyweight, table: 'men' });
    const shown = buildStrengthCard({ score: tabled, showLifts: true });
    expect(shown.lifts.find((l) => l.name === 'Pull-up')).toEqual({
      name: 'Pull-up',
      level: 'intermediate',
      levelLabel: 'Intermediate',
      value: null,
    });
    expect(JSON.stringify(shown)).not.toMatch(/228/);
    const untabled = computeStrengthScore({ sets: withPullups, unit: 'lb', bodyweight, table: null });
    expect(buildStrengthCard({ score: untabled, showLifts: true }).lifts.at(-1)?.value).toBe('1.27× BW');
  });

  it('has no hero until the total is in', () => {
    const score = computeStrengthScore({ sets: history('Overhead Press', 135), unit: 'lb', bodyweight, table: 'men' });
    const card = buildStrengthCard({ score, showLifts: false });
    expect(card.hero).toBeNull();
    expect(card.heroNote).toBeNull();
    expect(card.lifts).toEqual([{ name: 'Overhead press', level: 'intermediate', levelLabel: 'Intermediate', value: null }]);
  });
});
