import { readFileSync } from 'node:fs';

import { PROGRAMS, programById, programExercises, type Program } from '@/domain/programs/library';
import {
  cleanTrainingDays,
  daysFit,
  defaultTrainingDays,
  filterPrograms,
  fromLb,
  nextDueDay,
  nextSessionPlan,
  nextTrainingDay,
  programExerciseIds,
  programSessionDue,
  rankPrograms,
  recommendedProgram,
  rowFromState,
  sessionPlanAt,
  setsLabel,
  startingWeights,
  startProgram,
  stateFromRow,
  stateInUnit,
  stepIn,
  weekView,
  type LiftTarget,
  type ProgramState,
} from '@/domain/programs/plan';
import {
  advanceProgram,
  judgeLift,
  progressLift,
  type ProgramLoggedSet,
} from '@/domain/programs/progression';
import { recommendWithProgram, type LoggedSet, type ProgramTarget } from '@/domain/recommender';
import { explainSuggestion, type WhyContext } from '@/domain/suggestionWhy';

// --- The catalog, as in catalog.test.ts ------------------------------------------

const catalogSql =
  readFileSync('supabase/migrations/0011_exercise_types_catalog.sql', 'utf8') +
  readFileSync('supabase/migrations/0013_timed_sets_leaderboard.sql', 'utf8');
const catalog = [...catalogSql.matchAll(/\(\s*'((?:[^']|'')+)',\s*'(\w+)',\s*'(\w+)',\s*'(\w+)'\s*\)/g)].map((m) => ({
  name: m[1].replace(/''/g, "'"),
  equipment: m[3],
  loadType: m[4],
}));

const program = (id: string): Program => programById(id)!;
const linear = program('full-body-5x5');
const upperLower = program('upper-lower-4');
const wave = program('strength-wave-3');
const minimal = program('minimal-2-3');

function state(p: Program, over: Partial<ProgramState> = {}): ProgramState {
  const suggested = startingWeights({ program: p, historyByKey: {}, unit: 'lb', now: new Date('2026-12-21T12:00:00Z') });
  return {
    ...startProgram({
      program: p,
      trainingDays: defaultTrainingDays(p.dayOptions[0]),
      today: '2026-12-21',
      unit: 'lb',
      suggested,
      weights: {},
    }),
    ...over,
  };
}

const work = (weight: number, reps: number, rpe: number | null = 8): ProgramLoggedSet => ({
  weight,
  reps,
  rpe,
  isWarmup: false,
});
const sets = (n: number, weight: number, reps: number, rpe: number | null = 8) =>
  Array.from({ length: n }, () => work(weight, reps, rpe));

describe('the program library', () => {
  it('has the five programs, each with a unique id', () => {
    expect(PROGRAMS.map((p) => p.id)).toEqual([
      'full-body-5x5',
      'minimal-2-3',
      'upper-lower-4',
      'strength-wave-3',
      'push-pull-legs-6',
    ]);
  });

  it.each(PROGRAMS.map((p) => [p.id, p] as const))('%s uses weighted catalog exercises only', (_id, p) => {
    for (const e of programExercises(p)) {
      const row = catalog.find((c) => c.name === e.name);
      expect(row).toBeDefined();
      expect(row!.loadType).toBe('weighted');
    }
  });

  it.each(PROGRAMS.map((p) => [p.id, p] as const))('%s lists the equipment its exercises need', (_id, p) => {
    const needed = new Set(programExercises(p).map((e) => catalog.find((c) => c.name === e.name)!.equipment));
    expect([...needed].sort()).toEqual([...p.equipment].sort());
  });

  it.each(PROGRAMS.map((p) => [p.id, p] as const))('%s: a key is always the same exercise and rule', (_id, p) => {
    const byKey = new Map<string, string>();
    for (const s of p.sessions) {
      const names = new Set<string>();
      for (const e of s.exercises) {
        const sig = JSON.stringify({ name: e.name, rule: e.rule, stepLb: e.stepLb, startLb: e.startLb });
        expect(byKey.get(e.key) ?? sig).toBe(sig);
        byKey.set(e.key, sig);
        // Once per session: a workout holds an exercise once.
        expect(names.has(e.name)).toBe(false);
        names.add(e.name);
      }
    }
  });

  it.each(PROGRAMS.map((p) => [p.id, p] as const))('%s has sensible numbers', (_id, p) => {
    expect(p.dayOptions.length).toBeGreaterThan(0);
    expect(p.sessions.length).toBeGreaterThan(0);
    for (const e of programExercises(p)) {
      expect(e.restSeconds).toBeGreaterThanOrEqual(30);
      expect([5, 10]).toContain(e.stepLb);
      expect(e.startLb).toBeGreaterThan(0);
      if (e.rule.kind === 'double') expect(e.rule.repLow).toBeLessThan(e.rule.repHigh);
      if (e.rule.kind === 'wave') expect(p.wave?.length).toBeGreaterThan(0);
    }
  });

  it('has no trademarked program names', () => {
    const names = PROGRAMS.map((p) => p.name.toLowerCase()).join(' ');
    for (const word of ['stronglifts', 'starting strength', '5/3/1', 'wendler', 'phul', 'gzcl', 'nsuns', 'texas']) {
      expect(names).not.toContain(word);
    }
  });
});

describe('choosing a program', () => {
  it('filters by days, experience and goal', () => {
    expect(filterPrograms({ days: 4 }).map((p) => p.id)).toEqual(['upper-lower-4']);
    expect(filterPrograms({ days: 3, experience: 'new' }).map((p) => p.id)).toEqual(['full-body-5x5', 'minimal-2-3']);
    expect(filterPrograms({ goal: 'sport' }).map((p) => p.id)).toEqual(['upper-lower-4', 'strength-wave-3']);
    expect(filterPrograms({}).length).toBe(PROGRAMS.length);
  });

  it('recommends from the first-run answers', () => {
    const pick = (a: Parameters<typeof rankPrograms>[0]) => rankPrograms(a)[0].program.id;
    expect(pick({ days: 3, experience: 'new', goal: 'strength', equipment: [] })).toBe('full-body-5x5');
    expect(pick({ days: 3, experience: 'over_3', goal: 'strength', equipment: [] })).toBe('strength-wave-3');
    expect(pick({ days: 4, experience: 'one_to_3', goal: 'muscle', equipment: [] })).toBe('upper-lower-4');
    expect(pick({ days: 6, experience: 'over_3', goal: 'muscle', equipment: [] })).toBe('push-pull-legs-6');
    expect(pick({ days: 2, experience: 'one_to_3', goal: 'health', equipment: [] })).toBe('minimal-2-3');
  });

  it('prefers a program the equipment can do', () => {
    expect(rankPrograms({ days: 3, experience: 'new', goal: 'muscle', equipment: ['dumbbell'] })[0].program.id).toBe(
      'minimal-2-3',
    );
  });

  it('never recommends more days than they have', () => {
    const top = rankPrograms({ days: 5, experience: 'over_3', goal: 'muscle', equipment: [] })[0];
    expect(Math.min(...top.program.dayOptions)).toBeLessThanOrEqual(5);
  });

  it('gives reasons, and nothing with no answers', () => {
    const top = recommendedProgram({ days: 3, experience: 'new', goal: 'strength', equipment: [] })!;
    expect(top.reasons).toEqual(['fits 3 days a week', 'made for new lifters', 'built for getting stronger']);
    expect(recommendedProgram({ days: null, experience: null, goal: null, equipment: [] })).toBeNull();
    expect(recommendedProgram(null)).toBeNull();
  });
});

describe('training days', () => {
  it('spreads the default days over the week', () => {
    expect(defaultTrainingDays(3)).toEqual([1, 3, 5]);
    expect(defaultTrainingDays(4)).toEqual([1, 2, 4, 5]);
    expect(defaultTrainingDays(6)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('cleans what it is given: Monday first, once each, real days only', () => {
    expect(cleanTrainingDays([0, 5, 1, 1, 9, -1, 2.5])).toEqual([1, 5, 0]);
  });

  it('checks the number of days against the program', () => {
    expect(daysFit(linear, [1, 3, 5])).toBe(true);
    expect(daysFit(linear, [1, 3])).toBe(false);
    expect(daysFit(minimal, [2, 4])).toBe(true);
  });

  it('finds the next training day', () => {
    // December 21, 2026 is a Monday.
    expect(nextTrainingDay({ trainingDays: [3, 5] }, '2026-12-21')).toBe('2026-12-23');
    expect(nextTrainingDay({ trainingDays: [1] }, '2026-12-21')).toBe('2026-12-21');
    expect(nextTrainingDay({ trainingDays: [] }, '2026-12-21')).toBeNull();
  });
});

describe('starting weights', () => {
  const now = new Date('2026-12-21T12:00:00Z');
  const logged = (weight: number, reps: number, daysAgo: number, rpe: number | null = 10): LoggedSet => ({
    weight,
    reps,
    rpe,
    isWarmup: false,
    machineId: null,
    performedAt: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(),
  });

  it('uses the light default with no history, never under an empty bar', () => {
    const w = startingWeights({ program: linear, historyByKey: {}, unit: 'lb', now });
    expect(w.find((s) => s.key === 'squat')).toEqual({ key: 'squat', weight: 75, reason: 'startDefault', e1rm: null });
    expect(w.find((s) => s.key === 'press')!.weight).toBe(45);
    const kg = startingWeights({ program: linear, historyByKey: {}, unit: 'kg', now });
    expect(kg.find((s) => s.key === 'squat')!.weight).toBe(32.5);
    expect(kg.find((s) => s.key === 'press')!.weight).toBe(20);
  });

  it('works from the estimated 1RM, priced for the reps with two in reserve, a little under', () => {
    // 225 x 5 all-out: e1RM 262.5. Priced for 7 reps: 262.5 / 1.2333 = 212.8, x 0.9 = 191.6 -> 190.
    const w = startingWeights({ program: linear, historyByKey: { squat: [logged(225, 5, 3)] }, unit: 'lb', now });
    expect(w.find((s) => s.key === 'squat')).toEqual({ key: 'squat', weight: 190, reason: 'startHistory', e1rm: 262.5 });
  });

  it('starts a rep range in the middle of it, with two in reserve', () => {
    // Bench 6-8: priced for 9 reps. 262.5 / 1.3 = 201.9 -> 200.
    const w = startingWeights({ program: upperLower, historyByKey: { bench: [logged(225, 5, 3)] }, unit: 'lb', now });
    expect(w.find((s) => s.key === 'bench')!.weight).toBe(200);
  });

  it('sets a wave lift’s training max at 90% of the estimate', () => {
    const w = startingWeights({ program: wave, historyByKey: { squat: [logged(300, 1, 10)] }, unit: 'lb', now });
    expect(w.find((s) => s.key === 'squat')!.weight).toBe(270);
  });

  it('ignores sets older than six months and warm-ups', () => {
    const w = startingWeights({
      program: linear,
      historyByKey: { squat: [logged(400, 5, 200), { ...logged(300, 5, 1), isWarmup: true }] },
      unit: 'lb',
      now,
    });
    expect(w.find((s) => s.key === 'squat')!.reason).toBe('startDefault');
  });

  it('marks a weight the user changed as theirs', () => {
    const suggested = startingWeights({ program: linear, historyByKey: {}, unit: 'lb', now });
    const s = startProgram({
      program: linear,
      trainingDays: [5, 1, 3],
      today: '2026-12-21',
      unit: 'lb',
      suggested,
      weights: { squat: 135, bench: 65 },
    });
    expect(s.targets.squat).toMatchObject({ weight: 135, reason: 'startEdited' });
    expect(s.targets.bench).toMatchObject({ weight: 65, reason: 'startDefault' });
    expect(s.trainingDays).toEqual([1, 3, 5]);
    expect(s.completed).toBe(0);
  });
});

describe('the next session', () => {
  it('takes the sessions in turn, counting weeks by training days', () => {
    const s = state(linear);
    expect(nextSessionPlan(linear, s).session.name).toBe('Workout A');
    expect(sessionPlanAt(linear, s, 1).session.name).toBe('Workout B');
    expect(sessionPlanAt(linear, s, 2).session.name).toBe('Workout A');
    expect(sessionPlanAt(linear, s, 2).week).toBe(1);
    expect(sessionPlanAt(linear, s, 3).week).toBe(2);
    expect(sessionPlanAt(linear, s, 4).dayOfWeek).toBe(2);
  });

  it('plans the sets, reps and weights', () => {
    const plan = nextSessionPlan(linear, state(linear));
    expect(plan.items.map((i) => [i.name, setsLabel(i), i.weight])).toEqual([
      ['Barbell Back Squat', '5×5', 75],
      ['Barbell Bench Press', '5×5', 65],
      ['Bent-Over Barbell Row', '5×5', 65],
    ]);
    const ul = nextSessionPlan(upperLower, state(upperLower));
    expect(setsLabel(ul.items[0])).toBe('4×6–8');
  });

  it('runs a wave from the training max, a week per round of sessions', () => {
    const s = state(wave, { targets: { ...state(wave).targets, squat: { weight: 300, failures: 0, reason: 'startHistory', change: 0 } } });
    const at = (completed: number) => sessionPlanAt(wave, s, completed).items.find((i) => i.key === 'squat');
    expect(at(0)).toMatchObject({ sets: 3, repLow: 5, weight: 225, trainingMax: 300, pct: 0.75 });
    expect(at(3)).toMatchObject({ repLow: 3, weight: 250 }); // 247.5 -> 250
    expect(at(6)).toMatchObject({ repLow: 2, weight: 265 }); // 262.5 -> 265
    expect(at(9)).toMatchObject({ repLow: 5, weight: 180 });
    expect(sessionPlanAt(wave, s, 9).waveWeek?.deload).toBe(true);
    expect(at(12)!.pct).toBe(0.75);
  });

  it('shows the current week, what is done and what is next', () => {
    const view = weekView(linear, state(linear, { completed: 4 }));
    expect(view.map((d) => [d.day, d.plan.session.name, d.done, d.next])).toEqual([
      [1, 'Workout B', true, false],
      [3, 'Workout A', false, true],
      [5, 'Workout B', false, false],
    ]);
  });
});

describe('is a program session due?', () => {
  // Mon, Wed, Fri. December 21, 2026 is a Monday.
  const s = state(linear, { startedOn: '2026-12-20' });

  it('on a training day, yes', () => {
    expect(programSessionDue(s, '2026-12-21', false)).toBe(true);
  });

  it('on a rest day with nothing missed, no', () => {
    expect(programSessionDue({ ...s, lastSessionOn: '2026-12-21' }, '2026-12-22', false)).toBe(false);
    // Started on a Sunday, which isn't a training day.
    expect(programSessionDue(s, '2026-12-20', false)).toBe(false);
  });

  it('makes up a missed session on the next day trained', () => {
    // Monday's session done, Wednesday missed: Thursday it's due.
    expect(programSessionDue({ ...s, lastSessionOn: '2026-12-21' }, '2026-12-24', false)).toBe(true);
    // Weeks away: due.
    expect(programSessionDue({ ...s, lastSessionOn: '2026-11-01' }, '2026-12-22', false)).toBe(true);
  });

  it('not twice in a day, not after a workout today, not while paused', () => {
    expect(programSessionDue({ ...s, lastSessionOn: '2026-12-21' }, '2026-12-21', false)).toBe(false);
    expect(programSessionDue(s, '2026-12-21', true)).toBe(false);
    expect(programSessionDue({ ...s, status: 'paused' }, '2026-12-21', false)).toBe(false);
    expect(programSessionDue(null, '2026-12-21', false)).toBe(false);
  });
});

describe('judging a lift', () => {
  const item = { sets: 3, repLow: 8, repHigh: 12, weight: 100 };

  it('top, in range, missed, skipped', () => {
    expect(judgeLift(item, sets(3, 100, 12)).outcome).toBe('top');
    expect(judgeLift(item, [...sets(2, 100, 12), work(100, 9)]).outcome).toBe('inRange');
    expect(judgeLift(item, [...sets(2, 100, 12), work(100, 7)]).outcome).toBe('missed');
    expect(judgeLift(item, []).outcome).toBe('skipped');
    expect(judgeLift(item, [{ ...work(100, 12), isWarmup: true }]).outcome).toBe('skipped');
  });

  it('only counts sets at the planned weight, or heavier', () => {
    expect(judgeLift(item, sets(3, 90, 12)).outcome).toBe('missed');
    expect(judgeLift(item, sets(3, 105, 12)).outcome).toBe('top');
    // A hair under still counts.
    expect(judgeLift(item, sets(3, 99.5, 12)).outcome).toBe('top');
  });

  it('allows the slack it is given, and no more', () => {
    const curl = { sets: 2, repLow: 10, repHigh: 15, weight: 15 };
    expect(judgeLift(curl, sets(2, 12.5, 15), 2.5).outcome).toBe('top');
    expect(judgeLift(curl, sets(2, 10, 15), 2.5).outcome).toBe('missed');
  });

  it('extra sets beyond the plan don’t hurt', () => {
    expect(judgeLift(item, [...sets(3, 100, 12), work(100, 4)]).outcome).toBe('top');
  });

  it('is easy only when every counted set had an RPE of 7 or less', () => {
    expect(judgeLift(item, sets(3, 100, 12, 7)).easy).toBe(true);
    expect(judgeLift(item, sets(3, 100, 12, 8)).easy).toBe(false);
    expect(judgeLift(item, sets(3, 100, 12, null)).easy).toBe(false);
  });
});

describe('progression rules', () => {
  const squat = programExercises(linear).find((e) => e.key === 'squat')!;
  const bench = programExercises(upperLower).find((e) => e.key === 'bench')!;
  const t = (weight: number, failures = 0) => ({ weight, failures, reason: 'up' as const, change: 0 });

  it('linear: every rep adds a step, two if it felt easy', () => {
    expect(progressLift({ exercise: squat, target: t(135), judgement: { outcome: 'top', easy: false }, unit: 'lb' })).toMatchObject({
      weight: 145,
      reason: 'up',
      change: 10,
      failures: 0,
    });
    expect(progressLift({ exercise: squat, target: t(135), judgement: { outcome: 'top', easy: true }, unit: 'lb' })).toMatchObject({
      weight: 155,
      reason: 'upEasy',
    });
    expect(progressLift({ exercise: squat, target: t(60), judgement: { outcome: 'top', easy: false }, unit: 'kg' }).weight).toBe(65);
  });

  it('linear: a miss holds, the third in a row drops 10%', () => {
    const one = progressLift({ exercise: squat, target: t(200), judgement: { outcome: 'missed', easy: false }, unit: 'lb' });
    expect(one).toMatchObject({ weight: 200, failures: 1, reason: 'missed' });
    const two = progressLift({ exercise: squat, target: one, judgement: { outcome: 'missed', easy: false }, unit: 'lb' });
    expect(two.failures).toBe(2);
    const three = progressLift({ exercise: squat, target: two, judgement: { outcome: 'missed', easy: false }, unit: 'lb' });
    expect(three).toMatchObject({ weight: 180, failures: 0, reason: 'deload', change: -20 });
  });

  it('a drop never goes under an empty bar', () => {
    expect(progressLift({ exercise: squat, target: t(45, 2), judgement: { outcome: 'missed', easy: false }, unit: 'lb' }).weight).toBe(45);
  });

  it('double: the top of the range adds a step, in range holds and clears misses', () => {
    expect(progressLift({ exercise: bench, target: t(185), judgement: { outcome: 'top', easy: true }, unit: 'lb' })).toMatchObject({
      weight: 190,
      reason: 'up',
    });
    expect(progressLift({ exercise: bench, target: t(185, 1), judgement: { outcome: 'inRange', easy: false }, unit: 'lb' })).toMatchObject({
      weight: 185,
      failures: 0,
      reason: 'held',
    });
  });

  it('double: two misses in a row drop 10%', () => {
    expect(progressLift({ exercise: bench, target: t(185, 1), judgement: { outcome: 'missed', easy: false }, unit: 'lb' })).toMatchObject({
      weight: 165,
      reason: 'deload',
    });
  });

  it('skipped: nothing changes', () => {
    const target = t(185, 1);
    expect(progressLift({ exercise: bench, target, judgement: { outcome: 'skipped', easy: false }, unit: 'lb' })).toBe(target);
  });
});

describe('a wave cycle', () => {
  const squat = programExercises(wave).find((e) => e.key === 'squat')!;
  const weeks = wave.wave!;
  const run = (target: LiftTarget, outcomes: ('top' | 'missed' | 'skipped')[]) =>
    outcomes.reduce<LiftTarget>(
      (t, outcome, i) =>
        progressLift({ exercise: squat, target: t, judgement: { outcome, easy: false }, unit: 'lb', waveWeek: weeks[i], wave: weeks }),
      target,
    );
  const base = (): LiftTarget => ({ weight: 300, failures: 0, reason: 'startHistory', change: 0, heavyHit: null });

  it('moves the training max up after a full heaviest week, at the end of the cycle', () => {
    const afterHeavy = run(base(), ['top', 'top', 'top']);
    expect(afterHeavy).toMatchObject({ weight: 300, heavyHit: true });
    expect(run(base(), ['top', 'top', 'top', 'top'])).toMatchObject({ weight: 310, reason: 'cycleUp', heavyHit: null });
  });

  it('holds it after a short heaviest week, and drops it after two such cycles', () => {
    const one = run(base(), ['top', 'top', 'missed', 'top']);
    expect(one).toMatchObject({ weight: 300, reason: 'cycleHeld', failures: 1 });
    const two = run(one, ['top', 'top', 'missed', 'skipped']);
    expect(two).toMatchObject({ weight: 270, reason: 'cycleDeload', failures: 0 });
  });

  it('a heaviest week not done at all holds it without counting a miss', () => {
    expect(run(base(), ['top', 'top', 'skipped', 'top'])).toMatchObject({ weight: 300, reason: 'cycleHeld', failures: 0 });
  });
});

describe('advancing the program', () => {
  it('moves on one session and the weights with it', () => {
    const s = state(linear, { currentWorkoutId: 'w1' });
    const next = advanceProgram({
      state: s,
      workoutId: 'w1',
      today: '2026-12-21',
      setsByKey: { squat: sets(5, 75, 5), bench: [...sets(4, 65, 5), work(65, 3)], row: sets(5, 65, 5, 6) },
    })!;
    expect(next.state).toMatchObject({ completed: 1, lastSessionOn: '2026-12-21', currentWorkoutId: null, lastWorkoutId: 'w1' });
    expect(next.state.targets.squat).toMatchObject({ weight: 85, reason: 'up' });
    expect(next.state.targets.bench).toMatchObject({ weight: 65, reason: 'missed', failures: 1 });
    expect(next.state.targets.row).toMatchObject({ weight: 75, reason: 'upEasy' });
    // Not in Workout A: untouched.
    expect(next.state.targets.press).toEqual(s.targets.press);
    expect(next.results.map((r) => r.outcome)).toEqual(['top', 'missed', 'top']);
    expect(nextSessionPlan(linear, next.state).session.name).toBe('Workout B');
  });

  it('counts a workout once', () => {
    const s = state(linear, { lastWorkoutId: 'w1' });
    expect(advanceProgram({ state: s, workoutId: 'w1', today: '2026-12-21', setsByKey: { squat: sets(5, 75, 5) } })).toBeNull();
  });

  it('doesn’t move on for a workout with none of the session’s lifts', () => {
    expect(advanceProgram({ state: state(linear), workoutId: 'w2', today: '2026-12-21', setsByKey: {} })).toBeNull();
  });

  it('works through a wave week by week', () => {
    let s = state(wave);
    const tm = s.targets.squat.weight;
    for (let i = 0; i < 12; i += 1) {
      const plan = nextSessionPlan(wave, s);
      const setsByKey = Object.fromEntries(plan.items.map((it) => [it.key, sets(it.sets, it.weight, it.repHigh)]));
      s = advanceProgram({ state: s, workoutId: `w${i}`, today: '2026-12-21', setsByKey })!.state;
    }
    expect(s.completed).toBe(12);
    expect(s.targets.squat).toMatchObject({ weight: tm + 10, reason: 'cycleUp' });
    expect(s.targets.bench.reason).toBe('cycleUp');
  });
});

describe('units and the stored row', () => {
  it('converts a program’s pounds to real steps', () => {
    expect(fromLb(135, 'kg')).toBe(60);
    expect(fromLb(137, 'lb')).toBe(135);
    expect(stepIn(10, 'kg')).toBe(5);
    expect(stepIn(5, 'kg')).toBe(2.5);
  });

  it('converts the weights when the profile’s unit changes', () => {
    const s = state(linear);
    const kg = stateInUnit({ ...s, targets: { squat: { weight: 225, failures: 0, reason: 'up', change: 10 } } }, 'kg');
    expect(kg.unit).toBe('kg');
    expect(kg.targets.squat.weight).toBeCloseTo(102.06, 2);
    // Planned on a real step.
    expect(nextSessionPlan(linear, kg).items[0].weight).toBe(102.5);
    // And back again, nothing lost.
    expect(stateInUnit(kg, 'lb').targets.squat.weight).toBeCloseTo(225, 1);
    expect(stateInUnit(s, 'lb')).toBe(s);
  });

  it('reads back what it writes, and refuses what it can’t read', () => {
    const s = state(upperLower, { completed: 7, status: 'paused' });
    expect(stateFromRow(rowFromState('u1', s))).toEqual(s);
    expect(stateFromRow(null)).toBeNull();
    expect(stateFromRow({ ...rowFromState('u1', s), program_id: 'from-a-later-version' })).toBeNull();
    const odd = stateFromRow({
      ...rowFromState('u1', s),
      targets: { bench: { weight: 'heavy' }, row: { weight: 95, failures: -2, reason: '??' } },
    })!;
    expect(odd.targets.bench).toBeUndefined();
    expect(odd.targets.row).toEqual({ weight: 95, failures: 0, reason: 'startDefault', change: 0, heavyHit: null });
  });

  it('matches program exercises to catalog ids, the catalog first', () => {
    const ids = programExerciseIds(linear, [
      { id: 'mine', name: 'barbell back squat', user_id: 'u1' },
      { id: 'cat', name: 'Barbell Back Squat', user_id: null },
      { id: 'b', name: 'Barbell Bench Press', user_id: null },
    ]);
    expect(ids).toEqual({ squat: 'cat', bench: 'b' });
  });
});

describe('the recommender in a program session', () => {
  const target: ProgramTarget = {
    weight: 135,
    sets: 5,
    repLow: 5,
    repHigh: 5,
    programName: 'Full Body 5×5',
    heading: 'Week 2 · Workout A',
    reason: 'up',
    change: 10,
  };
  const day = (d: number, weight: number, reps: number, rpe: number | null): LoggedSet => ({
    weight,
    reps,
    rpe,
    isWarmup: false,
    machineId: null,
    performedAt: `2026-12-${String(d).padStart(2, '0')}T10:00:00Z`,
  });
  const input = {
    targetRepLow: 5,
    targetRepHigh: 5,
    increment: 5,
    currentMachineId: null,
    history: [day(14, 125, 5, 9)],
    isFirstWorkingSet: true,
  };
  const ctx: WhyContext = { unit: 'lb', formatDay: (d) => new Date(d).toISOString().slice(0, 10) };

  it('suggests the program’s weight and range, and says why', () => {
    const rec = recommendWithProgram({ ...input, program: target, sessionSets: [] });
    expect(rec.suggestedWeight).toBe(135);
    expect(rec.repRange).toEqual([5, 5]);
    expect(rec.program.easedOff).toBe(false);
    const lines = explainSuggestion({ kind: 'weighted', rec }, ctx);
    expect(lines[0]).toBe('Your program set this: 5×5 at 135 lb (Full Body 5×5, Week 2 · Workout A).');
    expect(lines[1]).toBe('Up 10 lb from last time, as every set reached the top of the reps.');
    expect(lines[lines.length - 1]).toMatch(/^For reference, your estimated 1RM is /);
  });

  it('suggests it with no history at all', () => {
    const rec = recommendWithProgram({ ...input, history: [], program: { ...target, reason: 'startDefault' }, sessionSets: [] });
    expect(rec.suggestedWeight).toBe(135);
    const lines = explainSuggestion({ kind: 'weighted', rec }, ctx);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/light starting weight/);
  });

  it('rounds up to the equipment’s step, never down, and says so', () => {
    const rec = recommendWithProgram({ ...input, increment: 25, program: target, sessionSets: [] });
    expect(rec.suggestedWeight).toBe(150);
    expect(recommendWithProgram({ ...input, increment: 10, program: target, sessionSets: [] }).suggestedWeight).toBe(140);
    expect(explainSuggestion({ kind: 'weighted', rec }, ctx)).toContain('Rounded to 150 lb for the equipment in use.');
  });

  it('eases off after a set today short of the reps, never above the program', () => {
    const today = [day(21, 135, 5, 9), day(21, 135, 3, 10)];
    const rec = recommendWithProgram({ ...input, isFirstWorkingSet: false, program: target, sessionSets: today });
    expect(rec.program.easedOff).toBe(true);
    expect(rec.suggestedWeight!).toBeLessThan(135);
    expect(explainSuggestion({ kind: 'weighted', rec }, ctx).some((l) => l.startsWith('Your last set today was short'))).toBe(true);
    // A good set today: the program's weight.
    const fine = recommendWithProgram({ ...input, isFirstWorkingSet: false, program: target, sessionSets: [day(21, 135, 5, 6)] });
    expect(fine.suggestedWeight).toBe(135);
  });

  it('explains a wave lift from its training max', () => {
    const rec = recommendWithProgram({
      ...input,
      program: { ...target, weight: 250, sets: 3, repLow: 3, repHigh: 3, trainingMax: 300, pct: 0.825, reason: 'cycleUp' },
      sessionSets: [],
    });
    const lines = explainSuggestion({ kind: 'weighted', rec }, ctx);
    expect(lines[0]).toContain('82.5% of your 300 lb training max');
    expect(lines[1]).toMatch(/training max went up 10 lb/);
  });
});

describe('when the next session is due', () => {
  const s = state(linear, { startedOn: '2026-12-20' });

  it('today when it is due today', () => {
    expect(nextDueDay(s, '2026-12-21', true)).toBe('2026-12-21');
  });

  it('the next training day after a session today', () => {
    expect(nextDueDay({ ...s, lastSessionOn: '2026-12-21' }, '2026-12-21', false)).toBe('2026-12-23');
  });

  it('tomorrow, when today’s training day went to something else', () => {
    // Monday was a training day, but a planned preset was done instead.
    expect(nextDueDay(s, '2026-12-21', false)).toBe('2026-12-22');
  });

  it('nothing while paused', () => {
    expect(nextDueDay({ ...s, status: 'paused' }, '2026-12-21', true)).toBeNull();
  });
});
