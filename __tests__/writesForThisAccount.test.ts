/**
 * A queued write is only ever sent for the account that made it. One still
 * queued, or retrying, when someone else signs in on the same phone is refused
 * rather than landing on their account, and it isn't retried.
 */
import { OtherAccountError, shouldRetry } from '../src/lib/sessionGuard';

const mockUpdate = jest.fn();
let mockOwner: string | null | undefined = 'alice';

jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: mockOwner } } }, error: null }) },
    from: () => ({
      update: (patch: unknown) => ({
        eq: async (...args: unknown[]) => {
          mockUpdate(patch, ...args);
          return { error: null };
        },
      }),
    }),
  },
}));
jest.mock('@/lib/runStore', () => ({ runStore: { clear: jest.fn() } }));
jest.mock('@/lib/queryClient', () => ({
  mk: {},
  ms: {},
  qk: {},
  currentCacheOwner: () => mockOwner,
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports -- after the mocks above
const { updateProfileRow } = require('@/data/mutationDefaults') as typeof import('@/data/mutationDefaults');

const made = (owner?: string) => ({ client: {} as never, meta: owner ? { owner } : undefined });

beforeEach(() => {
  mockUpdate.mockReset();
  mockOwner = 'alice';
});

test('sends a write for the account that made it', async () => {
  await updateProfileRow({ unit: 'kg' }, made('alice'));
  expect(mockUpdate).toHaveBeenCalledWith({ unit: 'kg' }, 'user_id', 'alice');
});

test('refuses a write made by another account, without sending anything', async () => {
  mockOwner = 'bob';
  await expect(updateProfileRow({ unit: 'kg' }, made('alice'))).rejects.toBeInstanceOf(OtherAccountError);
  expect(mockUpdate).not.toHaveBeenCalled();
});

test('refuses it once nobody is signed in', async () => {
  mockOwner = null;
  await expect(updateProfileRow({ unit: 'kg' }, made('alice'))).rejects.toBeInstanceOf(OtherAccountError);
});

test('sends an unstamped write, from before writes were stamped', async () => {
  await updateProfileRow({ unit: 'kg' }, made());
  expect(mockUpdate).toHaveBeenCalled();
});

test('never retries a refused write', () => {
  expect(shouldRetry(0, new OtherAccountError())).toBe(false);
});
