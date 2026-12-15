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
