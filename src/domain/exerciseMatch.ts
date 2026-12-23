/**
 * Matching exercise names from another app to this app's exercises. Pure.
 *
 * Strong and Hevy name an exercise with its equipment in brackets: "Bench
 * Press (Barbell)", "Lat Pulldown (Cable)", "Pull Up (Assisted)". The library
 * here puts the equipment in the name: "Barbell Bench Press". So a name is
 * matched, best first, by:
 *
 *   1. the same name, ignoring case and punctuation (a file exported here, or
 *      a custom exercise with the same name);
 *   2. a short list of known differences (ALIASES), where the names are
 *      different words: "Squat (Barbell)" is the Barbell Back Squat;
 *   3. the same words in any order, equipment included: "Bench Press
 *      (Dumbbell)" is the Dumbbell Bench Press, "Bent Over Row (Barbell)" the
 *      Bent-Over Barbell Row;
 *   4. the same words without the equipment: "Lateral Raise (Dumbbell)" is
 *      the Lateral Raise, "Pull Up (Weighted)" the Pull-Up. Only a likely
 *      match when the bracket names other equipment than the exercise's;
 *   5. the name before a dash: "Seated Cable Row - V Grip" is the Seated
 *      Cable Row.
 *
 * Words are put in one form first: "Pullup" and "pull-up" are "pull up",
 * "Bicep Curl" is "Curl" with the equipment, plurals are singular.
 *
 * Failing all of those, the closest name by the exercise search
 * (src/domain/search.ts) is offered as a guess for the person to check, or
 * nothing. The person sees every match before anything is saved.
 */

import { normalize, searchScore } from './search';

export interface CatalogExercise {
  id: string;
  name: string;
  muscle_group: string;
  load_type?: string | null;
  /** The library's equipment_kind, when it has one. */
  equipment?: string | null;
}

export type MatchQuality = 'exact' | 'likely' | 'none';

export interface ExerciseMatch {
  exerciseId: string | null;
  quality: MatchQuality;
}

/**
 * Names that differ in more than word order or equipment. Keys are written as
 * `canonical()` gives them: words in one form, brackets and dashes as spaces.
 */
export const ALIASES: Record<string, string> = {
  'squat barbell': 'Barbell Back Squat',
  'back squat barbell': 'Barbell Back Squat',
  'squat': 'Barbell Back Squat',
  'squat smith machine': 'Smith Machine Squat',
  'deadlift barbell': 'Conventional Deadlift',
  'deadlift': 'Conventional Deadlift',
  'deadlift trap bar': 'Trap Bar Deadlift',
  'romanian deadlift dumbbell': 'Dumbbell Romanian Deadlift',
  'stiff leg deadlift barbell': 'Stiff-Leg Deadlift',
  'bench press barbell': 'Barbell Bench Press',
  'bench press': 'Barbell Bench Press',
  'incline bench press dumbbell': 'Incline Dumbbell Press',
  'decline bench press dumbbell': 'Decline Dumbbell Press',
  'bench press close grip barbell': 'Close-Grip Bench Press',
  'overhead press barbell': 'Overhead Press',
  'shoulder press barbell': 'Overhead Press',
  'military press barbell': 'Overhead Press',
  'strict military press barbell': 'Overhead Press',
  'seated overhead press barbell': 'Seated Barbell Overhead Press',
  'shoulder press dumbbell': 'Seated Dumbbell Shoulder Press',
  'seated overhead press dumbbell': 'Seated Dumbbell Shoulder Press',
  'seated shoulder press dumbbell': 'Seated Dumbbell Shoulder Press',
  'overhead press dumbbell': 'Standing Dumbbell Shoulder Press',
  'standing overhead press dumbbell': 'Standing Dumbbell Shoulder Press',
  'shoulder press machine': 'Machine Shoulder Press',
  'overhead press machine': 'Machine Shoulder Press',
  'overhead press smith machine': 'Smith Machine Shoulder Press',
  'arnold press dumbbell': 'Arnold Press',
  'chest fly dumbbell': 'Dumbbell Fly',
  'fly dumbbell': 'Dumbbell Fly',
  'incline chest fly dumbbell': 'Incline Dumbbell Fly',
  'chest fly machine': 'Pec Deck / Chest Fly',
  'chest fly': 'Pec Deck / Chest Fly',
  'butterfly pec deck': 'Pec Deck / Chest Fly',
  'pec deck': 'Pec Deck / Chest Fly',
  'pec deck machine': 'Pec Deck / Chest Fly',
  'cable fly': 'Cable Crossover',
  'cable fly crossover': 'Cable Crossover',
  'chest fly cable': 'Cable Crossover',
  'reverse fly dumbbell': 'Rear Delt Fly',
  'rear delt reverse fly dumbbell': 'Rear Delt Fly',
  'reverse fly machine': 'Reverse Pec Deck',
  'rear delt reverse fly machine': 'Reverse Pec Deck',
  'reverse fly cable': 'Cable Rear Delt Fly',
  'rear delt reverse fly cable': 'Cable Rear Delt Fly',
  'bent over row dumbbell': 'Single-Arm Dumbbell Row',
  'dumbbell row': 'Single-Arm Dumbbell Row',
  'seated row cable': 'Seated Cable Row',
  'seated row machine': 'Machine Row',
  'iso lateral row machine': 'Machine Row',
  'iso lateral chest press machine': 'Machine Chest Press',
  'chest press machine': 'Machine Chest Press',
  't bar row': 'T-Bar Row',
  'lat pulldown cable': 'Lat Pulldown',
  'lat pulldown machine': 'Machine Lat Pulldown',
  'lat pulldown wide grip cable': 'Wide-Grip Lat Pulldown',
  'lat pulldown close grip cable': 'Close-Grip Lat Pulldown',
  'pullover dumbbell': 'Dumbbell Pullover',
  'straight arm pulldown cable': 'Straight-Arm Pulldown',
  'curl barbell': 'Barbell Curl',
  'curl dumbbell': 'Dumbbell Curl',
  'curl cable': 'Cable Curl',
  'curl machine': 'Machine Curl',
  'curl ez bar': 'EZ-Bar Curl',
  'preacher curl ez bar': 'EZ-Bar Preacher Curl',
  'preacher curl dumbbell': 'Dumbbell Preacher Curl',
  'preacher curl barbell': 'Preacher Curl',
  'preacher curl machine': 'Preacher Curl',
  'hammer curl cable': 'Rope Hammer Curl',
  'triceps extension dumbbell': 'Overhead Triceps Extension',
  'triceps extension cable': 'Cable Overhead Triceps Extension',
  'overhead triceps extension cable': 'Cable Overhead Triceps Extension',
  'triceps extension machine': 'Machine Triceps Extension',
  'triceps extension barbell': 'Skull Crusher',
  'triceps extension ez bar': 'Skull Crusher',
  'lying triceps extension barbell': 'Skull Crusher',
  'skull crusher dumbbell': 'Dumbbell Skull Crusher',
  'triceps pushdown cable': 'Triceps Pushdown',
  'triceps pushdown': 'Triceps Pushdown',
  'triceps rope pushdown': 'Rope Pushdown',
  'triceps pushdown rope': 'Rope Pushdown',
  'triceps pushdown cable rope': 'Rope Pushdown',
  'triceps kickback dumbbell': 'Triceps Kickback',
  'triceps kickback cable': 'Cable Kickback',
  'triceps dip': 'Dip',
  'triceps dip assisted': 'Assisted Dip',
  'chest dip assisted': 'Assisted Chest Dip',
  'dip assisted': 'Assisted Dip',
  'bench dip': 'Bench Dip',
  'lateral raise machine': 'Machine Lateral Raise',
  'front raise dumbbell': 'Front Raise',
  'front raise barbell': 'Front Raise',
  'front raise plate': 'Plate Front Raise',
  'shrug barbell': 'Barbell Shrug',
  'shrug dumbbell': 'Dumbbell Shrug',
  'upright row barbell': 'Upright Row',
  'upright row cable': 'Cable Upright Row',
  'leg press machine': 'Leg Press',
  'leg press': 'Leg Press',
  'hack squat machine': 'Hack Squat',
  'hack squat': 'Hack Squat',
  'leg extension machine': 'Leg Extension',
  'lying leg curl machine': 'Lying Leg Curl',
  'seated leg curl machine': 'Seated Leg Curl',
  'leg curl machine': 'Lying Leg Curl',
  'standing leg curl machine': 'Standing Leg Curl',
  'calf raise machine': 'Standing Calf Raise',
  'standing calf raise machine': 'Standing Calf Raise',
  'standing calf raise': 'Standing Calf Raise',
  'calf raise': 'Standing Calf Raise',
  'calf press machine': 'Leg Press Calf Raise',
  'calf press on leg press': 'Leg Press Calf Raise',
  'seated calf raise machine': 'Seated Calf Raise',
  'calf raise dumbbell': 'Dumbbell Calf Raise',
  'calf raise smith machine': 'Smith Machine Calf Raise',
  'hip thrust barbell': 'Hip Thrust',
  'hip thrust machine': 'Machine Hip Thrust',
  'glute bridge barbell': 'Barbell Glute Bridge',
  'hip abduction machine': 'Hip Abduction Machine',
  'hip adductor machine': 'Hip Adduction Machine',
  'hip abductor machine': 'Hip Abduction Machine',
  'hip adduction machine': 'Hip Adduction Machine',
  'lunge dumbbell': 'Walking Lunge',
  'lunge barbell': 'Barbell Lunge',
  'walking lunge dumbbell': 'Walking Lunge',
  'reverse lunge dumbbell': 'Reverse Lunge',
  'bulgarian split squat dumbbell': 'Bulgarian Split Squat',
  'split squat dumbbell': 'Split Squat',
  'step up dumbbell': 'Step-Up',
  'goblet squat kettlebell': 'Kettlebell Goblet Squat',
  'goblet squat dumbbell': 'Goblet Squat',
  'kettlebell swing': 'Kettlebell Swing',
  'swing kettlebell': 'Kettlebell Swing',
  'good morning barbell': 'Good Morning',
  'clean barbell': 'Power Clean',
  'power clean barbell': 'Power Clean',
  'hang clean barbell': 'Hang Clean',
  'push press barbell': 'Push Press',
  'thruster barbell': 'Thruster',
  'face pull cable': 'Face Pull',
  'face pull': 'Face Pull',
  'crunch': 'Crunch',
  'crunch cable': 'Cable Crunch',
  'crunch machine': 'Machine Crunch',
  'cable crunch': 'Cable Crunch',
  'ab wheel': 'Ab Wheel Rollout',
  'ab wheel rollout': 'Ab Wheel Rollout',
  'knee raise captain s chair': 'Hanging Knee Raise',
  'knee raise parallel bars': 'Hanging Knee Raise',
  'leg raise parallel bars': 'Hanging Leg Raise',
  'hanging knee raise': 'Hanging Knee Raise',
  'back extension': 'Back Extension',
  'back extension machine': 'Back Extension',
  'hyperextension': 'Back Extension',
  'reverse hyperextension machine': 'Reverse Hyperextension',
  'glute ham raise': 'Glute-Ham Raise',
  'sit up': 'Sit-Up',
  'russian twist': 'Russian Twist',
  'russian twist bodyweight': 'Russian Twist',
  'side plank': 'Side Plank',
  'plank': 'Plank',
  'wall sit': 'Wall Sit',
  'chin up assisted': 'Assisted Chin-Up',
  'pull up assisted': 'Assisted Pull-Up',
  'pull up band': 'Band-Assisted Pull-Up',
  'pull up band assisted': 'Band-Assisted Pull-Up',
  'push up': 'Push-Up',
  'push up knee': 'Push-Up',
  // Hevy's and Strong's names for lifts above that the rules miss.
  'incline bench press smith machine': 'Smith Machine Incline Press',
  'incline chest press machine': 'Incline Machine Press',
  'low cable fly crossover': 'Low-to-High Cable Fly',
  'full squat': 'Barbell Back Squat',
  'dumbbell step up': 'Step-Up',
  'straight leg deadlift': 'Stiff-Leg Deadlift',
  'straight leg deadlift barbell': 'Stiff-Leg Deadlift',
  'standing calf raise smith': 'Smith Machine Calf Raise',
  'standing calf raise smith machine': 'Smith Machine Calf Raise',
  'calf raise smith': 'Smith Machine Calf Raise',
  'seated shoulder press machine': 'Machine Shoulder Press',
  'single arm lateral raise cable': 'Cable Lateral Raise',
  'wide pull up': 'Pull-Up',
  'wide grip pull up': 'Pull-Up',
  'seated cable row v grip cable': 'Seated Cable Row',
  'seated cable row bar grip': 'Seated Cable Row',
  'seated cable row bar grip cable': 'Seated Cable Row',
  'chest supported incline row dumbbell': 'Chest-Supported Dumbbell Row',
  'straight arm lat pulldown cable': 'Straight-Arm Pulldown',
  'back extension hyperextension': 'Back Extension',
  'seated incline curl dumbbell': 'Incline Dumbbell Curl',
  'incline curl dumbbell': 'Incline Dumbbell Curl',
  'single arm triceps pushdown cable': 'Single-Arm Cable Pushdown',
  'lying leg raise': 'Leg Raise',
  'l sit hold': 'L-Sit',
  'kettlebell turkish get up': 'Turkish Get-Up',
};

/** Words written more than one way, in the one form this uses. */
const WORDS: Record<string, string> = {
  pullup: 'pull up', pullups: 'pull up', pushup: 'push up', pushups: 'push up',
  chinup: 'chin up', chinups: 'chin up', situp: 'sit up', situps: 'sit up', stepup: 'step up',
  pulldown: 'pulldown', pulldowns: 'pulldown', pushdown: 'pushdown', pushdowns: 'pushdown',
  db: 'dumbbell', dumbell: 'dumbbell', dumbbells: 'dumbbell', bb: 'barbell', kb: 'kettlebell',
  kettlebells: 'kettlebell', ezbar: 'ez bar', ez: 'ez',
  tricep: 'triceps', bicep: 'biceps', skullcrusher: 'skull crusher', skullcrushers: 'skull crusher',
  raises: 'raise', curls: 'curl', rows: 'row', presses: 'press', squats: 'squat', lunges: 'lunge',
  dips: 'dip', extensions: 'extension', flyes: 'fly', flies: 'fly', flys: 'fly', shrugs: 'shrug',
  deadlifts: 'deadlift', thrusts: 'thrust', crunches: 'crunch', kickbacks: 'kickback',
  swings: 'swing', twists: 'twist', bridges: 'bridge', pulls: 'pull', planks: 'plank',
  crossovers: 'crossover', hamstrings: 'hamstring',
  rdl: 'romanian deadlift', ohp: 'overhead press',
  // Not part of the name: "(Machine Plates)", "(Plate Loaded)".
  plates: '', loaded: '',
};

/** Equipment words, which a library name may or may not include. */
const EQUIPMENT = new Set([
  'barbell', 'dumbbell', 'kettlebell', 'cable', 'machine', 'smith', 'band', 'bands', 'ez', 'bar', 'plate',
  'trap', 'hex', 'resistance', 'bodyweight', 'weighted', 'assisted', 'plates', 'loaded', 'other', 'straight',
  'rope', 'single', 'arm', 'v', 'grip',
]);

/**
 * A name in one form: lower case, punctuation as spaces, words as WORDS has
 * them, and "biceps" dropped before "curl" ("Bicep Curl (Barbell)" is the
 * Barbell Curl).
 */
export function canonical(name: string): string {
  const words = normalize(name)
    .split(' ')
    .flatMap((w) => (WORDS[w] ?? w).split(' '))
    .filter(Boolean);
  const out = words.filter((w, i) => !(w === 'biceps' && words.includes('curl') && i < words.indexOf('curl')));
  return out.join(' ');
}

/** The name's words as a sorted set, for matching in any order. */
function wordSet(name: string): string {
  return [...new Set(canonical(name).split(' ').filter(Boolean))].sort().join(' ');
}

/** "Bench Press (Barbell)" → base "Bench Press", equipment "Barbell". */
function splitEquipment(name: string): { base: string; equipment: string | null } {
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(name.trim());
  return m ? { base: m[1], equipment: m[2] } : { base: name, equipment: null };
}

/** Bracket words that name each of the library's kinds of equipment. */
const EQUIPMENT_WORDS: Record<string, readonly string[]> = {
  barbell: ['barbell', 'ez', 'bar', 'trap', 'hex', 'smith', 'straight'],
  dumbbell: ['dumbbell'],
  machine: ['machine', 'smith', 'plate'],
  cable: ['cable', 'rope'],
  kettlebell: ['kettlebell'],
  bands: ['band', 'bands', 'resistance'],
  bodyweight: ['bodyweight', 'weighted'],
};

/**
 * Whether a bracket that was dropped to find `e` agrees with it: "Lateral
 * Raise (Dumbbell)" is the Lateral Raise if that is a dumbbell exercise, but
 * only a likely match if it is a cable one. "(Weighted)" and "(Bodyweight)"
 * fit any bodyweight-type exercise. With no equipment on record, there is
 * nothing to disagree with.
 */
function bracketFits(e: CatalogExercise, bracket: string): boolean {
  if (!e.equipment) return true;
  const words = canonical(bracket).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  if (words.some((w) => EQUIPMENT_WORDS[e.equipment!]?.includes(w))) return true;
  const bodyweightType = e.load_type === 'bodyweight' || e.load_type === 'assisted' || e.load_type === 'timed';
  return bodyweightType && words.some((w) => w === 'weighted' || w === 'bodyweight');
}

export interface Matcher {
  match(importedName: string): ExerciseMatch;
}

/**
 * A matcher over the exercises the person can use (the library and their own).
 * Built once for the whole file.
 */
export function createMatcher(catalog: readonly CatalogExercise[]): Matcher {
  const byCanonical = new Map<string, CatalogExercise>();
  const byWords = new Map<string, CatalogExercise>();
  const byLowerName = new Map<string, CatalogExercise>();
  // Their own exercises first, so a custom "Bench Press" beats nothing, and a
  // library exercise is found by its exact name either way.
  for (const e of catalog) {
    const c = canonical(e.name);
    if (!byCanonical.has(c)) byCanonical.set(c, e);
    const ws = wordSet(e.name);
    if (!byWords.has(ws)) byWords.set(ws, e);
    byLowerName.set(e.name.toLowerCase(), e);
  }
  const named = (name: string | undefined) => (name ? byLowerName.get(name.toLowerCase()) : undefined);

  const tryName = (name: string): CatalogExercise | undefined => {
    const c = canonical(name);
    if (!c) return undefined;
    return byCanonical.get(c) ?? named(ALIASES[c]) ?? byWords.get(wordSet(name));
  };

  return {
    match(importedName: string): ExerciseMatch {
      const name = importedName.trim();
      if (!name) return { exerciseId: null, quality: 'none' };

      const exact = tryName(name);
      if (exact) return { exerciseId: exact.id, quality: 'exact' };

      const { base, equipment } = splitEquipment(name);
      if (equipment != null) {
        // The bracket may be a variation rather than equipment: "Pull Up
        // (Assisted)" is the Assisted Pull-Up, found above by its words.
        // Without the bracket, only when the bracket was equipment alone, so
        // "Squat (Front)" isn't taken for a plain squat.
        const onlyEquipment = canonical(equipment).split(' ').every((w) => EQUIPMENT.has(w) || w === '');
        if (onlyEquipment && !/assist/i.test(equipment)) {
          const plain = tryName(base);
          if (plain) return { exerciseId: plain.id, quality: bracketFits(plain, equipment) ? 'exact' : 'likely' };
        }
      }

      // "Seated Cable Row - V Grip (Cable)": the part before the dash.
      const dash = /^(.*?)\s+[-–—]\s+/.exec(base);
      if (dash) {
        const before = tryName(equipment ? `${dash[1]} (${equipment})` : dash[1]) ?? tryName(dash[1]);
        if (before) return { exerciseId: before.id, quality: 'likely' };
      }

      // The closest name, for the person to check. A name with no letters
      // the search reads (another alphabet) has nothing to be close to.
      if (!normalize(base)) return { exerciseId: null, quality: 'none' };
      let best: { e: CatalogExercise; score: number } | null = null;
      for (const e of catalog) {
        const score = searchScore({ label: e.name }, base);
        if (score != null && score <= 2 && (best == null || score < best.score)) best = { e, score };
      }
      return best ? { exerciseId: best.e.id, quality: 'likely' } : { exerciseId: null, quality: 'none' };
    },
  };
}
