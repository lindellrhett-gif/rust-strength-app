import { FunctionsHttpError } from '@supabase/supabase-js';
import { onlineManager, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useCallback } from 'react';
import { Alert } from 'react-native';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import {
  PHOTO_BUCKET,
  PHOTO_LINK_SECONDS,
  PHOTO_MAX_BYTES,
  PHOTO_QUALITY,
  base64ToBytes,
  photoPath,
  resizeTarget,
  withoutPhoto,
  type FeedPhoto,
} from '@/domain/workoutPhoto';
import type { FeedPost } from '@/domain/feed';
import { qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { removePhotoFiles } from './photoFiles';
import { settleQueuedWrites } from './workouts';

/**
 * Workout photos (migration 0054). One per finished workout, in a private
 * bucket. Who can read a file is decided by the bucket's policy, which asks
 * the feed's own visibility question, so nothing here widens it: a photo you
 * can't see simply doesn't come back.
 */

/** Photos for these workouts that you may see, with links to them. */
export async function fetchPhotos(workoutIds: string[]): Promise<Map<string, FeedPhoto>> {
  const out = new Map<string, FeedPhoto>();
  const ids = [...new Set(workoutIds)];
  if (ids.length === 0) return out;

  const { data, error } = await supabase
    .from('workout_photos')
    .select('workout_id, object_path, width, height')
    .in('workout_id', ids);
  if (error) throw error;
  const rows = data ?? [];
  if (rows.length === 0) return out;

  const { data: links, error: linkError } = await supabase.storage
    .from(PHOTO_BUCKET)
    .createSignedUrls(
      rows.map((r) => r.object_path),
      PHOTO_LINK_SECONDS,
    );
  if (linkError) throw linkError;
  const urlFor = new Map((links ?? []).filter((l) => l.signedUrl && !l.error).map((l) => [l.path, l.signedUrl]));

  for (const r of rows) {
    const url = urlFor.get(r.object_path);
    if (url) out.set(r.workout_id, { path: r.object_path, url, width: r.width, height: r.height });
  }
  return out;
}

/**
 * The same, but a failure leaves the posts without photos instead of
 * failing the whole feed: the photos are extra, the feed isn't.
 */
export async function fetchPhotosQuietly(workoutIds: string[]): Promise<Map<string, FeedPhoto>> {
  try {
    return await fetchPhotos(workoutIds);
  } catch {
    return new Map();
  }
}

/** The photo on one of your workouts, or null. */
export function useWorkoutPhoto(workoutId: string | undefined) {
  return useQuery({
    queryKey: qk.workoutPhoto(workoutId ?? 'none'),
    enabled: !!workoutId,
    // Links last an hour; refetching well inside that keeps one valid.
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<FeedPhoto | null> => {
      const photos = await fetchPhotos([workoutId!]);
      return photos.get(workoutId!) ?? null;
    },
  });
}

/** A picked photo, before it's shrunk and sent. */
export interface PickedPhoto {
  uri: string;
  width: number;
  height: number;
}

function refreshPhoto(client: ReturnType<typeof useQueryClient>, workoutId: string): void {
  void client.invalidateQueries({ queryKey: qk.workoutPhoto(workoutId) });
  void client.invalidateQueries({ queryKey: qk.feed });
}

/**
 * Photo changes need a connection. They aren't queued like sets: the photo
 * isn't kept on the phone, so a change made offline couldn't be finished
 * after the app restarts. So they never wait for a signal (networkMode
 * 'always'), and say so at once instead.
 */
function requireOnline(): void {
  if (!onlineManager.isOnline()) {
    throw new Error('You’re offline. Add the photo once you have a connection.');
  }
}

/** The file of your workout's photo as the server has it now, or null. */
async function currentPhotoPath(workoutId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('workout_photos')
    .select('object_path')
    .eq('workout_id', workoutId)
    .maybeSingle();
  if (error) throw error;
  return data?.object_path ?? null;
}

/** What the photo-check function answered. */
interface CheckAnswer {
  status: 'approved' | 'refused' | 'limit' | 'not_found' | 'failed' | 'error';
  message?: string;
  replaced?: string | null;
}

/**
 * Put a photo on a finished workout, replacing any there.
 *
 * Shrunk on the phone to 1600 px at 80% JPEG. Re-encoding it also leaves out
 * the location and camera details the original had. Waits for the workout's
 * own queued writes first, since the server only takes a photo for a workout
 * it knows is finished.
 *
 * The file is uploaded, then the photo-check function has Claude look at it
 * and, if it passes, puts it on the workout (0054). Nothing reaches the feed
 * any other way. A refused photo is deleted by the server and the workout
 * keeps the photo it had.
 *
 * Only the file the server says it replaced is deleted here. A file this
 * can't account for (an upload whose check failed, or one lost to a dropped
 * answer) is left for the photo-cleanup function, which deletes it once
 * nothing has pointed at it for a day.
 */
export async function setWorkoutPhoto(
  client: QueryClient,
  userId: string,
  workoutId: string,
  photo: PickedPhoto,
): Promise<void> {
  requireOnline();
  await settleQueuedWrites(client);

  const target = resizeTarget(photo.width, photo.height);
  const context = ImageManipulator.manipulate(photo.uri);
  if (target.width !== photo.width || target.height !== photo.height) {
    context.resize({ width: target.width, height: target.height });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_QUALITY, base64: true });
  if (!saved.base64) throw new Error('Couldn’t read that photo. Try another one.');
  const bytes = base64ToBytes(saved.base64);
  if (bytes.byteLength > PHOTO_MAX_BYTES) throw new Error('That photo is too big to send. Try another one.');

  const path = photoPath(userId, workoutId, randomUUID());
  const upload = await supabase.storage
    .from(PHOTO_BUCKET)
    .upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
  if (upload.error) throw new Error('Couldn’t upload the photo. Check your connection and try again.');

  const { data, error } = await supabase.functions.invoke('photo-check', {
    body: { workoutId, path, width: saved.width, height: saved.height },
  });
  let answer = data as CheckAnswer | null;
  let httpStatus = 200;
  if (error) {
    answer = null;
    if (error instanceof FunctionsHttpError) {
      const res = error.context as Response;
      httpStatus = res.status;
      answer = await res.json().catch(() => null);
    }
  }
  if (answer?.status === 'approved') {
    await removePhotoFiles([answer.replaced]);
    return;
  }
  // A clear no (refused, over the cap, not found, a bad request): say why.
  if (answer?.message && (answer.status !== 'error' || httpStatus < 500)) throw new Error(answer.message);
  // No answer, or a server error: the photo may have gone on with only the
  // answer lost. If the server has this photo, it worked; the file it
  // replaced is left for photo-cleanup, since there's no knowing which it was.
  const current = await currentPhotoPath(workoutId).catch(() => undefined);
  if (current === path) return;
  throw new Error(answer?.message ?? 'Couldn’t save the photo. Please try again.');
}

export function useSetWorkoutPhoto() {
  const { userId } = useAuth();
  const client = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ workoutId, photo }: { workoutId: string; photo: PickedPhoto }) => {
      if (!userId) throw new Error('Sign in again to add a photo.');
      await setWorkoutPhoto(client, userId, workoutId, photo);
    },
    onSettled: (_data, _error, { workoutId }) => refreshPhoto(client, workoutId),
  });
}

/** Take the photo off a workout and delete its file. */
export function useRemoveWorkoutPhoto() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async (workoutId: string) => {
      requireOnline();
      const { data: removed, error } = await supabase.rpc('rpc_remove_workout_photo', {
        p_workout_id: workoutId,
      });
      if (error) throw error;
      // Refused while a report on it is open; photo-cleanup gets it after.
      await removePhotoFiles([removed]);
    },
    // Gone from the card at once, and back if the remove fails.
    onMutate: async (workoutId) => {
      const key = qk.workoutPhoto(workoutId);
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<FeedPhoto | null>(key);
      client.setQueryData(key, null);
      return { previous };
    },
    onError: (_error, workoutId, context) => {
      if (context?.previous !== undefined) client.setQueryData(qk.workoutPhoto(workoutId), context.previous);
    },
    onSettled: (_data, _error, workoutId) => refreshPhoto(client, workoutId),
  });
}

/**
 * Report the photo on a friend's workout: the one you were shown, by its
 * file, even if it's been changed since. It comes off your feed straight
 * away, and the server keeps that workout's photos hidden from you.
 */
export function useReportPhoto() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ workoutId, path, details }: { workoutId: string; path: string; details?: string }) => {
      requireOnline();
      const { error } = await supabase.rpc('rpc_report_workout_photo', {
        p_workout_id: workoutId,
        p_object_path: path,
        p_details: details?.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: (_data, { workoutId }) => {
      for (const [key, posts] of client.getQueriesData<FeedPost[]>({ queryKey: qk.feed })) {
        if (Array.isArray(posts)) client.setQueryData<FeedPost[]>(key, withoutPhoto(posts, workoutId));
      }
      void client.invalidateQueries({ queryKey: qk.feed });
    },
  });
}

/**
 * Report photo, from a card: asks first, then reports it and says so. Block
 * stays on the person's profile, where it already is.
 */
export function useReportPhotoPrompt(): (post: FeedPost) => void {
  const report = useReportPhoto();
  const { mutate } = report;
  return useCallback(
    (post: FeedPost) => {
      const photo = post.photo;
      if (post.subjectType !== 'workout' || !photo) return;
      Alert.alert(
        'Report this photo?',
        'It’s hidden for you straight away and sent to us to review. To stop seeing this person altogether, block them from their profile.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Report',
            style: 'destructive',
            onPress: () =>
              mutate(
                { workoutId: post.subjectId, path: photo.path },
                {
                  onSuccess: () => Alert.alert('Report sent', 'Thanks. We review every report.'),
                  onError: (e) =>
                    Alert.alert('Couldn’t report the photo', e instanceof Error ? e.message : 'Please try again.'),
                },
              ),
          },
        ],
        { cancelable: true },
      );
    },
    [mutate],
  );
}
