/**
 * Apple Health on iPhone, through @kingstinct/react-native-healthkit (a
 * Nitro module). Only what the sync needs: write a workout, take one out,
 * read body weight. The decisions are in src/domain/healthSync.ts.
 *
 * Every call fails soft. A build without the native code (an older build, a
 * dev client made before HealthKit was added, Android) gets false, [] and
 * null, never a crash: the library creates its native objects the moment it
 * is imported, and a module that fails to load after startup is a fatal
 * error no try can catch (see src/lib/steps.ts). So it is only loaded once
 * the Nitro runtime and HealthKit's objects are known to be in this build.
 *
 * HealthKit never says whether reading was allowed (a refusal looks like no
 * data), so a read just finds nothing. Saving is checked per type first:
 * HealthKit refuses a type it was never asked about.
 */
import { Platform, TurboModuleRegistry } from 'react-native';

import { HK_SESSION_KEY, healthKitWorkout, massToKg, type HealthSession, type WeightSample } from '@/domain/healthSync';

type HealthKit = typeof import('@kingstinct/react-native-healthkit');

const WORKOUT = 'HKWorkoutTypeIdentifier' as const;
const DISTANCE = 'HKQuantityTypeIdentifierDistanceWalkingRunning' as const;
const ENERGY = 'HKQuantityTypeIdentifierActiveEnergyBurned' as const;
const BODY_MASS = 'HKQuantityTypeIdentifierBodyMass' as const;

/** HKAuthorizationStatus.sharingAuthorized. */
const SHARING_AUTHORIZED = 2;
/** AuthorizationRequestStatus.unnecessary: everything asked for has been asked. */
const REQUEST_UNNECESSARY = 2;
/** ComparisonPredicateOperator.equalTo. */
const EQUAL_TO = 4;

/** The native objects the calls below use. */
const HYBRID_OBJECTS = ['CoreModule', 'WorkoutsModule', 'QuantityTypeModule'];

let healthKit: HealthKit | null | undefined;

function load(): HealthKit | null {
  if (healthKit !== undefined) return healthKit;
  healthKit = null;
  if (Platform.OS !== 'ios' || TurboModuleRegistry.get('NitroModules') == null) return healthKit;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { NitroModules } = require('react-native-nitro-modules') as typeof import('react-native-nitro-modules');
    if (HYBRID_OBJECTS.every((name) => NitroModules.hasHybridObject(name))) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      healthKit = require('@kingstinct/react-native-healthkit') as HealthKit;
    }
  } catch {
    healthKit = null;
  }
  return healthKit;
}

/** Whether this build has HealthKit's native code. */
export function healthKitInBuild(): boolean {
  return load() != null;
}

/** Whether this device keeps health data (an iPad without the Health app doesn't). */
export async function healthKitAvailable(): Promise<boolean> {
  const hk = load();
  if (!hk) return false;
  try {
    return await hk.isHealthDataAvailableAsync();
  } catch {
    return false;
  }
}

/**
 * Shows Health's own sheet for what's asked. HealthKit shows it once per
 * type; after that the person changes it in the Health app, and this
 * returns straight away. True when the sheet was dealt with, whatever the answers.
 */
export async function requestHealthKit(parts: { write: boolean; weight: boolean }): Promise<boolean> {
  const hk = load();
  if (!hk) return false;
  try {
    return await hk.requestAuthorization({
      toShare: parts.write ? [WORKOUT, DISTANCE, ENERGY] : [],
      toRead: parts.weight ? [BODY_MASS] : [],
    });
  } catch {
    return false;
  }
}

export interface HealthKitWriteAccess {
  workout: boolean;
  distance: boolean;
  energy: boolean;
}

/** Which types the app may save. Health says this much (unlike reading). */
export function healthKitWriteAccess(): HealthKitWriteAccess {
  const hk = load();
  const can = (type: typeof WORKOUT | typeof DISTANCE | typeof ENERGY) => {
    try {
      return hk != null && hk.authorizationStatusFor(type) === SHARING_AUTHORIZED;
    } catch {
      return false;
    }
  };
  return { workout: can(WORKOUT), distance: can(DISTANCE), energy: can(ENERGY) };
}

/** Whether body weight has been asked for, so reading it can't hit a type never requested. */
export async function healthKitWeightAsked(): Promise<boolean> {
  const hk = load();
  if (!hk) return false;
  try {
    return (await hk.getRequestStatusForAuthorization({ toRead: [BODY_MASS] })) === REQUEST_UNNECESSARY;
  } catch {
    return false;
  }
}

/**
 * Saves a session as a workout, with its distance and active energy as
 * samples (what Health adds to the day's totals) where allowed. Throws if
 * Health refuses, so the sync tries again next time. Returns the workout's id.
 */
export async function writeHealthKitSession(s: HealthSession): Promise<string[]> {
  const hk = load();
  if (!hk) throw new Error('Apple Health isn’t in this build.');
  const access = healthKitWriteAccess();
  if (!access.workout) throw new Error('Saving workouts to Apple Health isn’t allowed.');
  const w = healthKitWorkout(s, access);
  const workout = await hk.saveWorkoutSample(
    w.activityType,
    w.quantities.map((q) => ({ quantityType: q.type, unit: q.unit, quantity: q.value, startDate: w.start, endDate: w.end })),
    w.start,
    w.end,
    undefined,
    w.metadata,
  );
  const id = workout.uuid;
  try {
    workout.dispose();
  } catch {
    // Collected later instead.
  }
  return [id];
}

/**
 * Takes out everything the app wrote for a session: the workout and its
 * samples, found by the session id in their metadata (so it works after a
 * reinstall too). Health only lets an app delete what it saved itself.
 */
export async function removeHealthKitSession(sessionId: string): Promise<void> {
  const hk = load();
  if (!hk) throw new Error('Apple Health isn’t in this build.');
  const access = healthKitWriteAccess();
  if (!access.workout) throw new Error('Saving workouts to Apple Health isn’t allowed.');
  const filter = { metadata: { withMetadataKey: HK_SESSION_KEY, operatorType: EQUAL_TO, value: sessionId } };
  const remove = async (type: typeof WORKOUT | typeof DISTANCE | typeof ENERGY) => {
    try {
      await hk.deleteObjects(type, filter);
    } catch (e) {
      // Nothing to delete (a session never written) can come back as HealthKit's
      // "no data" error rather than a count of 0; that is the outcome wanted.
      if (!isNoDataError(e)) throw e;
    }
  };
  // Samples first: the workout is what marks the session as written.
  if (access.distance) await remove(DISTANCE);
  if (access.energy) await remove(ENERGY);
  await remove(WORKOUT);
}

/** HKError.errorNoData (code 11), as it reaches JavaScript through Nitro. */
export function isNoDataError(e: unknown): boolean {
  const message = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  return /no data available|errorNoData|healthkit code[ =]11\b|Code=11\b/i.test(message);
}

/** Body weight readings between two times, from every source. Empty when nothing can be read. */
export async function readHealthKitWeights(from: Date, to: Date): Promise<WeightSample[]> {
  const hk = load();
  if (!hk || !(await healthKitWeightAsked())) return [];
  try {
    const samples = await hk.queryQuantitySamples(BODY_MASS, {
      limit: 0,
      unit: 'kg',
      ascending: true,
      filter: { date: { startDate: from, endDate: to } },
    });
    const out: WeightSample[] = [];
    for (const s of samples) {
      const kg = massToKg(s.quantity, s.unit);
      if (kg != null) out.push({ at: new Date(s.startDate).getTime(), kg });
    }
    return out;
  } catch {
    return [];
  }
}

/** For tests: forget what was loaded. */
export function resetHealthKitForTests(): void {
  healthKit = undefined;
}
