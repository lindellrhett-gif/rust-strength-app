import {
  editableValue,
  endedAtFor,
  isChanged,
  isLiveChanged,
  lengthProblem,
  liveEditProblem,
  normalizeWorkoutName,
  patchForEdit,
  patchForLiveEdit,
  patchToAssisted,
  setKind,
  workoutLengthSeconds,
  type StoredSet,
} from '../src/domain/workoutEdit';
import { e1rmFromSet } from '../src/domain/recommender';

const base: StoredSet = {
  weight: 185,
  reps: 8,
  rpe: 8,
  is_warmup: false,
  assist_weight: null,
  added_weight: null,
  duration_seconds: null,
};
const set = (over: Partial<StoredSet>): StoredSet => ({ ...base, ...over });

describe('workout length', () => {
  it('reads the length to the minute', () => {
    expect(workoutLengthSeconds('2026-09-18T18:00:00Z', '2026-09-18T19:14:40Z')).toBe(75 * 60);
    expect(workoutLengthSeconds('2026-09-18T18:00:00Z', null)).toBe(0);
  });

  it('turns a corrected length into an end time', () => {
    // Forgot to tap Finish: ended at 23:00, really trained 1h15m.
    expect(endedAtFor('2026-09-18T18:00:00.000Z', 75 * 60)).toBe('2026-09-18T19:15:00.000Z');
  });

  it('rejects lengths under a minute or over 12 hours', () => {
    expect(lengthProblem(0)).toMatch(/at least a minute/);
    expect(lengthProblem(60)).toBeNull();
    expect(lengthProblem(12 * 3600)).toBeNull();
    expect(lengthProblem(12 * 3600 + 60)).toMatch(/12 hours/);
  });
});

describe('workout name', () => {
  it('trims, collapses spaces, and treats blank as unnamed', () => {
    expect(normalizeWorkoutName('  Push   Day  ')).toBe('Push Day');
    expect(normalizeWorkoutName('   ')).toBeNull();
    expect(normalizeWorkoutName('x'.repeat(80))).toHaveLength(60);
  });
});

describe('editing a set', () => {
  it('knows how each set was logged', () => {
    expect(setKind(base)).toBe('weighted');
    expect(setKind(set({ assist_weight: 40 }))).toBe('assisted');
    expect(setKind(set({ added_weight: 0 }))).toBe('bodyweight');
    expect(setKind(set({ duration_seconds: 60 }))).toBe('timed');
  });

  it('edits the number the user typed', () => {
    expect(editableValue(base)).toBe(185);
    expect(editableValue(set({ weight: 140, assist_weight: 40 }))).toBe(40);
    expect(editableValue(set({ weight: 205, added_weight: 25 }))).toBe(25);
    expect(editableValue(set({ weight: 0, reps: 1, duration_seconds: 75 }))).toBe(75);
  });

  it('rewrites weight, reps and e1RM for a weighted set', () => {
    const patch = patchForEdit(base, { value: 195, reps: 6 });
    expect(patch.weight).toBe(195);
    expect(patch.reps).toBe(6);
    expect(patch.e1rm).toBeCloseTo(e1rmFromSet({ weight: 195, reps: 6, rpe: 8 }), 1);
  });

  it('keeps the bodyweight the set was logged at for assisted sets', () => {
    // Logged at 180 bodyweight with 40 assist: 140 moved. Correct to 30 assist.
    const patch = patchForEdit(set({ weight: 140, assist_weight: 40 }), { value: 30, reps: 8 });
    expect(patch.assist_weight).toBe(30);
    expect(patch.weight).toBe(150);
  });

  it('keeps the bodyweight the set was logged at for bodyweight sets', () => {
    // Logged at 180 + 25 added = 205. Correct the added weight to 35.
    const patch = patchForEdit(set({ weight: 205, added_weight: 25 }), { value: 35, reps: 10 });
    expect(patch.added_weight).toBe(35);
    expect(patch.weight).toBe(215);
  });

  it('edits a hold’s time and keeps it one rep', () => {
    const plank = set({ weight: 0, reps: 1, rpe: 9, duration_seconds: 60, added_weight: 0 });
    const patch = patchForEdit(plank, { value: 90, reps: 1 });
    expect(patch.duration_seconds).toBe(90);
    expect(patch.reps).toBe(1);
    expect(patch.weight).toBe(0);
  });

  it('gives warmups no e1RM', () => {
    expect(patchForEdit(set({ is_warmup: true, rpe: null }), { value: 95, reps: 10 }).e1rm).toBe(0);
  });

  it('only writes sets that changed', () => {
    expect(isChanged(base, { value: 185, reps: 8 })).toBe(false);
    expect(isChanged(base, { value: 190, reps: 8 })).toBe(true);
    expect(isChanged(base, { value: 185, reps: 7 })).toBe(true);
    const plank = set({ weight: 0, reps: 1, duration_seconds: 60 });
    expect(isChanged(plank, { value: 60, reps: 5 })).toBe(false);
  });
});

describe('patchToAssisted', () => {
  // Logged as Weights on an assisted machine: the 50 typed was assistance.
  const typed = set({ weight: 50, reps: 6, rpe: 10 });

  it('moves the typed number to assistance and stores the load moved', () => {
    const p = patchToAssisted(typed, 174)!;
    expect(p.assist_weight).toBe(50);
    expect(p.weight).toBe(124);
    expect(p.is_bodyweight).toBe(true);
    expect(p.added_weight).toBeNull();
    expect(p.e1rm).toBeCloseTo(e1rmFromSet({ weight: 124, reps: 6, rpe: 10 }), 1);
  });

  it('reads a set logged with the BW button as no assistance', () => {
    const p = patchToAssisted({ ...set({ weight: 174, reps: 5, rpe: 9 }), is_bodyweight: true }, 174)!;
    expect(p.assist_weight).toBe(0);
    expect(p.weight).toBe(174);
  });

  it('never stores a negative load', () => {
    expect(patchToAssisted(set({ weight: 200 }), 174)!.weight).toBe(0);
  });

  it('keeps warm-ups out of records', () => {
    expect(patchToAssisted(set({ weight: 80, is_warmup: true }), 174)!.e1rm).toBe(0);
  });

  it('leaves sets logged another way, and refuses without a bodyweight', () => {
    expect(patchToAssisted(set({ assist_weight: 40, weight: 134 }), 174)).toBeNull();
    expect(patchToAssisted(set({ added_weight: 25, weight: 199 }), 174)).toBeNull();
    expect(patchToAssisted(set({ duration_seconds: 60, weight: 0, reps: 1 }), 174)).toBeNull();
    expect(patchToAssisted(typed, 0)).toBeNull();
  });
});

describe('fixing a set mid-workout', () => {
  it('writes the RPE too, and prices the e1RM with it', () => {
    const patch = patchForLiveEdit(base, { value: 195, reps: 6, rpe: 9 });
    expect(patch).toMatchObject({ weight: 195, reps: 6, rpe: 9 });
    expect(patch.e1rm).toBe(Math.round(e1rmFromSet({ weight: 195, reps: 6, rpe: 9 }) * 10) / 10);
  });

  it('keeps a warmup without an RPE', () => {
    expect(patchForLiveEdit(set({ is_warmup: true, rpe: null }), { value: 95, reps: 10, rpe: 8 })).toMatchObject({
      rpe: null,
      e1rm: 0,
    });
  });

  it('counts an RPE change as a change', () => {
    expect(isLiveChanged(base, { value: 185, reps: 8, rpe: 8 })).toBe(false);
    expect(isLiveChanged(base, { value: 185, reps: 8, rpe: 9.5 })).toBe(true);
    expect(isLiveChanged(set({ is_warmup: true, rpe: null }), { value: 185, reps: 8, rpe: 7 })).toBe(false);
  });

  it('leaves a load alone when only the reps or RPE change', () => {
    // 225 lb stored in kg.
    const kg = set({ weight: 102.06 });
    expect(patchForLiveEdit(kg, { value: 102.06, reps: 8, rpe: 9 }).weight).toBe(102.06);
    expect(patchForLiveEdit(kg, { value: 102.1, reps: 7, rpe: 8 }).weight).toBe(102.06);
    expect(patchForLiveEdit(kg, { value: 102.06, reps: 7, rpe: 8 }).e1rm).toBe(
      Math.round(e1rmFromSet({ weight: 102.06, reps: 7, rpe: 8 }) * 10) / 10,
    );
    expect(isLiveChanged(kg, { value: 102.1, reps: 8, rpe: 8 })).toBe(false);
    // 24.95 shows as 24.9 (toFixed), so leaving the field at 24.9 changes nothing.
    expect(isLiveChanged(set({ weight: 24.95 }), { value: 24.9, reps: 8, rpe: 8 })).toBe(false);
    const assisted = set({ weight: 134.06, assist_weight: 40 });
    expect(patchForLiveEdit(assisted, { value: 40, reps: 6, rpe: 8 })).toMatchObject({
      weight: 134.06,
      assist_weight: 40,
      reps: 6,
    });
    expect(patchForLiveEdit(kg, { value: 110, reps: 8, rpe: 8 }).weight).toBe(110);
  });

  it('holds a fix to the Add set rules', () => {
    expect(liveEditProblem(base, { value: 0, reps: 8 })).toMatch(/weight/);
    expect(liveEditProblem(base, { value: 185, reps: 8 })).toBeNull();
    // Logged at 180 lb bodyweight: 140 moved + 40 assist.
    const assisted = set({ weight: 140, assist_weight: 40 });
    expect(liveEditProblem(assisted, { value: 200, reps: 8 })).toMatch(/less than your bodyweight/);
    expect(liveEditProblem(assisted, { value: 180, reps: 8 })).toMatch(/less than your bodyweight/);
    expect(liveEditProblem(assisted, { value: 60, reps: 8 })).toBeNull();
    expect(liveEditProblem(set({ added_weight: 0, weight: 180 }), { value: 0, reps: 8 })).toBeNull();
  });
});
