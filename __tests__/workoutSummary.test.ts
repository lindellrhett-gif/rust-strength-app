import {
  extractRecords,
  buildSummary,
  longestHolds,
  setsByMuscle,
  summarizeSession,
  summaryHeadline,
  topSetOf,
  topSets,
  type SessionSet,
  type SummaryExerciseRow,
} from '@/domain/workoutSummary';

describe('session helpers', () => {
  const sets: SessionSet[] = [
    { exercise_id: 'bench', is_warmup: true, weight: 95, reps: 10, duration_seconds: null },
    { exercise_id: 'bench', is_warmup: false, weight: 185, reps: 5, duration_seconds: null },
    { exercise_id: 'bench', is_warmup: false, weight: 185, reps: 4, duration_seconds: null },
    { exercise_id: 'plank', is_warmup: false, weight: 0, reps: 1, duration_seconds: 60 },
    { exercise_id: 'plank', is_warmup: false, weight: 0, reps: 1, duration_seconds: 75 },
    { exercise_id: 'mystery', is_warmup: false, weight: 50, reps: 10, duration_seconds: null },
  ];

  it('totals working sets only and measures the session', () => {
    const s = summarizeSession('2026-10-25T17:00:00Z', '2026-10-25T18:05:30Z', sets, []);
    expect(s.totalSets).toBe(5);
    expect(s.totalReps).toBe(21);
    expect(s.totalVolume).toBe(185 * 9 + 500);
    expect(s.durationSeconds).toBe(3930);
  });

  it('measures an unfinished session up to now', () => {
    const now = new Date('2026-10-25T17:30:00Z');
    expect(summarizeSession('2026-10-25T17:00:00Z', null, [], [], now).durationSeconds).toBe(1800);
    expect(summarizeSession(null, null, [], [], now).durationSeconds).toBe(0);
  });

  it('keeps the longest hold per exercise', () => {
    expect(longestHolds(sets)).toEqual({ plank: 75 });
  });

  it('keeps the top sets per exercise, each with its own reps', () => {
    const set = (exercise_id: string, weight: number, reps: number, e1rm: number, is_warmup = false): SessionSet => ({
      exercise_id,
      is_warmup,
      weight,
      reps,
      e1rm,
      duration_seconds: null,
    });
    const top = topSets([
      set('bench', 245, 6, 294),
      set('bench', 290, 1, 290),
      set('bench', 300, 1, 300, true),
      set('pushup', 0, 12, 0),
      set('pushup', 0, 20, 0),
      ...sets.filter((s) => s.exercise_id === 'plank'),
    ]);
    expect(top).toEqual({
      bench: { heaviest: { weight: 290, reps: 1 }, bestE1rm: { weight: 245, reps: 6 }, e1rm: 294 },
      pushup: { heaviest: { weight: 0, reps: 20 }, bestE1rm: { weight: 0, reps: 12 }, e1rm: 0 },
    });
    // At the same weight, the set with more reps is the heaviest.
    expect(topSets(sets).bench.heaviest).toEqual({ weight: 185, reps: 5 });
  });

  it('shows the set behind an e1RM record, else the heaviest', () => {
    const top = {
      bench: { heaviest: { weight: 290, reps: 1 }, bestE1rm: { weight: 245, reps: 6 }, e1rm: 294 },
    };
    const bench = (over: Partial<SummaryExerciseRow>) =>
      row({ exerciseId: 'bench', bestWeight: 290, bestReps: 6, bestE1rm: 294, ...over });
    expect(topSetOf(top, bench({ isWeightPr: true }))).toEqual({ weight: 290, reps: 1 });
    expect(topSetOf(top, bench({}))).toEqual({ weight: 290, reps: 1 });
    expect(topSetOf(top, bench({ isE1rmPr: true }))).toEqual({ weight: 245, reps: 6 });
    // A weight record wins over an e1RM one, as in extractRecords.
    expect(topSetOf(top, bench({ isWeightPr: true, isE1rmPr: true }))).toEqual({ weight: 290, reps: 1 });
  });

  it('shows only the weight when no logged set backs the reps', () => {
    const top = {
      bench: { heaviest: { weight: 275, reps: 1 }, bestE1rm: { weight: 275, reps: 1 }, e1rm: 275 },
    };
    // The server's row is newer than the cached sets (an edit from 275 to 290).
    expect(topSetOf(top, row({ exerciseId: 'bench', bestWeight: 290, bestReps: 6 }))).toEqual({
      weight: 290,
      reps: null,
    });
    expect(topSetOf(top, row({ exerciseId: 'bench', bestWeight: 290, bestE1rm: 300, isE1rmPr: true }))).toEqual({
      weight: 290,
      reps: null,
    });
    // No sets at all.
    expect(topSetOf({}, row({ exerciseId: 'row', bestWeight: 135, bestReps: 8 }))).toEqual({ weight: 135, reps: null });
    // Bodyweight: every set was at 0, so the most reps is a real set.
    expect(topSetOf({}, row({ exerciseId: 'pushup', bestWeight: 0, bestReps: 20 }))).toEqual({ weight: 0, reps: 20 });
  });

  it('counts working sets per muscle group, skipping unknown exercises', () => {
    const groups: Record<string, string> = { bench: 'chest', plank: 'core' };
    expect(setsByMuscle(sets, (id) => groups[id])).toEqual({ chest: 2, core: 2 });
  });
});

function row(partial: Partial<SummaryExerciseRow> = {}): SummaryExerciseRow {
  return {
    exerciseId: 'e1',
    exerciseName: 'Bench Press',
    workingSets: 3,
    volume: 3000,
    bestWeight: 200,
    bestReps: 8,
    bestE1rm: 250,
    prevBestWeight: 185,
    prevBestE1rm: 235,
    isWeightPr: false,
    isE1rmPr: false,
    ...partial,
  };
}

describe('extractRecords', () => {
  it('reports a weight PR with the margin over the old mark', () => {
    const [pr] = extractRecords([row({ isWeightPr: true })]);
    expect(pr.kind).toBe('weight');
    expect(pr.value).toBe(200);
    expect(pr.previous).toBe(185);
    expect(pr.delta).toBe(15);
  });

  it('treats a first-ever lift as a record with no delta', () => {
    const [pr] = extractRecords([
      row({ isWeightPr: true, prevBestWeight: null, prevBestE1rm: null }),
    ]);
    expect(pr.previous).toBeNull();
    expect(pr.delta).toBeNull();
  });

  it('does not double-report when both weight and e1RM improved', () => {
    const records = extractRecords([row({ isWeightPr: true, isE1rmPr: true })]);
    expect(records).toHaveLength(1);
    expect(records[0].kind).toBe('weight');
  });

  it('falls back to an e1RM record when the weight was not a PR', () => {
    // More reps at a weight already lifted before.
    const [pr] = extractRecords([row({ isWeightPr: false, isE1rmPr: true })]);
    expect(pr.kind).toBe('e1rm');
  });

  it('ignores exercises with no records', () => {
    expect(extractRecords([row()])).toEqual([]);
  });

  it('ignores a "PR" with no weight behind it', () => {
    expect(extractRecords([row({ bestWeight: 0, bestE1rm: 0, isWeightPr: true })])).toEqual(
      [],
    );
  });

  it('puts brand-new lifts first, then the biggest jumps', () => {
    const records = extractRecords([
      row({ exerciseId: 'a', exerciseName: 'Small', isWeightPr: true, bestWeight: 100, prevBestWeight: 95 }),
      row({ exerciseId: 'b', exerciseName: 'Big', isWeightPr: true, bestWeight: 300, prevBestWeight: 250 }),
      row({ exerciseId: 'c', exerciseName: 'New', isWeightPr: true, bestWeight: 50, prevBestWeight: null }),
    ]);
    expect(records.map((r) => r.exerciseName)).toEqual(['New', 'Big', 'Small']);
  });
});

describe('buildSummary', () => {
  it('carries the totals through and counts exercises', () => {
    const s = buildSummary(
      3600,
      { totalVolume: 12345.6, totalReps: 120, totalSets: 15 },
      [row(), row({ exerciseId: 'e2', exerciseName: 'Squat' })],
    );
    expect(s.durationSeconds).toBe(3600);
    expect(s.totalVolume).toBe(12346);
    expect(s.totalReps).toBe(120);
    expect(s.totalSets).toBe(15);
    expect(s.exerciseCount).toBe(2);
    expect(s.empty).toBe(false);
  });

  it('flags a session with no working sets as empty', () => {
    const s = buildSummary(300, { totalVolume: 0, totalReps: 0, totalSets: 0 }, []);
    expect(s.empty).toBe(true);
    expect(s.records).toEqual([]);
  });

  it('never reports a negative duration', () => {
    expect(buildSummary(-50, { totalVolume: 0, totalReps: 0, totalSets: 1 }, []).durationSeconds).toBe(0);
  });
});

describe('summaryHeadline', () => {
  const totals = { totalVolume: 5000, totalReps: 60, totalSets: 8 };

  it('calls out how many records were set', () => {
    expect(
      summaryHeadline(buildSummary(60, totals, [row({ isWeightPr: true })])),
    ).toMatch(/New personal record/);

    expect(
      summaryHeadline(
        buildSummary(60, totals, [
          row({ exerciseId: 'a', isWeightPr: true }),
          row({ exerciseId: 'b', isWeightPr: true }),
        ]),
      ),
    ).toMatch(/Two personal records/);

    expect(
      summaryHeadline(
        buildSummary(60, totals, [
          row({ exerciseId: 'a', isWeightPr: true }),
          row({ exerciseId: 'b', isWeightPr: true }),
          row({ exerciseId: 'c', isWeightPr: true }),
        ]),
      ),
    ).toMatch(/3 personal records/);
  });

  it('notes a big volume day when there were no PRs', () => {
    const s = buildSummary(60, { totalVolume: 20000, totalReps: 200, totalSets: 24 }, [row()]);
    expect(summaryHeadline(s)).toMatch(/Big volume/);
  });

  it('falls back to a plain completion line', () => {
    expect(summaryHeadline(buildSummary(60, totals, [row()]))).toBe('Session complete');
  });

  it('says so when nothing was logged', () => {
    const s = buildSummary(60, { totalVolume: 0, totalReps: 0, totalSets: 0 }, []);
    expect(summaryHeadline(s)).toBe('No sets logged');
  });
});
