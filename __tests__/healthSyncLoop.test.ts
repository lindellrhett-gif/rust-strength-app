/**
 * One pass of the Health sync (src/data/healthSync.ts), with the server and
 * the health store mocked: new sessions are written, edits written again,
 * deletes taken out, imports never written, weigh-ins added once, and
 * nothing at all while the switches are off or the store refuses.
 */
import type { HealthSession } from '@/domain/healthSync';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  },
}));
jest.mock('react-native', () => ({ AppState: { addEventListener: () => ({ remove() {} }) } }));
jest.mock('@tanstack/react-query', () => ({ ...jest.requireActual('@tanstack/react-query'), useQueryClient: () => ({}) }));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ userId: 'u1' }) }));
jest.mock('@/lib/queryClient', () => ({ qk: { weighIns: ['weigh-ins'], profile: ['profile'] } }));
jest.mock('@/data/subscription', () => ({ useAccess: () => ({ subscriptionsOn: false, pro: false }) }));

type Result = { data: unknown; error: { code?: string; message?: string } | null };
const mockTables: Record<string, Result[]> = {};
const mockCalls: { table: string; op: string; args: unknown[] }[] = [];
let mockSignedIn: string | null = 'u1';

function mockBuilder(table: string) {
  const b: Record<string, unknown> = {};
  for (const op of ['select', 'gte', 'not', 'eq', 'in', 'order', 'limit', 'upsert']) {
    b[op] = (...args: unknown[]) => {
      mockCalls.push({ table, op, args });
      return b;
    };
  }
  b.then = (resolve: (r: Result) => unknown) => {
    const queue = mockTables[table] ?? [];
    return Promise.resolve(queue.length > 1 ? queue.shift()! : (queue[0] ?? { data: [], error: null })).then(resolve);
  };
  return b;
}
jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => mockBuilder(table),
    auth: { getSession: async () => ({ data: { session: mockSignedIn ? { user: { id: mockSignedIn } } : null } }) },
  },
}));

const mockHealth = {
  healthStatus: jest.fn(async () => 'available'),
  healthAccess: jest.fn(async () => ({ write: true, weight: true, steps: false })),
  writeHealthSession: jest.fn(async (s: HealthSession) => [`hk-${s.id}`]),
  removeHealthSession: jest.fn(async (_id: string) => undefined),
  readHealthWeights: jest.fn(async () => [] as { at: number; kg: number }[]),
};
jest.mock('@/lib/health', () => mockHealth);

/* eslint-disable @typescript-eslint/no-require-imports -- after the mocks above */
const { sessionChangeWatcher, syncHealth, syncHealthAfterChange } =
  require('@/data/healthSync') as typeof import('@/data/healthSync');
const { QueryClient } = require('@tanstack/react-query') as typeof import('@tanstack/react-query');
const settingsLib = require('@/lib/healthSettings') as typeof import('@/lib/healthSettings');
const { changeHealthSetting, DEFAULT_HEALTH_SETTINGS } = require('@/domain/healthSync') as typeof import('@/domain/healthSync');
/* eslint-enable @typescript-eslint/no-require-imports */

const NOW = Date.parse('2026-12-20T12:00:00.000Z');
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

const workout = (id: string, start: number, over: Record<string, unknown> = {}) => ({
  id,
  name: null,
  started_at: iso(start),
  ended_at: iso(start + HOUR),
  import_source: null,
  ...over,
});

function turnOn(parts: { write?: boolean; weight?: boolean }, since = NOW - HOUR) {
  let s = DEFAULT_HEALTH_SETTINGS;
  if (parts.write) s = changeHealthSetting(s, 'writeSessions', true, since);
  if (parts.weight) s = changeHealthSetting(s, 'readWeight', true, since);
  settingsLib.saveHealthSettings('u1', s);
}

const ledger = () => JSON.parse(mockStore.get('health-sync:ledger:v1:u1') ?? '{"sessions":{}}') as {
  sessions: Record<string, { fp: string; ids: string[] }>;
  weightDays: Record<string, true>;
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  mockStore.clear();
  mockCalls.length = 0;
  for (const k of Object.keys(mockTables)) delete mockTables[k];
  mockSignedIn = 'u1';
  settingsLib.resetHealthSettingsForTests();
});
afterEach(() => jest.useRealTimers());

it('does nothing while every switch is off', async () => {
  expect(await syncHealth('u1')).toEqual({ wrote: 0, removed: 0, weighIns: 0 });
  expect(mockHealth.healthStatus).not.toHaveBeenCalled();
  expect(mockCalls).toEqual([]);
});

it('does nothing without the health store, or for an account no longer signed in', async () => {
  turnOn({ write: true });
  mockHealth.healthStatus.mockResolvedValueOnce('unavailable');
  expect((await syncHealth('u1')).wrote).toBe(0);
  mockSignedIn = 'someone-else';
  expect((await syncHealth('u1')).wrote).toBe(0);
  expect(mockHealth.writeHealthSession).not.toHaveBeenCalled();
});

it('writes new workouts and runs, clearing any earlier copy first, and never imports', async () => {
  turnOn({ write: true });
  mockTables.workouts = [
    {
      data: [workout('w1', NOW - 2 * HOUR), workout('w2', NOW - 3 * HOUR, { import_source: 'strong' })],
      error: null,
    },
  ];
  mockTables.activities = [
    {
      data: [
        {
          id: 'r1',
          kind: 'run',
          name: null,
          performed_at: iso(NOW - 5 * HOUR),
          duration_seconds: 1500,
          distance: 5,
          distance_unit: 'km',
          calories: 400,
          runs: { source: 'gps', distance_m: 5000, moving_seconds: 1500, elapsed_seconds: 1600, elevation_gain_m: 0 },
        },
      ],
      error: null,
    },
  ];
  expect(await syncHealth('u1')).toEqual({ wrote: 2, removed: 0, weighIns: 0 });
  expect(mockHealth.writeHealthSession.mock.calls.map((c) => c[0].id)).toEqual(['r1', 'w1']);
  expect(mockHealth.removeHealthSession.mock.calls.map((c) => c[0])).toEqual(['r1', 'w1']);
  expect(Object.keys(ledger().sessions).sort()).toEqual(['r1', 'w1']);
  expect(ledger().sessions.w1.ids).toEqual(['hk-w1']);

  // A second pass with nothing changed writes nothing.
  jest.clearAllMocks();
  expect((await syncHealth('u1')).wrote).toBe(0);
  expect(mockHealth.writeHealthSession).not.toHaveBeenCalled();
});

it('only asks the server for the window, and only finished workouts', async () => {
  turnOn({ write: true }, NOW - HOUR);
  await syncHealth('u1');
  const gte = mockCalls.find((c) => c.table === 'workouts' && c.op === 'gte');
  expect(gte?.args).toEqual(['started_at', iso(NOW - HOUR - 7 * 24 * HOUR)]);
  expect(mockCalls.find((c) => c.table === 'workouts' && c.op === 'not')?.args).toEqual(['ended_at', 'is', null]);
  expect(mockCalls.find((c) => c.table === 'activities' && c.op === 'eq')?.args).toEqual(['kind', 'run']);
});

it('writes an edited workout again, and takes out a deleted one', async () => {
  turnOn({ write: true });
  mockTables.workouts = [{ data: [workout('w1', NOW - 2 * HOUR), workout('w2', NOW - 4 * HOUR)], error: null }];
  await syncHealth('u1');
  jest.clearAllMocks();

  mockTables.workouts = [{ data: [workout('w1', NOW - 2 * HOUR, { ended_at: iso(NOW - HOUR / 2) })], error: null }];
  expect(await syncHealth('u1')).toEqual({ wrote: 1, removed: 1, weighIns: 0 });
  expect(mockHealth.removeHealthSession.mock.calls.map((c) => c[0]).sort()).toEqual(['w1', 'w2']);
  expect(mockHealth.writeHealthSession.mock.calls.map((c) => c[0].id)).toEqual(['w1']);
  expect(Object.keys(ledger().sessions)).toEqual(['w1']);
});

it('never takes out a session the server still has, though an edit moved it out of the list', async () => {
  turnOn({ write: true });
  mockTables.workouts = [{ data: [workout('w1', NOW - 2 * HOUR)], error: null }];
  await syncHealth('u1');
  jest.clearAllMocks();
  // The window's list lacks it; asked by id, the server still has it.
  mockTables.workouts = [
    { data: [], error: null },
    { data: [{ id: 'w1' }], error: null },
  ];
  expect((await syncHealth('u1')).removed).toBe(0);
  expect(mockHealth.removeHealthSession).not.toHaveBeenCalled();
  expect(mockCalls.find((c) => c.table === 'workouts' && c.op === 'in')?.args).toEqual(['id', ['w1']]);
  expect(Object.keys(ledger().sessions)).toEqual(['w1']);
});

it('takes nothing out when the server can’t say what it still has', async () => {
  turnOn({ write: true });
  mockTables.workouts = [{ data: [workout('w1', NOW - 2 * HOUR)], error: null }];
  await syncHealth('u1');
  jest.clearAllMocks();
  mockTables.workouts = [
    { data: [], error: null },
    { data: null, error: { message: 'offline' } },
  ];
  expect((await syncHealth('u1')).removed).toBe(0);
  expect(mockHealth.removeHealthSession).not.toHaveBeenCalled();
});

it('takes out at once a session an edit made too short to write', async () => {
  turnOn({ write: true });
  mockTables.workouts = [{ data: [workout('w1', NOW - 2 * HOUR)], error: null }];
  await syncHealth('u1');
  jest.clearAllMocks();
  mockCalls.length = 0;
  mockTables.workouts = [{ data: [workout('w1', NOW - 2 * HOUR, { ended_at: iso(NOW - 2 * HOUR + 30_000) })], error: null }];
  expect((await syncHealth('u1')).removed).toBe(1);
  expect(mockHealth.removeHealthSession).toHaveBeenCalledWith('w1');
  expect(mockCalls.some((c) => c.op === 'in')).toBe(false);
  expect(ledger().sessions).toEqual({});
});

it('adds no weigh-ins without the food diary (Pro, once subscriptions are on)', async () => {
  turnOn({ weight: true });
  mockHealth.readHealthWeights.mockResolvedValue([{ at: NOW - 48 * HOUR, kg: 80 }]);
  expect(await syncHealth('u1', { weighIns: false })).toEqual({ wrote: 0, removed: 0, weighIns: 0 });
  expect(mockHealth.readHealthWeights).not.toHaveBeenCalled();
  expect(mockCalls.some((c) => c.table === 'body_weights')).toBe(false);
});

it('keeps a session it couldn’t take out, to try again', async () => {
  turnOn({ write: true });
  mockTables.workouts = [{ data: [workout('w1', NOW - 2 * HOUR)], error: null }];
  await syncHealth('u1');
  mockTables.workouts = [{ data: [], error: null }];
  mockHealth.removeHealthSession.mockRejectedValueOnce(new Error('denied'));
  expect((await syncHealth('u1')).removed).toBe(0);
  expect(Object.keys(ledger().sessions)).toEqual(['w1']);
});

it('records nothing the store refused, so it is written next time', async () => {
  turnOn({ write: true });
  mockTables.workouts = [{ data: [workout('w1', NOW - 2 * HOUR)], error: null }];
  mockHealth.writeHealthSession.mockRejectedValueOnce(new Error('denied'));
  expect((await syncHealth('u1')).wrote).toBe(0);
  expect(ledger().sessions).toEqual({});
  expect((await syncHealth('u1')).wrote).toBe(1);
});

it('changes nothing when the server can’t answer', async () => {
  turnOn({ write: true });
  mockTables.workouts = [{ data: [workout('w1', NOW - 2 * HOUR)], error: null }];
  await syncHealth('u1');
  jest.clearAllMocks();
  mockTables.workouts = [{ data: null, error: { message: 'offline' } }];
  expect(await syncHealth('u1')).toEqual({ wrote: 0, removed: 0, weighIns: 0 });
  expect(mockHealth.removeHealthSession).not.toHaveBeenCalled();
});

it('asks again without import_source on a server from before migration 0062', async () => {
  turnOn({ write: true });
  mockTables.workouts = [
    { data: null, error: { code: '42703', message: 'column workouts.import_source does not exist' } },
    { data: [workout('w1', NOW - 2 * HOUR, { import_source: undefined })], error: null },
  ];
  expect((await syncHealth('u1')).wrote).toBe(1);
});

it('writes nothing while Health doesn’t allow it', async () => {
  turnOn({ write: true });
  mockHealth.healthAccess.mockResolvedValueOnce({ write: false, weight: false, steps: false });
  mockTables.workouts = [{ data: [workout('w1', NOW - 2 * HOUR)], error: null }];
  expect((await syncHealth('u1')).wrote).toBe(0);
  expect(mockCalls.some((c) => c.table === 'workouts')).toBe(false);
});

it('adds weigh-ins from Health once, never over one already there', async () => {
  turnOn({ weight: true });
  const day = (ms: number) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const twoDaysAgo = NOW - 48 * HOUR;
  const yesterday = NOW - 24 * HOUR;
  mockHealth.readHealthWeights.mockResolvedValue([
    { at: twoDaysAgo, kg: 80.04 },
    { at: yesterday, kg: 79.5 },
  ]);
  mockTables.body_weights = [{ data: [{ measured_on: day(yesterday) }], error: null }];
  expect((await syncHealth('u1')).weighIns).toBe(1);
  const upsert = mockCalls.find((c) => c.table === 'body_weights' && c.op === 'upsert');
  expect(upsert?.args).toEqual([
    { user_id: 'u1', measured_on: day(twoDaysAgo), kg: 80.04 },
    { onConflict: 'user_id,measured_on', ignoreDuplicates: true },
  ]);
  expect(ledger().weightDays).toEqual({ [day(twoDaysAgo)]: true });

  // Deleted in the diary afterwards: the server no longer has it, and it isn't added again.
  mockCalls.length = 0;
  mockTables.body_weights = [{ data: [{ measured_on: day(yesterday) }], error: null }];
  expect((await syncHealth('u1')).weighIns).toBe(0);
  expect(mockCalls.some((c) => c.op === 'upsert')).toBe(false);
});

it('runs a fresh pass after one already under way, which read the lists too early', async () => {
  turnOn({ write: true });
  // Saved while the first pass is going: the first pass's list hasn't got it, the next one has.
  mockTables.workouts = [
    { data: [], error: null },
    { data: [workout('w1', NOW - 2 * HOUR)], error: null },
  ];
  const first = syncHealth('u1');
  const second = syncHealthAfterChange('u1', { weighIns: true });
  expect(syncHealth('u1')).toBe(first);
  expect((await first).wrote).toBe(0);
  expect((await second).wrote).toBe(1);
});

describe('which cache changes start a pass', () => {
  function watch() {
    const client = new QueryClient();
    client.setQueryData(['workouts'], [{ id: 'w1' }]);
    const changed = sessionChangeWatcher(client.getQueryCache());
    const fired: string[] = [];
    client.getQueryCache().subscribe((event) => {
      if (changed(event)) fired.push(JSON.stringify(event.query.queryKey));
    });
    return { client, fired };
  }

  it('a workout or activity list that changed', () => {
    const { client, fired } = watch();
    client.setQueryData(['workouts'], [{ id: 'w1' }, { id: 'w2' }]);
    client.setQueryData(['activities'], [{ id: 'a1' }]);
    client.setQueryData(['activities'], [{ id: 'a1' }, { id: 'a2' }]);
    expect(fired).toEqual(['["workouts"]', '["activities"]']);
  });

  it('not a first load, such as the adaptive check-in reading its month of activities', async () => {
    const { client, fired } = watch();
    await client.fetchQuery({ queryKey: ['activities', 'between', '2026-11-22', '2026-12-20'], queryFn: async () => [{ id: 'a1' }] });
    expect(fired).toEqual([]);
  });

  it('not a refetch that brought back the same rows', async () => {
    const { client, fired } = watch();
    const rows = () => [{ id: 'a1', calories: 300 }];
    const key = ['activities', 'between', '2026-11-22', '2026-12-20'];
    await client.fetchQuery({ queryKey: key, queryFn: async () => rows() });
    await client.fetchQuery({ queryKey: key, queryFn: async () => rows(), staleTime: 0 });
    await client.fetchQuery({ queryKey: ['workouts'], queryFn: async () => [{ id: 'w1' }], staleTime: 0 });
    expect(fired).toEqual([]);
    // An activity logged in the month is a change.
    await client.fetchQuery({ queryKey: key, queryFn: async () => [...rows(), { id: 'a2', calories: 100 }], staleTime: 0 });
    expect(fired).toEqual([JSON.stringify(key)]);
  });

  it('nothing outside workouts and activities', () => {
    const { client, fired } = watch();
    client.setQueryData(['weigh-ins'], [1]);
    client.setQueryData(['weigh-ins'], [1, 2]);
    expect(fired).toEqual([]);
  });
});

it('stops writing once a switch is turned off during a pass', async () => {
  turnOn({ write: true, weight: true });
  mockTables.workouts = [{ data: [workout('w1', NOW - 3 * HOUR), workout('w2', NOW - 2 * HOUR)], error: null }];
  mockHealth.readHealthWeights.mockResolvedValue([{ at: NOW - 48 * HOUR, kg: 80 }]);
  // Both switches go off while the first session is being written.
  mockHealth.writeHealthSession.mockImplementationOnce(async (s: HealthSession) => {
    settingsLib.saveHealthSettings('u1', DEFAULT_HEALTH_SETTINGS);
    return [`hk-${s.id}`];
  });
  expect(await syncHealth('u1')).toEqual({ wrote: 1, removed: 0, weighIns: 0 });
  expect(mockHealth.writeHealthSession).toHaveBeenCalledTimes(1);
  expect(mockCalls.some((c) => c.table === 'body_weights')).toBe(false);
});
