/** Starting GPS for a run: Android always (re)starts the task, iOS only when it isn't running. */
const mockPlatform = { OS: 'android' };
const mockStart = jest.fn(async () => undefined);
const mockHasStarted = jest.fn(async () => true);

jest.mock('react-native', () => ({ Platform: mockPlatform }));
jest.mock('expo-location', () => ({
  Accuracy: { BestForNavigation: 6 },
  ActivityType: { Fitness: 3 },
  startLocationUpdatesAsync: (...args: unknown[]) => mockStart(...(args as [])),
  hasStartedLocationUpdatesAsync: () => mockHasStarted(),
}));
jest.mock('expo-task-manager', () => ({ defineTask: () => undefined }));
jest.mock('@/lib/runActivity', () => ({
  endRunActivity: async () => undefined,
  initRunActivity: () => undefined,
  startRunActivity: async () => undefined,
  syncRunActivity: () => undefined,
}));
jest.mock('@/lib/runCues', () => ({ maybeAnnounce: () => undefined }));
jest.mock('@/lib/runStore', () => ({ runStore: { append: async () => undefined, current: () => null } }));

// eslint-disable-next-line @typescript-eslint/no-require-imports -- after the mocks above
const { RUN_LOCATION_TASK, startRunTracking } = require('@/lib/runTracker') as typeof import('@/lib/runTracker');

beforeEach(() => {
  mockStart.mockClear();
  mockHasStarted.mockReset();
});

test('Android starts the task again even when one survived a killed app, so its foreground service runs', async () => {
  mockPlatform.OS = 'android';
  mockHasStarted.mockResolvedValue(true);
  await startRunTracking();
  expect(mockStart).toHaveBeenCalledTimes(1);
  expect(mockStart.mock.calls[0]).toEqual([RUN_LOCATION_TASK, expect.objectContaining({ foregroundService: expect.any(Object) })]);
});

test('iOS keeps a task that is already running', async () => {
  mockPlatform.OS = 'ios';
  mockHasStarted.mockResolvedValue(true);
  await startRunTracking();
  expect(mockStart).not.toHaveBeenCalled();

  mockHasStarted.mockResolvedValue(false);
  await startRunTracking();
  expect(mockStart).toHaveBeenCalledTimes(1);
});
