/**
 * Step counts from the iPhone's motion coprocessor: Core Motion's pedometer,
 * through expo-sensors. This is not HealthKit. The phone counts steps all day
 * on its own and keeps the last seven days, so the app asks for a span of
 * time and gets a number back; nothing runs in the background to do it.
 *
 * On Android the app reads no step sensor itself (ACTIVITY_RECOGNITION is
 * blocked in app.json). Steps there come from Health Connect, which the
 * phone's step counter, Google Fit, Samsung Health or a watch write to, once
 * the person turns on "Count steps with Health Connect" (Profile > Health
 * Connect) and allows it: today's steps and shared daily steps, not a run's
 * (runStepsDuring). Without that, Android has no steps, as before.
 *
 * Privacy: today's count is only ever shown on screen. The only step count
 * that leaves the phone is a run's total, saved with the run.
 *
 * Every call fails soft: no motion chip, no permission or an error all come
 * back as null, and the screens simply leave steps out. That includes an app
 * build from before step counting existed. expo-sensors demands its native
 * code the moment it is imported, and a module that fails to load after
 * startup is a fatal error in React Native, which no try can catch. So it is
 * only loaded once Expo confirms the native code is in this build.
 */
import { requireOptionalNativeModule } from 'expo';
import type { Pedometer as PedometerApi } from 'expo-sensors';
import { Platform } from 'react-native';

import { healthConnectSteps, healthConnectStepsAllowed, requestHealthConnect } from './healthConnect';
import { loadHealthSettings } from './healthSettings';
import { supabase } from './supabase';

export type StepAccess = 'granted' | 'denied' | 'undetermined' | 'unavailable';

let pedometer: typeof PedometerApi | null | undefined;

function loadPedometer(): typeof PedometerApi | null {
  if (pedometer === undefined) {
    pedometer =
      requireOptionalNativeModule('ExponentPedometer') != null
        ? // eslint-disable-next-line @typescript-eslint/no-require-imports
          (require('expo-sensors') as typeof import('expo-sensors')).Pedometer
        : null;
  }
  return pedometer;
}

async function available(): Promise<typeof PedometerApi | null> {
  const p = Platform.OS === 'ios' ? loadPedometer() : null;
  if (!p) return null;
  try {
    return (await p.isAvailableAsync()) ? p : null;
  } catch {
    return null;
  }
}

/** Android: whether the signed-in account counts steps with Health Connect. */
async function healthConnectStepsOn(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    return userId ? (await loadHealthSettings(userId)).readSteps : false;
  } catch {
    return false;
  }
}

export async function getStepAccess(): Promise<StepAccess> {
  if (Platform.OS === 'android') {
    if (!(await healthConnectStepsOn())) return 'unavailable';
    return (await healthConnectStepsAllowed()) ? 'granted' : 'denied';
  }
  const p = await available();
  if (!p) return 'unavailable';
  try {
    return (await p.getPermissionsAsync()).status;
  } catch {
    return 'unavailable';
  }
}

/** Shows the Motion & Fitness prompt if it hasn't been answered yet (Health Connect's on Android). */
export async function requestStepAccess(): Promise<StepAccess> {
  if (Platform.OS === 'android') {
    if (!(await healthConnectStepsOn())) return 'unavailable';
    return (await requestHealthConnect({ write: false, weight: false, steps: true })).steps ? 'granted' : 'denied';
  }
  const p = await available();
  if (!p) return 'unavailable';
  try {
    return (await p.requestPermissionsAsync()).status;
  } catch {
    return 'unavailable';
  }
}

/**
 * Steps taken across the given spans of time ([start, end] in epoch
 * milliseconds), or null when the phone can't say.
 */
export async function stepsDuring(spans: readonly [number, number][]): Promise<number | null> {
  if (spans.length === 0) return 0;
  if (Platform.OS === 'android') return (await healthConnectStepsOn()) ? healthConnectSteps(spans) : null;
  const p = Platform.OS === 'ios' ? loadPedometer() : null;
  if (!p) return null;
  try {
    let total = 0;
    for (const [start, end] of spans) {
      if (end <= start) continue;
      const { steps } = await p.getStepCountAsync(new Date(start), new Date(end));
      total += steps;
    }
    return total;
  } catch {
    return null;
  }
}

/**
 * Steps during a run, live and at the finish. iPhone only: on Android they'd
 * come from Health Connect, which other apps fill in batches, often minutes
 * late, so a run's total read as it ends would be short, and it is saved
 * with the run for good. Android runs have no steps, as before.
 */
export function runStepsDuring(spans: readonly [number, number][]): Promise<number | null> {
  return Platform.OS === 'ios' ? stepsDuring(spans) : Promise.resolve(null);
}

/** Like runStepsDuring, but gives up after `ms` so a slow answer never holds up a save. */
export function stepsDuringWithin(spans: readonly [number, number][], ms: number): Promise<number | null> {
  return Promise.race([
    runStepsDuring(spans),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}
