import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';

/**
 * Workouts whose photo you reported, kept on the phone so a reported photo
 * never shows again here, whatever an older copy of the feed in the cache
 * says (a reaction rolled back after a failure, say). The server already
 * hides them from you (photo_hides, 0054); this is the phone's own backstop.
 * Per account.
 */
const key = (userId: string) => `reported-photos:${userId}`;
/** Enough for anyone; the oldest go first. */
const MAX = 500;

let owner: string | null = null;
let reported: ReadonlySet<string> = new Set();
/** The account's saved list being read, so a report made meanwhile waits for it. */
let loading: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

function publish(next: ReadonlySet<string>): void {
  reported = next;
  for (const listener of listeners) listener();
}

/** Loads the account's list. Called when the account is known; a different account starts empty. */
export function loadReportedPhotos(userId: string | null): Promise<void> {
  if (owner === userId) return loading;
  owner = userId;
  publish(new Set());
  if (!userId) return (loading = Promise.resolve());
  loading = (async () => {
    try {
      const raw = await AsyncStorage.getItem(key(userId));
      const ids = raw ? (JSON.parse(raw) as unknown) : [];
      if (owner === userId && Array.isArray(ids)) {
        publish(new Set([...reported, ...ids.filter((id): id is string => typeof id === 'string')]));
      }
    } catch {
      // The server still hides them.
    }
  })();
  return loading;
}

/** Notes a reported workout photo, at once and on the phone. */
export async function markPhotoReported(userId: string, workoutId: string): Promise<void> {
  // Shown hidden at once, then saved once the saved list has been read, so
  // saving never writes over it.
  if (owner === userId && !reported.has(workoutId)) publish(new Set([...reported, workoutId]));
  await loadReportedPhotos(userId);
  if (owner !== userId) return;
  if (!reported.has(workoutId)) publish(new Set([...reported, workoutId]));
  const next = [...reported].slice(-MAX);
  publish(new Set(next));
  try {
    await AsyncStorage.setItem(key(userId), JSON.stringify(next));
  } catch {
    // Kept for this session; the server still hides it.
  }
}

/** Whether a workout's photo was reported here. */
export function isPhotoReported(workoutId: string): boolean {
  return reported.has(workoutId);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The signed-in account's reported workouts, re-rendering when one is added. */
export function useReportedPhotos(userId: string | null): ReadonlySet<string> {
  useEffect(() => {
    void loadReportedPhotos(userId);
  }, [userId]);
  return useSyncExternalStore(subscribe, () => reported);
}
