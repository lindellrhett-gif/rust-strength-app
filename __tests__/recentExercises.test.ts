import { pinFirst, recentExerciseIds } from '../src/domain/recentExercises';

describe('recent exercises in the picker', () => {
  it('lists each exercise once, most recent first, up to the limit', () => {
    const sets = ['a', 'a', 'b', 'a', 'c', 'b', 'd'].map((exercise_id) => ({ exercise_id }));
    expect(recentExerciseIds(sets)).toEqual(['a', 'b', 'c', 'd']);
    expect(recentExerciseIds(sets, 2)).toEqual(['a', 'b']);
  });

  it('puts them first and keeps the rest in order, skipping any that are gone', () => {
    const options = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    expect(pinFirst(options, ['c', 'gone', 'a'])).toEqual({
      pinned: [{ id: 'c' }, { id: 'a' }],
      rest: [{ id: 'b' }, { id: 'd' }],
    });
    expect(pinFirst(options, [])).toEqual({ pinned: [], rest: options });
  });
});
