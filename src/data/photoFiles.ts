import { PHOTO_BUCKET } from '@/domain/workoutPhoto';
import { supabase } from '@/lib/supabase';

/**
 * Deleting workout photo files (0054). Files can only be deleted through
 * Storage, not by the database, so the app deletes a file once the server
 * says nothing points at it. A failed delete (no signal, or a file held for
 * an open report) is left for the photo-cleanup function, which deletes
 * files nothing has used for a day. Until then nobody but the owner can
 * read it, since no row points at it.
 */
/** Deletes these files, ignoring failures (photo-cleanup gets them later). */
export async function removePhotoFiles(paths: (string | null | undefined)[]): Promise<void> {
  const real = paths.filter((p): p is string => !!p);
  if (real.length === 0) return;
  await supabase.storage
    .from(PHOTO_BUCKET)
    .remove(real)
    .catch(() => undefined);
}

/** The file of a workout's photo, looked up before the workout is deleted. */
export async function photoFileOf(workoutId: string): Promise<string | null> {
  const { data } = await supabase
    .from('workout_photos')
    .select('object_path')
    .eq('workout_id', workoutId)
    .maybeSingle();
  return data?.object_path ?? null;
}
