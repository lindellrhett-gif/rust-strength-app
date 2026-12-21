/**
 * Programs offline (src/data/programs.ts): the program's writes and a
 * session's exercises go through the queue, in the order they were made.
 */
import { MutationObserver, onlineManager, QueryClient } from '@tanstack/react-query';

const calls: string[] = [];
jest.mock('../src/lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      upsert: async (row: unknown, opts: { onConflict: string; ignoreDuplicates?: boolean }) => {
        // Slower than the delete after it, as on a weak signal.
        await new Promise((done) => setTimeout(done, 20));
        const what = Array.isArray(row) ? `${row.length} rows` : (row as { completed: number }).completed;
        calls.push(`${table}:upsert:${what}:${opts.onConflict}${opts.ignoreDuplicates ? ':ignore' : ''}`);
        return { error: null };
      },
      delete: () => ({
        eq: async (col: string, id: string) => {
          calls.push(`${table}:delete:${col}=${id}`);
          return { error: null };
        },
      }),
    }),
  },
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.2.0' } } }));
jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: {} }));
jest.mock('../src/lib/runStore', () => ({ runStore: { clear: async () => undefined } }));

// eslint-disable-next-line import/first -- after the mocks above
import { registerMutationDefaults } from '../src/data/mutationDefaults';
// eslint-disable-next-line import/first
import { isDurableWrite, mk, ms } from '../src/lib/queryClient';

describe('program writes in the offline queue', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
    calls.length = 0;
  });

  it('are durable, with a scope each', () => {
    const client = new QueryClient();
    registerMutationDefaults(client);
    expect(client.getMutationDefaults(mk.saveProgram).scope).toEqual(ms.program);
    expect(client.getMutationDefaults(mk.stopProgram).scope).toEqual(ms.program);
    // Behind the workout's own start.
    expect(client.getMutationDefaults(mk.addSlots).scope).toEqual(ms.workout);
    for (const key of [mk.saveProgram, mk.stopProgram, mk.addSlots]) expect(isDurableWrite(key)).toBe(true);
  });

  it('started, moved on and stopped offline: lands in that order', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    registerMutationDefaults(client);
    onlineManager.setOnline(false);

    const save = () => new MutationObserver(client, { mutationKey: mk.saveProgram });
    const started = save().mutate({ user_id: 'me', completed: 0 } as never);
    const moved = save().mutate({ user_id: 'me', completed: 1 } as never);
    const stopped = new MutationObserver(client, { mutationKey: mk.stopProgram }).mutate({ userId: 'me' } as never);
    await new Promise((done) => setTimeout(done, 10));
    expect(calls).toEqual([]);

    onlineManager.setOnline(true);
    await client.resumePausedMutations();
    await Promise.all([started, moved, stopped]);
    expect(calls).toEqual([
      'user_programs:upsert:0:user_id',
      'user_programs:upsert:1:user_id',
      'user_programs:delete:user_id=me',
    ]);
  });

  it('a session’s exercises are added once, whatever is already there', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    registerMutationDefaults(client);
    await new MutationObserver(client, { mutationKey: mk.addSlots }).mutate([
      { workout_id: 'w1', exercise_id: 'e1', user_id: 'me' },
      { workout_id: 'w1', exercise_id: 'e2', user_id: 'me' },
    ] as never);
    expect(calls).toEqual(['workout_exercises:upsert:2 rows:workout_id,exercise_id:ignore']);
  });
});
