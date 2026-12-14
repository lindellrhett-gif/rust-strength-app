import { carriedRpe, nextOrderIndex, saveBlocker, type SaveState } from '../src/domain/setEntry';

describe('the RPE a new set starts on', () => {
  const sets = [
    { exercise_id: 'bench', is_warmup: true, rpe: null },
    { exercise_id: 'bench', is_warmup: false, rpe: 7.5 },
    { exercise_id: 'row', is_warmup: false, rpe: 9 },
    { exercise_id: 'bench', is_warmup: false, rpe: 8 },
    { exercise_id: 'bench', is_warmup: true, rpe: null },
  ];

  it('is the last working set of the same exercise', () => {
    expect(carriedRpe(sets, 'bench')).toBe(8);
    expect(carriedRpe(sets, 'row')).toBe(9);
  });

  it('starts empty for a new exercise or no exercise', () => {
    expect(carriedRpe(sets, 'squat')).toBeNull();
    expect(carriedRpe(sets, null)).toBeNull();
    expect(carriedRpe([], 'bench')).toBeNull();
  });
});

describe('why Save is off', () => {
  const ready: SaveState = {
    hasExercise: true,
    loadType: 'weighted',
    loadOk: true,
    assistError: null,
    reps: 8,
    rpe: 8,
    isWarmup: false,
  };

  it('says nothing when the set can be saved', () => {
    expect(saveBlocker(ready)).toBeNull();
    expect(saveBlocker({ ...ready, rpe: null, isWarmup: true })).toBeNull();
  });

  it('names the missing RPE, which is often below the fold', () => {
    expect(saveBlocker({ ...ready, rpe: null })).toMatch(/RPE/);
  });

  it('names the first thing missing', () => {
    expect(saveBlocker({ ...ready, hasExercise: false, rpe: null })).toMatch(/exercise/);
    expect(saveBlocker({ ...ready, loadOk: false, rpe: null })).toMatch(/weight/);
    expect(saveBlocker({ ...ready, reps: 0 })).toMatch(/reps/);
    expect(saveBlocker({ ...ready, loadType: 'timed', loadOk: false })).toMatch(/hold/);
    expect(saveBlocker({ ...ready, loadType: 'timed', reps: 0 })).toBeNull();
  });

  it('passes on the assistance problem as it is', () => {
    expect(
      saveBlocker({ ...ready, loadType: 'assisted', loadOk: false, assistError: 'Assistance has to be less than your bodyweight.' }),
    ).toBe('Assistance has to be less than your bodyweight.');
  });
});

describe('where a new set goes', () => {
  it('after the last set, even once a set in the middle is deleted', () => {
    expect(nextOrderIndex([])).toBe(0);
    expect(nextOrderIndex([{ order_index: 0 }, { order_index: 1 }, { order_index: 2 }])).toBe(3);
    expect(nextOrderIndex([{ order_index: 0 }, { order_index: 2 }])).toBe(3);
  });
});
