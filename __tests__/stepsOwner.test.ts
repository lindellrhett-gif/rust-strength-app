/**
 * Whose steps the phone counts (src/lib/stepsOwner.ts): a different account
 * signing in starts from that moment; the same account keeps its start.
 */
const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  },
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports -- after the mock above
const { stepsCountFrom } = require('@/lib/stepsOwner') as typeof import('@/lib/stepsOwner');

beforeEach(() => mockStore.clear());

test('the first account on this build starts now', async () => {
  expect(await stepsCountFrom('a', 1000)).toBe(1000);
});

test('the same account keeps its start', async () => {
  await stepsCountFrom('a', 1000);
  expect(await stepsCountFrom('a', 5000)).toBe(1000);
});

test('another account starts again when it signs in, and so does going back', async () => {
  await stepsCountFrom('a', 1000);
  expect(await stepsCountFrom('b', 2000)).toBe(2000);
  expect(await stepsCountFrom('b', 3000)).toBe(2000);
  expect(await stepsCountFrom('a', 4000)).toBe(4000);
});

test('an unreadable record starts again from now', async () => {
  mockStore.set('steps-owner:v1', '{not json');
  expect(await stepsCountFrom('a', 7000)).toBe(7000);
});
