/**
 * Weights are sent with the unit they were entered in (migration 0053), so a
 * set queued offline isn't read in a unit switched since on another phone
 * (outside review, December 2026). A server without 0053 doesn't know the
 * stamp, and the write goes again without it rather than failing.
 */
const sent: Record<string, unknown>[] = [];
let knowsStamp = true;

jest.mock('../src/lib/supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'me' } } }, error: null }) },
    from: (table: string) => {
      const send = (row: Record<string, unknown>) => {
        sent.push({ table, ...row });
        const stamp = table === 'sets' ? 'entered_unit' : 'body_weight_entered_unit';
        if (!knowsStamp && stamp in row) {
          return { error: { code: 'PGRST204', message: `Could not find the '${stamp}' column of '${table}' in the schema cache` } };
        }
        return { error: null };
      };
      return {
        insert: async (row: Record<string, unknown>) => send(row),
        update: (row: Record<string, unknown>) => ({ eq: async () => send(row) }),
      };
    },
  },
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.3.0' } } }));
jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: {} }));
jest.mock('../src/lib/runStore', () => ({ runStore: { clear: async () => undefined } }));
jest.mock('../src/providers/AuthProvider', () => ({ useAuth: () => ({ userId: 'me' }) }));

// eslint-disable-next-line import/first -- after the mocks above
import { QueryClient } from '@tanstack/react-query';
// eslint-disable-next-line import/first
import { insertSetRow, updateProfileRow } from '../src/data/mutationDefaults';
// eslint-disable-next-line import/first
import { bodyWeightPatch } from '../src/data/profile';

const context = { client: new QueryClient(), meta: undefined } as never;
const set = { id: 's1', user_id: 'me', workout_id: 'w1', exercise_id: 'e1', weight: 180, reps: 5, entered_unit: 'lb' as const };

beforeEach(() => {
  sent.length = 0;
  knowsStamp = true;
});

describe('weights stamped with their unit', () => {
  it('a set goes with the unit it was entered in', async () => {
    await insertSetRow(set, context);
    expect(sent).toEqual([expect.objectContaining({ table: 'sets', weight: 180, entered_unit: 'lb' })]);
  });

  it('a server without migration 0053 gets the set without the stamp', async () => {
    knowsStamp = false;
    await insertSetRow(set, context);
    expect(sent).toHaveLength(2);
    expect(sent[1]).not.toHaveProperty('entered_unit');
    expect(sent[1]).toMatchObject({ weight: 180 });
  });

  it('a body weight goes with its unit, and only when the unit is known', async () => {
    expect(bodyWeightPatch(80, 'kg')).toEqual({ body_weight: 80, body_weight_entered_unit: 'kg' });
    expect(bodyWeightPatch(80, undefined)).toEqual({ body_weight: 80 });
    knowsStamp = false;
    await updateProfileRow(bodyWeightPatch(180, 'lb'), context);
    expect(sent.at(-1)).toEqual({ table: 'profiles', body_weight: 180 });
  });
});
