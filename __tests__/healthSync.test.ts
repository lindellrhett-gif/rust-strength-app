/**
 * Apple Health / Health Connect sync rules (src/domain/healthSync.ts): what
 * becomes a workout in Health, what never does, how edits and deletes are
 * followed, which weigh-ins come back, and the records each store gets.
 */
import {
  BACKFILL_DAYS,
  DEFAULT_HEALTH_SETTINGS,
  EMPTY_LEDGER,
  HC_EXERCISE,
  HK_ACTIVITY,
  HK_SESSION_KEY,
  KG_PER_LB,
  LEDGER_KEEP_DAYS,
  SYNC_WINDOW_DAYS,
  activeRunCalories,
  changeHealthSetting,
  hcClientId,
  healthConnectRecords,
  healthKitWorkout,
  healthSyncOn,
  massToKg,
  parseHealthSettings,
  parseLedger,
  planHealthWrites,
  planWeighIns,
  pruneLedger,
  runToSession,
  sessionFingerprint,
  syncWindowStart,
  toMeters,
  workoutToSession,
  type HealthLedger,
  type HealthSession,
  type RunRowForHealth,
} from '@/domain/healthSync';
import { estimateCalories, runVo2 } from '@/domain/running/calories';

const DAY = 86_400_000;
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

const workout = (over: Partial<Parameters<typeof workoutToSession>[0]> = {}) => ({
  id: 'w1',
  name: 'Push day',
  started_at: iso(T0),
  ended_at: iso(T0 + 3_600_000),
  import_source: null,
  ...over,
});

const gpsRun = (over: Partial<RunRowForHealth> = {}): RunRowForHealth => ({
  id: 'r1',
  kind: 'run',
  name: null,
  performed_at: iso(T0),
  duration_seconds: 1500,
  distance: 5,
  distance_unit: 'km',
  calories: 400,
  run: { source: 'gps', distance_m: 5000.04, moving_seconds: 1500, elapsed_seconds: 1620, elevation_gain_m: 20 },
  ...over,
});

const session = (over: Partial<HealthSession> = {}): HealthSession => ({
  id: 's1',
  kind: 'strength',
  start: T0,
  end: T0 + 3_600_000,
  distanceM: null,
  activeKcal: null,
  indoor: true,
  typedIn: false,
  title: null,
  ...over,
});

describe('workoutToSession', () => {
  it('writes a finished workout as strength training with its start and end, and no calories', () => {
    expect(workoutToSession(workout())).toEqual({
      id: 'w1',
      kind: 'strength',
      start: T0,
      end: T0 + 3_600_000,
      distanceM: null,
      activeKcal: null,
      indoor: true,
      typedIn: false,
      title: 'Push day',
    });
  });

  it('never writes an imported workout', () => {
    for (const source of ['strong', 'hevy', 'rust_strength']) {
      expect(workoutToSession(workout({ import_source: source }))).toBeNull();
    }
  });

  it('writes one from a server without the import column (no imports there)', () => {
    const { import_source: _drop, ...row } = workout();
    expect(workoutToSession(row)).not.toBeNull();
  });

  it('skips an open workout, one under a minute, one over a day, and nonsense times', () => {
    expect(workoutToSession(workout({ ended_at: null }))).toBeNull();
    expect(workoutToSession(workout({ ended_at: iso(T0 + 59_000) }))).toBeNull();
    expect(workoutToSession(workout({ ended_at: iso(T0 + DAY + 1) }))).toBeNull();
    expect(workoutToSession(workout({ ended_at: iso(T0 - 1000) }))).toBeNull();
    expect(workoutToSession(workout({ started_at: 'not a date' }))).toBeNull();
  });

  it('tidies the title and leaves a blank one out', () => {
    expect(workoutToSession(workout({ name: '  Leg   day ' }))?.title).toBe('Leg day');
    expect(workoutToSession(workout({ name: '   ' }))?.title).toBeNull();
    expect(workoutToSession(workout({ name: 'x'.repeat(300) }))?.title).toHaveLength(100);
  });
});

describe('runToSession', () => {
  it('writes a recorded run from its start for its elapsed time, with its distance', () => {
    const s = runToSession(gpsRun())!;
    expect(s.kind).toBe('run');
    expect(s.start).toBe(T0);
    expect(s.end).toBe(T0 + 1620 * 1000);
    expect(s.distanceM).toBe(5000);
    expect(s.indoor).toBe(false);
    expect(s.typedIn).toBe(false);
  });

  it('writes only the active part of the calorie estimate', () => {
    const s = runToSession(gpsRun())!;
    expect(s.activeKcal).toBe(activeRunCalories(400, 5000.04, 1500, 20));
    expect(s.activeKcal!).toBeLessThan(400);
    expect(s.activeKcal!).toBeGreaterThan(300);
  });

  it('leaves calories out when the run has no estimate', () => {
    expect(runToSession(gpsRun({ calories: null }))!.activeKcal).toBeNull();
    expect(runToSession(gpsRun({ calories: 0 }))!.activeKcal).toBeNull();
  });

  it('marks a treadmill run indoor, and typed-in runs as typed in', () => {
    const treadmill = runToSession(gpsRun({ run: { ...gpsRun().run!, source: 'treadmill' } }))!;
    expect(treadmill.indoor).toBe(true);
    expect(treadmill.typedIn).toBe(true);
    expect(runToSession(gpsRun({ run: { ...gpsRun().run!, source: 'manual' } }))!.typedIn).toBe(true);
  });

  it('never ends before the moving time is over', () => {
    const s = runToSession(gpsRun({ run: { ...gpsRun().run!, elapsed_seconds: 100 } }))!;
    expect(s.end).toBe(T0 + 1500 * 1000);
  });

  it('writes a run logged as a plain activity as ending when it was logged, without its typed calories', () => {
    const s = runToSession(gpsRun({ run: null, distance: 3.1, distance_unit: 'mi', duration_seconds: 1800, calories: 350 }))!;
    expect(s.end).toBe(T0);
    expect(s.start).toBe(T0 - 1800 * 1000);
    expect(s.distanceM).toBeCloseTo(4988.97, 1);
    expect(s.activeKcal).toBeNull();
    expect(s.typedIn).toBe(true);
  });

  it('skips a plain-activity run without a distance or a length, and anything that is not a run', () => {
    expect(runToSession(gpsRun({ run: null, distance: null }))).toBeNull();
    expect(runToSession(gpsRun({ run: null, duration_seconds: null }))).toBeNull();
    expect(runToSession(gpsRun({ kind: 'cycle' }))).toBeNull();
    expect(runToSession(gpsRun({ performed_at: 'bad' }))).toBeNull();
  });
});

describe('units', () => {
  it('turns logged distances into metres', () => {
    expect(toMeters(1, 'mi')).toBeCloseTo(1609.344);
    expect(toMeters(5, 'km')).toBe(5000);
    expect(toMeters(400, 'm')).toBe(400);
    // The activities table's default unit.
    expect(toMeters(1, null)).toBeCloseTo(1609.344);
    expect(toMeters(1, 'furlong')).toBeNull();
    expect(toMeters(0, 'km')).toBeNull();
    expect(toMeters(-1, 'km')).toBeNull();
    expect(toMeters(Number.NaN, 'km')).toBeNull();
  });

  it('turns body-mass readings into kilograms', () => {
    expect(massToKg(80, 'kg')).toBe(80);
    expect(massToKg(80_000, 'g')).toBe(80);
    expect(massToKg(176.37, 'lb')).toBeCloseTo(80, 1);
    expect(massToKg(1, 'lb')).toBe(KG_PER_LB);
    expect(massToKg(12, 'st')).toBeNull();
    expect(massToKg(Number.NaN, 'kg')).toBeNull();
  });
});

describe('activeRunCalories', () => {
  it('takes the resting share out of the estimate, needing no bodyweight', () => {
    // At 12 km/h on the flat: VO2 = 0.2 x 200 + 3.5 = 43.5, of which 3.5 is resting.
    const gross = estimateCalories({ distanceM: 3000, movingSeconds: 900, elevationGainM: 0, bodyweightKg: 70 })!;
    expect(runVo2(3000, 900, 0)).toBeCloseTo(43.5);
    expect(activeRunCalories(gross, 3000, 900, 0)).toBe(Math.round(gross * (40 / 43.5)));
  });

  it('is null without an estimate or a usable run', () => {
    expect(activeRunCalories(null, 3000, 900, 0)).toBeNull();
    expect(activeRunCalories(-5, 3000, 900, 0)).toBeNull();
    expect(activeRunCalories(300, 0, 900, 0)).toBeNull();
    expect(activeRunCalories(300, 3000, 0, 0)).toBeNull();
  });
});

describe('planHealthWrites', () => {
  const windowStart = T0 - 5 * DAY;
  const ledgerWith = (s: HealthSession, fp = sessionFingerprint(s)): HealthLedger => ({
    sessions: { [s.id]: { fp, start: s.start, ids: ['hk-1'] } },
    weightDays: {},
  });

  it('writes sessions it has not written yet, oldest first', () => {
    const a = session({ id: 'a', start: T0 + 1000, end: T0 + 400_000 });
    const b = session({ id: 'b' });
    expect(planHealthWrites([a, b], EMPTY_LEDGER, windowStart)).toEqual({ write: [b, a], remove: [] });
  });

  it('leaves alone what was written and has not changed', () => {
    const s = session();
    expect(planHealthWrites([s], ledgerWith(s), windowStart)).toEqual({ write: [], remove: [] });
  });

  it('writes again a session edited after it was written', () => {
    const s = session();
    const edited = { ...s, end: s.end + 600_000 };
    expect(planHealthWrites([edited], ledgerWith(s), windowStart)).toEqual({ write: [edited], remove: [] });
    const renamed = { ...s, title: 'Renamed' };
    expect(planHealthWrites([renamed], ledgerWith(s), windowStart).write).toEqual([renamed]);
  });

  it('takes out a session deleted inside the window', () => {
    const s = session();
    expect(planHealthWrites([], ledgerWith(s), windowStart)).toEqual({ write: [], remove: ['s1'] });
  });

  it('leaves alone one written before the window, which the list can’t speak for', () => {
    const old = session({ start: windowStart - 1000, end: windowStart + 600_000 });
    expect(planHealthWrites([], ledgerWith(old), windowStart)).toEqual({ write: [], remove: [] });
  });

  it('never takes out a session an edit moved to before the window', () => {
    const s = session();
    const moved = { ...s, start: windowStart - 60_000 };
    expect(planHealthWrites([moved], ledgerWith(s), windowStart)).toEqual({ write: [], remove: [] });
  });

  it('never writes a session from before the window, or one twice', () => {
    const old = session({ id: 'old', start: windowStart - 1 });
    const s = session();
    expect(planHealthWrites([old, s, s], EMPTY_LEDGER, windowStart).write).toEqual([s]);
  });
});

describe('syncWindowStart', () => {
  it('reaches back a week before sync was turned on', () => {
    const now = T0 + DAY;
    expect(syncWindowStart(now, T0)).toBe(T0 - BACKFILL_DAYS * DAY);
  });

  it('never further back than the window, however long ago it was turned on', () => {
    const now = T0 + 365 * DAY;
    expect(syncWindowStart(now, T0)).toBe(now - SYNC_WINDOW_DAYS * DAY);
  });
});

describe('the ledger', () => {
  it('reads back what was saved', () => {
    const ledger: HealthLedger = {
      sessions: { a: { fp: 'x', start: 1, ids: ['u'] } },
      weightDays: { '2026-12-01': true },
    };
    expect(parseLedger(JSON.stringify(ledger))).toEqual(ledger);
  });

  it('starts empty from nothing, junk, or entries of the wrong shape', () => {
    expect(parseLedger(null)).toEqual(EMPTY_LEDGER);
    expect(parseLedger('{not json')).toEqual(EMPTY_LEDGER);
    expect(parseLedger('null')).toEqual(EMPTY_LEDGER);
    expect(
      parseLedger(JSON.stringify({ sessions: { a: { fp: 1 }, b: null }, weightDays: { yesterday: true } })),
    ).toEqual(EMPTY_LEDGER);
  });

  it('drops entries older than it keeps', () => {
    const now = T0 + 200 * DAY;
    const keepFrom = now - LEDGER_KEEP_DAYS * DAY;
    const ledger: HealthLedger = {
      sessions: { old: { fp: '', start: keepFrom - 1, ids: [] }, recent: { fp: '', start: keepFrom, ids: [] } },
      weightDays: { '2026-01-01': true, [new Date(now).toISOString().slice(0, 10)]: true },
    };
    const pruned = pruneLedger(ledger, now);
    expect(Object.keys(pruned.sessions)).toEqual(['recent']);
    expect(Object.keys(pruned.weightDays)).toEqual([new Date(now).toISOString().slice(0, 10)]);
  });
});

describe('planWeighIns', () => {
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

  it('adds the last reading of each day, rounded as the diary saves them', () => {
    const samples = [
      { at: T0, kg: 80.123 },
      { at: T0 + 3_600_000, kg: 80.456 },
      { at: T0 + DAY, kg: 79.9 },
    ];
    expect(planWeighIns(samples, new Set(), EMPTY_LEDGER, day)).toEqual([
      { day: '2026-12-01', kg: 80.46 },
      { day: '2026-12-02', kg: 79.9 },
    ]);
  });

  it('never adds over a day that already has a weigh-in', () => {
    expect(planWeighIns([{ at: T0, kg: 80 }], new Set(['2026-12-01']), EMPTY_LEDGER, day)).toEqual([]);
  });

  it('never adds again a day it added before, so a deleted one stays deleted', () => {
    const ledger: HealthLedger = { sessions: {}, weightDays: { '2026-12-01': true } };
    expect(planWeighIns([{ at: T0, kg: 80 }], new Set(), ledger, day)).toEqual([]);
  });

  it('ignores readings the diary wouldn’t take', () => {
    const samples = [
      { at: T0, kg: 5 },
      { at: T0 + 1, kg: 900 },
      { at: Number.NaN, kg: 80 },
      { at: T0 + 2, kg: Number.NaN },
    ];
    expect(planWeighIns(samples, new Set(), EMPTY_LEDGER, day)).toEqual([]);
  });

  it('keeps the last plausible reading of a day when a later one is nonsense', () => {
    const samples = [
      { at: T0, kg: 81 },
      { at: T0 + 1000, kg: 2 },
    ];
    expect(planWeighIns(samples, new Set(), EMPTY_LEDGER, day)).toEqual([{ day: '2026-12-01', kg: 81 }]);
  });
});

describe('healthConnectRecords', () => {
  it('writes a workout as a strength training session with its client id and version', () => {
    const records = healthConnectRecords(session({ title: 'Push' }), 1234);
    expect(records).toEqual([
      {
        recordType: 'ExerciseSession',
        startTime: iso(T0),
        endTime: iso(T0 + 3_600_000),
        exerciseType: HC_EXERCISE.STRENGTH_TRAINING,
        title: 'Push',
        metadata: { clientRecordId: 'rust-strength:s1:session', clientRecordVersion: 1234, recordingMethod: 1 },
      },
    ]);
  });

  it('writes a run with distance and active calories as records over the same span', () => {
    const run = session({ id: 'r', kind: 'run', distanceM: 5000, activeKcal: 350, indoor: false });
    const records = healthConnectRecords(run, 1);
    expect(records.map((r) => r.recordType)).toEqual(['ExerciseSession', 'Distance', 'ActiveCaloriesBurned']);
    expect(records[0].exerciseType).toBe(HC_EXERCISE.RUNNING);
    expect(records[1].distance).toEqual({ value: 5000, unit: 'meters' });
    expect(records[2].energy).toEqual({ value: 350, unit: 'kilocalories' });
    expect(records.map((r) => r.metadata.clientRecordId)).toEqual([
      hcClientId('r', 'session'),
      hcClientId('r', 'distance'),
      hcClientId('r', 'energy'),
    ]);
    for (const r of records) {
      expect(r.startTime).toBe(iso(T0));
      expect(r.endTime).toBe(iso(T0 + 3_600_000));
    }
  });

  it('uses the treadmill type indoors, marks typed-in runs as manual, and leaves out calories it lacks', () => {
    const records = healthConnectRecords(
      session({ kind: 'run', distanceM: 3000, indoor: true, typedIn: true }),
      1,
    );
    expect(records[0].exerciseType).toBe(HC_EXERCISE.RUNNING_TREADMILL);
    expect(records.every((r) => r.metadata.recordingMethod === 3)).toBe(true);
    expect(records.map((r) => r.recordType)).toEqual(['ExerciseSession', 'Distance']);
    expect(records[0]).not.toHaveProperty('title');
  });

  it('matches the library’s exercise type numbers', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- plain constants, no native code
    const { ExerciseType } = require('react-native-health-connect/lib/commonjs/constants') as {
      ExerciseType: Record<string, number>;
    };
    expect(HC_EXERCISE.STRENGTH_TRAINING).toBe(ExerciseType.STRENGTH_TRAINING);
    expect(HC_EXERCISE.RUNNING).toBe(ExerciseType.RUNNING);
    expect(HC_EXERCISE.RUNNING_TREADMILL).toBe(ExerciseType.RUNNING_TREADMILL);
  });
});

describe('healthKitWorkout', () => {
  it('writes a workout as traditional strength training marked with its session id', () => {
    const w = healthKitWorkout(session(), { distance: true, energy: true });
    expect(w.activityType).toBe(HK_ACTIVITY.TRADITIONAL_STRENGTH_TRAINING);
    expect(w.start).toEqual(new Date(T0));
    expect(w.end).toEqual(new Date(T0 + 3_600_000));
    expect(w.quantities).toEqual([]);
    expect(w.metadata).toEqual({ [HK_SESSION_KEY]: 's1', HKIndoorWorkout: true });
  });

  it('adds a run’s distance and energy as samples where Health allows them', () => {
    const run = session({ kind: 'run', distanceM: 5000, activeKcal: 350, indoor: false });
    expect(healthKitWorkout(run, { distance: true, energy: true }).quantities).toEqual([
      { type: 'HKQuantityTypeIdentifierDistanceWalkingRunning', unit: 'm', value: 5000 },
      { type: 'HKQuantityTypeIdentifierActiveEnergyBurned', unit: 'kcal', value: 350 },
    ]);
    expect(healthKitWorkout(run, { distance: true, energy: false }).quantities).toHaveLength(1);
    expect(healthKitWorkout(run, { distance: false, energy: false }).quantities).toEqual([]);
    expect(healthKitWorkout(run, { distance: true, energy: true }).activityType).toBe(HK_ACTIVITY.RUNNING);
    expect(healthKitWorkout(run, { distance: true, energy: true }).metadata.HKIndoorWorkout).toBe(false);
  });

  it('matches HealthKit’s activity type numbers', () => {
    // By path: the package's exports map hides this file, which holds plain enums and no native code.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { WorkoutActivityType } = require('../node_modules/@kingstinct/react-native-healthkit/lib/commonjs/generated/healthkit.generated.js') as {
      WorkoutActivityType: Record<string, number>;
    };
    expect(HK_ACTIVITY.TRADITIONAL_STRENGTH_TRAINING).toBe(WorkoutActivityType.traditionalStrengthTraining);
    expect(HK_ACTIVITY.RUNNING).toBe(WorkoutActivityType.running);
  });
});

describe('settings', () => {
  it('starts with everything off', () => {
    expect(parseHealthSettings(null)).toEqual(DEFAULT_HEALTH_SETTINGS);
    expect(parseHealthSettings('{bad')).toEqual(DEFAULT_HEALTH_SETTINGS);
    expect(healthSyncOn(DEFAULT_HEALTH_SETTINGS)).toBe(false);
  });

  it('reads back what was saved, and never saving on without its start', () => {
    const on = { writeSessions: true, readWeight: true, readSteps: false, writeSince: 5 };
    expect(parseHealthSettings(JSON.stringify(on))).toEqual(on);
    expect(parseHealthSettings(JSON.stringify({ ...on, writeSince: null })).writeSessions).toBe(false);
    expect(parseHealthSettings(JSON.stringify({ readWeight: 'yes' })).readWeight).toBe(false);
  });

  it('starts the backfill when saving is turned on, keeps it while on, and clears it when off', () => {
    const on = changeHealthSetting(DEFAULT_HEALTH_SETTINGS, 'writeSessions', true, 100);
    expect(on).toMatchObject({ writeSessions: true, writeSince: 100 });
    expect(changeHealthSetting(on, 'writeSessions', true, 200).writeSince).toBe(100);
    expect(changeHealthSetting(on, 'writeSessions', false, 300)).toMatchObject({ writeSessions: false, writeSince: null });
    expect(changeHealthSetting(on, 'readWeight', true, 400)).toMatchObject({ writeSessions: true, readWeight: true, writeSince: 100 });
    expect(healthSyncOn(changeHealthSetting(DEFAULT_HEALTH_SETTINGS, 'readSteps', true, 1))).toBe(true);
  });
});
