import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
import { removePhotoFiles, sweepPhotoFiles } from './photoFiles';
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
 * Put a photo on a finished workout, replacing any there.
 *
 * Shrunk on the phone to 1600 px at 80% JPEG. Re-encoding it also leaves out
 * the location and camera details the original had. Waits for the workout's
 * own queued writes first, since the server only takes a photo for a workout
 * it knows is finished.
 */
export function useSetWorkoutPhoto() {
  const { userId } = useAuth();
  const client = useQueryClient();

  return useMutation({
    mutationFn: async ({ workoutId, photo }: { workoutId: string; photo: PickedPhoto }) => {
      if (!userId) throw new Error('Sign in again to add a photo.');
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

      const { data: replaced, error } = await supabase.rpc('rpc_set_workout_photo', {
        p_workout_id: workoutId,
        p_object_path: path,
        p_width: saved.width,
        p_height: saved.height,
      });
      if (error) {
        // Only the file just sent: the workout's current photo stays.
        await removePhotoFiles([path]);
        throw new Error('Couldn’t save the photo. Please try again.');
      }
      // The photo it replaced, and anything an earlier change left behind.
      await removePhotoFiles([replaced]);
      await sweepPhotoFiles(userId, workoutId, path);
    },
    onSettled: (_data, _error, { workoutId }) => refreshPhoto(client, workoutId),
  });
}

/** Take the photo off a workout and delete its file. */
export function useRemoveWorkoutPhoto() {
  const { userId } = useAuth();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (workoutId: string) => {
      const { data: removed, error } = await supabase.rpc('rpc_remove_workout_photo', {
        p_workout_id: workoutId,
      });
      if (error) throw error;
      await removePhotoFiles([removed]);
      if (userId) await sweepPhotoFiles(userId, workoutId);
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
 * Report the photo on a friend's workout. It comes off your feed straight
 * away, and the server keeps it hidden from you.
 */
export function useReportPhoto() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ workoutId, details }: { workoutId: string; details?: string }) => {
      const { error } = await supabase.rpc('rpc_report_workout_photo', {
        p_workout_id: workoutId,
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
      if (post.subjectType !== 'workout' || !post.photo) return;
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
                { workoutId: post.subjectId },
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
