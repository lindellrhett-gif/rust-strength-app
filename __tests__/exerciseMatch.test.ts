import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { ALIASES, canonical, createMatcher, type CatalogExercise } from '../src/domain/exerciseMatch';

/** Migration 0002's backfill of the seed library's equipment from its names. */
function equipmentFromName(name: string): string {
  const has = (...parts: string[]) => parts.some((p) => name.toLowerCase().includes(p));
  if (has('push-up', 'pull-up', 'dip', 'plank', 'hanging leg raise', 'ab wheel')) return 'bodyweight';
  if (has('cable', 'pushdown', 'pulldown', 'face pull', 'crossover')) return 'cable';
  if (has('machine', 'leg press', 'hack squat', 'leg extension', 'leg curl', 'pec deck', 'chest-supported', 'glute kickback', 'calf raise', 'preacher')) {
    return 'machine';
  }
  if (has('dumbbell')) return 'dumbbell';
  return 'barbell';
}

/** The exercise library as the migrations and seed make it. */
function libraryFromMigrations(): CatalogExercise[] {
  const dir = join(__dirname, '..', 'supabase', 'migrations');
  const files = [...readdirSync(dir).map((f) => join(dir, f)), join(__dirname, '..', 'supabase', 'seed.sql')];
  const byName = new Map<string, CatalogExercise>();
  const row = /\(\s*(?:null,\s*)?'([^']+)',\s*'([a-z_]+)'(?:,\s*'([a-z_]+)',\s*'([a-z]+)')?/g;
  for (const f of files) {
    const sql = readFileSync(f, 'utf8');
    for (const block of sql.split(/insert into exercises/i).slice(1)) {
      const values = block.split(/on conflict/i)[0];
      for (const m of values.matchAll(row)) {
        const [, name, group, equipment, load] = m;
        const existing = byName.get(name.toLowerCase());
        byName.set(name.toLowerCase(), {
          id: `lib:${name}`,
          name,
          muscle_group: group,
          load_type: load ?? existing?.load_type ?? 'weighted',
          equipment: (load ? equipment : undefined) ?? existing?.equipment ?? equipmentFromName(name),
        });
      }
    }
  }
  return [...byName.values()];
}

const library = libraryFromMigrations();
const matcher = createMatcher(library);
const matched = (name: string) => {
  const m = matcher.match(name);
  return m.exerciseId?.replace(/^lib:/, '') ?? null;
};

describe('the library', () => {
  it('is read from the migrations', () => {
    expect(library.length).toBeGreaterThan(200);
    expect(library.map((e) => e.name)).toContain('Barbell Bench Press');
  });

  it('has every exercise the aliases point to', () => {
    const names = new Set(library.map((e) => e.name));
    expect(Object.values(ALIASES).filter((n) => !names.has(n))).toEqual([]);
  });

  it('writes alias keys in their canonical form', () => {
    expect(Object.keys(ALIASES).filter((k) => canonical(k) !== k)).toEqual([]);
  });
});

describe('names put in one form', () => {
  it('evens out spelling, punctuation and plurals', () => {
    expect(canonical('Pull-Up')).toBe('pull up');
    expect(canonical('Pullups')).toBe('pull up');
    expect(canonical('DB Lateral Raises')).toBe('dumbbell lateral raise');
    expect(canonical('Tricep Pushdown (Cable - Rope)')).toBe('triceps pushdown cable rope');
  });

  it('drops "bicep" before "curl"', () => {
    expect(canonical('Bicep Curl (Barbell)')).toBe('curl barbell');
    expect(canonical('Biceps Curl')).toBe('curl');
  });
});

describe('Strong and Hevy names', () => {
  it.each([
    ['Bench Press (Barbell)', 'Barbell Bench Press'],
    ['Bench Press (Dumbbell)', 'Dumbbell Bench Press'],
    ['Bench Press (Smith Machine)', 'Smith Machine Bench Press'],
    ['Incline Bench Press (Barbell)', 'Incline Barbell Bench Press'],
    ['Incline Bench Press (Dumbbell)', 'Incline Dumbbell Press'],
    ['Squat (Barbell)', 'Barbell Back Squat'],
    ['Front Squat (Barbell)', 'Front Squat'],
    ['Deadlift (Barbell)', 'Conventional Deadlift'],
    ['Romanian Deadlift (Barbell)', 'Romanian Deadlift'],
    ['Romanian Deadlift (Dumbbell)', 'Dumbbell Romanian Deadlift'],
    ['Overhead Press (Barbell)', 'Overhead Press'],
    ['Shoulder Press (Machine Plates)', 'Machine Shoulder Press'],
    ['Bent Over Row (Barbell)', 'Bent-Over Barbell Row'],
    ['Seated Row (Cable)', 'Seated Cable Row'],
    ['Seated Cable Row - V Grip (Cable)', 'Seated Cable Row'],
    ['Lat Pulldown (Cable)', 'Lat Pulldown'],
    ['Lat Pulldown (Single Arm)', 'Single-Arm Lat Pulldown'],
    ['Pull Up', 'Pull-Up'],
    ['Pull Up (Weighted)', 'Pull-Up'],
    ['Pull Up (Assisted)', 'Assisted Pull-Up'],
    ['Chin Up', 'Chin-Up'],
    ['Push Up', 'Push-Up'],
    ['Triceps Dip', 'Dip'],
    ['Bicep Curl (Barbell)', 'Barbell Curl'],
    ['Bicep Curl (Dumbbell)', 'Dumbbell Curl'],
    ['Bicep Curl (Cable)', 'Cable Curl'],
    ['Hammer Curl (Dumbbell)', 'Hammer Curl'],
    ['Triceps Pushdown (Cable - Straight Bar)', 'Triceps Pushdown'],
    ['Triceps Extension (Dumbbell)', 'Overhead Triceps Extension'],
    ['Skullcrusher (Barbell)', 'Skull Crusher'],
    ['Lateral Raise (Dumbbell)', 'Lateral Raise'],
    ['Lateral Raise (Cable)', 'Cable Lateral Raise'],
    ['Face Pull (Cable)', 'Face Pull'],
    ['Shrug (Dumbbell)', 'Dumbbell Shrug'],
    ['Leg Press', 'Leg Press'],
    ['Leg Press (Machine)', 'Leg Press'],
    ['Leg Extension (Machine)', 'Leg Extension'],
    ['Lying Leg Curl (Machine)', 'Lying Leg Curl'],
    ['Seated Leg Curl (Machine)', 'Seated Leg Curl'],
    ['Standing Calf Raise (Machine)', 'Standing Calf Raise'],
    ['Hip Thrust (Barbell)', 'Hip Thrust'],
    ['Butterfly (Pec Deck)', 'Pec Deck / Chest Fly'],
    ['Chest Fly (Dumbbell)', 'Dumbbell Fly'],
    ['Chest Press (Machine)', 'Machine Chest Press'],
    ['Plank', 'Plank'],
    ['Crunch', 'Crunch'],
    ['Ab Wheel', 'Ab Wheel Rollout'],
    ['Hanging Leg Raise', 'Hanging Leg Raise'],
    ['Goblet Squat (Kettlebell)', 'Kettlebell Goblet Squat'],
    ['Kettlebell Swing', 'Kettlebell Swing'],
    ['Trap Bar Deadlift', 'Trap Bar Deadlift'],
    ['Bulgarian Split Squat', 'Bulgarian Split Squat'],
  ])('%s is the %s', (imported, expected) => {
    expect(matched(imported)).toBe(expected);
  });

  it('matches our own export’s names exactly, whatever the case', () => {
    for (const e of library) expect(matched(e.name.toUpperCase())).toBe(e.name);
  });

  it('calls a guess a guess, and admits when there is nothing', () => {
    expect(matcher.match('Bench Press (Barbell)').quality).toBe('exact');
    expect(matcher.match('Spider Curls Supinated').quality).not.toBe('exact');
    expect(matcher.match('Zzyzx Movement')).toEqual({ exerciseId: null, quality: 'none' });
    expect(matcher.match('   ')).toEqual({ exerciseId: null, quality: 'none' });
    expect(matcher.match('Жим лёжа')).toEqual({ exerciseId: null, quality: 'none' });
  });

  it('doesn’t take a variation in brackets for plain equipment', () => {
    // "Squat (Pause)" isn't a plain back squat: it's only a guess. "Squat
    // (Front)" has the words of the Front Squat, so it is that.
    expect(matcher.match('Squat (Pause)').quality).toBe('likely');
    expect(matched('Squat (Front)')).toBe('Front Squat');
  });

  it('is sure without the bracket only when the bracket is that exercise’s equipment', () => {
    const lib: CatalogExercise[] = [
      { id: 'raise', name: 'Lateral Raise', muscle_group: 'shoulders', equipment: 'dumbbell', load_type: 'weighted' },
      { id: 'pullup', name: 'Pull-Up', muscle_group: 'back', equipment: 'bodyweight', load_type: 'bodyweight' },
      { id: 'mine', name: 'Zercher Carry', muscle_group: 'core', equipment: null },
    ];
    const m = createMatcher(lib);
    expect(m.match('Lateral Raise (Dumbbell)')).toEqual({ exerciseId: 'raise', quality: 'exact' });
    expect(m.match('Lateral Raise (Cable)')).toEqual({ exerciseId: 'raise', quality: 'likely' });
    expect(m.match('Lateral Raise (Machine)')).toEqual({ exerciseId: 'raise', quality: 'likely' });
    expect(m.match('Pull Up (Weighted)')).toEqual({ exerciseId: 'pullup', quality: 'exact' });
    expect(m.match('Pull Up (Band)')).toEqual({ exerciseId: 'pullup', quality: 'likely' });
    expect(m.match('Zercher Carry (Barbell)')).toEqual({ exerciseId: 'mine', quality: 'exact' });
  });

  it('finds the person’s own exercises too', () => {
    const own = createMatcher([...library, { id: 'mine', name: 'Belt Squat Machine Thing', muscle_group: 'quads' }]);
    expect(own.match('belt squat machine thing')).toEqual({ exerciseId: 'mine', quality: 'exact' });
  });
});

/**
 * The names Strong and Hevy give the lifts people log most, as their
 * libraries write them ("Name (Equipment)", Hevy's "Name - Variation
 * (Equipment)"), each to the library exercise it is.
 */
const COMMON_NAMES: [string, string][] = [
    ['Bench Press (Barbell)', 'Barbell Bench Press'],
    ['Bench Press (Dumbbell)', 'Dumbbell Bench Press'],
    ['Bench Press (Smith Machine)', 'Smith Machine Bench Press'],
    ['Bench Press - Close Grip (Barbell)', 'Close-Grip Bench Press'],
    ['Close Grip Bench Press (Barbell)', 'Close-Grip Bench Press'],
    ['Incline Bench Press (Barbell)', 'Incline Barbell Bench Press'],
    ['Incline Bench Press (Dumbbell)', 'Incline Dumbbell Press'],
    ['Incline Bench Press (Smith Machine)', 'Smith Machine Incline Press'],
    ['Decline Bench Press (Barbell)', 'Decline Barbell Bench Press'],
    ['Decline Bench Press (Dumbbell)', 'Decline Dumbbell Press'],
    ['Floor Press (Barbell)', 'Floor Press'],
    ['Chest Press (Machine)', 'Machine Chest Press'],
    ['Incline Chest Press (Machine)', 'Incline Machine Press'],
    ['Iso-Lateral Chest Press (Machine)', 'Machine Chest Press'],
    ['Chest Fly (Dumbbell)', 'Dumbbell Fly'],
    ['Incline Chest Fly (Dumbbell)', 'Incline Dumbbell Fly'],
    ['Chest Fly (Machine)', 'Pec Deck / Chest Fly'],
    ['Butterfly (Pec Deck)', 'Pec Deck / Chest Fly'],
    ['Cable Fly Crossovers', 'Cable Crossover'],
    ['Cable Crossover', 'Cable Crossover'],
    ['Low Cable Fly Crossovers', 'Low-to-High Cable Fly'],
    ['Chest Dip', 'Chest Dip'],
    ['Chest Dip (Assisted)', 'Assisted Chest Dip'],
    ['Push Up', 'Push-Up'],
    ['Diamond Push Up', 'Diamond Push-Up'],
    ['Decline Push Up', 'Decline Push-Up'],
    ['Squat (Barbell)', 'Barbell Back Squat'],
    ['Full Squat', 'Barbell Back Squat'],
    ['Front Squat (Barbell)', 'Front Squat'],
    ['Front Squat', 'Front Squat'],
    ['Squat (Smith Machine)', 'Smith Machine Squat'],
    ['Goblet Squat', 'Goblet Squat'],
    ['Goblet Squat (Kettlebell)', 'Kettlebell Goblet Squat'],
    ['Hack Squat', 'Hack Squat'],
    ['Hack Squat (Machine)', 'Hack Squat'],
    ['Box Squat (Barbell)', 'Box Squat'],
    ['Pendulum Squat (Machine)', 'Pendulum Squat'],
    ['Belt Squat (Machine)', 'Belt Squat'],
    ['Leg Press', 'Leg Press'],
    ['Leg Press (Machine)', 'Leg Press'],
    ['Bulgarian Split Squat', 'Bulgarian Split Squat'],
    ['Bulgarian Split Squat (Dumbbell)', 'Bulgarian Split Squat'],
    ['Lunge (Dumbbell)', 'Walking Lunge'],
    ['Lunge (Barbell)', 'Barbell Lunge'],
    ['Walking Lunge (Dumbbell)', 'Walking Lunge'],
    ['Reverse Lunge (Dumbbell)', 'Reverse Lunge'],
    ['Step Up (Dumbbell)', 'Step-Up'],
    ['Dumbbell Step Up', 'Step-Up'],
    ['Deadlift (Barbell)', 'Conventional Deadlift'],
    ['Romanian Deadlift (Barbell)', 'Romanian Deadlift'],
    ['Romanian Deadlift (Dumbbell)', 'Dumbbell Romanian Deadlift'],
    ['Sumo Deadlift (Barbell)', 'Sumo Deadlift'],
    ['Sumo Deadlift', 'Sumo Deadlift'],
    ['Trap Bar Deadlift', 'Trap Bar Deadlift'],
    ['Deadlift (Trap bar)', 'Trap Bar Deadlift'],
    ['Straight Leg Deadlift', 'Stiff-Leg Deadlift'],
    ['Stiff Leg Deadlift (Barbell)', 'Stiff-Leg Deadlift'],
    ['Rack Pull', 'Rack Pull'],
    ['Single Leg Romanian Deadlift (Dumbbell)', 'Single-Leg Romanian Deadlift'],
    ['Good Morning (Barbell)', 'Good Morning'],
    ['Hip Thrust (Barbell)', 'Hip Thrust'],
    ['Hip Thrust (Machine)', 'Machine Hip Thrust'],
    ['Glute Bridge', 'Glute Bridge'],
    ['Glute Kickback (Machine)', 'Glute Kickback'],
    ['Hip Abduction (Machine)', 'Hip Abduction Machine'],
    ['Hip Adduction (Machine)', 'Hip Adduction Machine'],
    ['Hip Abductor (Machine)', 'Hip Abduction Machine'],
    ['Hip Adductor (Machine)', 'Hip Adduction Machine'],
    ['Leg Extension (Machine)', 'Leg Extension'],
    ['Lying Leg Curl (Machine)', 'Lying Leg Curl'],
    ['Seated Leg Curl (Machine)', 'Seated Leg Curl'],
    ['Standing Calf Raise (Machine)', 'Standing Calf Raise'],
    ['Standing Calf Raise (Smith)', 'Smith Machine Calf Raise'],
    ['Seated Calf Raise', 'Seated Calf Raise'],
    ['Seated Calf Raise (Plate Loaded)', 'Seated Calf Raise'],
    ['Calf Press (Machine)', 'Leg Press Calf Raise'],
    ['Nordic Hamstrings Curls', 'Nordic Hamstring Curl'],
    ['Overhead Press (Barbell)', 'Overhead Press'],
    ['Overhead Press (Dumbbell)', 'Standing Dumbbell Shoulder Press'],
    ['Shoulder Press (Dumbbell)', 'Seated Dumbbell Shoulder Press'],
    ['Seated Overhead Press (Dumbbell)', 'Seated Dumbbell Shoulder Press'],
    ['Shoulder Press (Machine Plates)', 'Machine Shoulder Press'],
    ['Seated Shoulder Press (Machine)', 'Machine Shoulder Press'],
    ['Arnold Press (Dumbbell)', 'Arnold Press'],
    ['Push Press', 'Push Press'],
    ['Landmine Press', 'Landmine Press'],
    ['Lateral Raise (Dumbbell)', 'Lateral Raise'],
    ['Lateral Raise (Cable)', 'Cable Lateral Raise'],
    ['Lateral Raise (Machine)', 'Machine Lateral Raise'],
    ['Single Arm Lateral Raise (Cable)', 'Cable Lateral Raise'],
    ['Front Raise (Dumbbell)', 'Front Raise'],
    ['Front Raise (Cable)', 'Cable Front Raise'],
    ['Rear Delt Reverse Fly (Dumbbell)', 'Rear Delt Fly'],
    ['Rear Delt Reverse Fly (Machine)', 'Reverse Pec Deck'],
    ['Rear Delt Reverse Fly (Cable)', 'Cable Rear Delt Fly'],
    ['Reverse Fly (Dumbbell)', 'Rear Delt Fly'],
    ['Face Pull', 'Face Pull'],
    ['Face Pull (Cable)', 'Face Pull'],
    ['Upright Row (Barbell)', 'Upright Row'],
    ['Shrug (Barbell)', 'Barbell Shrug'],
    ['Shrug (Dumbbell)', 'Dumbbell Shrug'],
    ['Lat Pulldown (Cable)', 'Lat Pulldown'],
    ['Lat Pulldown - Close Grip (Cable)', 'Close-Grip Lat Pulldown'],
    ['Lat Pulldown (Machine)', 'Machine Lat Pulldown'],
    ['Single Arm Lat Pulldown', 'Single-Arm Lat Pulldown'],
    ['Pull Up', 'Pull-Up'],
    ['Pull Up (Weighted)', 'Pull-Up'],
    ['Pull Up (Assisted)', 'Assisted Pull-Up'],
    ['Pull Up (Band)', 'Band-Assisted Pull-Up'],
    ['Wide Pull Up', 'Pull-Up'],
    ['Neutral Grip Pull Up', 'Neutral-Grip Pull-Up'],
    ['Chin Up', 'Chin-Up'],
    ['Chin Up (Assisted)', 'Assisted Chin-Up'],
    ['Chin Up (Weighted)', 'Chin-Up'],
    ['Bent Over Row (Barbell)', 'Bent-Over Barbell Row'],
    ['Bent Over Row (Dumbbell)', 'Single-Arm Dumbbell Row'],
    ['Dumbbell Row', 'Single-Arm Dumbbell Row'],
    ['Pendlay Row (Barbell)', 'Pendlay Row'],
    ['T Bar Row', 'T-Bar Row'],
    ['Seated Cable Row - V Grip (Cable)', 'Seated Cable Row'],
    ['Seated Cable Row - Bar Grip', 'Seated Cable Row'],
    ['Seated Row (Cable)', 'Seated Cable Row'],
    ['Seated Row (Machine)', 'Machine Row'],
    ['Iso-Lateral Row (Machine)', 'Machine Row'],
    ['Chest Supported Incline Row (Dumbbell)', 'Chest-Supported Dumbbell Row'],
    ['Meadows Rows (Barbell)', 'Meadows Row'],
    ['Inverted Row', 'Inverted Row'],
    ['Inverted Row (Bodyweight)', 'Inverted Row'],
    ['Straight Arm Lat Pulldown (Cable)', 'Straight-Arm Pulldown'],
    ['Straight Arm Pulldown (Cable)', 'Straight-Arm Pulldown'],
    ['Pullover (Dumbbell)', 'Dumbbell Pullover'],
    ['Back Extension (Hyperextension)', 'Back Extension'],
    ['Back Extension', 'Back Extension'],
    ['Bicep Curl (Barbell)', 'Barbell Curl'],
    ['Bicep Curl (Dumbbell)', 'Dumbbell Curl'],
    ['Bicep Curl (Cable)', 'Cable Curl'],
    ['Bicep Curl (Machine)', 'Machine Curl'],
    ['EZ Bar Biceps Curl', 'EZ-Bar Curl'],
    ['Hammer Curl (Dumbbell)', 'Hammer Curl'],
    ['Hammer Curl (Cable)', 'Rope Hammer Curl'],
    ['Preacher Curl (Barbell)', 'Preacher Curl'],
    ['Preacher Curl (Dumbbell)', 'Dumbbell Preacher Curl'],
    ['Preacher Curl (Machine)', 'Preacher Curl'],
    ['Concentration Curl', 'Concentration Curl'],
    ['Concentration Curl (Dumbbell)', 'Concentration Curl'],
    ['Seated Incline Curl (Dumbbell)', 'Incline Dumbbell Curl'],
    ['Spider Curl (Dumbbell)', 'Spider Curl'],
    ['Reverse Curl (Barbell)', 'Reverse Curl'],
    ['Zottman Curl (Dumbbell)', 'Zottman Curl'],
    ['Wrist Curl (Barbell)', 'Wrist Curl'],
    ['Triceps Pushdown', 'Triceps Pushdown'],
    ['Triceps Pushdown (Cable - Straight Bar)', 'Triceps Pushdown'],
    ['Triceps Rope Pushdown', 'Rope Pushdown'],
    ['Single Arm Triceps Pushdown (Cable)', 'Single-Arm Cable Pushdown'],
    ['Triceps Extension (Dumbbell)', 'Overhead Triceps Extension'],
    ['Triceps Extension (Cable)', 'Cable Overhead Triceps Extension'],
    ['Overhead Triceps Extension (Cable)', 'Cable Overhead Triceps Extension'],
    ['Triceps Extension (Barbell)', 'Skull Crusher'],
    ['Skullcrusher (Barbell)', 'Skull Crusher'],
    ['Skullcrusher (Dumbbell)', 'Dumbbell Skull Crusher'],
    ['Triceps Dip', 'Dip'],
    ['Triceps Dip (Assisted)', 'Assisted Dip'],
    ['Triceps Kickback (Dumbbell)', 'Triceps Kickback'],
    ['Bench Dip', 'Bench Dip'],
    ['JM Press (Barbell)', 'JM Press'],
    ['Plank', 'Plank'],
    ['Side Plank', 'Side Plank'],
    ['Crunch', 'Crunch'],
    ['Cable Crunch', 'Cable Crunch'],
    ['Crunch (Machine)', 'Machine Crunch'],
    ['Hanging Leg Raise', 'Hanging Leg Raise'],
    ['Hanging Knee Raise', 'Hanging Knee Raise'],
    ["Knee Raise (Captain's Chair)", 'Hanging Knee Raise'],
    ['Leg Raise Parallel Bars', 'Hanging Leg Raise'],
    ['Lying Leg Raise', 'Leg Raise'],
    ['Ab Wheel', 'Ab Wheel Rollout'],
    ['Russian Twist (Weighted)', 'Russian Twist'],
    ['Russian Twist', 'Russian Twist'],
    ['Sit Up', 'Sit-Up'],
    ['Dead Bug', 'Dead Bug'],
    ['Bicycle Crunch', 'Bicycle Crunch'],
    ['Mountain Climber', 'Mountain Climber'],
    ['Toes to Bar', 'Toes-to-Bar'],
    ['V Up', 'V-Up'],
    ['L-Sit Hold', 'L-Sit'],
    ['Dragon Flag', 'Dragon Flag'],
    ['Pallof Press', 'Pallof Press'],
    ['Kettlebell Swing', 'Kettlebell Swing'],
    ['Kettlebell Turkish Get Up', 'Turkish Get-Up'],
    ['Power Clean', 'Power Clean'],
    ['Clean (Barbell)', 'Power Clean'],
    ['Hang Clean', 'Hang Clean'],
    ['Thruster (Barbell)', 'Thruster'],
    ['Burpee', 'Burpee'],
    ['Box Jump', 'Box Jump'],
    ['Sled Push', 'Sled Push'],
    ['Jump Squat', 'Jump Squat'],
    ['Pistol Squat', 'Pistol Squat'],
    ['Sissy Squat (Weighted)', 'Sissy Squat'],
    ['Wall Sit', 'Wall Sit'],
    ['Dead Hang', 'Dead Hang'],
    ['Glute Ham Raise', 'Glute-Ham Raise'],
    ['Reverse Hyperextension', 'Reverse Hyperextension'],
    ['Cable Pull Through', 'Cable Pull-Through'],
    ['Tibialis Raise', 'Tibialis Raise'],
];

describe('the commonest Strong and Hevy names', () => {
  it('covers well over a hundred lifts', () => {
    expect(new Set(COMMON_NAMES.map(([, e]) => e)).size).toBeGreaterThan(150);
  });

  it.each(COMMON_NAMES)('%s is the %s, for sure', (imported, expected) => {
    expect(matcher.match(imported)).toEqual({ exerciseId: `lib:${expected}`, quality: 'exact' });
  });
});
