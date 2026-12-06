/**
 * The phone's list of reported workout photos (src/lib/reportedPhotos.ts):
 * hidden until loaded, a report during loading kept, the newest kept at the
 * limit, and each account's list its own.
 */
const mockStore = new Map<string, string>();
let mockDelay: Promise<void> | null = null;
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => {
      if (mockDelay) await mockDelay;
      return mockStore.get(k) ?? null;
    }),
    setItem: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  },
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports -- after the mock above
const lib = require('@/lib/reportedPhotos') as typeof import('@/lib/reportedPhotos');

const saved = (userId: string) => JSON.parse(mockStore.get(`reported-photos:${userId}`) ?? '[]') as string[];

beforeEach(() => {
  mockStore.clear();
  mockDelay = null;
  lib.resetReportedPhotosForTests();
});

test('a report made while 500 saved ones are still loading is kept, and is the newest', async () => {
  const old = Array.from({ length: 500 }, (_, i) => `w${i}`);
  mockStore.set('reported-photos:a', JSON.stringify(old));
  let release!: () => void;
  mockDelay = new Promise((r) => (release = r));
  const loading = lib.loadReportedPhotos('a');
  const reporting = lib.markPhotoReported('a', 'new');
  release();
  await loading;
  await reporting;
  expect(lib.isPhotoReported('new')).toBe(true);
  expect(lib.isPhotoReported('w0')).toBe(false); // the oldest made room
  expect(lib.isPhotoReported('w499')).toBe(true);
  const list = saved('a');
  expect(list).toHaveLength(500);
  expect(list[list.length - 1]).toBe('new');
});

test('two quick reports are both saved', async () => {
  await lib.loadReportedPhotos('a');
  await Promise.all([lib.markPhotoReported('a', 'x'), lib.markPhotoReported('a', 'y')]);
  expect(saved('a').sort()).toEqual(['x', 'y']);
});

test('a report finishing after switching accounts is saved to its own account only', async () => {
  await lib.loadReportedPhotos('a');
  await lib.loadReportedPhotos('b');
  await lib.markPhotoReported('a', 'from-a');
  expect(lib.isPhotoReported('from-a')).toBe(false);
  expect(saved('a')).toEqual(['from-a']);
  expect(saved('b')).toEqual([]);
});

test('switching away and straight back waits for a report still being saved', async () => {
  await lib.loadReportedPhotos('a');
  let release!: () => void;
  const reporting = lib.markPhotoReported('a', 'w1');
  // The save reads the list first; hold that read.
  mockDelay = new Promise((r) => (release = r));
  const away = lib.loadReportedPhotos('b');
  const back = lib.loadReportedPhotos('a');
  release();
  await Promise.all([reporting, away, back]);
  expect(lib.isPhotoReported('w1')).toBe(true);
});

test('signed out at launch, the list is ready (and empty) at once', async () => {
  expect(lib.getReportedPhotos().ready).toBe(false);
  await lib.loadReportedPhotos(null);
  expect(lib.getReportedPhotos().ready).toBe(true);
  expect(lib.getReportedPhotos().ids.size).toBe(0);
});
