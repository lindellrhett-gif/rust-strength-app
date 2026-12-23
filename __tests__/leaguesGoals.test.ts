import { readFileSync } from 'node:fs';

import {
  GOAL_KINDS,
  formatGoalAmount,
  formatGoalProgress,
  formatGoalTarget,
  goalHelp,
  goalIcon,
  goalLevel,
  goalPoints,
  goalTargetLine,
  goalTitle,
  levelOf,
  levelTitle,
  lineupMax,
  lineupProblem,
  maxGoalPoints,
  stepTarget,
  targetStep,
  type SavedGoal,
} from '@/domain/leagues/goals';
import type { GoalKind, GoalLevel, GoalOption, LineupGoal } from '@/domain/leagues/types';

const glyphs = JSON.parse(
  readFileSync('node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json', 'utf8'),
) as Record<string, number>;

const option = (kind: GoalKind, over: Partial<GoalOption> = {}): GoalOption => ({
  kind,
  available: true,
  usual: 10,
  min: 1,
  max: 100,
  steady: 10,
  push: null,
  stretch: null,
  ...over,
});

describe('goal kinds', () => {
  it('lists every kind once, with a title, a sentence and an icon the app has', () => {
    expect(GOAL_KINDS).toEqual(['workouts', 'sets', 'muscles', 'cardio', 'distance', 'steps', 'rest']);
    expect(GOAL_KINDS.map(goalTitle)).toEqual([
      'Workout days',
      'Working sets',
      'Muscles trained',
      'Cardio minutes',
      'Distance run',
      'Steps',
      'Rest days',
    ]);
    for (const kind of GOAL_KINDS) {
      expect(goalHelp(kind)).toMatch(/^[A-Z].*\.$/);
      expect(glyphs).toHaveProperty(goalIcon(kind));
    }
    expect(new Set(GOAL_KINDS.map(goalIcon)).size).toBe(GOAL_KINDS.length);
  });
});

describe('formatGoalAmount', () => {
  it('names the unit, one or many', () => {
    expect(formatGoalAmount('workouts', 3, 'mi')).toBe('3 days');
    expect(formatGoalAmount('workouts', 1, 'mi')).toBe('1 day');
    expect(formatGoalAmount('rest', 0, 'mi')).toBe('0 days');
    expect(formatGoalAmount('sets', 45, 'mi')).toBe('45 sets');
    expect(formatGoalAmount('sets', 1, 'mi')).toBe('1 set');
    expect(formatGoalAmount('muscles', 6, 'mi')).toBe('6 muscles');
    expect(formatGoalAmount('cardio', 90, 'mi')).toBe('90 min');
    expect(formatGoalAmount('steps', 49_000, 'mi')).toBe('49,000 steps');
  });

  it('shows metres in either unit', () => {
    expect(formatGoalAmount('distance', 5000, 'km')).toBe('5 km');
    expect(formatGoalAmount('distance', 5000, 'mi')).toBe('3.1 mi');
    expect(formatGoalAmount('distance', 5500, 'km')).toBe('5.5 km');
    // Miles are stored as whole metres: 3 mi is 4,828.03.
    expect(formatGoalAmount('distance', 4828, 'mi')).toBe('3 mi');
    expect(formatGoalAmount('distance', 805, 'mi')).toBe('0.5 mi');
    expect(formatGoalAmount('distance', 100_000, 'km')).toBe('100 km');
  });

  it('keeps a usual that falls between whole numbers', () => {
    expect(formatGoalAmount('workouts', 2.5, 'mi')).toBe('2.5 days');
    expect(formatGoalAmount('sets', 20.33, 'mi')).toBe('20.3 sets');
    expect(formatGoalAmount('sets', 1.1, 'mi')).toBe('1.1 sets');
  });

  it('never rounds up to a target that has not been met', () => {
    expect(formatGoalAmount('distance', 4999, 'km')).toBe('4.9 km');
    expect(formatGoalAmount('cardio', 89.9, 'km')).toBe('89 min');
    expect(formatGoalAmount('steps', 48_999.9, 'km')).toBe('48,999 steps');
  });

  it('copes with nothing done, and with nonsense', () => {
    expect(formatGoalAmount('distance', 0, 'km')).toBe('0 km');
    expect(formatGoalAmount('cardio', -5, 'km')).toBe('0 min');
    expect(formatGoalAmount('cardio', NaN, 'km')).toBe('0 min');
  });
});

describe('goalTargetLine', () => {
  it('reads as something to do', () => {
    expect(goalTargetLine('workouts', 3, 'mi')).toBe('Train on 3 days');
    expect(goalTargetLine('workouts', 1, 'mi')).toBe('Train on 1 day');
    expect(goalTargetLine('sets', 45, 'mi')).toBe('Do 45 working sets');
    expect(goalTargetLine('muscles', 6, 'mi')).toBe('Train 6 muscle groups');
    expect(goalTargetLine('cardio', 90, 'mi')).toBe('Do 90 minutes of cardio');
    expect(goalTargetLine('distance', 5000, 'km')).toBe('Run 5 km');
    expect(goalTargetLine('distance', 4828, 'mi')).toBe('Run 3 mi');
    expect(goalTargetLine('rest', 1, 'mi')).toBe('Take 1 rest day');
    expect(goalTargetLine('rest', 2, 'mi')).toBe('Take 2 rest days');
  });

  it('says what steps come to in a day, and says "about" when it had to round', () => {
    expect(goalTargetLine('steps', 49_000, 'mi')).toBe('49,000 steps (7,000 a day)');
    expect(goalTargetLine('steps', 38_500, 'mi')).toBe('38,500 steps (5,500 a day)');
    expect(goalTargetLine('steps', 36_000, 'mi')).toBe('36,000 steps (about 5,100 a day)');
  });
});

describe('levelOf', () => {
  it('turns over exactly at 110% and 125% of the usual', () => {
    expect(levelOf('steps', 10_999, 10_000)).toBe('steady');
    expect(levelOf('steps', 11_000, 10_000)).toBe('push');
    expect(levelOf('steps', 12_499, 10_000)).toBe('push');
    expect(levelOf('steps', 12_500, 10_000)).toBe('stretch');
  });

  it('is not thrown by float noise at the boundary', () => {
    expect(50 * 1.1).toBeGreaterThan(55);
    expect(levelOf('sets', 55, 50)).toBe('push');
    for (let usual = 10; usual <= 1000; usual += 10) {
      expect(levelOf('sets', (usual * 11) / 10, usual)).toBe('push');
      expect(levelOf('sets', (usual * 11) / 10 - 1, usual)).toBe('steady');
    }
    for (let usual = 4; usual <= 1000; usual += 4) {
      expect(levelOf('sets', (usual * 5) / 4, usual)).toBe('stretch');
      expect(levelOf('sets', (usual * 5) / 4 - 0.5, usual)).not.toBe('stretch');
    }
    expect(levelOf('muscles', 7, 5.6)).toBe('stretch');
  });

  it('takes a usual between whole numbers', () => {
    expect(levelOf('workouts', 2, 2.5)).toBe('steady');
    expect(levelOf('workouts', 3, 2.5)).toBe('push');
    expect(levelOf('workouts', 4, 2.5)).toBe('stretch');
  });

  it('is steady with no usual to be harder than', () => {
    expect(levelOf('cardio', 60, 0)).toBe('steady');
    expect(levelOf('cardio', 60, NaN)).toBe('steady');
  });

  it('never makes resting more a harder goal', () => {
    expect(levelOf('rest', 2, 1)).toBe('steady');
  });

  it('has a word for each level', () => {
    expect((['steady', 'push', 'stretch'] as GoalLevel[]).map(levelTitle)).toEqual(['Steady', 'Push', 'Stretch']);
  });
});

describe('goalPoints', () => {
  it('pays progress, and the bonus only once the target is met', () => {
    expect((['steady', 'push', 'stretch'] as GoalLevel[]).map(maxGoalPoints)).toEqual([20, 23, 26]);
    expect(goalPoints('stretch', 4, 0)).toBe(0);
    expect(goalPoints('stretch', 4, 2)).toBe(7.5);
    expect(goalPoints('stretch', 4, 3)).toBe(11.3);
    expect(goalPoints('steady', 4, 4)).toBe(20);
    expect(goalPoints('push', 4, 4)).toBe(23);
    expect(goalPoints('stretch', 4, 4)).toBe(26);
  });

  it('stops at the target', () => {
    expect(goalPoints('steady', 20, 200)).toBe(20);
  });

  it('rounds to one decimal, halves up, without float noise', () => {
    expect(goalPoints('steady', 3, 1)).toBe(5);
    expect(goalPoints('steady', 7, 1)).toBe(2.1);
    // Exactly 8.55. Dividing first loses the half and gives 8.5.
    expect(Math.round(15 * (57 / 100) * 10) / 10).toBe(8.5);
    expect(goalPoints('steady', 100, 57)).toBe(8.6);
    expect(goalPoints('steady', 5000, 4999.9)).toBe(15);
    for (let target = 1; target <= 150; target += 1) {
      for (let actual = 0; actual < target; actual += 1) {
        const points = goalPoints('push', target, actual);
        // Halves up in whole-number arithmetic: floor((2 × 150a + t) ÷ 2t) tenths.
        expect(points * 10).toBeCloseTo(Math.floor((300 * actual + target) / (2 * target)), 6);
        expect(String(points)).toMatch(/^\d+(\.\d)?$/);
      }
    }
  });

  it('gives nothing for a target that makes no sense', () => {
    expect(goalPoints('steady', 0, 5)).toBe(0);
    expect(goalPoints('steady', 5, NaN)).toBe(0);
  });
});

describe('a distance target', () => {
  it('is never less than what it takes', () => {
    // 2.98 miles: running 2.9 wouldn't be enough.
    expect(formatGoalTarget('distance', 4800, 'mi')).toBe('3 mi');
    expect(goalTargetLine('distance', 4800, 'mi')).toBe('Run 3 mi');
    expect(formatGoalTarget('distance', 5000, 'mi')).toBe('3.2 mi');
    expect(formatGoalTarget('distance', 5000, 'km')).toBe('5 km');
    // Three miles and half a mile, kept as whole metres.
    expect(formatGoalTarget('distance', 4828, 'mi')).toBe('3 mi');
    expect(formatGoalTarget('distance', 805, 'mi')).toBe('0.5 mi');
    expect(formatGoalTarget('distance', 0, 'mi')).toBe('0 mi');
  });

  it('next to what was done: short of it until it’s met, and never short of it after', () => {
    const run = (actual: number, target = 5000) => formatGoalProgress({ kind: 'distance', actual, target }, 'mi');
    expect(run(4990)).toBe('3.1 of 3.2 mi');
    expect(run(5000)).toBe('3.2 of 3.2 mi');
    expect(run(8050)).toBe('5 of 3.2 mi');
    expect(run(4828, 4828)).toBe('3 of 3 mi');
    expect(formatGoalProgress({ kind: 'workouts', actual: 5, target: 4 }, 'mi')).toBe('5 of 4 days');
    expect(formatGoalProgress({ kind: 'cardio', actual: 89.9, target: 90 }, 'mi')).toBe('89 of 90 min');
  });
});

describe('stepTarget', () => {
  it('moves by one, 5 minutes, half a mile or kilometre, or 500 steps a day', () => {
    expect((['workouts', 'sets', 'muscles', 'rest', 'cardio'] as GoalKind[]).map((k) => targetStep(k, 'mi'))).toEqual([
      1, 1, 1, 1, 5,
    ]);
    expect(targetStep('distance', 'km')).toBe(500);
    expect(targetStep('distance', 'mi')).toBeCloseTo(804.672);
    expect(targetStep('steps', 'km')).toBe(7 * 500);
  });

  it('lands on round amounts', () => {
    const cardio = option('cardio', { min: 20, max: 420 });
    expect(stepTarget(cardio, 60, 1, 'mi')).toBe(65);
    expect(stepTarget(cardio, 60, -1, 'mi')).toBe(55);
    expect(stepTarget(cardio, 57, 1, 'mi')).toBe(60);
    expect(stepTarget(cardio, 57, -1, 'mi')).toBe(55);
  });

  it('stays inside what this week allows', () => {
    const workouts = option('workouts', { min: 2, max: 4 });
    expect(stepTarget(workouts, 4, 1, 'mi')).toBe(4);
    expect(stepTarget(workouts, 2, -1, 'mi')).toBe(2);
    // Carried over from a week with other limits.
    expect(stepTarget(workouts, 6, 1, 'mi')).toBe(4);
    expect(stepTarget(workouts, 1, -1, 'mi')).toBe(2);
    const cardio = option('cardio', { min: 52, max: 88 });
    expect(stepTarget(cardio, 55, -1, 'mi')).toBe(52);
    expect(stepTarget(cardio, 85, 1, 'mi')).toBe(88);
    expect(stepTarget(cardio, 88, -1, 'mi')).toBe(85);
  });

  it('walks up and down in half miles kept as whole metres, without getting stuck or skipping', () => {
    const distance = option('distance', { min: 1000, max: 100_000 });
    let target = 1609;
    for (let halves = 3; halves <= 60; halves += 1) {
      target = stepTarget(distance, target, 1, 'mi');
      expect(Number.isInteger(target)).toBe(true);
      expect(formatGoalAmount('distance', target, 'mi')).toBe(`${halves / 2} mi`);
    }
    for (let halves = 59; halves >= 2; halves -= 1) {
      target = stepTarget(distance, target, -1, 'mi');
      expect(formatGoalAmount('distance', target, 'mi')).toBe(`${halves / 2} mi`);
    }
    expect(stepTarget(distance, target, -1, 'mi')).toBe(1000);
  });

  it('takes a target set in kilometres to the next half mile, and back', () => {
    const distance = option('distance', { min: 1000, max: 100_000 });
    expect(formatGoalAmount('distance', stepTarget(distance, 5000, 1, 'mi'), 'mi')).toBe('3.5 mi');
    expect(formatGoalAmount('distance', stepTarget(distance, 4828, 1, 'km'), 'km')).toBe('5 km');
    expect(stepTarget(distance, 5000, 1, 'km')).toBe(5500);
  });
});

describe('lineupProblem', () => {
  const options = GOAL_KINDS.map((kind) => option(kind, { min: 2, max: 6 }));
  const goals = (...kinds: GoalKind[]): LineupGoal[] => kinds.map((kind) => ({ kind, target: 3 }));

  it('is happy with four different goals inside the limits', () => {
    expect(lineupProblem(goals('workouts', 'sets', 'muscles', 'rest'), options)).toBeNull();
  });

  it('wants exactly four, all different', () => {
    expect(lineupProblem([], options)).toBe('Pick 4 goals');
    expect(lineupProblem(goals('workouts', 'sets', 'muscles'), options)).toBe('Pick 4 goals');
    expect(lineupProblem(goals('workouts', 'sets', 'muscles', 'rest', 'cardio'), options)).toBe('Pick 4 goals');
    expect(lineupProblem(goals('workouts', 'sets', 'muscles', 'sets'), options)).toBe('Pick 4 different goals');
  });

  it('allows a target on a limit and names the one that is outside', () => {
    const at = (target: number) => [...goals('workouts', 'muscles', 'rest'), { kind: 'sets' as const, target }];
    expect(lineupProblem(at(2), options)).toBeNull();
    expect(lineupProblem(at(6), options)).toBeNull();
    expect(lineupProblem(at(1), options)).toBe('The target for working sets is too low this week');
    expect(lineupProblem(at(7), options)).toBe('The target for working sets is too high this week');
    expect(lineupProblem(at(NaN), options)).not.toBeNull();
  });

  it('says what to do about a goal that cannot be used', () => {
    const closed = options.map((o) => (o.kind === 'steps' ? { ...o, available: false } : o));
    expect(lineupProblem(goals('workouts', 'sets', 'muscles', 'steps'), closed)).toMatch(/Share your daily steps/);
    expect(lineupProblem(goals('workouts', 'sets', 'muscles', 'cardio'), options.slice(0, 3))).toBe(
      "Cardio minutes can't be a goal this week, so pick another",
    );
  });
});

describe('a goal already in the lineup', () => {
  // Saved as a stretch against a usual of 4; a late workout has since moved the usual, and the limits with it.
  const saved: SavedGoal[] = [
    { kind: 'sets', target: 5, level: 'stretch', usual: 4 },
    { kind: 'workouts', target: 3, level: 'steady', usual: 3 },
    { kind: 'muscles', target: 3, level: 'steady', usual: 3 },
    { kind: 'steps', target: 3, level: 'steady', usual: 3 },
  ];
  const now = [
    option('sets', { usual: 20, min: 10, max: 30 }),
    ...(['workouts', 'muscles', 'steps', 'rest'] as const).map((kind) => option(kind, { usual: 3, min: 2, max: 6 })),
  ];
  const goals = saved.map(({ kind, target }): LineupGoal => ({ kind, target }));
  const withSets = (target: number) => goals.map((g) => (g.kind === 'sets' ? { ...g, target } : g));

  it('stays as it was saved, limits and level both, so changing only a starter saves', () => {
    expect(lineupProblem(goals, now, saved)).toBeNull();
    expect(goalLevel(goals[0], now, saved)).toBe('stretch');
  });

  it('answers to this week’s limits and usual once it’s changed, or if it was never saved', () => {
    expect(lineupProblem(withSets(6), now, saved)).toBe('The target for working sets is too low this week');
    expect(goalLevel({ kind: 'sets', target: 6 }, now, saved)).toBe('steady');
    expect(goalLevel({ kind: 'sets', target: 25 }, now, saved)).toBe('stretch');
    expect(lineupProblem(goals, now)).toBe('The target for working sets is too low this week');
    // The same number on another goal isn't the same goal.
    const swapped = goals.map((g) => (g.kind === 'sets' ? { kind: 'rest' as const, target: 7 } : g));
    expect(lineupProblem(swapped, now, saved)).toBe('The target for rest days is too high this week');
  });

  it('can still be refused outright: steps you’ve stopped sharing', () => {
    const closed = now.map((o) => (o.kind === 'steps' ? { ...o, available: false } : o));
    expect(lineupProblem(goals, closed, saved)).toMatch(/Share your daily steps/);
  });
});

describe('lineupMax', () => {
  const all = (level: GoalLevel) => Array.from({ length: 4 }, () => ({ level }));

  it('comes to 134 at the very most', () => {
    expect(lineupMax(all('stretch'), 3)).toBe(134);
    expect(lineupMax(all('steady'), 3)).toBe(110);
  });

  it('counts what is there, and never more than three starters', () => {
    expect(lineupMax([], 0)).toBe(0);
    expect(lineupMax([{ level: 'push' }, { level: 'steady' }], 1)).toBe(53);
    expect(lineupMax(all('stretch'), 5)).toBe(134);
  });
});
