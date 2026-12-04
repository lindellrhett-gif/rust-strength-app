import { PHOTO_BUCKET } from '@/domain/workoutPhoto';
import { supabase } from '@/lib/supabase';

/**
 * Deleting workout photo files (0054). Files can only be deleted through
 * Storage, not by the database, so the app does it after the row goes.
 *
 * A delete can fail: no signal, or the file is held because a report on it
 * is still open. So rather than deleting one known file, every change sweeps
 * all of that workout's files except the current one, and a file missed
 * once goes the next time the photo changes or the workout is deleted.
 * Until then it's visible to nobody but its owner, since no row points at it.
 */
export async function sweepPhotoFiles(
  userId: string,
  workoutId: string,
  keep: string | null = null,
): Promise<void> {
  const bucket = supabase.storage.from(PHOTO_BUCKET);
  try {
    const { data, error } = await bucket.list(userId, { search: `${workoutId}_`, limit: 100 });
    if (error) return;
    const stale = (data ?? [])
      .filter((f) => f.id && f.name.startsWith(`${workoutId}_`))
      .map((f) => `${userId}/${f.name}`)
      .filter((path) => path !== keep);
    if (stale.length > 0) await bucket.remove(stale);
  } catch {
    // Left for the next sweep.
  }
}

/** Deletes these files, ignoring failures (the sweep gets them later). */
export async function removePhotoFiles(paths: (string | null | undefined)[]): Promise<void> {
  const real = paths.filter((p): p is string => !!p);
  if (real.length === 0) return;
  await supabase.storage
    .from(PHOTO_BUCKET)
    .remove(real)
    .catch(() => undefined);
}
