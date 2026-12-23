import {
  ImportFileError,
  convertWeight,
  describeSkipped,
  mergeSkipped,
  detectSource,
  distinctExercises,
  exerciseKey,
  parseDateTime,
  parseDuration,
  parseNumber,
  parseWorkoutFile,
  totalSkipped,
} from '../src/domain/workoutImport';

const NOW = new Date(2026, 11, 15, 20, 0, 0);
const local = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s).toISOString();

// What Strong writes (US English, comma separated, weights in the app's unit).
const STRONG = [
  'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
  '2026-12-01 18:02:11,Push Day,1h 5m,Bench Press (Barbell),W,95,10,0,0,,"Good, quick session",',
  '2026-12-01 18:02:11,Push Day,1h 5m,Bench Press (Barbell),1,185,5,0,0,Paused first rep,"Good, quick session",8',
  '2026-12-01 18:02:11,Push Day,1h 5m,Bench Press (Barbell),2,185,5,0,0,,"Good, quick session",8.5',
  '2026-12-01 18:02:11,Push Day,1h 5m,Plank,1,0,0,0,60,,"Good, quick session",',
  '2026-12-01 18:02:11,Push Day,1h 5m,Running,1,0,0,3.1,1500,,"Good, quick session",',
  '2026-12-03 07:30:00,Pull Day,45m,Pull Up (Assisted),1,-40,8,0,0,,,',
  '2026-12-03 07:30:00,Pull Day,45m,Pull Up,1,25,6,0,0,,,0',
].join('\n');

// Strong in a comma-decimal region: semicolons, and a Windows file with a BOM.
const STRONG_EU =
  '﻿"Date";"Workout Name";"Duration";"Exercise Name";"Set Order";"Weight";"Reps";"Distance";"Seconds";"Notes";"Workout Notes";"RPE"\r\n' +
  '"2026-11-20 17:00:00";"Beine";"01:10:00";"Squat (Barbell)";"1";"102,5";"5";"0";"0";"";"";""\r\n' +
  '"2026-11-20 17:00:00";"Beine";"01:10:00";"Squat (Barbell)";"2";"102,5";"5";"0";"0";"";"";""\r\n';

// An older Strong export, with the unit in its own column.
const STRONG_OLD = [
  'Date;Workout Name;Exercise Name;Set Order;Weight;Weight Unit;Reps;RPE;Distance;Distance Unit;Seconds;Notes;Workout Notes;Workout Duration',
  '2020-03-02 07:07:24;Morning;Deadlift (Barbell);1;140;kg;3;;;;0;;;35m',
  '2020-03-02 07:07:24;Morning;Deadlift (Barbell);2;315;lbs;3;;;;0;;;35m',
].join('\n');

const HEVY = [
  '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"',
  '"Upper","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Felt strong","Bench Press (Barbell)",,"Elbows in",0,"warmup",40,10,,,',
  '"Upper","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Felt strong","Bench Press (Barbell)",,"Elbows in",1,"normal",80,8,,,8',
  '"Upper","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Felt strong","Bench Press (Barbell)",,"Elbows in",2,"failure",80,7,,,10',
  '"Upper","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Felt strong","Plank",,,0,"normal",,,,90,',
  '"Upper","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Felt strong","Rowing (Machine)",,,0,"normal",,,2.0,480,',
  '"Legs","13 Dec 2026, 18:00","13 Dec 2026, 19:00","","Squat (Barbell)",,,0,"normal",100,5,,,',
].join('\n');

describe('values', () => {
  it('reads numbers with a dot or comma for the decimal point', () => {
    expect(parseNumber('102.5')).toBe(102.5);
    expect(parseNumber('102,5')).toBe(102.5);
    expect(parseNumber(' 1,000.5 ')).toBe(1000.5);
    expect(parseNumber('1.000,5')).toBe(1000.5);
    expect(parseNumber('-40')).toBe(-40);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber(undefined)).toBeNull();
    expect(parseNumber('heavy')).toBeNaN();
  });

  it('reads the apps’ dates as local time unless a zone is given', () => {
    expect(parseDateTime('2026-12-15 18:02:11')?.toISOString()).toBe(local(2026, 12, 15, 18, 2, 11));
    expect(parseDateTime('2026-12-15T18:02')?.toISOString()).toBe(local(2026, 12, 15, 18, 2));
    expect(parseDateTime('15 Dec 2026, 18:02')?.toISOString()).toBe(local(2026, 12, 15, 18, 2));
    expect(parseDateTime('5 September 2026, 6:02 pm')?.toISOString()).toBe(local(2026, 9, 5, 18, 2));
    expect(parseDateTime('Dec 15, 2026, 6:02 PM')?.toISOString()).toBe(local(2026, 12, 15, 18, 2));
    expect(parseDateTime('2026-12-15')?.toISOString()).toBe(local(2026, 12, 15, 12));
    expect(parseDateTime('2026-12-15T18:02:11.000Z')?.toISOString()).toBe('2026-12-15T18:02:11.000Z');
    expect(parseDateTime('2026-12-15 18:02:11 +0100')?.toISOString()).toBe('2026-12-15T17:02:11.000Z');
  });

  it('refuses dates it can’t be sure of', () => {
    expect(parseDateTime('03/04/2026 10:00')).toBeNull();
    expect(parseDateTime('2026-02-31 10:00')).toBeNull();
    expect(parseDateTime('15 Foo 2026, 18:02')).toBeNull();
    expect(parseDateTime('yesterday')).toBeNull();
    expect(parseDateTime('')).toBeNull();
  });

  it('reads durations however they are written', () => {
    expect(parseDuration('1h 5m')).toBe(3900);
    expect(parseDuration('45m')).toBe(2700);
    expect(parseDuration('1h')).toBe(3600);
    expect(parseDuration('90s')).toBe(90);
    expect(parseDuration('01:05:00')).toBe(3900);
    expect(parseDuration('65:30')).toBe(3930);
    expect(parseDuration('3600')).toBe(3600);
    expect(parseDuration('1 hr 2 min')).toBe(3720);
    expect(parseDuration('')).toBeNull();
    expect(parseDuration('long')).toBeNull();
    expect(parseDuration('5m and a bit')).toBeNull();
  });

  it('converts between lb and kg to 0.01', () => {
    expect(convertWeight(100, 'kg', 'lb')).toBe(220.46);
    expect(convertWeight(225, 'lb', 'kg')).toBe(102.06);
    expect(convertWeight(50, 'kg', 'kg')).toBe(50);
  });
});

describe('which app made the file', () => {
  it('knows each app by its columns, in any case or spacing', () => {
    expect(detectSource(['Date', 'Workout Name', 'Exercise Name', 'Set Order', 'Weight', 'Reps'])).toBe('strong');
    expect(detectSource(['title', 'start_time', 'end_time', 'exercise_title', 'reps'])).toBe('hevy');
    expect(detectSource(['Workout Start', 'Workout End', 'Exercise Name', 'Reps'])).toBe('rust_strength');
    expect(detectSource(['DATE', 'exercise_name', 'set order'])).toBe('strong');
    expect(detectSource(['Name', 'Calories'])).toBeNull();
  });

  it('refuses a file from somewhere else, or an empty one', () => {
    expect(() => parseWorkoutFile('Name,Calories\nApple,95\n', NOW)).toThrow(ImportFileError);
    expect(() => parseWorkoutFile('', NOW)).toThrow('empty');
  });
});

describe('a Strong file', () => {
  const parsed = parseWorkoutFile(STRONG, NOW);

  it('is Strong, with the unit for the person to confirm', () => {
    expect(parsed.source).toBe('strong');
    expect(parsed.unit).toBeNull();
  });

  it('groups rows into workouts, oldest first, with their times and notes', () => {
    expect(parsed.workouts.map((w) => w.name)).toEqual(['Push Day', 'Pull Day']);
    const push = parsed.workouts[0];
    expect(push.startedAt).toBe(local(2026, 12, 1, 18, 2, 11));
    expect(push.endedAt).toBe(new Date(Date.parse(push.startedAt) + 3900_000).toISOString());
    expect(push.note).toBe('Good, quick session\nBench Press (Barbell): Paused first rep');
    // The start as the file wrote it, whatever zone the phone is in.
    expect(push.localStart).toBe('2026-12-01T18:02:11');
  });

  it('reads Duration and Distance headers that carry a unit', () => {
    const text = [
      'Date,Workout Name,Duration (min),Exercise Name,Set Order,Weight,Reps,Distance (meters),Seconds,Notes,Workout Notes,RPE',
      '2026-12-01 18:00:00,A,65,Bench Press (Barbell),1,185,5,0,0,,,',
      '2026-12-01 18:00:00,A,65,Rowing (Machine),1,0,0,2000,480,,,',
    ].join('\n');
    const parsed = parseWorkoutFile(text, NOW);
    expect(parsed.skipped).toEqual({ cardio: 1 });
    const w = parsed.workouts[0];
    expect(Date.parse(w.endedAt) - Date.parse(w.startedAt)).toBe(65 * 60_000);
    const secs = 'Date,Workout Name,Duration (sec),Exercise Name,Set Order,Weight,Reps\n2026-12-01 18:00:00,A,3900,Squat (Barbell),1,225,5';
    const v = parseWorkoutFile(secs, NOW).workouts[0];
    expect(Date.parse(v.endedAt) - Date.parse(v.startedAt)).toBe(3900_000);
  });

  it('reads warm-ups, RPE, holds and assistance', () => {
    const [warmup, first, second, plank] = parsed.workouts[0].sets;
    expect(warmup).toMatchObject({ exerciseName: 'Bench Press (Barbell)', weight: 95, reps: 10, isWarmup: true, rpe: null });
    expect(first).toMatchObject({ weight: 185, reps: 5, rpe: 8, isWarmup: false });
    expect(second.rpe).toBe(8.5);
    expect(plank).toMatchObject({ exerciseName: 'Plank', seconds: 60, reps: 0 });
    const [assisted, weighted] = parsed.workouts[1].sets;
    expect(assisted).toMatchObject({ exerciseName: 'Pull Up (Assisted)', weight: -40, reps: 8 });
    expect(weighted).toMatchObject({ weight: 25, reps: 6, rpe: null });
  });

  it('leaves out cardio, and says so', () => {
    expect(parsed.workouts[0].sets.map((s) => s.exerciseName)).not.toContain('Running');
    expect(parsed.skipped).toEqual({ cardio: 1 });
  });

  it('lists each exercise once, most sets first', () => {
    expect(distinctExercises(parsed.workouts)).toEqual([
      { name: 'Bench Press (Barbell)', key: 'bench press (barbell)', sets: 3 },
      { name: 'Plank', key: 'plank', sets: 1 },
      { name: 'Pull Up', key: 'pull up', sets: 1 },
      { name: 'Pull Up (Assisted)', key: 'pull up (assisted)', sets: 1 },
    ]);
    expect(exerciseKey('  Bench  Press (Barbell) ')).toBe('bench press (barbell)');
  });

  it('reads the semicolon, comma-decimal version the same way', () => {
    const eu = parseWorkoutFile(STRONG_EU, NOW);
    expect(eu.source).toBe('strong');
    expect(eu.workouts).toHaveLength(1);
    expect(eu.workouts[0].name).toBe('Beine');
    expect(eu.workouts[0].sets.map((s) => s.weight)).toEqual([102.5, 102.5]);
    expect(Date.parse(eu.workouts[0].endedAt) - Date.parse(eu.workouts[0].startedAt)).toBe(4200_000);
  });

  it('uses the unit column of an older export, converting rows in the other unit', () => {
    const old = parseWorkoutFile(STRONG_OLD, NOW);
    expect(old.unit).toBe('kg');
    expect(old.workouts[0].sets.map((s) => s.weight)).toEqual([140, 142.88]);
    expect(Date.parse(old.workouts[0].endedAt) - Date.parse(old.workouts[0].startedAt)).toBe(35 * 60_000);
  });
});

describe('a Hevy file', () => {
  const parsed = parseWorkoutFile(HEVY, NOW);

  it('is Hevy, in the unit its weight column names', () => {
    expect(parsed.source).toBe('hevy');
    expect(parsed.unit).toBe('kg');
  });

  it('has its workouts with start, end and notes', () => {
    expect(parsed.workouts.map((w) => w.name)).toEqual(['Legs', 'Upper']);
    const upper = parsed.workouts[1];
    expect(upper.startedAt).toBe(local(2026, 12, 15, 7, 2));
    expect(upper.endedAt).toBe(local(2026, 12, 15, 8, 10));
    expect(upper.note).toBe('Felt strong\nBench Press (Barbell): Elbows in');
  });

  it('reads set types: warm-ups apart, failure and drop sets as working sets', () => {
    const sets = parsed.workouts[1].sets;
    expect(sets.map((s) => s.isWarmup)).toEqual([true, false, false, false]);
    expect(sets[2]).toMatchObject({ weight: 80, reps: 7, rpe: 10 });
    expect(sets[3]).toMatchObject({ exerciseName: 'Plank', seconds: 90, weight: null });
    expect(parsed.skipped).toEqual({ cardio: 1 });
  });

  it('takes pounds from a weight_lbs column', () => {
    const lbs = parseWorkoutFile(HEVY.replace('"weight_kg"', '"weight_lbs"'), NOW);
    expect(lbs.unit).toBe('lb');
  });
});

describe('rows that can’t be used', () => {
  const header = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE';

  it('are counted by reason', () => {
    const text = [
      header,
      'not a date,A,1h,Bench Press (Barbell),1,100,5,0,0,,,',
      '2027-01-01 10:00:00,Later,1h,Bench Press (Barbell),1,100,5,0,0,,,',
      '2026-12-01 10:00:00,A,1h,,1,100,5,0,0,,,',
      '2026-12-01 10:00:00,A,1h,Bench Press (Barbell),1,heavy,5,0,0,,,',
      '2026-12-01 10:00:00,A,1h,Bench Press (Barbell),1,0,0,0,0,,,',
      '2026-12-01 10:00:00,A,1h,Bench Press (Barbell),1,100,5,0,0,,,',
    ].join('\n');
    const parsed = parseWorkoutFile(text, NOW);
    expect(parsed.skipped).toEqual({ badDate: 1, future: 1, noExercise: 1, badNumber: 1, empty: 1 });
    expect(totalSkipped(parsed.skipped)).toBe(5);
    expect(parsed.workouts).toHaveLength(1);
  });

  it('keeps a workout’s sets to 150 and counts the rest', () => {
    const rows = Array.from({ length: 155 }, (_, i) => `2026-12-01 10:00:00,Big,2h,Curl (Dumbbell),${i + 1},20,10,0,0,,,`);
    const parsed = parseWorkoutFile([header, ...rows].join('\n'), NOW);
    expect(parsed.workouts[0].sets).toHaveLength(150);
    expect(parsed.skipped).toEqual({ tooLong: 5 });
  });

  it('keeps a session whose clock is broken, without its length', () => {
    const text = [header, '2026-12-01 10:00:00,A,30h,Bench Press (Barbell),1,100,5,0,0,,,'].join('\n');
    const w = parseWorkoutFile(text, NOW).workouts[0];
    expect(w.endedAt).toBe(w.startedAt);
  });

  it('never ends a session after now', () => {
    const text = [header, '2026-12-15 19:30:00,A,1h,Bench Press (Barbell),1,100,5,0,0,,,'].join('\n');
    expect(parseWorkoutFile(text, NOW).workouts[0].endedAt).toBe(NOW.toISOString());
  });

  it('leaves out a date before 2000, which the server refuses', () => {
    const text = [header, '1970-01-01 00:00:00,Reset,1h,Bench Press (Barbell),1,100,5,0,0,,,', '2026-12-01 10:00:00,A,1h,Bench Press (Barbell),1,100,5,0,0,,,'].join('\n');
    const parsed = parseWorkoutFile(text, NOW);
    expect(parsed.skipped).toEqual({ badDate: 1 });
    expect(parsed.workouts).toHaveLength(1);
  });

  it('passes over Strong’s rest timer rows without counting them', () => {
    const text = [
      header,
      '2026-12-01 10:00:00,A,1h,Plank,1,0,0,0,60,,,',
      '2026-12-01 10:00:00,A,1h,Plank,Rest Timer,0,0,0,90,,,',
      '2026-12-01 10:00:00,A,1h,Bench Press (Barbell),D,80,8,0,0,,,',
      '2026-12-01 10:00:00,A,1h,Bench Press (Barbell),F,80,6,0,0,,,',
    ].join('\n');
    const parsed = parseWorkoutFile(text, NOW);
    expect(parsed.skipped).toEqual({});
    expect(parsed.workouts[0].sets.map((s) => s.seconds || s.reps)).toEqual([60, 8, 6]);
  });

  it('never cuts an emoji in half when shortening a name', () => {
    const name = `${'x'.repeat(59)}💪 extra`;
    const text = [header, `2026-12-01 10:00:00,${name},1h,Bench Press (Barbell),1,100,5,0,0,,,`].join('\n');
    expect(parseWorkoutFile(text, NOW).workouts[0].name).toBe(`${'x'.repeat(59)}💪`);
  });

  it('reads a quoted 1,000 in a comma-separated file as a thousand', () => {
    const text = [header, '2026-12-01 10:00:00,A,1h,Leg Press,1,"1,000",10,0,0,,,', '2026-12-01 10:00:00,A,1h,Leg Press,2,"102,5",10,0,0,,,'].join('\n');
    expect(parseWorkoutFile(text, NOW).workouts[0].sets.map((s) => s.weight)).toEqual([1000, 102.5]);
    expect(parseNumber('1,000')).toBe(1);
    expect(parseNumber('1,000', false)).toBe(1000);
  });

  it('puts rows whose start or name is only written differently in one workout', () => {
    const text = [header, '2026-12-01 10:00:00,Push,1h,Bench Press (Barbell),1,100,5,0,0,,,', '2026-12-01 10:00,push ,1h,Bench Press (Barbell),2,100,5,0,0,,,'].join('\n');
    const parsed = parseWorkoutFile(text, NOW);
    expect(parsed.workouts).toHaveLength(1);
    expect(parsed.workouts[0].sets).toHaveLength(2);
  });

  it('drops RPE the app can’t store', () => {
    const text = [header, '2026-12-01 10:00:00,A,1h,Bench Press (Barbell),1,100,5,0,0,,,3', '2026-12-01 10:00:00,A,1h,Bench Press (Barbell),2,100,5,0,0,,,8.3'].join('\n');
    expect(parseWorkoutFile(text, NOW).workouts[0].sets.map((s) => s.rpe)).toEqual([null, 8.5]);
  });
});

describe('what was left out, in words', () => {
  it('reads as a line a reason, most first', () => {
    expect(describeSkipped({ cardio: 1, needsBodyweight: 4 })).toEqual([
      '4 sets: assisted, and your bodyweight isn’t set',
      '1 set: cardio with only a distance or time',
    ]);
    expect(describeSkipped({})).toEqual([]);
  });

  it('adds two counts together', () => {
    expect(mergeSkipped({ cardio: 1 }, { cardio: 2, empty: 1 })).toEqual({ cardio: 3, empty: 1 });
  });
});
