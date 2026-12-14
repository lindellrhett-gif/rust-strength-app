/**
 * Bugs 1 and 2 from the December 2026 audit: a workout logged with no signal
 * reaches the server in the order it was made, a finish that finds no workout
 * isn't counted as done, and a duplicate key is only taken as a replay when the
 * workout really is on the server.
 */
import { MutationObserver, QueryClient, dehydrate, hydrate, onlineManager } from '@tanstack/react-query';

interface Row {
  id: string;
  user_id: string;
  ended_at: string | null;
}

// A small stand-in for the database: one open workout per person, and sets
// need their workout to exist.
const workouts = new Map<string, Row>();
const sets = new Map<string, { id: string; workout_id: string }>();
const calls: string[] = [];
let startDelay = 0;

function insertWorkout(row: Row) {
  if (workouts.has(row.id)) return { code: '23505', message: 'workouts_pkey' };
  const open = [...workouts.values()].some((w) => w.user_id === row.user_id && w.ended_at === null);
  if (row.ended_at === null && open) return { code: '23505', message: 'workouts_one_open_per_user' };
  workouts.set(row.id, { ...row });
  return null;
}

jest.mock('../src/lib/supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'me' } } }, error: null }) },
    from: (table: string) => {
      if (table === 'sets') {
        return {
          insert: async (row: { id: string; workout_id: string }) => {
            calls.push(`set:${row.id}`);
            if (!workouts.has(row.workout_id)) return { error: { code: '23503', message: 'sets_workout_id_fkey' } };
            sets.set(row.id, row);
            return { error: null };
          },
        };
      }
      return {
        insert: async (row: Row) => {
          // The start is slow, as on a signal just coming back.
          await new Promise((done) => setTimeout(done, startDelay));
          calls.push(`start:${row.id}${row.ended_at ? ':finished' : ''}`);
          return { error: insertWorkout(row) };
        },
        select: () => ({
          eq: (_col: string, id: string) => ({
            maybeSingle: async () => ({ data: workouts.has(id) ? { id } : null, error: null }),
          }),
        }),
        update: (patch: { ended_at: string }) => ({
          eq: (_col: string, id: string) => ({
            select: async () => {
              calls.push(`finish:${id}`);
              const row = workouts.get(id);
              if (!row) return { data: [], error: null };
              row.ended_at = patch.ended_at;
              return { data: [{ id }], error: null };
            },
          }),
        }),
      };
    },
  },
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.3.0' } } }));
jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: {} }));
jest.mock('../src/lib/runStore', () => ({ runStore: { clear: async () => undefined } }));

// eslint-disable-next-line import/first -- after the mocks above
import {
  OpenWorkoutConflictError,
  WorkoutNotOnServerError,
  endWorkoutRow,
  insertWorkoutRow,
  registerMutationDefaults,
} from '../src/data/mutationDefaults';
// eslint-disable-next-line import/first
import { mk, ms, pauseInFlightWrites, persistOptions } from '../src/lib/queryClient';
// eslint-disable-next-line import/first
import { CONFLICT_RETRIES, DEFAULT_RETRIES, shouldRetry } from '../src/lib/sessionGuard';

const workout = (id: string, endedAt: string | null = null): Row & { started_at: string } => ({
  id,
  user_id: 'me',
  started_at: '2026-12-01T17:00:00.000Z',
  ended_at: endedAt,
});

function newClient() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  registerMutationDefaults(client);
  return client;
}

const write = (client: QueryClient, key: readonly unknown[], variables: unknown) =>
  new MutationObserver(client, { mutationKey: key }).mutate(variables as never);

const context = (client: QueryClient) => ({ client, meta: undefined });

beforeEach(() => {
  workouts.clear();
  sets.clear();
  calls.length = 0;
  startDelay = 0;
});
afterEach(() => onlineManager.setOnline(true));

describe('Bug 1: a workout finished offline', () => {
  it('start, set and finish share one queue', () => {
    const client = newClient();
    for (const key of [mk.startWorkout, mk.addSet, mk.updateSet, mk.deleteSet, mk.endWorkout]) {
      expect(client.getMutationDefaults(key).scope).toEqual(ms.workout);
    }
  });

  it('lands start first and ends up finished, even when the start is slow', async () => {
    const client = newClient();
    onlineManager.setOnline(false);
    startDelay = 40;

    const writes = [
      write(client, mk.startWorkout, workout('w1')),
      write(client, mk.addSet, { id: 's1', workout_id: 'w1' }),
      write(client, mk.endWorkout, { id: 'w1', endedAt: '2026-12-01T18:00:00.000Z' }),
    ];
    await new Promise((done) => setTimeout(done, 10));
    expect(calls).toEqual([]);

    onlineManager.setOnline(true);
    await client.resumePausedMutations();
    await Promise.all(writes);

    expect(calls).toEqual(['start:w1', 'set:s1', 'finish:w1']);
    expect(workouts.get('w1')?.ended_at).toBe('2026-12-01T18:00:00.000Z');
    expect(sets.has('s1')).toBe(true);
  });

  it('keeps that order after the app is killed and reopened', async () => {
    // The phone that queued the writes, as it was when the app died: what's on
    // disk is the writes, not the functions, and nothing of it runs again.
    const before = new QueryClient();
    for (const key of [mk.startWorkout, mk.addSet, mk.endWorkout]) {
      before.setMutationDefaults(key, { mutationFn: () => new Promise(() => undefined) });
    }
    onlineManager.setOnline(false);
    void write(before, mk.startWorkout, workout('w1'));
    void write(before, mk.addSet, { id: 's1', workout_id: 'w1' });
    void write(before, mk.endWorkout, { id: 'w1', endedAt: '2026-12-01T18:00:00.000Z' });
    // Stored by a build from before the queue was shared, so with no scope.
    const stored = JSON.parse(JSON.stringify(dehydrate(before)));
    expect(stored.mutations.map((m: { scope?: unknown }) => m.scope)).toEqual([undefined, undefined, undefined]);

    startDelay = 40;
    const after = newClient();
    hydrate(after, stored);
    onlineManager.setOnline(true);
    await after.resumePausedMutations();
    while (after.isMutating() > 0) await new Promise((done) => setTimeout(done, 10));

    expect(calls).toEqual(['start:w1', 'set:s1', 'finish:w1']);
    expect(workouts.get('w1')?.ended_at).toBe('2026-12-01T18:00:00.000Z');
  });

  it('a finish that finds no workout fails instead of reporting success', async () => {
    await expect(
      endWorkoutRow({ id: 'missing', endedAt: '2026-12-01T18:00:00.000Z' }, context(newClient())),
    ).rejects.toBeInstanceOf(WorkoutNotOnServerError);
  });
});

describe('Bug 2: a duplicate key on start', () => {
  it('is a success when this same workout is already saved', async () => {
    workouts.set('w1', workout('w1'));
    await expect(insertWorkoutRow(workout('w1'), context(newClient()))).resolves.toBeUndefined();
  });

  it('is a conflict when a different workout is open, not a success', async () => {
    workouts.set('other', workout('other'));
    await expect(insertWorkoutRow(workout('w1'), context(newClient()))).rejects.toBeInstanceOf(
      OpenWorkoutConflictError,
    );
    expect(workouts.has('w1')).toBe(false);
  });

  it('saves a session finished offline as finished, beside the open one', async () => {
    workouts.set('other', workout('other'));
    const client = newClient();
    onlineManager.setOnline(false);

    const writes = [
      write(client, mk.startWorkout, workout('w1')),
      write(client, mk.addSet, { id: 's1', workout_id: 'w1' }),
      write(client, mk.endWorkout, { id: 'w1', endedAt: '2026-12-01T18:00:00.000Z' }),
    ];
    onlineManager.setOnline(true);
    await client.resumePausedMutations();
    await Promise.all(writes);

    expect(calls).toEqual(['start:w1', 'start:w1:finished', 'set:s1', 'finish:w1']);
    // Keeps the time Finish was tapped, and the other session stays open.
    expect(workouts.get('w1')?.ended_at).toBe('2026-12-01T18:00:00.000Z');
    expect(workouts.get('other')?.ended_at).toBeNull();
    expect(sets.has('s1')).toBe(true);
  });

  it('a session still in progress is refused, and its sets are not counted as saved', async () => {
    workouts.set('other', workout('other'));
    const client = newClient();
    onlineManager.setOnline(false);

    const start = write(client, mk.startWorkout, workout('w1'));
    const set = write(client, mk.addSet, { id: 's1', workout_id: 'w1' });
    onlineManager.setOnline(true);
    void client.resumePausedMutations();

    await expect(start).rejects.toBeInstanceOf(OpenWorkoutConflictError);
    await expect(set).rejects.toMatchObject({ code: '23503' });
    expect(sets.has('s1')).toBe(false);
  });

  it('a conflict is tried again for about a day, not dropped after the usual retries', () => {
    expect(shouldRetry(DEFAULT_RETRIES, new OpenWorkoutConflictError())).toBe(true);
    expect(shouldRetry(CONFLICT_RETRIES - 1, new OpenWorkoutConflictError())).toBe(true);
    expect(shouldRetry(CONFLICT_RETRIES, new OpenWorkoutConflictError())).toBe(false);
  });
});

/**
 * The December 2026 outside review: a workout started and logged offline
 * while another was open on the server lost its start, and then its sets.
 * Now the start is kept and tried again, with its sets waiting behind it.
 */
describe('outside review: a workout started while another is open', () => {
  function retryingClient() {
    const client = new QueryClient({
      defaultOptions: { mutations: { retry: shouldRetry, retryDelay: () => 5 } },
    });
    registerMutationDefaults(client);
    return client;
  }
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  };

  it('is kept, with its sets, until the other one is finished', async () => {
    workouts.set('other', workout('other'));
    const client = retryingClient();
    onlineManager.setOnline(false);
    const start = write(client, mk.startWorkout, workout('w1'));
    const set = write(client, mk.addSet, { id: 's1', workout_id: 'w1' });
    onlineManager.setOnline(true);
    void client.resumePausedMutations();

    // Tried a few times while the other is open; the set waits, untried.
    await until(() => calls.filter((c) => c === 'start:w1').length >= 3);
    expect(sets.has('s1')).toBe(false);
    expect(calls).not.toContain('set:s1');

    // The other phone finishes its workout: this one goes through, then its set.
    workouts.get('other')!.ended_at = '2026-12-01T18:30:00.000Z';
    await expect(start).resolves.toBeUndefined();
    await expect(set).resolves.toBeUndefined();
    expect(workouts.get('w1')?.ended_at).toBeNull();
    expect(sets.has('s1')).toBe(true);
  });

  it('is saved as finished once Finish is tapped here, while the other stays open', async () => {
    workouts.set('other', workout('other'));
    const client = retryingClient();
    onlineManager.setOnline(false);
    const start = write(client, mk.startWorkout, workout('w1'));
    const set = write(client, mk.addSet, { id: 's1', workout_id: 'w1' });
    onlineManager.setOnline(true);
    void client.resumePausedMutations();
    await until(() => calls.filter((c) => c === 'start:w1').length >= 2);

    const finish = write(client, mk.endWorkout, { id: 'w1', endedAt: '2026-12-01T19:00:00.000Z' });
    await Promise.all([start, set, finish]);
    expect(workouts.get('w1')?.ended_at).toBe('2026-12-01T19:00:00.000Z');
    expect(workouts.get('other')?.ended_at).toBeNull();
    expect(sets.has('s1')).toBe(true);
  });
});

/**
 * The outside review again: the copy on the phone kept only writes still
 * waiting for a signal. One that had started sending (a Finish on a slow
 * connection) dropped out of it, so closing the app then lost it.
 */
describe('outside review: a write still on its way when the app closes', () => {
  it('is in the stored copy, and is sent again on the next launch', async () => {
    workouts.set('w1', workout('w1'));
    startDelay = 0;
    const sending = newClient();
    // A Finish on a slow signal: sent, no answer yet.
    let landed: () => void = () => undefined;
    sending.setMutationDefaults(mk.endWorkout, {
      mutationFn: () => new Promise<void>((done) => (landed = done)),
      scope: ms.workout,
    });
    void write(sending, mk.endWorkout, { id: 'w1', endedAt: '2026-12-01T18:00:00.000Z' });
    await new Promise((r) => setTimeout(r, 0));
    const [inFlight] = sending.getMutationCache().getAll();
    expect(inFlight.state.status).toBe('pending');
    expect(inFlight.state.isPaused).toBe(false);

    // What the app writes to the phone, then reads back on the next launch.
    const snapshot = dehydrate(sending, persistOptions.dehydrateOptions);
    expect(snapshot.mutations).toHaveLength(1);
    const restored = pauseInFlightWrites({ ...snapshot, timestamp: 0, buster: '' } as never) as typeof snapshot;
    expect(restored.mutations[0].state.isPaused).toBe(true);

    const next = newClient();
    hydrate(next, restored);
    await next.resumePausedMutations();
    expect(calls).toEqual(['finish:w1']);
    expect(workouts.get('w1')?.ended_at).toBe('2026-12-01T18:00:00.000Z');
    landed();
  });

  it('a write that isn’t one of the durable ones, like a coach message, isn’t kept', async () => {
    const client = newClient();
    void new MutationObserver(client, {
      mutationKey: ['coach', 'send'],
      mutationFn: () => new Promise<void>(() => undefined),
    }).mutate(undefined as never);
    await new Promise((r) => setTimeout(r, 0));
    expect(dehydrate(client, persistOptions.dehydrateOptions).mutations).toHaveLength(0);
  });
});
