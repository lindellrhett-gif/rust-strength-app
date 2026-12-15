import {
  NO_CHANGE,
  RECAP_PROMPT_DAYS,
  adjacentMonths,
  buildMonthlyRecap,
  compareMonths,
  countsTowardRecap,
  daysInMonth,
  isMonthKey,
  monthBounds,
  monthName,
  monthTitle,
  monthsWithData,
  previousMonth,
  recapPromptHiddenKey,
  recapPromptMonth,
  shiftMonth,
  signedCount,
  signedPercent,
  type MonthlyRecapInput,
  type RecapActivity,
  type RecapSet,
  type RecapWorkout,
} from '../src/domain/monthlyRecap';
import { buildRecapCard } from '../src/domain/shareCard';

// --- A clock for any time zone, the way the phone reads its own ------------

function zoneClock(timeZone: string) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const wall = (ms: number) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  };
  /** Local YYYY-MM-DD of an instant. */
  const dateOf = (iso: string) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}`;
  };
  /** The instant local midnight of a date begins, as `new Date(y, m, d)` gives it. */
  const startOfDay = (date: string) => {
    const [y, m, d] = date.split('-').map(Number);
    const target = Date.UTC(y, m - 1, d);
    let t = target - (wall(target) - target);
    t = target - (wall(t) - t);
    return new Date(t);
  };
  return { dateOf, startOfDay };
}

const utc = zoneClock('UTC');
const newYork = zoneClock('America/New_York');
const auckland = zoneClock('Pacific/Auckland');

// --- Builders ----------------------------------------------------------------

let ids = 0;
function workout(startedAt: string, minutes = 60, extra: Partial<RecapWorkout> = {}): RecapWorkout {
  ids += 1;
  return {
    id: `w${ids}`,
    startedAt,
    endedAt: new Date(Date.parse(startedAt) + minutes * 60_000).toISOString(),
    ...extra,
  };
}

function set(w: RecapWorkout, extra: Partial<RecapSet> = {}): RecapSet {
  return {
    workoutId: w.id,
    exerciseId: 'bench',
    exerciseName: 'Bench Press',
    muscleGroup: 'chest',
    weight: 100,
    reps: 5,
    e1rm: 116.7,
    isWarmup: false,
    durationSeconds: null,
    revealsBodyweight: false,
    ...extra,
  };
}

function input(extra: Partial<MonthlyRecapInput>): MonthlyRecapInput {
  return {
    month: '2026-11',
    workouts: [],
    sets: [],
    activities: [],
    priorBests: [],
    dateOf: utc.dateOf,
    ...extra,
  };
}

// --- Months ------------------------------------------------------------------

describe('months', () => {
  it('reads and moves months', () => {
    expect(isMonthKey('2026-11')).toBe(true);
    expect(isMonthKey('2026-13')).toBe(false);
    expect(isMonthKey('2026-1')).toBe(false);
    expect(isMonthKey(undefined)).toBe(false);
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-03', -15)).toBe('2024-12');
    expect(previousMonth('2026-12-15')).toBe('2026-11');
    expect(previousMonth('2027-01-01')).toBe('2026-12');
  });

  it('knows how long each month is', () => {
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2028-02')).toBe(29);
    expect(daysInMonth('2026-11')).toBe(30);
    expect(daysInMonth('2026-12')).toBe(31);
  });

  it('names months', () => {
    expect(monthName('2026-11')).toBe('November');
    expect(monthTitle('2027-01')).toBe('January 2027');
  });

  it('lists the months with data, newest first, none in the future', () => {
    const months = monthsWithData(
      ['2026-11-03', '2026-11-20', '2026-09-01', '2027-01-02', 'bad', '2026-12-01'],
      '2026-12',
    );
    expect(months).toEqual(['2026-12', '2026-11', '2026-09']);
  });

  it('finds the nearest months with data either side', () => {
    const months = ['2026-12', '2026-11', '2026-09', '2026-05'];
    expect(adjacentMonths(months, '2026-11')).toEqual({ older: '2026-09', newer: '2026-12' });
    expect(adjacentMonths(months, '2026-10')).toEqual({ older: '2026-09', newer: '2026-11' });
    expect(adjacentMonths(months, '2026-05')).toEqual({ older: null, newer: '2026-09' });
    expect(adjacentMonths([], '2026-05')).toEqual({ older: null, newer: null });
  });
});

describe('monthBounds', () => {
  it('runs from local midnight on the 1st to local midnight on the next 1st', () => {
    const { from, to } = monthBounds('2026-11', utc.startOfDay);
    expect(from.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(to.toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });

  it('follows the clock change in the time zone it is read in', () => {
    // New York leaves daylight time on November 1, 2026 at 2 am: the month
    // starts at midnight EDT and ends at midnight EST, an hour longer.
    const nov = monthBounds('2026-11', newYork.startOfDay);
    expect(nov.from.toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(nov.to.toISOString()).toBe('2026-12-01T05:00:00.000Z');
    expect(nov.to.getTime() - nov.from.getTime()).toBe((30 * 24 + 1) * 3600_000);
    // And starts it on March 8: March is an hour shorter.
    const mar = monthBounds('2026-03', newYork.startOfDay);
    expect(mar.from.toISOString()).toBe('2026-03-01T05:00:00.000Z');
    expect(mar.to.toISOString()).toBe('2026-04-01T04:00:00.000Z');
  });

  it('crosses the year', () => {
    const { from, to } = monthBounds('2026-12', auckland.startOfDay);
    // Auckland is on daylight time (UTC+13) in December.
    expect(from.toISOString()).toBe('2026-11-30T11:00:00.000Z');
    expect(to.toISOString()).toBe('2026-12-31T11:00:00.000Z');
  });
});

// --- The month's numbers -------------------------------------------------------

describe('buildMonthlyRecap', () => {
  it('is empty for a month with nothing in it', () => {
    const recap = buildMonthlyRecap(input({}));
    expect(recap).toMatchObject({
      month: '2026-11',
      workouts: 0,
      trainingSeconds: 0,
      sets: 0,
      reps: 0,
      volume: 0,
      daysTrained: 0,
      exerciseCount: 0,
      records: [],
      bestLift: null,
      topMuscle: null,
      runs: 0,
      runDistanceM: 0,
      empty: true,
    });
  });

  it('adds up working sets, leaving warm-ups out', () => {
    const w = workout('2026-11-10T17:00:00Z', 75);
    const recap = buildMonthlyRecap(
      input({
        workouts: [w],
        sets: [
          set(w, { weight: 45, reps: 10, e1rm: 0, isWarmup: true }),
          set(w, { weight: 100, reps: 5 }),
          set(w, { weight: 100, reps: 5 }),
          set(w, { exerciseId: 'row', exerciseName: 'Row', muscleGroup: 'back', weight: 80.5, reps: 8, e1rm: 102 }),
        ],
      }),
    );
    expect(recap.workouts).toBe(1);
    expect(recap.sets).toBe(3);
    expect(recap.reps).toBe(18);
    expect(recap.volume).toBe(1644); // 500 + 500 + 644
    expect(recap.trainingSeconds).toBe(75 * 60);
    expect(recap.exerciseCount).toBe(2);
    expect(recap.setsByMuscle).toEqual({ chest: 2, back: 1 });
    expect(recap.topMuscle).toBe('chest');
    expect(recap.empty).toBe(false);
  });

  it('counts volume in whatever unit the weights are stored in', () => {
    // Weights arrive in the profile's unit; nothing is converted here.
    const w = workout('2026-11-10T17:00:00Z');
    const kg = buildMonthlyRecap(input({ workouts: [w], sets: [set(w, { weight: 102.5, reps: 3 })] }));
    expect(kg.volume).toBe(308); // 307.5, rounded
  });

  it('leaves imported and unfinished workouts out, with their sets', () => {
    const logged = workout('2026-11-02T17:00:00Z');
    const imported = workout('2026-11-03T17:00:00Z', 60, { importSource: 'strong' });
    const open = workout('2026-11-04T17:00:00Z', 60, { endedAt: null });
    const recap = buildMonthlyRecap(
      input({
        workouts: [logged, imported, open],
        sets: [set(logged), set(imported, { weight: 300, e1rm: 350 }), set(open, { weight: 400, e1rm: 460 })],
      }),
    );
    expect(recap.workouts).toBe(1);
    expect(recap.sets).toBe(1);
    expect(recap.volume).toBe(500);
    expect(recap.daysTrained).toBe(1);
    expect(recap.bestLift?.weight).toBe(100);
    expect(recap.records).toHaveLength(1);
    expect(recap.records[0].value).toBe(100);
    expect(countsTowardRecap(imported, '2026-11', utc.dateOf)).toBe(false);
    expect(countsTowardRecap(logged, '2026-11', utc.dateOf)).toBe(true);
  });

  it('puts a workout in the month of its local start', () => {
    // 11:30 pm on October 31 in New York is 3:30 am UTC on November 1.
    const halloween = workout('2026-11-01T03:30:00Z');
    // 11:59 pm on November 30 in New York is 4:59 am UTC on December 1.
    const lastMinute = workout('2026-12-01T04:59:00Z');
    // Midnight on December 1 in New York.
    const december = workout('2026-12-01T05:00:00Z');
    const all = [halloween, lastMinute, december];

    const nyNov = buildMonthlyRecap(input({ workouts: all, dateOf: newYork.dateOf }));
    expect(nyNov.workouts).toBe(1);
    expect(nyNov.daysTrained).toBe(1);
    const nyOct = buildMonthlyRecap(input({ month: '2026-10', workouts: all, dateOf: newYork.dateOf }));
    expect(nyOct.workouts).toBe(1);

    // The same three in UTC: two in December, one in November.
    expect(buildMonthlyRecap(input({ workouts: all })).workouts).toBe(1);
    expect(buildMonthlyRecap(input({ month: '2026-12', workouts: all })).workouts).toBe(2);
  });

  it('counts days on the clock-change day once', () => {
    // November 1, 2026 in New York has 25 hours; both of these are that day.
    const early = workout('2026-11-01T05:30:00Z'); // 1:30 am EDT
    const late = workout('2026-11-02T04:30:00Z'); // 11:30 pm EST
    const recap = buildMonthlyRecap(input({ workouts: [early, late], dateOf: newYork.dateOf }));
    expect(recap.workouts).toBe(2);
    expect(recap.daysTrained).toBe(1);
  });

  it('counts days and time from activities too, and runs on their own', () => {
    const w = workout('2026-11-05T12:00:00Z', 30);
    const activities: RecapActivity[] = [
      { kind: 'run', performedAt: '2026-11-05T18:00:00Z', durationSeconds: 1800, distanceM: 5000 },
      { kind: 'run', performedAt: '2026-11-07T18:00:00Z', durationSeconds: 3600, distanceM: 10000 },
      { kind: 'run', performedAt: '2026-11-08T18:00:00Z', durationSeconds: 600, distanceM: null },
      { kind: 'yoga', performedAt: '2026-11-09T18:00:00Z', durationSeconds: 2700, distanceM: null },
      { kind: 'run', performedAt: '2026-12-01T18:00:00Z', durationSeconds: 900, distanceM: 3000 },
    ];
    const recap = buildMonthlyRecap(input({ workouts: [w], activities }));
    expect(recap.runs).toBe(3);
    expect(recap.runDistanceM).toBe(15000);
    expect(recap.otherActivities).toBe(1);
    expect(recap.daysTrained).toBe(4);
    expect(recap.trainingSeconds).toBe(1800 + 1800 + 3600 + 600 + 2700);
    expect(recap.workouts).toBe(1);
  });

  it('is not empty with only activities', () => {
    const recap = buildMonthlyRecap(
      input({ activities: [{ kind: 'run', performedAt: '2026-11-05T18:00:00Z', durationSeconds: 60, distanceM: 200 }] }),
    );
    expect(recap.empty).toBe(false);
    expect(recap.workouts).toBe(0);
  });

  it('breaks a tie for most trained in the usual order of muscle groups', () => {
    const w = workout('2026-11-10T17:00:00Z');
    const recap = buildMonthlyRecap(
      input({
        workouts: [w],
        sets: [
          set(w, { exerciseId: 'row', muscleGroup: 'back' }),
          set(w, { exerciseId: 'bench', muscleGroup: 'chest' }),
          set(w, { exerciseId: 'x', muscleGroup: null }),
        ],
      }),
    );
    expect(recap.topMuscle).toBe('chest');
    expect(recap.setsByMuscle).toEqual({ chest: 1, back: 1 });
  });
});

describe('records', () => {
  const w1 = workout('2026-11-03T17:00:00Z');
  const w2 = workout('2026-11-17T17:00:00Z');

  it('counts a lift once if its weight or its estimated max went up', () => {
    const recap = buildMonthlyRecap(
      input({
        workouts: [w1, w2],
        sets: [
          // Bench: heavier than ever, and a better max too. One record.
          set(w1, { weight: 105, reps: 3, e1rm: 115.5 }),
          set(w2, { weight: 100, reps: 8, e1rm: 126.7 }),
          // Squat: same top weight, more reps: the max only.
          set(w1, { exerciseId: 'squat', exerciseName: 'Squat', muscleGroup: 'quads', weight: 140, reps: 6, e1rm: 168 }),
          // Row: neither.
          set(w2, { exerciseId: 'row', exerciseName: 'Row', muscleGroup: 'back', weight: 70, reps: 8, e1rm: 88.7 }),
        ],
        priorBests: [
          { exerciseId: 'bench', bestWeight: 100, bestE1rm: 120 },
          { exerciseId: 'squat', bestWeight: 140, bestE1rm: 163.3 },
          { exerciseId: 'row', bestWeight: 80, bestE1rm: 100 },
        ],
      }),
    );
    expect(recap.records.map((r) => [r.exerciseId, r.kind])).toEqual([
      ['bench', 'weight'],
      ['squat', 'e1rm'],
    ]);
    expect(recap.records[0]).toMatchObject({ value: 105, previous: 100, delta: 5 });
    expect(recap.recordsKnown).toBe(true);
  });

  it('counts a lift never done before, as a workout does', () => {
    const recap = buildMonthlyRecap(input({ workouts: [w1], sets: [set(w1)], priorBests: [] }));
    expect(recap.records).toEqual([expect.objectContaining({ exerciseId: 'bench', previous: null, delta: null })]);
  });

  it('claims no records while the earlier bests are unknown', () => {
    const recap = buildMonthlyRecap(input({ workouts: [w1], sets: [set(w1)], priorBests: null }));
    expect(recap.records).toEqual([]);
    expect(recap.recordsKnown).toBe(false);
  });

  it('never makes a record of a hold or a warm-up', () => {
    const recap = buildMonthlyRecap(
      input({
        workouts: [w1],
        sets: [
          set(w1, { exerciseId: 'plank', exerciseName: 'Plank', muscleGroup: 'core', weight: 0, reps: 1, e1rm: 0, durationSeconds: 90 }),
          set(w1, { weight: 200, e1rm: 0, isWarmup: true }),
          set(w1, { weight: 90, reps: 5, e1rm: 105 }),
        ],
        priorBests: [{ exerciseId: 'bench', bestWeight: 100, bestE1rm: 116 }],
      }),
    );
    expect(recap.records).toEqual([]);
  });
});

describe('best lift', () => {
  const w = workout('2026-11-10T17:00:00Z');

  it('is the working set with the best estimated max, ties to the heavier', () => {
    const recap = buildMonthlyRecap(
      input({
        workouts: [w],
        sets: [
          set(w, { weight: 100, reps: 5, e1rm: 116.7 }),
          set(w, { exerciseId: 'squat', exerciseName: 'Squat', weight: 140, reps: 5, e1rm: 163.3 }),
          set(w, { exerciseId: 'dl', exerciseName: 'Deadlift', weight: 150, reps: 3, e1rm: 163.3 }),
          set(w, { exerciseId: 'dl', exerciseName: 'Deadlift', weight: 200, reps: 3, e1rm: 300, isWarmup: true }),
        ],
      }),
    );
    expect(recap.bestLift).toEqual({ exerciseId: 'dl', exerciseName: 'Deadlift', weight: 150, reps: 3, e1rm: 163.3 });
  });

  it('is never a bodyweight lift or a hold', () => {
    const recap = buildMonthlyRecap(
      input({
        workouts: [w],
        sets: [
          set(w, { weight: 60, reps: 5, e1rm: 70 }),
          // A weighted pull-up: bodyweight plus 20.
          set(w, { exerciseId: 'pullup', exerciseName: 'Pull-up', weight: 200, reps: 5, e1rm: 233, revealsBodyweight: true }),
          // The same exercise, one set without the flag: still bodyweight.
          set(w, { exerciseId: 'pullup', exerciseName: 'Pull-up', weight: 210, reps: 5, e1rm: 245 }),
          set(w, { exerciseId: 'plank', exerciseName: 'Weighted plank', weight: 45, reps: 1, e1rm: 90, durationSeconds: 60 }),
        ],
      }),
    );
    expect(recap.bestLift?.exerciseId).toBe('bench');
    expect(recap.bodyweightExercises).toEqual(['pullup']);
  });

  it('is none when every lift is bodyweight', () => {
    const recap = buildMonthlyRecap(
      input({ workouts: [w], sets: [set(w, { weight: 180, e1rm: 210, revealsBodyweight: true })] }),
    );
    expect(recap.bestLift).toBeNull();
  });
});

// --- Against the month before --------------------------------------------------

describe('compareMonths', () => {
  const w = workout('2026-11-10T17:00:00Z');
  const v = workout('2026-11-12T17:00:00Z');
  const nov = buildMonthlyRecap(input({ workouts: [w, v], sets: [set(w, { weight: 110, reps: 10 })] }));
  const octW = workout('2026-10-10T17:00:00Z');
  const oct = buildMonthlyRecap(
    input({ month: '2026-10', workouts: [octW], sets: [set(octW, { weight: 100, reps: 10 })] }),
  );

  it('gives the change in workouts and volume', () => {
    expect(compareMonths(nov, oct)).toEqual({ workouts: 1, volume: 0.1, volumeWithoutBodyweight: 0.1 });
    expect(compareMonths(oct, nov)).toEqual({
      workouts: -1,
      volume: expect.closeTo(-0.0909, 3),
      volumeWithoutBodyweight: expect.closeTo(-0.0909, 3),
    });
  });

  it('compares nothing with an empty month before', () => {
    const empty = buildMonthlyRecap(input({ month: '2026-10' }));
    expect(compareMonths(nov, empty)).toEqual(NO_CHANGE);
    expect(compareMonths(nov, null)).toEqual(NO_CHANGE);
  });

  it('gives no volume change without volume before', () => {
    const bwW = workout('2026-10-10T17:00:00Z');
    const plankOnly = buildMonthlyRecap(
      input({ month: '2026-10', workouts: [bwW], sets: [set(bwW, { weight: 0, reps: 1, e1rm: 0, durationSeconds: 30 })] }),
    );
    expect(compareMonths(nov, plankOnly)).toEqual({ workouts: 1, volume: null, volumeWithoutBodyweight: null });
  });

  it('compares volume without bodyweight lifts on its own', () => {
    const pw = workout('2026-10-10T17:00:00Z');
    const pullupsOnly = buildMonthlyRecap(
      input({ month: '2026-10', workouts: [pw], sets: [set(pw, { weight: 180, reps: 10, revealsBodyweight: true })] }),
    );
    expect(compareMonths(nov, pullupsOnly)).toEqual({ workouts: 1, volume: expect.closeTo(-0.389, 2), volumeWithoutBodyweight: null });
  });

  it('writes the changes', () => {
    expect(signedCount(3)).toBe('+3');
    expect(signedCount(-2)).toBe('−2');
    expect(signedCount(0)).toBe('Same');
    expect(signedPercent(0.123)).toBe('+12%');
    expect(signedPercent(-0.08)).toBe('−8%');
    expect(signedPercent(0.004)).toBe('Same');
  });
});

// --- The card on Today --------------------------------------------------------

describe('recapPromptMonth', () => {
  const trained = ['2026-11-14', '2026-09-02'];

  it('offers last month in the first week of this one', () => {
    expect(recapPromptMonth('2026-12-01', trained)).toBe('2026-11');
    expect(recapPromptMonth(`2026-12-0${RECAP_PROMPT_DAYS}`, trained)).toBe('2026-11');
  });

  it('stops after the first week', () => {
    expect(recapPromptMonth('2026-12-08', trained)).toBeNull();
  });

  it('only for a month with training in it', () => {
    expect(recapPromptMonth('2026-11-03', trained)).toBeNull(); // nothing in October
    expect(recapPromptMonth('2026-10-03', trained)).toBe('2026-09');
    expect(recapPromptMonth('2027-01-02', ['2026-12-31'])).toBe('2026-12');
    expect(recapPromptMonth('bad', trained)).toBeNull();
  });

  it('is hidden per account and month', () => {
    expect(recapPromptHiddenKey('u1', '2026-11')).not.toBe(recapPromptHiddenKey('u1', '2026-10'));
    expect(recapPromptHiddenKey('u1', '2026-11')).not.toBe(recapPromptHiddenKey('u2', '2026-11'));
  });
});

// --- The share card -----------------------------------------------------------

describe('buildRecapCard', () => {
  const w1 = workout('2026-11-03T17:00:00Z', 90);
  const w2 = workout('2026-11-20T17:00:00Z', 60);
  const recap = buildMonthlyRecap(
    input({
      workouts: [w1, w2],
      sets: [
        set(w1, { weight: 105, reps: 3, e1rm: 115.5 }),
        set(w2, { weight: 100, reps: 8, e1rm: 126.7 }),
        set(w2, { exerciseId: 'pullup', exerciseName: 'Pull-up', muscleGroup: 'back', weight: 190, reps: 8, e1rm: 240.7, revealsBodyweight: true }),
      ],
      activities: [{ kind: 'run', performedAt: '2026-11-21T10:00:00Z', durationSeconds: 1800, distanceM: 8046.72 }],
      priorBests: [{ exerciseId: 'bench', bestWeight: 100, bestE1rm: 120 }],
    }),
  );

  it('shows the month in pounds and miles', () => {
    const card = buildRecapCard({ recap, change: { workouts: 1, volume: 0.25, volumeWithoutBodyweight: 0.25 }, unit: 'lb' });
    expect(card.title).toBe('November');
    expect(card.subtitle).toBe('November 2026');
    // The pull-ups' 1,520 lb is the person's bodyweight times their reps: left off.
    expect(recap.volume).toBe(2635);
    expect(recap.volumeWithoutBodyweight).toBe(1115);
    expect(card.hero).toBe('1,115');
    expect(card.heroLabel).toBe('lb lifted');
    expect(card.comparison).toBe("That's about a horse");
    expect(card.changeLine).toBe('+25% volume · +1 workout vs October');
    expect(card.stats).toEqual([
      { value: '2', label: 'workouts' },
      { value: '3h', label: 'training' },
      { value: '3', label: 'days' },
    ]);
    expect(card.runLine).toBe('1 run · 5.0 mi');
    expect(card.muscleLine).toBe('Most trained: Chest');
    expect(card.bestLift).toEqual({ name: 'Bench Press', value: '100 × 8', detail: 'Est. 1RM 126.7 lb' });
  });

  it('shows the month in kilograms and kilometres', () => {
    const card = buildRecapCard({ recap, change: { workouts: null, volume: null, volumeWithoutBodyweight: null }, unit: 'kg' });
    expect(card.heroLabel).toBe('kg lifted');
    expect(card.runLine).toBe('1 run · 8.0 km');
    expect(card.changeLine).toBeNull();
    expect(card.bestLift?.detail).toBe('Est. 1RM 126.7 kg');
  });

  it('never shows a bodyweight lift’s weight', () => {
    const card = buildRecapCard({ recap, change: { workouts: 0, volume: -0.1, volumeWithoutBodyweight: -0.1 }, unit: 'lb' });
    const pullup = card.records.find((r) => r.name === 'Pull-up');
    expect(pullup).toEqual({ name: 'Pull-up', value: 'BW', detail: 'Bodyweight, new best' });
    expect(JSON.stringify(card)).not.toContain('190');
    expect(JSON.stringify(card)).not.toContain('240');
  });

  it('says only what went up', () => {
    const line = (workouts: number | null, volume: number | null) =>
      buildRecapCard({ recap, change: { workouts, volume, volumeWithoutBodyweight: volume }, unit: 'lb' }).changeLine;
    expect(line(0, -0.1)).toBeNull();
    expect(line(-2, 0.3)).toBe('+30% volume vs October');
    expect(line(2, 0.004)).toBe('+2 workouts vs October');
    // The card's volume change leaves bodyweight lifts out, like its volume.
    const bodyweightOnly = buildRecapCard({
      recap,
      change: { workouts: 1, volume: 0.4, volumeWithoutBodyweight: null },
      unit: 'lb',
    });
    expect(bodyweightOnly.changeLine).toBe('+1 workout vs October');
  });

  it('leads with the distance in a month of runs alone, or the time', () => {
    const runs = buildMonthlyRecap(
      input({
        activities: [
          { kind: 'run', performedAt: '2026-11-03T10:00:00Z', durationSeconds: 1800, distanceM: 8046.72 },
          { kind: 'run', performedAt: '2026-11-05T10:00:00Z', durationSeconds: 1800, distanceM: 8046.72 },
        ],
      }),
    );
    const card = buildRecapCard({ recap: runs, change: { workouts: null, volume: null, volumeWithoutBodyweight: null }, unit: 'lb' });
    expect([card.hero, card.heroLabel]).toEqual(['10.0', 'miles run']);
    expect(card.comparison).toBeNull();
    expect(card.stats[0]).toEqual({ value: '2', label: 'runs' });
    const km = buildRecapCard({ recap: runs, change: { workouts: null, volume: null, volumeWithoutBodyweight: null }, unit: 'kg' });
    expect([km.hero, km.heroLabel]).toEqual(['16.1', 'kilometres run']);

    const yoga = buildMonthlyRecap(
      input({ activities: [{ kind: 'yoga', performedAt: '2026-11-03T10:00:00Z', durationSeconds: 3600, distanceM: null }] }),
    );
    const calm = buildRecapCard({ recap: yoga, change: { workouts: null, volume: null, volumeWithoutBodyweight: null }, unit: 'lb' });
    expect([calm.hero, calm.heroLabel]).toEqual(['1h', 'training']);
    expect(calm.stats[0]).toEqual({ value: '0', label: 'workouts' });
  });

  it('never leads with bodyweight volume', () => {
    const w = workout('2026-11-03T17:00:00Z', 45);
    const pullups = buildMonthlyRecap(
      input({
        workouts: [w],
        sets: [set(w, { exerciseId: 'pullup', exerciseName: 'Pull-up', weight: 180, reps: 10, e1rm: 240, revealsBodyweight: true })],
      }),
    );
    const card = buildRecapCard({ recap: pullups, change: { workouts: null, volume: null, volumeWithoutBodyweight: null }, unit: 'lb' });
    expect([card.hero, card.heroLabel]).toEqual(['45m', 'training']);
    expect(card.comparison).toBeNull();
    expect(JSON.stringify(card)).not.toContain('1,800');
  });

  it('counts the records that don’t fit', () => {
    const card = buildRecapCard({ recap, change: { workouts: null, volume: null, volumeWithoutBodyweight: null }, unit: 'lb', maxRecords: 1 });
    expect(card.records).toHaveLength(1);
    expect(card.moreRecords).toBe(1);
  });

  it('scales the month’s sets to an average week for the body figure', () => {
    const many = buildMonthlyRecap(
      input({
        workouts: [w1],
        sets: [
          ...Array.from({ length: 30 }, () => set(w1)),
          set(w1, { exerciseId: 'calf', muscleGroup: 'calves' }),
        ],
      }),
    );
    const card = buildRecapCard({ recap: many, change: { workouts: null, volume: null, volumeWithoutBodyweight: null }, unit: 'lb' });
    expect(card.muscles).toEqual({ chest: 7, calves: 1 });
  });
});
