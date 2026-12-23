/**
 * Strong and Hevy files in the formats the apps really write, as importers
 * that read real exports describe them (see src/domain/workoutImport.ts).
 * Every row here is made up.
 */
import { parseDateTime, parseWorkoutFile, workoutsInUnit, type RawSet } from '../src/domain/workoutImport';

const NOW = new Date(2026, 11, 21, 23, 0, 0);
const local = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s).toISOString();
const q = (fields: readonly string[], d = ';') => fields.map((f) => `"${f.replace(/"/g, '""')}"`).join(d);
const brief = (s: RawSet) => [s.exerciseName, s.weight, s.reps, s.seconds, s.isWarmup, s.rpe];

// --- Strong 6 ----------------------------------------------------------------

const STRONG6_HEADER = ['Workout #', 'Date', 'Workout Name', 'Duration (sec)', 'Exercise Name', 'Set Order', 'Weight (kg)', 'Reps', 'RPE', 'Distance (meters)', 'Seconds', 'Notes', 'Workout Notes'];

/** A Strong 6 row: semicolons, every field quoted, weights in kg. */
function strong6(n: number, date: string, name: string, dur: string, ex: string, order: string, kg: string, reps: string, rpe = '', dist = '', secs = '', notes = '', wnotes = '') {
  return q([String(n), date, name, dur, ex, order, kg, reps, rpe, dist, secs, notes, wnotes]);
}

// A pounds user: Strong 6 writes 135 lb as 61.23492 kg, 45 lb as 20.41166.
const STRONG6_LB = [
  q(STRONG6_HEADER),
  strong6(1, '2026-12-01 18:02:11', 'Push; heavy', '3900', 'Bench Press (Barbell)', 'W', '20.41166', '10', '', '', '', '', 'Felt good;\nshoulder ok'),
  strong6(1, '2026-12-01 18:02:11', 'Push; heavy', '3900', 'Bench Press (Barbell)', '1', '61.23492', '8', '8', '', '', 'Paused, "tight" arch', 'Felt good;\nshoulder ok'),
  strong6(1, '2026-12-01 18:02:11', 'Push; heavy', '3900', 'Bench Press (Barbell)', '2', '61.23492', '7', '9.5', '', '', '', 'Felt good;\nshoulder ok'),
  strong6(1, '2026-12-01 18:02:11', 'Push; heavy', '3900', 'Bench Press (Barbell)', 'D', '40.82332', '12', '', '', '', '', 'Felt good;\nshoulder ok'),
  strong6(1, '2026-12-01 18:02:11', 'Push; heavy', '3900', 'Bench Press (Barbell)', 'Rest Timer', '', '', '', '', '120.0', '', ''),
  strong6(1, '2026-12-01 18:02:11', 'Push; heavy', '3900', 'Triceps Dip', 'F', '', '15', '10', '', '', '', 'Felt good;\nshoulder ok'),
  strong6(1, '2026-12-01 18:02:11', 'Push; heavy', '3900', 'Triceps Dip', 'Rest Timer', '', '', '', '', '90.0', '', ''),
  strong6(1, '2026-12-01 18:02:11', 'Push; heavy', '3900', 'Pull Up (Assisted)', '1', '-18.14369', '8', '', '', '', '', 'Felt good;\nshoulder ok'),
  strong6(1, '2026-12-01 18:02:11', 'Push; heavy', '3900', 'Plank', '1', '', '', '', '', '60.0', '', 'Felt good;\nshoulder ok'),
  strong6(1, '2026-12-01 18:02:11', 'Push; heavy', '3900', 'Running', '1', '', '', '', '5000.0', '1500.0', '', 'Felt good;\nshoulder ok'),
  // Two numbers with the same start and name, which the server takes as one.
  strong6(2, '2026-12-03 07:30:00', 'Legs', '2700.0', 'Squat (Barbell)', '1', '102.0582', '5', '8'),
  strong6(3, '2026-12-03 07:30:00', 'Legs', '600', 'Leg Press', '1', '181.4369', '10'),
].join('\r\n');

describe('Strong 6 (semicolons, Weight (kg), Rest Timer rows)', () => {
  const parsed = parseWorkoutFile('\uFEFF' + STRONG6_LB + '\r\n', NOW);

  it('is Strong, in kilograms', () => {
    expect(parsed.source).toBe('strong');
    expect(parsed.unit).toBe('kg');
  });

  it('reads the workout, its length in seconds and its note', () => {
    const w = parsed.workouts[0];
    expect(w.name).toBe('Push; heavy');
    expect(w.startedAt).toBe(local(2026, 12, 1, 18, 2, 11));
    expect(w.endedAt).toBe(local(2026, 12, 1, 19, 7, 11));
    expect(w.note).toBe('Felt good;\nshoulder ok\nBench Press (Barbell): Paused, "tight" arch');
  });

  it('leaves out rest timers without counting them, and cardio with a reason', () => {
    expect(parsed.workouts[0].sets.map(brief)).toEqual([
      ['Bench Press (Barbell)', 20.41166, 10, null, true, null],
      ['Bench Press (Barbell)', 61.23492, 8, null, false, 8],
      ['Bench Press (Barbell)', 61.23492, 7, null, false, 9.5],
      ['Bench Press (Barbell)', 40.82332, 12, null, false, null],
      ['Triceps Dip', null, 15, null, false, 10],
      ['Pull Up (Assisted)', -18.14369, 8, null, false, null],
      ['Plank', null, null, 60, false, null],
    ]);
    expect(parsed.skipped).toEqual({ cardio: 1 });
  });

  it('reads the length in seconds, and takes two workouts with the same start and name as one, as the server does', () => {
    expect(parsed.workouts.map((w) => [w.name, w.sets.length, Date.parse(w.endedAt) - Date.parse(w.startedAt)])).toEqual([
      ['Push; heavy', 7, 3900_000],
      ['Legs', 2, 2700_000],
    ]);
  });

  it('reads "1.0" as a set number, and a row with an unknown label as a set only when it has one', () => {
    const rows = [
      q(STRONG6_HEADER),
      strong6(1, '2026-11-20 17:00:00', 'Legs', '4200', 'Squat (Barbell)', '1.0', '100', '5'),
      strong6(1, '2026-11-20 17:00:00', 'Legs', '4200', 'Squat (Barbell)', 'Pausentimer', '', '', '', '', '120.0'),
      strong6(1, '2026-11-20 17:00:00', 'Legs', '4200', 'Squat (Barbell)', 'X', '100', '3'),
    ];
    const p = parseWorkoutFile(rows.join('\n'), NOW);
    expect(p.workouts[0].sets.map(brief)).toEqual([
      ['Squat (Barbell)', 100, 5, null, false, null],
      ['Squat (Barbell)', 100, 3, null, false, null],
    ]);
    expect(p.skipped).toEqual({});
  });

  it('gives a pounds user back the pounds Strong was set to', () => {
    const lb = workoutsInUnit(parsed.workouts, 'kg', 'lb');
    expect(lb[0].sets.map((s) => s.weight)).toEqual([45, 135, 135, 90, null, -40, null]);
    expect(lb[1].sets.map((s) => s.weight)).toEqual([225, 400]);
    // The parsed file itself is left as it was.
    expect(parsed.workouts[0].sets[1].weight).toBe(61.23492);
  });

  it('reads decimal commas, as a comma-decimal region may write them', () => {
    const eu = [q(STRONG6_HEADER), strong6(1, '2026-11-20 17:00:00', 'Beine', '4200', 'Squat (Barbell)', '1', '102,5', '5', '8,5', '', '0,0')].join('\n');
    const w = parseWorkoutFile(eu, NOW).workouts[0];
    expect(w.sets.map(brief)).toEqual([['Squat (Barbell)', 102.5, 5, 0, false, 8.5]]);
  });

  it('still reads a file without the Workout # column', () => {
    const header = STRONG6_HEADER.slice(1);
    const rows = [q(header), q(['2026-11-20 17:00:00', 'Legs', '4200', 'Deadlift (Barbell)', '1', '140', '3', '', '', '', '', ''])];
    const w = parseWorkoutFile(rows.join('\n'), NOW).workouts;
    expect(w.map((x) => [x.name, x.sets.length])).toEqual([['Legs', 1]]);
  });
});

// --- Strong before 6 -----------------------------------------------------------

const STRONG_CLASSIC = [
  'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
  '2026-10-05 07:00:00,Upper,1h 00m,Overhead Press (Barbell),W,45,10,0,0,,"Slept badly, still fine\nnext time: more rest",',
  '2026-10-05 07:00:00,Upper,1h 00m,Overhead Press (Barbell),1,115,5,0,0,"Strict, no leg drive","Slept badly, still fine\nnext time: more rest",8',
  '2026-10-05 07:00:00,Upper,1h 00m,Pull Up,1,0,10,0,0,,"Slept badly, still fine\nnext time: more rest",',
  '2026-10-05 07:00:00,Upper,1h 00m,Pull Up,2,25,6,0,0,,"Slept badly, still fine\nnext time: more rest",',
  '2026-10-05 07:00:00,Upper,1h 00m,Chin Up (Assisted),1,-40,8,0,0,,"Slept badly, still fine\nnext time: more rest",',
  '2026-10-05 07:00:00,Upper,1h 00m,Cycling (Indoor),1,0,0,10.5,1800,,"Slept badly, still fine\nnext time: more rest",',
  '2026-10-07 18:30:12,Long one,2h 38m,Deadlift (Barbell),1,405,1,0,0,,,9.5',
  '2026-10-09 18:30:12,Quick,45m,Plank,1,0,0,0,90,,,',
  '2026-10-11 18:30:12,Marathon,3h,Squat (Barbell),1,315,3,0,0,,,',
].join('\n');

describe('Strong before 6 (commas, unit not stated)', () => {
  const parsed = parseWorkoutFile(STRONG_CLASSIC, NOW);

  it('leaves the unit to the person', () => {
    expect(parsed.source).toBe('strong');
    expect(parsed.unit).toBeNull();
  });

  it('reads "1h 00m", "2h 38m", "45m" and "3h"', () => {
    expect(parsed.workouts.map((w) => (Date.parse(w.endedAt) - Date.parse(w.startedAt)) / 60_000)).toEqual([60, 158, 45, 180]);
  });

  it('reads 0 as nothing, a negative weight as assistance, and notes with commas and line breaks', () => {
    const w = parsed.workouts[0];
    expect(w.sets.map(brief)).toEqual([
      ['Overhead Press (Barbell)', 45, 10, 0, true, null],
      ['Overhead Press (Barbell)', 115, 5, 0, false, 8],
      ['Pull Up', 0, 10, 0, false, null],
      ['Pull Up', 25, 6, 0, false, null],
      ['Chin Up (Assisted)', -40, 8, 0, false, null],
    ]);
    expect(w.note).toBe('Slept badly, still fine\nnext time: more rest\nOverhead Press (Barbell): Strict, no leg drive');
    expect(parsed.skipped).toEqual({ cardio: 1 });
  });

  it('reads the same columns with semicolons and "1h 0m"', () => {
    const semi = STRONG_CLASSIC.split('\n')
      .slice(0, 1)
      .map((l) => l.replace(/,/g, ';'))
      .concat(['2026-10-05 07:00:00;Upper;1h 0m;Bench Press (Dumbbell);1;30;10;0;0;;;'])
      .join('\n');
    const w = parseWorkoutFile(semi, NOW).workouts[0];
    expect(Date.parse(w.endedAt) - Date.parse(w.startedAt)).toBe(3_600_000);
    expect(w.sets.map(brief)).toEqual([['Bench Press (Dumbbell)', 30, 10, 0, false, null]]);
  });
});

// --- Hevy ------------------------------------------------------------------------

const HEVY_HEADER_KG = '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"';
const HEVY_HEADER_LB = '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_lbs","reps","distance_miles","duration_seconds","rpe"';

const HEVY_KG = [
  HEVY_HEADER_KG,
  '"Upper A","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Good one, finally\nnew PR","Bench Press (Barbell)",,"Elbows in, slow down",0,"warmup",40,10,,,',
  '"Upper A","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Good one, finally\nnew PR","Bench Press (Barbell)",,"Elbows in, slow down",1,"normal",82.5,8,,,8.5',
  '"Upper A","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Good one, finally\nnew PR","Bench Press (Barbell)",,"Elbows in, slow down",2,"failure",82.5,6,,,10',
  '"Upper A","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Good one, finally\nnew PR","Bench Press (Barbell)",,"Elbows in, slow down",3,"dropset",60,10,,,',
  '"Upper A","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Good one, finally\nnew PR","Lat Pulldown (Cable)",0,"",0,"normal",60,10,,,',
  '"Upper A","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Good one, finally\nnew PR","Seated Cable Row - V Grip (Cable)",0,"",0,"normal",55,12,,,',
  '"Upper A","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Good one, finally\nnew PR","Pull Up",,"",0,"normal",,10,,,',
  '"Upper A","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Good one, finally\nnew PR","Pull Up (Weighted)",,"",0,"normal",10,5,,,',
  '"Upper A","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Good one, finally\nnew PR","Pull Up (Assisted)",,"",0,"normal",20,8,,,',
  '"Upper A","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Good one, finally\nnew PR","Plank",,"",0,"normal",,,,75,',
  '"Upper A","15 Dec 2026, 07:02","15 Dec 2026, 08:10","Good one, finally\nnew PR","Running",,"",0,"normal",,,5.2,1680,',
  '"Legs","13 Dec 2026, 18:00","13 Dec 2026, 19:05","","Squat (Barbell)",,"",0,"normal",100,5,,,',
].join('\n');

describe('Hevy (kg)', () => {
  const parsed = parseWorkoutFile(HEVY_KG, NOW);

  it('is Hevy, in kilograms, oldest first', () => {
    expect(parsed.source).toBe('hevy');
    expect(parsed.unit).toBe('kg');
    expect(parsed.workouts.map((w) => w.name)).toEqual(['Legs', 'Upper A']);
  });

  it('reads the times as the phone’s clock and the notes', () => {
    const w = parsed.workouts[1];
    expect([w.startedAt, w.endedAt, w.localStart]).toEqual([local(2026, 12, 15, 7, 2), local(2026, 12, 15, 8, 10), '2026-12-15T07:02:00']);
    expect(w.note).toBe('Good one, finally\nnew PR\nBench Press (Barbell): Elbows in, slow down');
  });

  it('reads warm-ups, drop sets, failure, supersets, bodyweight and assisted sets', () => {
    expect(parsed.workouts[1].sets.map(brief)).toEqual([
      ['Bench Press (Barbell)', 40, 10, null, true, null],
      ['Bench Press (Barbell)', 82.5, 8, null, false, 8.5],
      ['Bench Press (Barbell)', 82.5, 6, null, false, 10],
      ['Bench Press (Barbell)', 60, 10, null, false, null],
      ['Lat Pulldown (Cable)', 60, 10, null, false, null],
      ['Seated Cable Row - V Grip (Cable)', 55, 12, null, false, null],
      ['Pull Up', null, 10, null, false, null],
      ['Pull Up (Weighted)', 10, 5, null, false, null],
      ['Pull Up (Assisted)', 20, 8, null, false, null],
      ['Plank', null, null, 75, false, null],
    ]);
    expect(parsed.skipped).toEqual({ cardio: 1 });
  });
});

describe('Hevy (lb, a US phone)', () => {
  const file = [
    HEVY_HEADER_LB,
    '"Push","Oct 1, 2026, 6:00 PM","Oct 1, 2026, 7:00 PM","","Bench Press (Barbell)",,"",0,"normal",135,5,,,',
    '"Push","Oct 1, 2026, 6:00 PM","Oct 1, 2026, 7:00 PM","","Incline Bench Press (Dumbbell)",,"",0,"normal",50,10,,,',
    '"Run","Oct 3, 2026, 7:30 AM","Oct 3, 2026, 8:00 AM","","Running",,"",0,"normal",,,3,1800,',
  ].join('\n');
  const parsed = parseWorkoutFile(file, NOW);

  it('is in pounds, with 12-hour times', () => {
    expect(parsed.unit).toBe('lb');
    expect(parsed.workouts.map((w) => [w.startedAt, w.endedAt])).toEqual([[local(2026, 10, 1, 18), local(2026, 10, 1, 19)]]);
    expect(parsed.workouts[0].sets.map((s) => s.weight)).toEqual([135, 50]);
    expect(parsed.skipped).toEqual({ cardio: 1 });
  });
});

describe('Hevy dates in other languages', () => {
  it.each([
    ['6 Sep 2026, 18:00', [2026, 9, 6, 18, 0]],
    ['6 Sept. 2026, 18:00', [2026, 9, 6, 18, 0]],
    ['6. Dez. 2026, 18:00', [2026, 12, 6, 18, 0]],
    ['6 März 2026, 18:00', [2026, 3, 6, 18, 0]],
    ['5 octobre 2026 à 19:00', [2026, 10, 5, 19, 0]],
    ['5 févr. 2026 à 07:15', [2026, 2, 5, 7, 15]],
    ['6 sept 2026, 18:00', [2026, 9, 6, 18, 0]],
    ['6 de dic. de 2026, 6:02 p. m.', [2026, 12, 6, 18, 2]],
    ['6 ago 2026, 18:00', [2026, 8, 6, 18, 0]],
    ['6 out. 2026, 18:00', [2026, 10, 6, 18, 0]],
    ['6 mrt 2026 18:00', [2026, 3, 6, 18, 0]],
    ['6 дек. 2026 г., 18:00', [2026, 12, 6, 18, 0]],
    ['6 9月 2026, 18:00', [2026, 9, 6, 18, 0]],
    ['6 9월 2026, 18:00', [2026, 9, 6, 18, 0]],
    ['6 augusti 2026 18:00', [2026, 8, 6, 18, 0]],
    ['6 maj 2026 18:00', [2026, 5, 6, 18, 0]],
    ['6 des. 2026, 18:00', [2026, 12, 6, 18, 0]],
    ['6 Febr. 2026, 18:00', [2026, 2, 6, 18, 0]],
    ['15. dec. 2026 kl. 18.02', [2026, 12, 15, 18, 2]],
  ])('reads %s', (text, [y, mo, d, h, mi]) => {
    expect(parseDateTime(text)?.toISOString()).toBe(local(y, mo, d, h, mi));
  });

  it('reads short forms several languages share as the same month', () => {
    for (const [text, month] of [['6 mar 2026', 3], ['6 set 2026', 9], ['6 out 2026', 10], ['6 ago 2026', 8], ['6 gen 2026', 1]] as const) {
      expect(new Date(parseDateTime(text)!).getMonth() + 1).toBe(month);
    }
  });

  it('still refuses what isn’t a month', () => {
    expect(parseDateTime('6 Foo 2026, 18:00')).toBeNull();
    expect(parseDateTime('6 13月 2026, 18:00')).toBeNull();
  });

  it('reads a whole French file', () => {
    const file = [
      HEVY_HEADER_KG,
      '"Haut du corps","15 décembre 2026 à 07:02","15 décembre 2026 à 08:10","","Bench Press (Barbell)",,"",0,"normal",80,8,,,',
    ].join('\n');
    const w = parseWorkoutFile(file, NOW).workouts;
    expect(w.map((x) => [x.startedAt, x.endedAt])).toEqual([[local(2026, 12, 15, 7, 2), local(2026, 12, 15, 8, 10)]]);
  });
});

// --- Size ------------------------------------------------------------------------------

describe('a large file', () => {
  it('reads years of Strong 6 history quickly', () => {
    const lines = [q(STRONG6_HEADER)];
    const exercises = ['Squat (Barbell)', 'Bench Press (Barbell)', 'Bent Over Row (Barbell)', 'Lateral Raise (Dumbbell)', 'Triceps Pushdown'];
    const workouts = 1500;
    for (let n = 1; n <= workouts; n++) {
      const day = new Date(2021, 0, 1 + n, 18, 0, 0);
      const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')} 18:00:00`;
      for (const ex of exercises) {
        for (let set = 1; set <= 5; set++) lines.push(strong6(n, date, 'Full body', '4000', ex, String(set), '61.23492', '8', '8', '', '', 'Note, with; punctuation'));
        lines.push(strong6(n, date, 'Full body', '4000', ex, 'Rest Timer', '', '', '', '', '120.0'));
      }
    }
    const text = lines.join('\r\n');
    const t0 = Date.now();
    const parsed = parseWorkoutFile(text, NOW);
    const ms = Date.now() - t0;
    expect(parsed.workouts).toHaveLength(workouts);
    expect(parsed.workouts.reduce((a, w) => a + w.sets.length, 0)).toBe(workouts * 25);
    expect(parsed.skipped).toEqual({});
    expect(ms).toBeLessThan(5000);
  });
});
