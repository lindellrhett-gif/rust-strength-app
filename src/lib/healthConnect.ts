/**
 * Health Connect on Android, through react-native-health-connect. Only what
 * the sync needs: write a session, take one out, read body weight and steps.
 * The decisions are in src/domain/healthSync.ts.
 *
 * Every call fails soft, like src/lib/healthKit.ts: the library looks up its
 * native module the moment it is imported and throws if the build hasn't got
 * it, so it is only loaded once the module is known to be there. Health
 * Connect itself may be missing (Android 9 to 13 need the Health Connect app
 * from Google Play; Android 14 on has it built in) or out of date.
 *
 * Health Connect only lets an app read what was saved from 30 days before
 * it was first given access; that's as far back as the sync reads anyway.
 */
import { Platform, TurboModuleRegistry } from 'react-native';

import {
  hcClientId,
  healthConnectRecords,
  type HcRecordType,
  type HealthSession,
  type WeightSample,
} from '@/domain/healthSync';

type HealthConnect = typeof import('react-native-health-connect');
type Permission = import('react-native-health-connect').Permission;

/** SdkAvailabilityStatus. */
const SDK_AVAILABLE = 3;
const SDK_UPDATE_REQUIRED = 2;

export type HealthConnectStatus = 'available' | 'needs-update' | 'unavailable';

let healthConnect: HealthConnect | null | undefined;
let initialized = false;

function load(): HealthConnect | null {
  if (healthConnect !== undefined) return healthConnect;
  healthConnect = null;
  if (Platform.OS !== 'android' || TurboModuleRegistry.get('HealthConnect') == null) return healthConnect;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    healthConnect = require('react-native-health-connect') as HealthConnect;
  } catch {
    healthConnect = null;
  }
  return healthConnect;
}

/** Whether this build has the Health Connect library's native code. */
export function healthConnectInBuild(): boolean {
  return load() != null;
}

/** Whether Health Connect can be used on this phone now, and gets it ready if so. */
export async function healthConnectStatus(): Promise<HealthConnectStatus> {
  const hc = load();
  if (!hc) return 'unavailable';
  try {
    const status = await hc.getSdkStatus();
    if (status === SDK_UPDATE_REQUIRED) return 'needs-update';
    if (status !== SDK_AVAILABLE) return 'unavailable';
    if (!initialized) initialized = await hc.initialize();
    return initialized ? 'available' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

async function ready(): Promise<HealthConnect | null> {
  return (await healthConnectStatus()) === 'available' ? load() : null;
}

const WRITE: Permission[] = [
  { accessType: 'write', recordType: 'ExerciseSession' },
  { accessType: 'write', recordType: 'Distance' },
  { accessType: 'write', recordType: 'ActiveCaloriesBurned' },
];
const WEIGHT: Permission = { accessType: 'read', recordType: 'Weight' };
const STEPS: Permission = { accessType: 'read', recordType: 'Steps' };

export interface HealthConnectAccess {
  /** Exercise sessions; distance and energy are separate, below. */
  write: boolean;
  distance: boolean;
  energy: boolean;
  weight: boolean;
  steps: boolean;
}

const NONE: HealthConnectAccess = { write: false, distance: false, energy: false, weight: false, steps: false };

function accessFrom(granted: readonly { accessType: string; recordType: string }[]): HealthConnectAccess {
  const has = (accessType: string, recordType: string) =>
    granted.some((p) => p.accessType === accessType && p.recordType === recordType);
  return {
    write: has('write', 'ExerciseSession'),
    distance: has('write', 'Distance'),
    energy: has('write', 'ActiveCaloriesBurned'),
    weight: has('read', 'Weight'),
    steps: has('read', 'Steps'),
  };
}

/** What the person has allowed. Nothing, when Health Connect can't be reached. */
export async function healthConnectAccess(): Promise<HealthConnectAccess> {
  const hc = await ready();
  if (!hc) return NONE;
  try {
    return accessFrom(await hc.getGrantedPermissions());
  } catch {
    return NONE;
  }
}

/**
 * Shows Health Connect's permission screen for what's asked. After two
 * refusals Android stops showing it, and the person allows it in Health
 * Connect's settings instead. Returns what is allowed afterwards.
 */
export async function requestHealthConnect(parts: {
  write: boolean;
  weight: boolean;
  steps: boolean;
}): Promise<HealthConnectAccess> {
  const hc = await ready();
  if (!hc) return NONE;
  const wanted = [...(parts.write ? WRITE : []), ...(parts.weight ? [WEIGHT] : []), ...(parts.steps ? [STEPS] : [])];
  try {
    if (wanted.length > 0) await hc.requestPermission(wanted);
    return accessFrom(await hc.getGrantedPermissions());
  } catch {
    return NONE;
  }
}

/**
 * Saves a session: an exercise session, and for a run its distance and
 * active calories where allowed. Each record carries the session's client
 * id, so a second write replaces the first. Throws if Health Connect refuses.
 */
export async function writeHealthConnectSession(s: HealthSession, version: number): Promise<string[]> {
  const hc = await ready();
  if (!hc) throw new Error('Health Connect isn’t available.');
  const access = accessFrom(await hc.getGrantedPermissions());
  if (!access.write) throw new Error('Saving workouts to Health Connect isn’t allowed.');
  const ids: string[] = [];
  for (const record of healthConnectRecords(s, version)) {
    if (record.recordType === 'Distance' && !access.distance) continue;
    if (record.recordType === 'ActiveCaloriesBurned' && !access.energy) continue;
    // One type per call, as the library requires.
    ids.push(...(await hc.insertRecords([record as Parameters<HealthConnect['insertRecords']>[0][number]])));
  }
  return ids;
}

const PARTS: [HcRecordType, 'session' | 'distance' | 'energy', keyof HealthConnectAccess][] = [
  ['Distance', 'distance', 'distance'],
  ['ActiveCaloriesBurned', 'energy', 'energy'],
  ['ExerciseSession', 'session', 'write'],
];

/** Takes out what the app wrote for a session, by its client ids. Gone already is fine. */
export async function removeHealthConnectSession(sessionId: string): Promise<void> {
  const hc = await ready();
  if (!hc) throw new Error('Health Connect isn’t available.');
  const access = accessFrom(await hc.getGrantedPermissions());
  if (!access.write) throw new Error('Saving workouts to Health Connect isn’t allowed.');
  for (const [recordType, part, needs] of PARTS) {
    if (!access[needs]) continue;
    await hc.deleteRecordsByUuids(recordType, [], [hcClientId(sessionId, part)]);
  }
}

/** Body weight readings between two times, every page of them. Empty when nothing can be read. */
export async function readHealthConnectWeights(from: Date, to: Date): Promise<WeightSample[]> {
  const hc = await ready();
  if (!hc) return [];
  try {
    if (!accessFrom(await hc.getGrantedPermissions()).weight) return [];
    const out: WeightSample[] = [];
    let pageToken: string | undefined;
    // A reading a day for a month is one page; the cap stops a runaway loop.
    for (let page = 0; page < 20; page++) {
      const result = await hc.readRecords('Weight', {
        timeRangeFilter: { operator: 'between', startTime: from.toISOString(), endTime: to.toISOString() },
        pageSize: 500,
        ...(pageToken ? { pageToken } : {}),
      });
      for (const r of result.records) out.push({ at: Date.parse(r.time), kg: r.weight.inKilograms });
      pageToken = result.pageToken || undefined;
      if (!pageToken) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** Whether steps may be read. */
export async function healthConnectStepsAllowed(): Promise<boolean> {
  return (await healthConnectAccess()).steps;
}

/**
 * Steps across spans of time ([start, end] in epoch ms), from every app
 * that writes them, with Health Connect's own handling of overlaps (a phone
 * and a watch counting the same walk count once). Null when it can't say.
 */
export async function healthConnectSteps(spans: readonly [number, number][]): Promise<number | null> {
  const hc = await ready();
  if (!hc) return null;
  try {
    let total = 0;
    for (const [start, end] of spans) {
      if (end <= start) continue;
      const result = await hc.aggregateRecord({
        recordType: 'Steps',
        timeRangeFilter: { operator: 'between', startTime: new Date(start).toISOString(), endTime: new Date(end).toISOString() },
      });
      total += Number(result.COUNT_TOTAL) || 0;
    }
    return total;
  } catch {
    return null;
  }
}

/** Health Connect's own settings, where its permissions are changed. */
export function openHealthConnectSettings(): boolean {
  const hc = load();
  if (!hc) return false;
  try {
    hc.openHealthConnectSettings();
    return true;
  } catch {
    return false;
  }
}

/** For tests: forget what was loaded. */
export function resetHealthConnectForTests(): void {
  healthConnect = undefined;
  initialized = false;
}
