import { historyForMachine, type MachineSet } from '@/domain/machines';
import {
  recommendAssisted,
  recommendDuration,
  recommendNextWeight,
  recommendReps,
  type HoldSet,
  type LoggedSet,
  type RepSet,
} from '@/domain/recommender';
import { coachQuestion, explainSuggestion, suggestionLabel, type WhyContext } from '@/domain/suggestionWhy';

const ctx: WhyContext = {
  unit: 'lb',
  // Fixed, so the lines don't depend on today's date or the time zone.
  formatDay: (d) => new Date(d).toISOString().slice(0, 10),
  machineLabel: (id) => (id === 'cable-b' ? 'Cable B' : 'another machine'),
};

function set(weight: number, reps: number, rpe: number | null, day: number, extra: Partial<LoggedSet> = {}): LoggedSet {
  return {
    weight,
    reps,
    rpe,
    isWarmup: false,
    machineId: 'm1',
    performedAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00Z`,
    ...extra,
  };
}

const base = { targetRepLow: 6, targetRepHigh: 8, increment: 5, currentMachineId: 'm1' };

function why(history: LoggedSet[], over: Partial<typeof base> & { isFirstWorkingSet?: boolean } = {}) {
  const rec = recommendNextWeight({ ...base, ...over, history });
  return { rec, lines: explainSuggestion({ kind: 'weighted', rec }, ctx) };
}

describe('the recommender records why', () => {
  it('has no basis without a suggestion', () => {
    const rec = recommendNextWeight({ ...base, history: [] });
    expect(rec.basis).toBeUndefined();
    expect(explainSuggestion({ kind: 'weighted', rec }, ctx)).toEqual([]);
  });

  it('keeps the sets averaged, oldest first, and ignores warm-ups', () => {
    const history = [
      set(185, 6, 8, 10),
      set(95, 10, null, 11, { isWarmup: true }),
      set(185, 7, 8, 8),
    ];
    const { rec } = why(history);
    expect(rec.basis!.sets.map((s) => s.performedAt)).toEqual(['2026-12-08T10:00:00Z', '2026-12-10T10:00:00Z']);
    expect(rec.basis!.last.weight).toBe(185);
    expect(rec.basis!.last.isWarmup).toBe(false);
  });

  it('names no limit when the estimate alone set the load', () => {
    expect(why([set(185, 6, 8, 10)]).rec.basis!.limit).toBeNull();
  });

  it('names the cap when the load was held to 15% down', () => {
    // Weak older sets drag the average far below the last set.
    const weak = [1, 2, 3, 4, 5].map((d) => set(50, 5, 10, d));
    const { rec } = why([...weak, set(100, 8, 8, 9)]);
    expect(rec.basis!.limit).toBe('capDrop');
    expect(rec.suggestedWeight).toBe(85);
  });

  it('names a hard set that forced it lighter than the average said', () => {
    const strong = [1, 2, 3, 4, 5].map((d) => set(200, 8, 8, d));
    const { rec } = why([...strong, set(200, 4, 10, 9)]);
    expect(rec.basis!.limit).toBe('hardSet');
    expect(rec.suggestedWeight!).toBeLessThan(200);
  });

  it('names the one-step rule after a set past the top of the range', () => {
    const { rec } = why([set(100, 13, 10, 9)], { targetRepLow: 10, targetRepHigh: 12 });
    expect(rec.basis!.limit).toBe('overRangeStep');
    expect(rec.suggestedWeight).toBe(105);
  });

  it('says when rounding down on the first working set changed the number', () => {
    // 155 x 8 at RPE 8 prices about 167.6 for 7: nearest 170, down 165.
    expect(why([set(155, 8, 8, 9)], { isFirstWorkingSet: true }).rec.basis!.roundedEasier).toBe(true);
    expect(why([set(155, 8, 8, 9)]).rec.basis!.roundedEasier).toBe(false);
    // 145 x 8 prices about 156.8: 155 either way.
    expect(why([set(145, 8, 8, 9)], { isFirstWorkingSet: true }).rec.basis!.roundedEasier).toBe(false);
  });
});

describe('explainSuggestion, weighted', () => {
  it('gives the estimate, the set it came from, the target and the change', () => {
    const { lines } = why([set(185, 6, 8, 10)]);
    expect(lines).toEqual([
      'Estimated 1RM 234.3 lb, from 185 × 6 at RPE 8 on 2026-12-10.',
      'Set for about 7 all-out reps (RPE 10), the middle of your 6–8 range.',
      'Up 5 lb from your last set (185 lb): your estimate puts you above it.',
    ]);
  });

  it('spans several sets and says a missing RPE is read as all-out', () => {
    const { lines } = why([set(185, 8, null, 1), set(190, 6, 9, 5), set(195, 5, null, 7)]);
    expect(lines[0]).toBe(
      'Estimated 1RM 232.3 lb, from your last 3 sets (2026-12-01 to 2026-12-07), the newest counting most. Latest: 195 × 5 (no RPE, read as all-out).',
    );
    expect(lines[2]).toMatch(/^Down 5 lb from your last set \(195 lb\): the average of your recent sets puts you below it\.$/);
  });

  it('gives an easy last set as the reason for going up', () => {
    const { lines } = why([set(185, 6, 8, 8), set(185, 8, 6.5, 10)]);
    expect(lines[2]).toBe('Up 15 lb from your last set (185 lb): it felt easy at RPE 6.5, so the estimate is nudged 3% heavier.');
  });

  it('gives a hard last set as the reason for coming down', () => {
    const { lines } = why([set(185, 8, 8, 8), set(200, 4, 10, 10)]);
    expect(lines[2]).toBe('Down 20 lb from your last set (200 lb): it was RPE 10 and short of 6 reps, so the estimate is nudged 7% lighter.');
  });

  it('gives the guard when a hard set overrode the average', () => {
    const strong = [1, 2, 3, 4, 5].map((d) => set(200, 8, 8, d));
    const { lines } = why([...strong, set(200, 4, 10, 9)]);
    expect(lines[2]).toMatch(/it was RPE 10 and short of 6 reps, so this one is lighter than it\.$/);
  });

  it('says when rounding to a step undid the reason', () => {
    // The hard set takes the load to 27.9, which rounds back to 30.
    const strong = [1, 2, 3, 4, 5].map((d) => set(30, 8, 8, d));
    const { rec, lines } = why([...strong, set(30, 4, 10, 9)]);
    expect(rec.basis!.limit).toBe('hardSet');
    expect(rec.suggestedWeight).toBe(30);
    expect(lines[2]).toBe(
      'Same as your last set (30 lb): it was RPE 10 and short of 6 reps, so this one is lighter than it, but that rounds to 30 lb.',
    );
  });

  it('gives the 15% limit when it held the change back', () => {
    const weak = [1, 2, 3, 4, 5].map((d) => set(50, 5, 10, d));
    const { lines } = why([...weak, set(100, 8, 8, 9)]);
    expect(lines[2]).toBe('Down 15 lb from your last set (100 lb): your estimate says less, but a change is held to 15% at a time.');
  });

  it('gives a set past the top of the range', () => {
    const { lines } = why([set(185, 7, 9, 3), set(185, 7, 9, 5), set(185, 10, 10, 10)]);
    expect(lines[2]).toBe('Up 15 lb from your last set (185 lb): it had 10 reps, past the top of 8, so it was priced from that set alone.');
    const step = why([set(100, 13, 10, 9)], { targetRepLow: 10, targetRepHigh: 12 }).lines;
    expect(step[2]).toMatch(/past the top of 12, so this goes at least one step heavier\.$/);
    // 13 reps count as 12 in the estimate, as does an 11-rep target.
    expect(step[1]).toBe('Set for about 11 all-out reps (RPE 10), the middle of your 10–12 range.');
  });

  it('says when the target is past what the estimate credits', () => {
    const { lines } = why([set(50, 15, 9, 9)], { targetRepLow: 12, targetRepHigh: 15 });
    expect(lines[1]).toBe('Set for about 14 all-out reps (RPE 10), counted as 12 as the estimate is, the middle of your 12–15 range.');
  });

  it('mentions rounding down only when it changed the number', () => {
    expect(why([set(155, 8, 8, 9)], { isFirstWorkingSet: true }).lines[2]).toMatch(
      /Rounded down, as it is your first working set today\.$/,
    );
    expect(why([set(145, 8, 8, 9)], { isFirstWorkingSet: true }).lines.join(' ')).not.toMatch(/Rounded/);
  });

  it('says the range came from the preset', () => {
    const rec = recommendNextWeight({ ...base, history: [set(185, 6, 8, 10)] });
    const lines = explainSuggestion({ kind: 'weighted', rec }, { ...ctx, rangeFromPreset: true });
    expect(lines[1]).toMatch(/6–8 range from this preset\.$/);
  });

  it('names sets converted from another machine, and only then', () => {
    // Cable B reads twice the numbers of m1 (learned from one session on both).
    const machineSets: MachineSet[] = [
      { exerciseId: 'row', workoutId: 'a', machineId: 'cable-b', weight: 50, reps: 8, rpe: 10, performedAt: '2026-11-01T10:00:00Z' },
      { exerciseId: 'row', workoutId: 'b', machineId: 'm1', weight: 100, reps: 8, rpe: 10, performedAt: '2026-11-02T10:00:00Z' },
    ];
    const history = [set(50, 8, 8, 8, { machineId: 'cable-b' }), set(100, 8, 8, 10)];
    const converted = historyForMachine(history, 'm1', machineSets);
    expect(converted.history.find((s) => s.convertedFrom)?.convertedFrom).toEqual({
      machineId: 'cable-b',
      ratio: 2,
      weight: 50,
    });
    const { lines } = why(converted.history);
    expect(lines).toHaveLength(4);
    expect(lines[3]).toBe('1 of these sets was on Cable B, converted ×2 from sessions you did on both.');
    expect(why([set(100, 8, 8, 10)]).lines).toHaveLength(3);
  });

  it('always gives 2 to 4 lines', () => {
    const cases = [
      why([set(185, 6, 8, 10)]).lines,
      why([set(185, 8, 6.5, 10)]).lines,
      why([set(100, 13, 10, 9)], { targetRepLow: 10, targetRepHigh: 12, isFirstWorkingSet: true }).lines,
    ];
    for (const lines of cases) {
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(lines.length).toBeLessThanOrEqual(4);
    }
  });
});

describe('explainSuggestion, other kinds', () => {
  it('explains assisted sets in load moved', () => {
    const rec = recommendAssisted({ ...base, bodyWeight: 180, history: [set(130, 8, 8, 10)] });
    const lines = explainSuggestion({ kind: 'assisted', rec }, ctx);
    expect(lines[0]).toBe('Estimated 1RM 173.3 lb (bodyweight minus assistance), from 130 lb moved × 8 at RPE 8 on 2026-12-10.');
    expect(lines[2]).toBe('10 lb more moved than your last set (130 lb): your estimate puts you above it.');
  });

  it('compares assistance with assistance when the last set has it', () => {
    // 180 lb then with 60 lb assist (120 moved) for 10 reps, past the top of 8.
    const last = set(120, 10, 9, 10, { assistWeight: 60 });
    const same = recommendAssisted({ ...base, bodyWeight: 180, history: [last] });
    const lines = explainSuggestion({ kind: 'assisted', rec: same }, ctx);
    expect(lines[0]).toMatch(/from 60 lb assist × 10 at RPE 9 on 2026-12-10\.$/);
    expect(same.suggestedAssist).toBe(45);
    expect(lines[2]).toBe(
      '15 lb less assistance than your last set (60 lb): it had 10 reps, past the top of 8.',
    );
    // 20 lb heavier now: the heavier load moved still needs more assistance
    // than last time, and the line says why rather than blaming rounding.
    const heavier = recommendAssisted({ ...base, bodyWeight: 200, history: [last] });
    expect(heavier.suggestedAssist).toBe(65);
    expect(explainSuggestion({ kind: 'assisted', rec: heavier }, ctx)[2]).toBe(
      '5 lb more assistance than your last set (60 lb): it had 10 reps, past the top of 8, with your bodyweight now 200 lb (it was 180 lb).',
    );
  });

  it('says nothing for an assisted suggestion that has no bodyweight', () => {
    const rec = recommendAssisted({ ...base, bodyWeight: 0, history: [set(130, 8, 8, 10)] });
    expect(explainSuggestion({ kind: 'assisted', rec }, ctx)).toEqual([]);
  });

  const rs = (reps: number, rpe: number | null, day: number): RepSet => ({
    reps,
    rpe,
    isWarmup: false,
    addedWeight: null,
    performedAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00Z`,
  });

  it('explains a rep target', () => {
    const rec = recommendReps({ addedWeight: 0, history: [rs(10, 8, 10)] });
    expect(explainSuggestion({ kind: 'reps', rec, addedWeight: 0 }, ctx)).toEqual([
      'Estimated max 12 reps, from 10 reps at RPE 8 on 2026-12-10.',
      'Each set counts its reps plus the reps its RPE says you had left. The suggestion is a set to failure.',
      "Up 2 from your last set: that's its reps plus the 2 its RPE says you had left.",
    ]);
  });

  it('gives the rep cap only when it applied', () => {
    const capped = recommendReps({ addedWeight: 0, history: [rs(10, 8, 1), rs(10, 5, 2), rs(5, 5, 3)] });
    expect(capped.basis!.capped).toBe(true);
    expect(explainSuggestion({ kind: 'reps', rec: capped, addedWeight: 0 }, ctx)[2]).toBe(
      'Up 5 from your last set: held to 5 more than it at a time.',
    );
    const easy = recommendReps({ addedWeight: 0, history: [rs(10, 5, 10)] });
    expect(easy.basis!.capped).toBe(false);
    expect(explainSuggestion({ kind: 'reps', rec: easy, addedWeight: 25 }, ctx)[0]).toMatch(/with 25 lb added/);
  });

  it('gives the last RPE as the reason only when it agrees with the change', () => {
    // Five sets of 3 to failure, then 5 at RPE 7.5: the average still lands
    // under 5, so the suggestion comes down although the last set felt easy.
    const history = [1, 2, 3, 4, 5].map((d) => rs(3, 10, d));
    const rec = recommendReps({ addedWeight: 0, history: [...history, rs(5, 7.5, 9)] });
    expect(rec.suggestedReps).toBe(4);
    expect(explainSuggestion({ kind: 'reps', rec, addedWeight: 0 }, ctx)[2]).toBe(
      "Down 1 from your last set: that's where the average of your recent sets lands.",
    );
    // Strong older sets, then a grind: going up is not put down to the grind.
    const up = recommendReps({ addedWeight: 0, history: [...[1, 2, 3, 4, 5].map((d) => rs(15, 8, d)), rs(10, 10, 9)] });
    expect(up.suggestedReps!).toBeGreaterThan(10);
    expect(explainSuggestion({ kind: 'reps', rec: up, addedWeight: 0 }, ctx)[2]).not.toMatch(/failure/);
  });

  const hs = (seconds: number, rpe: number | null, day: number): HoldSet => ({
    seconds,
    rpe,
    isWarmup: false,
    addedWeight: null,
    performedAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00Z`,
  });

  it('explains a hold, with the step limit when it applied', () => {
    const rec = recommendDuration({ addedWeight: 0, history: [hs(60, 8, 10), hs(60, 7, 12)] });
    expect(explainSuggestion({ kind: 'hold', rec, addedWeight: 0 }, ctx)).toEqual([
      'Estimated longest hold 1:14, from your last 2 holds (2026-12-10 to 2026-12-12), the newest counting most. Latest: 1:00 at RPE 7.',
      'Each rep your RPE says you had left counts as 10% more time. Rounded to 5 seconds.',
      'Up 10s from your last hold: held to the most one suggestion can add.',
    ]);
    const plain = recommendDuration({ addedWeight: 0, history: [hs(60, null, 10)] });
    expect(plain.basis!.capped).toBe(false);
    expect(explainSuggestion({ kind: 'hold', rec: plain, addedWeight: 0 }, ctx)[2]).toBe(
      'Same as your last hold: it had no RPE, so it was read as all-out.',
    );
  });
});

describe('the coach question', () => {
  it('names the exercise and the suggested set, and asks without sending', () => {
    const rec = recommendNextWeight({ ...base, history: [set(185, 6, 8, 10)] });
    const label = suggestionLabel({ kind: 'weighted', rec }, 'lb');
    expect(label).toBe('190 lb × 6–8');
    expect(coachQuestion('Bench Press', label!)).toBe(
      'For my next set of Bench Press the app suggests 190 lb × 6–8. Why that, and is it right for me today?',
    );
  });

  it('labels each kind of suggestion', () => {
    const assisted = recommendAssisted({ ...base, bodyWeight: 180, history: [set(130, 8, 8, 10)] });
    expect(suggestionLabel({ kind: 'assisted', rec: assisted }, 'kg')).toBe('40 kg of assistance × 6–8');
    const reps = recommendReps({
      addedWeight: 10,
      history: [{ reps: 10, rpe: 8, isWarmup: false, addedWeight: 10, performedAt: '2026-12-01' }],
    });
    expect(suggestionLabel({ kind: 'reps', rec: reps, addedWeight: 10 }, 'kg')).toBe('12 reps with 10 kg added');
    const hold = recommendDuration({
      addedWeight: 0,
      history: [{ seconds: 45, rpe: 9, isWarmup: false, addedWeight: null, performedAt: '2026-12-01' }],
    });
    expect(suggestionLabel({ kind: 'hold', rec: hold, addedWeight: 0 }, 'lb')).toBe('a 50s hold');
  });

  it('has no label without a suggestion, and a fallback for a blank name', () => {
    const rec = recommendNextWeight({ ...base, history: [] });
    expect(suggestionLabel({ kind: 'weighted', rec }, 'lb')).toBeNull();
    expect(coachQuestion('  ', '100 lb × 6–8')).toMatch(/^For my next set of this exercise /);
  });
});
