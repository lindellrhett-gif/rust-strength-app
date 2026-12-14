import { buildStarterPresets, dayOffsets, firstWeekDates, firstWeekSplit } from '../src/domain/firstWeek';
import type { GeneratorExercise } from '../src/domain/generator';
import type { MuscleGroup } from '../src/domain/stats';

describe('the first week from the first-run answers', () => {
  it('spreads the days over the week, starting today', () => {
    expect(dayOffsets(1)).toEqual([0]);
    expect(dayOffsets(3)).toEqual([0, 2, 5]);
    expect(dayOffsets(4)).toEqual([0, 2, 4, 5]);
    expect(dayOffsets(6)).toEqual([0, 1, 2, 4, 5, 6]);
    expect(dayOffsets(9)).toHaveLength(6);
  });

  it('picks the split from days and experience', () => {
    expect(firstWeekSplit(null, 'new')).toBeNull();
    expect(firstWeekSplit(1, 'over_3')?.presets.map((p) => p.name)).toEqual(['Full body']);
    expect(firstWeekSplit(3, 'over_3')?.presets.map((p) => p.focus)).toEqual(['full-body', 'full-body']);
    expect(firstWeekSplit(4, 'one_to_3')?.presets.map((p) => p.focus)).toEqual(['upper', 'lower']);
    expect(firstWeekSplit(5, 'over_3')?.presets.map((p) => p.focus)).toEqual(['push', 'pull', 'lower']);
    expect(firstWeekSplit(5, 'new')?.presets.map((p) => p.focus)).toEqual(['full-body', 'full-body']);
  });

  it('alternates the presets across the sessions', () => {
    expect(firstWeekSplit(3, null)?.sessions).toEqual([
      { offset: 0, preset: 0 },
      { offset: 2, preset: 1 },
      { offset: 5, preset: 0 },
    ]);
  });

  it('dates the sessions from today, across a month end', () => {
    const split = firstWeekSplit(3, null)!;
    expect(firstWeekDates(split, '2026-12-30')).toEqual([
      { date: '2026-12-30', preset: 0 },
      { date: '2027-01-01', preset: 1 },
      { date: '2027-01-04', preset: 0 },
    ]);
  });
});

describe('the starter presets', () => {
  const groups: MuscleGroup[] = ['chest', 'back', 'shoulders', 'quads', 'hamstrings', 'glutes', 'biceps', 'triceps', 'calves', 'core'];
  const catalogue: GeneratorExercise[] = groups.flatMap((g) =>
    [1, 2, 3].map((n) => ({ id: `${g}${n}`, name: `${g} ${n}`, muscleGroup: g, equipment: n === 3 ? 'machine' : 'dumbbell' })),
  );

  it('builds different sessions for A and B, at the goal’s rep range', () => {
    const presets = buildStarterPresets({
      split: firstWeekSplit(3, 'one_to_3')!,
      exercises: catalogue,
      equipment: ['dumbbell'],
      repRange: [8, 12],
      experience: 'one_to_3',
    });
    expect(presets.map((p) => p.items.length)).toEqual([5, 5]);
    const a = new Set(presets[0].items.map((i) => i.exerciseId));
    expect(presets[1].items.some((i) => a.has(i.exerciseId))).toBe(false);
    for (const item of presets.flatMap((p) => p.items)) {
      expect(item).toMatchObject({ targetSets: 3, targetRepLow: 8, targetRepHigh: 12 });
      expect(item.exerciseId).not.toMatch(/3$/); // no machines
    }
  });

  it('gives a newer lifter one exercise fewer', () => {
    const presets = buildStarterPresets({
      split: firstWeekSplit(2, 'new')!,
      exercises: catalogue,
      equipment: [],
      repRange: [6, 8],
      experience: 'new',
    });
    expect(presets.map((p) => p.items.length)).toEqual([4, 4]);
  });

  it('repeats exercises rather than come up short on a small catalogue', () => {
    const small = catalogue.filter((e) => ['chest1', 'back1', 'quads1', 'shoulders1'].includes(e.id));
    const presets = buildStarterPresets({
      split: firstWeekSplit(3, 'new')!,
      exercises: small,
      equipment: [],
      repRange: [6, 8],
      experience: 'new',
    });
    expect(presets[1].items).toHaveLength(4);
  });
});

describe('what goes in a starter session', () => {
  const groups: MuscleGroup[] = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves', 'core'];
  const catalogue: GeneratorExercise[] = groups.flatMap((g) =>
    [1, 2, 3].map((n) => ({ id: `${g}${n}`, name: `${g} ${n}`, muscleGroup: g, equipment: null })),
  );
  const groupOf = (id: string) => id.replace(/\d$/, '');

  it('leads full body with chest, back and legs, every time', () => {
    for (const days of [1, 2, 3]) {
      const presets = buildStarterPresets({
        split: firstWeekSplit(days, 'new')!,
        exercises: catalogue,
        equipment: [],
        repRange: [8, 12],
        experience: 'new',
      });
      for (const preset of presets) {
        const picked = preset.items.map((i) => groupOf(i.exerciseId));
        expect(picked).toEqual(expect.arrayContaining(['chest', 'back', 'quads']));
        expect(picked).not.toContain('calves');
        expect(picked).not.toContain('core');
      }
    }
  });

  it('puts the big muscles before arms in an upper body day', () => {
    const [upper] = buildStarterPresets({
      split: firstWeekSplit(4, 'over_3')!,
      exercises: catalogue,
      equipment: [],
      repRange: [6, 8],
      experience: 'over_3',
    });
    expect(upper.items.slice(0, 3).map((i) => groupOf(i.exerciseId)).sort()).toEqual(['back', 'chest', 'shoulders']);
  });
});
