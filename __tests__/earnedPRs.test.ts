// jest.mock calls are hoisted above the import by babel-jest.
import { earnedPRs, type ExercisePR } from '../src/data/stats';

jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
jest.mock('../src/providers/AuthProvider', () => ({ useAuth: () => ({ userId: null }) }));
jest.mock('../src/lib/queryClient', () => ({ qk: {} }));

const pr = (over: Partial<ExercisePR>): ExercisePR =>
  ({ exerciseId: 'x', exerciseName: 'Bench', bestE1rm: 150, bestWeight: 140, bestReps: 5, earned: null, ...over }) as ExercisePR;

describe('the bests that earn XP and trophies', () => {
  it('use what was logged in the app, and drop exercises only imported', () => {
    const out = earnedPRs([
      pr({ earned: { bestE1rm: 120, bestWeight: 110, bestReps: 4 } }),
      pr({ exerciseName: 'Squat', earned: null }),
    ]);
    expect(out).toHaveLength(1);
    expect(out![0]).toMatchObject({ exerciseName: 'Bench', bestE1rm: 120, bestWeight: 110, bestReps: 4 });
  });

  it('count a record cached before imports existed as it is', () => {
    const old = { ...pr({}), earned: undefined } as unknown as ExercisePR;
    expect(earnedPRs([old])).toEqual([old]);
  });
});
