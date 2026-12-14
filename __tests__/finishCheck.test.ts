import { reviewReasons, type FinishSet } from '../src/domain/finishCheck';

const start = '2026-12-13T17:00:00.000Z';
const after = (minutes: number) => new Date(Date.parse(start) + minutes * 60_000).toISOString();
const set = (weight: number, reps = 8, extra: Partial<FinishSet> = {}): FinishSet => ({
  exerciseId: 'bench',
  exerciseName: 'Bench Press',
  weight,
  reps,
  isWarmup: false,
  durationSeconds: null,
  ...extra,
});

describe('when Review opens after Finish', () => {
  it('skips it for a normal session', () => {
    expect(reviewReasons(start, after(65), [set(225), set(225), set(215, 10)], 'lb')).toEqual([]);
  });

  it('opens for a session that ran three hours or more', () => {
    const [reason] = reviewReasons(start, after(200), [set(225)], 'lb');
    expect(reason).toMatch(/3h 20m/);
    expect(reviewReasons(start, after(179), [], 'lb')).toEqual([]);
  });

  it('opens for a set far heavier or lighter than the others', () => {
    expect(reviewReasons(start, after(60), [set(225), set(2250), set(225)], 'lb')[0]).toMatch(/2250 lb looks off/);
    expect(reviewReasons(start, after(60), [set(100), set(100), set(25)], 'kg')[0]).toMatch(/25 kg/);
  });

  it('names both loads when two sets are all there is to compare', () => {
    expect(reviewReasons(start, after(60), [set(225), set(2250)], 'lb')[0]).toMatch(/225 and 2250 lb are far apart/);
  });

  it('opens for a set with a typo-sized rep count', () => {
    expect(reviewReasons(start, after(60), [set(135, 120)], 'lb')[0]).toMatch(/120 reps/);
  });

  it('leaves pyramids and drop sets alone', () => {
    expect(reviewReasons(start, after(60), [set(135), set(225), set(315), set(185)], 'lb')).toEqual([]);
    expect(reviewReasons(start, after(60), [set(225, 6), set(110, 12)], 'lb')).toEqual([]);
  });

  it('leaves warmups, holds and single sets alone', () => {
    const sets = [
      set(45, 10, { isWarmup: true }),
      set(225),
      set(225),
      set(0, 1, { exerciseId: 'plank', exerciseName: 'Plank', durationSeconds: 90 }),
      set(500, 5, { exerciseId: 'leg', exerciseName: 'Leg Press' }),
    ];
    expect(reviewReasons(start, after(60), sets, 'lb')).toEqual([]);
  });

  it('says it once per exercise', () => {
    expect(reviewReasons(start, after(60), [set(100), set(400), set(450), set(10)], 'lb')).toHaveLength(1);
  });
});

describe('assisted and bodyweight sets', () => {
  it('compares only the reps, since their load is worked out, not typed', () => {
    const assisted = (load: number, assist: number) =>
      set(load, 8, { exerciseId: 'pull', exerciseName: 'Assisted Pull-up', assistWeight: assist });
    expect(reviewReasons(start, after(60), [assisted(50, 100), assisted(10, 140)], 'lb')).toEqual([]);
    const dips = (load: number, added: number) => set(load, 8, { exerciseId: 'dip', exerciseName: 'Dip', addedWeight: added });
    expect(reviewReasons(start, after(60), [dips(10, 10), dips(45, 45)], 'lb')).toEqual([]);
    expect(reviewReasons(start, after(60), [dips(0, 0), set(0, 80, { exerciseId: 'dip', exerciseName: 'Dip', addedWeight: 0 })], 'lb')[0]).toMatch(/80 reps/);
  });
});
