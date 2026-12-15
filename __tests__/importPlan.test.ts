import { CHUNK_SETS, CHUNK_WORKOUTS, chunkWorkouts, planImport, type ExerciseChoice } from '../src/domain/importPlan';
import { exportCsv, exportFileName, exportRows, formatClock, type ExportSet, type ExportWorkout } from '../src/domain/workoutExport';
import { formulaEscape, formulaUnescape, parseCsv } from '../src/domain/csv';
import { exerciseKey, parseWorkoutFile, type RawSet, type RawWorkout } from '../src/domain/workoutImport';

const NOW = new Date('2026-12-15T20:00:00Z');

const workout = (sets: Partial<RawSet>[], extra: Partial<RawWorkout> = {}): RawWorkout => ({
  startedAt: '2026-12-01T18:00:00.000Z',
  endedAt: '2026-12-01T19:00:00.000Z',
  name: 'Push',
  note: null,
  sets: sets.map((s) => ({
    exerciseName: 'Bench Press (Barbell)',
    weight: null,
    reps: null,
    seconds: null,
    distance: null,
    rpe: null,
    isWarmup: false,
    ...s,
  })),
  ...extra,
});

const choices: Record<string, ExerciseChoice | null> = {
  [exerciseKey('Bench Press (Barbell)')]: { exerciseId: 'bench', loadType: 'weighted' },
  [exerciseKey('Pull Up')]: { exerciseId: 'pullup', loadType: 'bodyweight' },
  [exerciseKey('Pull Up (Assisted)')]: { exerciseId: 'assisted-pullup', loadType: 'assisted' },
  [exerciseKey('Plank')]: { exerciseId: 'plank', loadType: 'timed' },
  [exerciseKey('Zercher Lunge')]: null,
};

describe('sets stored as the app stores them', () => {
  const plan = (sets: Partial<RawSet>[], bodyWeight: number | null = 180) =>
    planImport([workout(sets)], { choices, bodyWeight, unit: 'lb', now: NOW });

  it('a weighted set is its weight', () => {
    const p = plan([{ weight: 185, reps: 5, rpe: 8, isWarmup: false }, { weight: 95, reps: 10, isWarmup: true }]);
    expect(p.workouts[0].sets).toEqual([
      { exercise_id: 'bench', weight: 185, reps: 5, rpe: 8, is_warmup: false, is_bodyweight: false, added_weight: null, assist_weight: null, duration_seconds: null },
      { exercise_id: 'bench', weight: 95, reps: 10, rpe: null, is_warmup: true, is_bodyweight: false, added_weight: null, assist_weight: null, duration_seconds: null },
    ]);
    expect(p.sets).toBe(2);
  });

  it('a bodyweight set is bodyweight plus what was added', () => {
    const [weighted, plain] = plan([
      { exerciseName: 'Pull Up', weight: 25, reps: 6 },
      { exerciseName: 'Pull Up', weight: null, reps: 10 },
    ]).workouts[0].sets;
    expect(weighted).toMatchObject({ weight: 205, added_weight: 25, is_bodyweight: true, reps: 6 });
    expect(plain).toMatchObject({ weight: 180, added_weight: 0, is_bodyweight: true });
  });

  it('a bodyweight set over the weight cap once bodyweight is added is skipped', () => {
    const p = plan([{ exerciseName: 'Pull Up', weight: 2100, reps: 1 }]);
    expect(p.workouts).toHaveLength(0);
    expect(p.skipped.badNumber).toBe(1);
  });

  it('a fraction of a rep or second that rounds to nothing is no reps or time', () => {
    const p = plan([{ weight: 100, reps: 0.4 }, { exerciseName: 'Plank', seconds: 0.3 }]);
    expect(p.workouts).toHaveLength(0);
    expect(p.skipped).toEqual({ needsReps: 1, needsTime: 1 });
  });

  it('without a bodyweight, only what was added counts', () => {
    expect(plan([{ exerciseName: 'Pull Up', weight: 25, reps: 6 }], null).workouts[0].sets[0].weight).toBe(25);
  });

  it('an assisted set is bodyweight minus the assistance, written either way', () => {
    const sets = plan([
      { exerciseName: 'Pull Up (Assisted)', weight: 40, reps: 8 },
      { exerciseName: 'Pull Up (Assisted)', weight: -40, reps: 8 },
      { exerciseName: 'Pull Up', weight: -30, reps: 5 },
    ]).workouts[0].sets;
    expect(sets.map((s) => [s.weight, s.assist_weight])).toEqual([[140, 40], [140, 40], [150, 30]]);
  });

  it('an assisted set needs a bodyweight, and assistance under it', () => {
    expect(plan([{ exerciseName: 'Pull Up (Assisted)', weight: 40, reps: 8 }], null).skipped).toEqual({ needsBodyweight: 1 });
    expect(plan([{ exerciseName: 'Pull Up (Assisted)', weight: 200, reps: 8 }]).skipped).toEqual({ badNumber: 1 });
    expect(plan([{ weight: -40, reps: 8 }]).skipped).toEqual({ badNumber: 1 });
  });

  it('a hold is one rep of its time, with only the added weight', () => {
    const [hold] = plan([{ exerciseName: 'Plank', weight: 0, reps: 0, seconds: 62.4 }]).workouts[0].sets;
    expect(hold).toMatchObject({ reps: 1, duration_seconds: 62, weight: 0, added_weight: 0, is_bodyweight: true });
    expect(plan([{ exerciseName: 'Plank', reps: 3 }]).skipped).toEqual({ needsTime: 1 });
  });

  it('a set with no reps, or impossible numbers, is left out', () => {
    expect(plan([{ weight: 100, seconds: 30 }]).skipped).toEqual({ needsReps: 1 });
    expect(plan([{ weight: 5000, reps: 1 }]).skipped).toEqual({ badNumber: 1 });
    expect(plan([{ weight: 100, reps: 5000 }]).skipped).toEqual({ badNumber: 1 });
  });

  it('an exercise the person skipped, or never matched, is left out, and so is a workout left empty', () => {
    const p = plan([{ exerciseName: 'Zercher Lunge', weight: 100, reps: 5 }, { exerciseName: 'Unknown', weight: 1, reps: 1 }]);
    expect(p.workouts).toEqual([]);
    expect(p.skipped).toEqual({ skippedExercise: 2 });
  });

  it('rounds reps to whole numbers', () => {
    expect(plan([{ weight: 100, reps: 5.4 }]).workouts[0].sets[0].reps).toBe(5);
  });

  it('keeps a set’s own time only when the server would take it', () => {
    const p = plan([
      { weight: 100, reps: 5, performedAt: '2026-12-01T18:10:00.000Z' },
      { weight: 100, reps: 5, performedAt: '2026-11-01T18:10:00.000Z' },
      { weight: 100, reps: 5, performedAt: 'garbage' },
    ]);
    expect(p.workouts[0].sets.map((s) => s.performed_at)).toEqual(['2026-12-01T18:10:00.000Z', undefined, undefined]);
  });
});

describe('chunks', () => {
  it('hold at most 50 workouts', () => {
    const many = Array.from({ length: 120 }, () => ({ sets: [1] }));
    expect(chunkWorkouts(many).map((c) => c.length)).toEqual([CHUNK_WORKOUTS, CHUNK_WORKOUTS, 20]);
  });

  it('and at most 3,000 sets', () => {
    const big = Array.from({ length: 30 }, () => ({ sets: Array.from({ length: 140 }, () => 1) }));
    const chunks = chunkWorkouts(big);
    expect(chunks.every((c) => c.reduce((n, w) => n + w.sets.length, 0) <= CHUNK_SETS)).toBe(true);
    expect(chunks.flat()).toHaveLength(30);
  });

  it('is empty for nothing', () => {
    expect(chunkWorkouts([])).toEqual([]);
  });
});

describe('the export', () => {
  const workouts: ExportWorkout[] = [
    { id: 'w2', started_at: '2026-12-03T07:30:00.000Z', ended_at: '2026-12-03T08:15:30.000Z', name: 'Pull, heavy', note: 'Grip gave out\n"next time" straps' },
    { id: 'w1', started_at: '2026-12-01T18:00:00.000Z', ended_at: '2026-12-01T19:05:00.000Z', name: null, note: null },
    // Text a spreadsheet would run as a formula.
    { id: 'w3', started_at: '2026-12-05T18:00:00.000Z', ended_at: null, name: '=HYPERLINK("x")', note: "@home\n'-not a formula" },
  ];
  const base = { rpe: null, is_warmup: false, is_bodyweight: false, added_weight: null, assist_weight: null, duration_seconds: null };
  const sets: ExportSet[] = [
    { ...base, workout_id: 'w1', exercise_name: 'Barbell Bench Press', order_index: 1, performed_at: '2026-12-01T18:10:00.000Z', weight: 185, reps: 5, rpe: 8 },
    { ...base, workout_id: 'w1', exercise_name: 'Barbell Bench Press', order_index: 0, performed_at: '2026-12-01T18:05:00.000Z', weight: 95, reps: 10, is_warmup: true },
    { ...base, workout_id: 'w1', exercise_name: 'Plank', order_index: 2, performed_at: '2026-12-01T18:30:00.000Z', weight: 10, reps: 1, is_bodyweight: true, added_weight: 10, duration_seconds: 75 },
    { ...base, workout_id: 'w2', exercise_name: 'Pull-Up', order_index: 0, performed_at: '2026-12-03T07:35:00.000Z', weight: 205.5, reps: 6, rpe: 9.5, is_bodyweight: true, added_weight: 25.5 },
    { ...base, workout_id: 'w2', exercise_name: 'Assisted Pull-Up', order_index: 1, performed_at: '2026-12-03T07:45:00.000Z', weight: 140, reps: 8, is_bodyweight: true, assist_weight: 40 },
    { ...base, workout_id: 'w2', exercise_name: 'My Odd Exercise, “quoted”', order_index: 2, performed_at: '2026-12-03T07:50:00.000Z', weight: 0, reps: 12 },
    { ...base, workout_id: 'w3', exercise_name: 'Dip', order_index: 0, performed_at: '2026-12-05T18:05:00.000Z', weight: 180, reps: 10, is_bodyweight: true },
  ];

  it('has a header and one row per set, oldest workout first, in set order', () => {
    const rows = exportRows(workouts, sets, 'lb');
    expect(rows[0]).toContain('Workout Start');
    expect(rows).toHaveLength(sets.length + 1);
    expect(rows.slice(1).map((r) => r[4])).toEqual([
      'Barbell Bench Press', 'Barbell Bench Press', 'Plank', 'Pull-Up', 'Assisted Pull-Up', 'My Odd Exercise, “quoted”', 'Dip',
    ]);
    expect(rows[1][3]).toBe('1:05:00');
    expect(rows[1].slice(7, 12)).toEqual(['95', 'lb', '10', '', 'yes']);
  });

  it('keeps a spreadsheet from running text as a formula', () => {
    const rows = exportRows(workouts, sets, 'lb');
    const dip = rows.find((r) => r[4] === 'Dip')!;
    expect(dip[2]).toBe(`'=HYPERLINK("x")`);
    expect(dip[16]).toBe("'@home\n'-not a formula");
    for (const text of ['=1+1', '+x', '-x', '@x', "'=x", "''+x", "it's", "'plain"]) {
      expect(formulaUnescape(formulaEscape(text))).toBe(text);
    }
    expect(formulaEscape("'plain")).toBe("'plain");
  });

  it('names the file by the day', () => {
    expect(exportFileName('2026-12-15')).toBe('rust-strength-workouts-2026-12-15.csv');
    expect(formatClock(3930)).toBe('1:05:30');
  });

  it('imports back exactly as it was stored', () => {
    const csv = exportCsv(workouts, sets, 'kg');
    const parsed = parseWorkoutFile(csv, NOW);
    expect(parsed.source).toBe('rust_strength');
    expect(parsed.unit).toBe('kg');

    const ids: Record<string, ExerciseChoice> = {
      [exerciseKey('Barbell Bench Press')]: { exerciseId: 'bench', loadType: 'weighted' },
      [exerciseKey('Plank')]: { exerciseId: 'plank', loadType: 'timed' },
      [exerciseKey('Pull-Up')]: { exerciseId: 'pullup', loadType: 'bodyweight' },
      [exerciseKey('Assisted Pull-Up')]: { exerciseId: 'assisted', loadType: 'assisted' },
      [exerciseKey('My Odd Exercise, “quoted”')]: { exerciseId: 'odd', loadType: 'weighted' },
      [exerciseKey('Dip')]: { exerciseId: 'dip', loadType: 'bodyweight' },
    };
    // A different bodyweight now must not change what was stored.
    const plan = planImport(parsed.workouts, { choices: ids, bodyWeight: 70, unit: 'kg', now: NOW });
    expect(plan.skipped).toEqual({});

    const nameOf: Record<string, string> = { bench: 'Barbell Bench Press', plank: 'Plank', pullup: 'Pull-Up', assisted: 'Assisted Pull-Up', odd: 'My Odd Exercise, “quoted”', dip: 'Dip' };
    const back = plan.workouts.flatMap((w) =>
      w.sets.map((s) => ({
        started_at: w.started_at,
        ended_at: w.ended_at,
        name: w.name,
        note: w.note,
        exercise_name: nameOf[s.exercise_id],
        performed_at: s.performed_at,
        weight: s.weight,
        reps: s.reps,
        rpe: s.rpe,
        is_warmup: s.is_warmup,
        is_bodyweight: s.is_bodyweight,
        added_weight: s.added_weight,
        assist_weight: s.assist_weight,
        duration_seconds: s.duration_seconds,
      })),
    );
    const byId = Object.fromEntries(workouts.map((w) => [w.id, w]));
    const expected = [...sets]
      .sort((a, b) => byId[a.workout_id].started_at.localeCompare(byId[b.workout_id].started_at) || a.order_index - b.order_index)
      .map((s) => {
        const w = byId[s.workout_id];
        return {
          started_at: w.started_at,
          // A session never finished comes back as one that ended when it started.
          ended_at: w.ended_at ?? w.started_at,
          name: w.name,
          note: w.note,
          exercise_name: s.exercise_name,
          performed_at: s.performed_at,
          weight: s.weight,
          reps: s.reps,
          rpe: s.rpe,
          is_warmup: s.is_warmup,
          is_bodyweight: s.is_bodyweight,
          added_weight: s.added_weight,
          assist_weight: s.assist_weight,
          duration_seconds: s.duration_seconds,
        };
      });
    expect(back).toEqual(expected);
  });

  it('opens as a plain table in a spreadsheet', () => {
    const table = parseCsv(exportCsv(workouts, sets, 'lb'));
    expect(table.every((r) => r.length === table[0].length)).toBe(true);
  });
});
