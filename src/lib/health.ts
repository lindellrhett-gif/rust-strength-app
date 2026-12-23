/**
 * The phone's health store, whichever it is: Apple Health on iPhone
 * (src/lib/healthKit.ts), Health Connect on Android (src/lib/healthConnect.ts).
 * The screens and the sync only use this file. Everything fails soft: a build
 * without the native code, a phone without the store, or a refusal all come
 * back as "unavailable", false or nothing.
 */
import { Linking, Platform } from 'react-native';

import type { HealthSession, WeightSample } from '@/domain/healthSync';

import {
  healthConnectAccess,
  healthConnectInBuild,
  healthConnectStatus,
  healthConnectSteps,
  openHealthConnectSettings,
  readHealthConnectWeights,
  removeHealthConnectSession,
  requestHealthConnect,
  writeHealthConnectSession,
} from './healthConnect';
import {
  healthKitAvailable,
  healthKitInBuild,
  healthKitWeightAsked,
  healthKitWriteAccess,
  readHealthKitWeights,
  removeHealthKitSession,
  requestHealthKit,
  writeHealthKitSession,
} from './healthKit';

export type HealthStatus = 'available' | 'needs-update' | 'unavailable';

/** What the store is called on this phone, or null when this build can't reach one. */
export function healthStoreName(): 'Apple Health' | 'Health Connect' | null {
  if (Platform.OS === 'ios') return healthKitInBuild() ? 'Apple Health' : null;
  if (Platform.OS === 'android') return healthConnectInBuild() ? 'Health Connect' : null;
  return null;
}

export async function healthStatus(): Promise<HealthStatus> {
  if (Platform.OS === 'ios') return (await healthKitAvailable()) ? 'available' : 'unavailable';
  if (Platform.OS === 'android') return healthConnectStatus();
  return 'unavailable';
}

export interface HealthParts {
  write: boolean;
  weight: boolean;
  steps: boolean;
}

/**
 * Asks for what's switched on, and says what can be used afterwards. On
 * iPhone reading can't be checked (Health keeps a refusal private), so
 * weight counts as allowed once it has been asked; a refusal just reads nothing.
 */
export async function requestHealth(parts: HealthParts): Promise<HealthParts> {
  if (Platform.OS === 'ios') {
    await requestHealthKit({ write: parts.write, weight: parts.weight });
    return {
      write: healthKitWriteAccess().workout,
      weight: await healthKitWeightAsked(),
      steps: false,
    };
  }
  if (Platform.OS === 'android') {
    const a = await requestHealthConnect(parts);
    return { write: a.write, weight: a.weight, steps: a.steps };
  }
  return { write: false, weight: false, steps: false };
}

/** What can be used now, without asking. */
export async function healthAccess(): Promise<HealthParts> {
  if (Platform.OS === 'ios') {
    return { write: healthKitWriteAccess().workout, weight: await healthKitWeightAsked(), steps: false };
  }
  if (Platform.OS === 'android') {
    const a = await healthConnectAccess();
    return { write: a.write, weight: a.weight, steps: a.steps };
  }
  return { write: false, weight: false, steps: false };
}

/** Writes a session. Throws when the store refuses, so it's tried again later. */
export function writeHealthSession(s: HealthSession, version: number): Promise<string[]> {
  if (Platform.OS === 'ios') return writeHealthKitSession(s);
  if (Platform.OS === 'android') return writeHealthConnectSession(s, version);
  return Promise.reject(new Error('No health store on this platform.'));
}

/** Takes a session back out. Throws when the store refuses. */
export function removeHealthSession(sessionId: string): Promise<void> {
  if (Platform.OS === 'ios') return removeHealthKitSession(sessionId);
  if (Platform.OS === 'android') return removeHealthConnectSession(sessionId);
  return Promise.reject(new Error('No health store on this platform.'));
}

export function readHealthWeights(from: Date, to: Date): Promise<WeightSample[]> {
  if (Platform.OS === 'ios') return readHealthKitWeights(from, to);
  if (Platform.OS === 'android') return readHealthConnectWeights(from, to);
  return Promise.resolve([]);
}

/** Android only: steps from Health Connect. Null elsewhere. */
export function readHealthSteps(spans: readonly [number, number][]): Promise<number | null> {
  if (Platform.OS === 'android') return healthConnectSteps(spans);
  return Promise.resolve(null);
}

/**
 * Where permissions are changed: Health Connect's settings on Android; on
 * iPhone the Health app (Sharing > Apps > Rust Strength), or the app's
 * Settings page if Health can't be opened.
 */
export async function openHealthSettings(): Promise<void> {
  if (Platform.OS === 'android') {
    openHealthConnectSettings();
    return;
  }
  try {
    await Linking.openURL('x-apple-health://');
  } catch {
    await Linking.openSettings().catch(() => {});
  }
}

/** Google Play's page for Health Connect, for Android 9 to 13 when it's missing or out of date. */
export const HEALTH_CONNECT_PLAY_URL =
  'market://details?id=com.google.android.apps.healthdata&url=healthconnect%3A%2F%2Fonboarding';
