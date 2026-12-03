/**
 * Asks for an App Store rating at a good moment (src/domain/ratingPrompt.ts
 * has the rules). The history lives on this phone only, in AsyncStorage, and
 * nothing about it leaves the device; Apple shows its own sheet.
 *
 * Every call fails soft: no native module (an older build, Expo Go, tests),
 * a store that can't take a review, or unreadable storage all mean no prompt.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';

import { NO_HISTORY, shouldAskForRating, type RatingHistory, type RatingMoment } from '@/domain/ratingPrompt';

const KEY = 'rating-prompt-v1';
/** Long enough for the summary to show first, so the ask follows the good news. */
const DELAY_MS = 1500;

async function readHistory(): Promise<RatingHistory> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? { ...NO_HISTORY, ...(JSON.parse(raw) as Partial<RatingHistory>) } : NO_HISTORY;
  } catch {
    return NO_HISTORY;
  }
}

async function writeHistory(history: RatingHistory): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(history));
  } catch {
    // A prompt that can't be remembered just waits for the next moment.
  }
}

/** Notes when this phone first used the app, so nobody is asked in their first days. */
export async function noteAppOpened(now: number = Date.now()): Promise<void> {
  const history = await readHistory();
  if (history.firstSeenAt == null) await writeHistory({ ...history, firstSeenAt: now });
}

function loadStoreReview(): typeof import('expo-store-review') | null {
  if (requireOptionalNativeModule('ExpoStoreReview') == null) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-store-review') as typeof import('expo-store-review');
}

/**
 * Called when a session is finished. Asks, after a short pause, only if the
 * moment and the history allow it. Returns whether it asked.
 */
export async function maybeAskForRating(moment: RatingMoment, now: number = Date.now()): Promise<boolean> {
  const appVersion = Constants.expoConfig?.version ?? 'unknown';
  const history = await readHistory();
  if (!shouldAskForRating({ moment, history, now, appVersion })) return false;

  const review = loadStoreReview();
  if (!review) return false;
  try {
    if (!(await review.isAvailableAsync()) || !(await review.hasAction())) return false;
  } catch {
    return false;
  }

  // Remembered before asking: Apple may show nothing, and we must not try again soon.
  await writeHistory({ ...history, lastAskedAt: now, askedVersion: appVersion });
  await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
  try {
    await review.requestReview();
  } catch {
    return false;
  }
  return true;
}
