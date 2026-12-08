import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

/**
 * Android can close the app while the camera or photo picker is open, to
 * free memory. The photo isn't lost (expo-image-picker keeps it for
 * getPendingResultAsync), but which workout it was for is. So the workout is
 * noted here just before the picker opens, and forgotten when it closes.
 * PendingPhotoRecovery picks it up if the app was restarted in between.
 * Android only: iOS keeps the app alive behind the picker.
 */
const KEY = 'workout-photo:pending-pick';
/** A note older than this is from some other time and is ignored. */
const FRESH_MS = 60 * 60_000;

export interface PendingPick {
  userId: string;
  workoutId: string;
  /** The photo, once recovered after a restart, kept until the person decides. */
  asset?: { uri: string; width: number; height: number };
}

export async function rememberPendingPick(pick: PendingPick): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ ...pick, at: Date.now() }));
  } catch {
    // Only the rare restart depends on it.
  }
}

export async function forgetPendingPick(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {
    // A stale note is ignored after an hour, and needs a pending photo too.
  }
}

/** Keeps the recovered photo with the note, so it survives the app closing again before the person decides. */
export async function keepRecoveredPhoto(pick: PendingPick, asset: NonNullable<PendingPick['asset']>): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const at = raw ? (JSON.parse(raw) as { at?: unknown }).at : undefined;
    await AsyncStorage.setItem(KEY, JSON.stringify({ ...pick, asset, at: typeof at === 'number' ? at : Date.now() }));
  } catch {
    // Then it's offered this once only.
  }
}

/** The note, if there's a fresh one. Left in place: forget it once it's been dealt with. */
export async function peekPendingPick(now = Date.now()): Promise<PendingPick | null> {
  if (Platform.OS !== 'android') return null;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const { userId, workoutId, at, asset } = JSON.parse(raw) as Partial<PendingPick & { at: number }>;
    const fresh =
      typeof userId === 'string' && typeof workoutId === 'string' && typeof at === 'number' &&
      now - at >= 0 && now - at < FRESH_MS;
    if (!fresh) {
      await AsyncStorage.removeItem(KEY);
      return null;
    }
    const kept =
      asset && typeof asset.uri === 'string' && typeof asset.width === 'number' && typeof asset.height === 'number'
        ? { uri: asset.uri, width: asset.width, height: asset.height }
        : undefined;
    return kept ? { userId, workoutId, asset: kept } : { userId, workoutId };
  } catch {
    return null;
  }
}
