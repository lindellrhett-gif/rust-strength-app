/**
 * Body measurements and private progress photos (migration 0065).
 *
 * Measurements work like weigh-ins: each save goes straight into the cache
 * and reaches the server whenever there's a connection, even after the app
 * was closed (mutationDefaults.ts). They're free for everyone.
 *
 * Progress photos are only ever seen by their owner: the bucket's policies
 * let nobody else read a file, and nothing here puts one on the feed or in
 * the coach. Adding one needs a connection, the 18+ answer and Pro (all
 * checked by the server too); seeing and deleting them never does.
 */

import { onlineManager, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useCallback } from 'react';
import { Alert } from 'react-native';

import {
  PROGRESS_PHOTO_BUCKET,
  isMeasurementKind,
  type Measurement,
  type MeasurementKind,
  type Pose,
  type ProgressPhoto,
} from '@/domain/bodyMeasurements';
import {
  PHOTO_LINK_SECONDS,
  PHOTO_MAX_BYTES,
  PHOTO_QUALITY,
  base64ToBytes,
  resizeTarget,
  uploadPath,
} from '@/domain/workoutPhoto';
import type { Profile } from '@/lib/database.types';
import { photosOfferedHere } from '@/lib/photosHere';
import { mk, ms, qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';

import { deleteMeasurementRow, saveMeasurementRows } from './mutationDefaults';
import { syncServerPro } from './subscription';
import { uploadRefused, type PickedPhoto } from './workoutPhotos';

// --- Measurements ----------------------------------------------------------------

/** Newest first. */
export function useMeasurements() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.measurements,
    enabled: !!userId,
    queryFn: async (): Promise<Measurement[]> => {
      const { data, error } = await supabase
        .from('body_measurements')
        .select('measured_on, kind, value')
        .order('measured_on', { ascending: false })
        .limit(5000);
      if (error) throw error;
      return (data ?? [])
        .filter((r) => isMeasurementKind(r.kind))
        .map((r) => ({ measuredOn: r.measured_on, kind: r.kind, value: Number(r.value) }));
    },
  });
}

const sameEntry = (a: Measurement, measuredOn: string, kind: MeasurementKind) =>
  a.measuredOn === measuredOn && a.kind === kind;

/** Save the day's values together, each replacing any earlier one of its kind that day. */
export function useSaveMeasurements() {
  const { userId } = useAuth();
  const client = useQueryClient();
  const mutation = useMutation({
    mutationKey: mk.saveMeasurement,
    scope: ms.body,
    mutationFn: saveMeasurementRows,
    onSettled: () => client.invalidateQueries({ queryKey: qk.measurements }),
  });

  const save = useCallback(
    (measuredOn: string, values: readonly { kind: MeasurementKind; value: number }[]) => {
      if (!userId || values.length === 0) return;
      client.setQueryData<Measurement[]>(qk.measurements, (current) =>
        current &&
        [
          ...values.map((v) => ({ measuredOn, kind: v.kind, value: v.value })),
          ...current.filter((m) => !values.some((v) => sameEntry(m, measuredOn, v.kind))),
        ].sort((a, b) => b.measuredOn.localeCompare(a.measuredOn)));
      // One write for the day, so a refetch after it can't drop values still on their way.
      mutation.mutate(values.map((v) => ({ user_id: userId, measured_on: measuredOn, kind: v.kind, value: v.value })));
    },
    [userId, client, mutation],
  );

  return { save, error: mutation.error };
}

export function useDeleteMeasurement() {
  const { userId } = useAuth();
  const client = useQueryClient();
  const mutation = useMutation({
    mutationKey: mk.deleteMeasurement,
    scope: ms.body,
    mutationFn: deleteMeasurementRow,
    onSettled: () => client.invalidateQueries({ queryKey: qk.measurements }),
  });

  const remove = useCallback(
    (m: Measurement) => {
      if (!userId) return;
      client.setQueryData<Measurement[]>(qk.measurements, (current) =>
        current?.filter((c) => !sameEntry(c, m.measuredOn, m.kind)),
      );
      mutation.mutate({ userId, measuredOn: m.measuredOn, kind: m.kind });
    },
    [userId, client, mutation],
  );

  return { remove, error: mutation.error };
}

// --- Progress photos ----------------------------------------------------------------

/** Your progress photos, newest first, with links that last an hour. */
export function useProgressPhotos() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.progressPhotos,
    enabled: !!userId,
    // Links last an hour; refetching well inside that keeps them valid.
    staleTime: 10 * 60_000,
    refetchInterval: 30 * 60_000,
    queryFn: async (): Promise<ProgressPhoto[]> => {
      const { data, error } = await supabase
        .from('progress_photos')
        .select('id, taken_on, pose, object_path, width, height')
        .order('taken_on', { ascending: false })
        .limit(2000);
      if (error) throw error;
      const rows = data ?? [];
      if (rows.length === 0) return [];
      const { data: links, error: linkError } = await supabase.storage
        .from(PROGRESS_PHOTO_BUCKET)
        .createSignedUrls(
          rows.map((r) => r.object_path),
          PHOTO_LINK_SECONDS,
        );
      if (linkError) throw linkError;
      const urlFor = new Map((links ?? []).filter((l) => l.signedUrl && !l.error).map((l) => [l.path, l.signedUrl]));
      return rows.map((r) => ({
        id: r.id,
        takenOn: r.taken_on,
        pose: r.pose,
        path: r.object_path,
        width: r.width,
        height: r.height,
        url: urlFor.get(r.object_path) ?? null,
      }));
    },
  });
}

/** Whether you have any progress photos, without making links: for the way in where photos aren't offered. */
export function useHasProgressPhotos(enabled: boolean) {
  const { userId } = useAuth();
  return useQuery({
    queryKey: [...qk.progressPhotos, 'any'],
    enabled: enabled && !!userId,
    queryFn: async (): Promise<boolean> => {
      const { count, error } = await supabase.from('progress_photos').select('id', { count: 'exact', head: true });
      if (error) throw error;
      return (count ?? 0) > 0;
    },
  });
}

export const PROGRESS_PHOTO_OFFLINE = 'You’re offline. Try again once you have a connection.';
const PHOTOS_NOT_HERE = 'Progress photos aren’t available here yet.';
const UPLOAD_FAILED = 'Couldn’t upload the photo. Check your connection and try again.';
const UPLOAD_REFUSED =
  'Couldn’t upload the photo. Adding progress photos needs Rust Strength Pro: if you just got it, try again in a minute. If this keeps happening, update the app.';
const SAVE_FAILED = 'Couldn’t save the photo. Please try again.';

/** Photo changes aren't queued: the picture isn't kept on the phone to send later. */
function requireOnline(): void {
  if (!onlineManager.isOnline()) throw new Error(PROGRESS_PHOTO_OFFLINE);
}

/**
 * Deletes a copy of a body photo the camera, picker or resizing left in the
 * app's cache folder, so it isn't kept on the phone. Only ever a file there:
 * never anything in the person's photo library.
 */
export function forgetLocalPhoto(uri: string | null | undefined): void {
  if (!uri) return;
  try {
    if (!uri.startsWith('file://') || !uri.startsWith(Paths.cache.uri)) return;
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Not ours to delete, or already gone.
  }
}

/** Deletes files from your folder. A failure is left to photo-cleanup (0065). */
async function removeFiles(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await supabase.storage
    .from(PROGRESS_PHOTO_BUCKET)
    .remove(paths)
    .then(
      () => undefined,
      () => undefined,
    );
}

/**
 * Adds a progress photo for a day and pose, replacing the one there.
 *
 * Shrunk on the phone to 1600 px at 80% JPEG, like workout photos, which
 * also leaves out the location and camera details. Uploaded to your folder
 * of the private bucket, then saved on the day (rpc_save_progress_photo).
 * The replaced file, or this one if saving fails, is deleted straight away.
 */
export async function addProgressPhoto(
  userId: string,
  takenOn: string,
  pose: Pose,
  photo: PickedPhoto,
): Promise<void> {
  if (!photosOfferedHere()) throw new Error(PHOTOS_NOT_HERE);
  requireOnline();

  const target = resizeTarget(photo.width, photo.height);
  const context = ImageManipulator.manipulate(photo.uri);
  if (target.width !== photo.width || target.height !== photo.height) {
    context.resize({ width: target.width, height: target.height });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_QUALITY, base64: true });
  // The bytes are in memory now; the resized file isn't needed.
  forgetLocalPhoto(saved.uri);
  if (!saved.base64) throw new Error('Couldn’t read that photo. Try another one.');
  const bytes = base64ToBytes(saved.base64);
  if (bytes.byteLength > PHOTO_MAX_BYTES) throw new Error('That photo is too big to send. Try another one.');

  const path = uploadPath(userId, randomUUID());
  const send = () =>
    supabase.storage.from(PROGRESS_PHOTO_BUCKET).upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
  let upload = await send();
  if (upload.error && uploadRefused(upload.error)) {
    // The server's copy of Pro can be a few seconds behind a purchase.
    const synced = await syncServerPro().then(
      () => true,
      () => false,
    );
    if (synced) upload = await send();
  }
  if (upload.error) throw new Error(uploadRefused(upload.error) ? UPLOAD_REFUSED : UPLOAD_FAILED);

  const { data, error } = await supabase.rpc('rpc_save_progress_photo', {
    p_taken_on: takenOn,
    p_pose: pose,
    p_object_path: path,
    p_width: saved.width,
    p_height: saved.height,
  });
  if (error) {
    // The save may have landed with only its answer lost: delete the file
    // only once we know no photo points at it. If we can't tell, cleanup
    // deletes it in a day if nothing does.
    const { data: rows, error: lookError } = await supabase
      .from('progress_photos')
      .select('id')
      .eq('object_path', path)
      .limit(1);
    if (!lookError && (rows ?? []).length > 0) return;
    if (!lookError) await removeFiles([path]);
    throw new Error(SAVE_FAILED);
  }
  if (typeof data === 'string' && data) await removeFiles([data]);
}

export function useAddProgressPhoto() {
  const { userId } = useAuth();
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async ({ takenOn, pose, photo }: { takenOn: string; pose: Pose; photo: PickedPhoto }) => {
      if (!userId) throw new Error('Sign in again to add a photo.');
      await addProgressPhoto(userId, takenOn, pose, photo);
    },
    onSettled: () => client.invalidateQueries({ queryKey: qk.progressPhotos }),
  });
}

/** Deletes the photo and then its file. A file that can't go now is deleted by the server within a day. */
export function useDeleteProgressPhoto() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (photo: ProgressPhoto) => {
      requireOnline();
      const { data, error } = await supabase.from('progress_photos').delete().eq('id', photo.id).select('object_path');
      if (error) throw error;
      await removeFiles((data ?? []).map((r) => r.object_path));
    },
    onMutate: async (photo) => {
      await client.cancelQueries({ queryKey: qk.progressPhotos });
      const previous = client.getQueryData<ProgressPhoto[]>(qk.progressPhotos);
      client.setQueryData<ProgressPhoto[]>(qk.progressPhotos, (current) => current?.filter((p) => p.id !== photo.id));
      return { previous };
    },
    onError: (_error, _photo, context) => {
      if (context?.previous) client.setQueryData(qk.progressPhotos, context.previous);
    },
    onSettled: () => client.invalidateQueries({ queryKey: qk.progressPhotos }),
  });
}

/**
 * Photos are for people 18 and over. Asks once, unless already answered
 * (here or for workout photos: the same answer), and records it on the
 * server, which refuses an upload without it.
 */
export function usePhotoAdultAnswer(): () => Promise<boolean> {
  const client = useQueryClient();
  return useCallback(async (): Promise<boolean> => {
    const profile = client.getQueryData<Profile>(qk.profile);
    if (profile?.photo_adult_at) return true;
    const adult = await new Promise<boolean>((resolve) =>
      Alert.alert(
        'Progress photos are for adults',
        'Only people 18 or older can add photos. Are you 18 or older?',
        [
          { text: 'I’m under 18', style: 'cancel', onPress: () => resolve(false) },
          { text: 'I’m 18 or older', onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      ),
    );
    if (!adult) {
      Alert.alert('Photos are for 18 and over', 'Measurements and everything else work the same.');
      return false;
    }
    const { data, error } = await supabase.rpc('rpc_confirm_photo_adult', { p_adult: true });
    if (error) throw new Error('Couldn’t save that. Check your connection and try again.');
    const at = data as string;
    client.setQueryData<Profile>(qk.profile, (p) => (p ? { ...p, photo_adult_at: p.photo_adult_at ?? at } : p));
    return true;
  }, [client]);
}

