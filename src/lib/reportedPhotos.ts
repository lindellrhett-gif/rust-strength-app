import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';

/**
 * Workouts whose photo you reported, kept on the phone so a reported photo
 * never shows again here, whatever an older copy of the feed in the cache
 * says (a reaction rolled back after a failure, say). The server already
 * hides them from you (photo_hides, 0055); this is the phone's own backstop.
 * Per account. Until the account's list has been read, `ready` is false and
 * feed photos stay hidden, so a cached photo can't flash up at launch.
 */
const key = (userId: string) => `reported-photos:${userId}`;
/** Enough for anyone; the oldest go first. */
const MAX = 500;

export interface ReportedPhotos {
  ready: boolean;
  ids: ReadonlySet<string>;
}

const EMPTY: ReportedPhotos = { ready: false, ids: new Set() };

/** The account shown now (undefined until the first load), and its list. */
let owner: string | null | undefined = undefined;
let state: ReportedPhotos = EMPTY;
/** Reported here before the saved list was read; added after it, in order. */
let early: string[] = [];
let loading: Promise<void> = Promise.resolve();
/** Writes one at a time, so a later save never lands under an earlier one. */
let saving: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

function publish(next: ReportedPhotos): void {
  state = next;
  for (const listener of listeners) listener();
}

async function readSaved(userId: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(key(userId));
    const ids = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** Older saved ids first, then newer ones, without repeats, keeping the newest MAX. */
function merge(older: readonly string[], newer: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of [...older, ...newer]) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out.slice(-MAX);
}

/** Loads the account's list. Called when the account is known; a different account starts again. */
export function loadReportedPhotos(userId: string | null): Promise<void> {
  if (owner === userId) return loading;
  owner = userId;
  early = [];
  if (!userId) {
    publish({ ready: true, ids: new Set() });
    loading = Promise.resolve();
    return loading;
  }
  publish(EMPTY);
  loading = (async () => {
    // Reports still being saved land first, so switching accounts and back
    // can't read the list from before them.
    await saving;
    const saved = await readSaved(userId);
    if (owner !== userId) return;
    publish({ ready: true, ids: new Set(merge(saved, early)) });
    early = [];
  })();
  return loading;
}

/** Notes a reported workout photo, at once and on the phone, for that account only. */
export async function markPhotoReported(userId: string, workoutId: string): Promise<void> {
  if (owner === userId) {
    if (state.ready) {
      publish({ ready: true, ids: new Set(merge([...state.ids], [workoutId])) });
    } else {
      early.push(workoutId);
    }
  }
  // Saved from what's on disk, whichever account is shown now.
  const job = saving.then(async () => {
    const saved = await readSaved(userId);
    try {
      await AsyncStorage.setItem(key(userId), JSON.stringify(merge(saved, [workoutId])));
    } catch {
      // Kept for this session; the server still hides it.
    }
  });
  saving = job.catch(() => undefined);
  await job;
}

/** The list as it stands, for the account shown now. */
export function getReportedPhotos(): ReportedPhotos {
  return state;
}

/** Whether a workout's photo was reported here. */
export function isPhotoReported(workoutId: string): boolean {
  return state.ids.has(workoutId);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The signed-in account's reported workouts, re-rendering when one is added or the list loads. */
export function useReportedPhotos(userId: string | null): ReportedPhotos {
  useEffect(() => {
    void loadReportedPhotos(userId);
  }, [userId]);
  const current = useSyncExternalStore(subscribe, getReportedPhotos);
  // Another account's list, before the effect above has switched it.
  return owner === userId ? current : EMPTY;
}

/** For tests: forget everything held in memory. */
export function resetReportedPhotosForTests(): void {
  owner = undefined;
  state = EMPTY;
  early = [];
  loading = Promise.resolve();
  saving = Promise.resolve();
}
