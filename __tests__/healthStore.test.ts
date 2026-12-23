/**
 * The native wrappers for Apple Health (src/lib/healthKit.ts) and Health
 * Connect (src/lib/healthConnect.ts), and the facade over them
 * (src/lib/health.ts), against mocked libraries: what they send, and that a
 * build without the native code, or a refusal, never throws where it shouldn't.
 */
import type { HealthSession } from '@/domain/healthSync';

const mockPlatform = { OS: 'ios' as string };
const mockTurbo: Record<string, unknown> = {};
const mockHybrids = new Set<string>();
const mockLinking = { openURL: jest.fn(async () => undefined), openSettings: jest.fn(async () => undefined) };

jest.mock('react-native', () => ({
  Platform: mockPlatform,
  TurboModuleRegistry: { get: (name: string) => mockTurbo[name] ?? null },
  Linking: mockLinking,
}));
jest.mock('react-native-nitro-modules', () => ({
  NitroModules: { hasHybridObject: (name: string) => mockHybrids.has(name) },
}));

const mockHK = {
  isHealthDataAvailableAsync: jest.fn(async () => true),
  requestAuthorization: jest.fn(async () => true),
  authorizationStatusFor: jest.fn((_type: string) => 2),
  getRequestStatusForAuthorization: jest.fn(async () => 2),
  saveWorkoutSample: jest.fn(async () => ({ uuid: 'HK-UUID', dispose: jest.fn() })),
  deleteObjects: jest.fn(async () => 1),
  queryQuantitySamples: jest.fn(async () => [] as unknown[]),
};
jest.mock('@kingstinct/react-native-healthkit', () => mockHK);

const mockHC = {
  getSdkStatus: jest.fn(async () => 3),
  initialize: jest.fn(async () => true),
  getGrantedPermissions: jest.fn(async () => [] as { accessType: string; recordType: string }[]),
  requestPermission: jest.fn(async () => []),
  insertRecords: jest.fn(async (records: unknown[]) => records.map((_r, i) => `hc-${i}`)),
  deleteRecordsByUuids: jest.fn(async () => undefined),
  readRecords: jest.fn(),
  aggregateRecord: jest.fn(),
  openHealthConnectSettings: jest.fn(),
};
jest.mock('react-native-health-connect', () => mockHC);

/* eslint-disable @typescript-eslint/no-require-imports -- after the mocks above */
const hk = require('@/lib/healthKit') as typeof import('@/lib/healthKit');
const hc = require('@/lib/healthConnect') as typeof import('@/lib/healthConnect');
const health = require('@/lib/health') as typeof import('@/lib/health');
/* eslint-enable @typescript-eslint/no-require-imports */

const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const run: HealthSession = {
  id: 'run-1',
  kind: 'run',
  start: T0,
  end: T0 + 1_800_000,
  distanceM: 5000,
  activeKcal: 300,
  indoor: false,
  typedIn: false,
  title: 'Morning run',
};
const lift: HealthSession = { ...run, id: 'w-1', kind: 'strength', distanceM: null, activeKcal: null, indoor: true, title: null };

const ALL_HC = [
  { accessType: 'write', recordType: 'ExerciseSession' },
  { accessType: 'write', recordType: 'Distance' },
  { accessType: 'write', recordType: 'ActiveCaloriesBurned' },
  { accessType: 'read', recordType: 'Weight' },
  { accessType: 'read', recordType: 'Steps' },
];

beforeEach(() => {
  jest.clearAllMocks();
  for (const k of Object.keys(mockTurbo)) delete mockTurbo[k];
  mockHybrids.clear();
  hk.resetHealthKitForTests();
  hc.resetHealthConnectForTests();
});

function iosWithHealthKit() {
  mockPlatform.OS = 'ios';
  mockTurbo.NitroModules = {};
  for (const n of ['CoreModule', 'WorkoutsModule', 'QuantityTypeModule']) mockHybrids.add(n);
}

function androidWithHealthConnect(granted = ALL_HC) {
  mockPlatform.OS = 'android';
  mockTurbo.HealthConnect = {};
  mockHC.getGrantedPermissions.mockResolvedValue(granted);
}

describe('a build without the native code', () => {
  it('on iPhone, without Nitro: nothing, and no crash', async () => {
    mockPlatform.OS = 'ios';
    expect(hk.healthKitInBuild()).toBe(false);
    expect(health.healthStoreName()).toBeNull();
    expect(await health.healthStatus()).toBe('unavailable');
    expect(await health.readHealthWeights(new Date(0), new Date())).toEqual([]);
    expect(await health.requestHealth({ write: true, weight: true, steps: false })).toEqual({
      write: false,
      weight: false,
      steps: false,
    });
    await expect(health.writeHealthSession(lift, 1)).rejects.toThrow();
    expect(mockHK.saveWorkoutSample).not.toHaveBeenCalled();
  });

  it('on iPhone, with Nitro but not HealthKit’s objects: still nothing', () => {
    mockPlatform.OS = 'ios';
    mockTurbo.NitroModules = {};
    mockHybrids.add('CoreModule');
    expect(hk.healthKitInBuild()).toBe(false);
  });

  it('on Android, without the Health Connect module: nothing, and no crash', async () => {
    mockPlatform.OS = 'android';
    expect(hc.healthConnectInBuild()).toBe(false);
    expect(health.healthStoreName()).toBeNull();
    expect(await health.healthStatus()).toBe('unavailable');
    expect(await health.readHealthSteps([[0, 1000]])).toBeNull();
    expect(await health.healthAccess()).toEqual({ write: false, weight: false, steps: false });
    await expect(health.removeHealthSession('x')).rejects.toThrow();
  });

  it('never loads HealthKit on Android or Health Connect on iPhone', () => {
    mockPlatform.OS = 'android';
    mockTurbo.NitroModules = {};
    mockHybrids.add('CoreModule');
    expect(hk.healthKitInBuild()).toBe(false);
    mockPlatform.OS = 'ios';
    mockTurbo.HealthConnect = {};
    expect(hc.healthConnectInBuild()).toBe(false);
  });
});

describe('Apple Health', () => {
  beforeEach(iosWithHealthKit);

  it('is named and available', async () => {
    expect(health.healthStoreName()).toBe('Apple Health');
    expect(await health.healthStatus()).toBe('available');
    mockHK.isHealthDataAvailableAsync.mockResolvedValueOnce(false);
    expect(await health.healthStatus()).toBe('unavailable');
  });

  it('asks only for what is switched on', async () => {
    await health.requestHealth({ write: true, weight: false, steps: false });
    expect(mockHK.requestAuthorization).toHaveBeenLastCalledWith({
      toShare: [
        'HKWorkoutTypeIdentifier',
        'HKQuantityTypeIdentifierDistanceWalkingRunning',
        'HKQuantityTypeIdentifierActiveEnergyBurned',
      ],
      toRead: [],
    });
    await health.requestHealth({ write: false, weight: true, steps: false });
    expect(mockHK.requestAuthorization).toHaveBeenLastCalledWith({
      toShare: [],
      toRead: ['HKQuantityTypeIdentifierBodyMass'],
    });
  });

  it('saves a run as a workout with distance and energy samples, marked with its id', async () => {
    expect(await health.writeHealthSession(run, 1)).toEqual(['HK-UUID']);
    const [type, quantities, start, end, totals, metadata] = mockHK.saveWorkoutSample.mock.calls[0] as unknown as [
      number,
      { quantityType: string; unit: string; quantity: number; startDate: Date; endDate: Date }[],
      Date,
      Date,
      unknown,
      Record<string, unknown>,
    ];
    expect(type).toBe(37);
    expect(quantities).toEqual([
      { quantityType: 'HKQuantityTypeIdentifierDistanceWalkingRunning', unit: 'm', quantity: 5000, startDate: new Date(T0), endDate: new Date(T0 + 1_800_000) },
      { quantityType: 'HKQuantityTypeIdentifierActiveEnergyBurned', unit: 'kcal', quantity: 300, startDate: new Date(T0), endDate: new Date(T0 + 1_800_000) },
    ]);
    expect(start).toEqual(new Date(T0));
    expect(end).toEqual(new Date(T0 + 1_800_000));
    expect(totals).toBeUndefined();
    expect(metadata).toEqual({ RustStrengthSessionId: 'run-1', HKIndoorWorkout: false });
  });

  it('leaves out a sample type Health doesn’t allow', async () => {
    mockHK.authorizationStatusFor.mockImplementation((t: string) => (t === 'HKQuantityTypeIdentifierActiveEnergyBurned' ? 1 : 2));
    await health.writeHealthSession(run, 1);
    const quantities = (mockHK.saveWorkoutSample.mock.calls[0] as unknown[])[1] as { quantityType: string }[];
    expect(quantities.map((q) => q.quantityType)).toEqual(['HKQuantityTypeIdentifierDistanceWalkingRunning']);
    mockHK.authorizationStatusFor.mockImplementation(() => 2);
  });

  it('refuses to save when workouts aren’t allowed, so the sync tries later', async () => {
    mockHK.authorizationStatusFor.mockImplementation(() => 1);
    await expect(health.writeHealthSession(lift, 1)).rejects.toThrow(/allowed/);
    await expect(health.removeHealthSession('w-1')).rejects.toThrow(/allowed/);
    expect(mockHK.saveWorkoutSample).not.toHaveBeenCalled();
    expect(mockHK.deleteObjects).not.toHaveBeenCalled();
    mockHK.authorizationStatusFor.mockImplementation(() => 2);
  });

  it('takes a session out by the id in its metadata, samples first', async () => {
    await health.removeHealthSession('run-1');
    const filter = { metadata: { withMetadataKey: 'RustStrengthSessionId', operatorType: 4, value: 'run-1' } };
    expect(mockHK.deleteObjects.mock.calls).toEqual([
      ['HKQuantityTypeIdentifierDistanceWalkingRunning', filter],
      ['HKQuantityTypeIdentifierActiveEnergyBurned', filter],
      ['HKWorkoutTypeIdentifier', filter],
    ]);
  });

  it('counts HealthKit’s “no data” on a delete as nothing to take out', async () => {
    mockHK.deleteObjects.mockRejectedValueOnce(new Error('No data available for the specified predicate.'));
    await expect(health.removeHealthSession('new-session')).resolves.toBeUndefined();
    expect(mockHK.deleteObjects).toHaveBeenCalledTimes(3);
    mockHK.deleteObjects.mockRejectedValueOnce(new Error('Not authorized'));
    await expect(health.removeHealthSession('x')).rejects.toThrow('Not authorized');
  });

  it('tells the no-data error from others', () => {
    expect(hk.isNoDataError(new Error('Error Domain=com.apple.healthkit Code=11 "No data"'))).toBe(true);
    expect(hk.isNoDataError(new Error('errorNoData'))).toBe(true);
    expect(hk.isNoDataError(new Error('Code=110'))).toBe(false);
    expect(hk.isNoDataError(new Error('Authorization not determined'))).toBe(false);
    expect(hk.isNoDataError(null)).toBe(false);
  });

  it('reads body weight in kilograms once it has been asked for', async () => {
    mockHK.queryQuantitySamples.mockResolvedValueOnce([
      { quantity: 80.5, unit: 'kg', startDate: new Date(T0) },
      { quantity: 180, unit: 'lb', startDate: new Date(T0 + 1000) },
      { quantity: 1, unit: 'st', startDate: new Date(T0 + 2000) },
    ]);
    const weights = await health.readHealthWeights(new Date(T0 - 1000), new Date(T0 + 5000));
    expect(weights[0]).toEqual({ at: T0, kg: 80.5 });
    expect(weights[1].kg).toBeCloseTo(81.65, 2);
    expect(weights).toHaveLength(2);
    expect(mockHK.queryQuantitySamples).toHaveBeenCalledWith('HKQuantityTypeIdentifierBodyMass', {
      limit: 0,
      unit: 'kg',
      ascending: true,
      filter: { date: { startDate: new Date(T0 - 1000), endDate: new Date(T0 + 5000) } },
    });
  });

  it('never reads a type it hasn’t asked for, and reads nothing on an error', async () => {
    mockHK.getRequestStatusForAuthorization.mockResolvedValueOnce(1);
    expect(await health.readHealthWeights(new Date(0), new Date())).toEqual([]);
    expect(mockHK.queryQuantitySamples).not.toHaveBeenCalled();
    mockHK.queryQuantitySamples.mockRejectedValueOnce(new Error('denied'));
    expect(await health.readHealthWeights(new Date(0), new Date())).toEqual([]);
  });

  it('has no steps on iPhone (the motion chip counts them)', async () => {
    expect(await health.readHealthSteps([[0, 1000]])).toBeNull();
  });
});

describe('Health Connect', () => {
  it('needs an update, or isn’t there, by its SDK status', async () => {
    androidWithHealthConnect();
    mockHC.getSdkStatus.mockResolvedValueOnce(2);
    expect(await health.healthStatus()).toBe('needs-update');
    mockHC.getSdkStatus.mockResolvedValueOnce(1);
    expect(await health.healthStatus()).toBe('unavailable');
    expect(await health.healthStatus()).toBe('available');
    expect(health.healthStoreName()).toBe('Health Connect');
  });

  it('asks only for what is switched on, and reports what was allowed', async () => {
    androidWithHealthConnect([{ accessType: 'read', recordType: 'Steps' }]);
    const after = await health.requestHealth({ write: false, weight: false, steps: true });
    expect(mockHC.requestPermission).toHaveBeenCalledWith([{ accessType: 'read', recordType: 'Steps' }]);
    expect(after).toEqual({ write: false, weight: false, steps: true });
  });

  it('writes a run as three records, one type per call, with client ids', async () => {
    androidWithHealthConnect();
    await health.writeHealthSession(run, 99);
    const types = mockHC.insertRecords.mock.calls.map((c) => (c[0] as { recordType: string }[]).map((r) => r.recordType));
    expect(types).toEqual([['ExerciseSession'], ['Distance'], ['ActiveCaloriesBurned']]);
    const first = (mockHC.insertRecords.mock.calls[0][0] as { metadata: unknown }[])[0];
    expect(first.metadata).toEqual({ clientRecordId: 'rust-strength:run-1:session', clientRecordVersion: 99, recordingMethod: 1 });
  });

  it('skips the records it isn’t allowed to write, and refuses without exercise access', async () => {
    androidWithHealthConnect([{ accessType: 'write', recordType: 'ExerciseSession' }]);
    await health.writeHealthSession(run, 1);
    expect(mockHC.insertRecords).toHaveBeenCalledTimes(1);
    hc.resetHealthConnectForTests();
    androidWithHealthConnect([]);
    await expect(health.writeHealthSession(run, 1)).rejects.toThrow(/allowed/);
  });

  it('takes a session out by its client ids', async () => {
    androidWithHealthConnect();
    await health.removeHealthSession('run-1');
    expect(mockHC.deleteRecordsByUuids.mock.calls).toEqual([
      ['Distance', [], ['rust-strength:run-1:distance']],
      ['ActiveCaloriesBurned', [], ['rust-strength:run-1:energy']],
      ['ExerciseSession', [], ['rust-strength:run-1:session']],
    ]);
  });

  it('reads every page of weights', async () => {
    androidWithHealthConnect();
    mockHC.readRecords
      .mockResolvedValueOnce({ records: [{ time: new Date(T0).toISOString(), weight: { inKilograms: 80 } }], pageToken: 'next' })
      .mockResolvedValueOnce({ records: [{ time: new Date(T0 + 1000).toISOString(), weight: { inKilograms: 79 } }] });
    expect(await health.readHealthWeights(new Date(T0 - 1), new Date(T0 + 2000))).toEqual([
      { at: T0, kg: 80 },
      { at: T0 + 1000, kg: 79 },
    ]);
    expect(mockHC.readRecords).toHaveBeenCalledTimes(2);
    expect(mockHC.readRecords.mock.calls[1][1]).toMatchObject({ pageToken: 'next' });
  });

  it('reads no weights without permission', async () => {
    androidWithHealthConnect([{ accessType: 'read', recordType: 'Steps' }]);
    expect(await health.readHealthWeights(new Date(0), new Date())).toEqual([]);
    expect(mockHC.readRecords).not.toHaveBeenCalled();
  });

  it('adds up steps across spans, and says nothing on an error', async () => {
    androidWithHealthConnect();
    mockHC.aggregateRecord.mockResolvedValueOnce({ COUNT_TOTAL: 1200 }).mockResolvedValueOnce({ COUNT_TOTAL: 300 });
    expect(
      await health.readHealthSteps([
        [T0, T0 + 1000],
        [T0 + 5000, T0 + 5000],
        [T0 + 6000, T0 + 9000],
      ]),
    ).toBe(1500);
    expect(mockHC.aggregateRecord).toHaveBeenCalledTimes(2);
    mockHC.aggregateRecord.mockRejectedValueOnce(new Error('denied'));
    expect(await health.readHealthSteps([[T0, T0 + 1000]])).toBeNull();
  });

  it('opens Health Connect’s settings for permissions', async () => {
    androidWithHealthConnect();
    await health.openHealthSettings();
    expect(mockHC.openHealthConnectSettings).toHaveBeenCalled();
  });
});
