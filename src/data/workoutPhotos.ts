import { FunctionsHttpError } from '@supabase/supabase-js';
import { onlineManager, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { Alert } from 'react-native';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import {
  PHOTO_BUCKET,
  PHOTO_LINK_SECONDS,
  PHOTO_MAX_BYTES,
  PHOTO_QUALITY,
  PHOTO_UPLOAD_BUCKET,
  base64ToBytes,
  resizeTarget,
  uploadPath,
  withoutPhoto,
  type FeedPhoto,
} from '@/domain/workoutPhoto';
import type { FeedPost } from '@/domain/feed';
import type { Profile } from '@/lib/database.types';
import { qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { markPhotoReported } from '@/lib/reportedPhotos';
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
 * 'always'), and say so at once instead. They're never retried on their
 * own either (retry: false): a retry would send the same photo for another
 * check.
 */
function requireOnline(): void {
  if (!onlineManager.isOnline()) {
    throw new Error('You’re offline. Add the photo once you have a connection.');
  }
}

/** What the photo-check function answers (supabase/functions/photo-check). */
type CheckStatus = 'approved' | 'refused' | 'consent' | 'limit' | 'not_found' | 'failed' | 'error';
const CLEAR_ANSWERS: ReadonlySet<CheckStatus> = new Set(['refused', 'consent', 'limit', 'not_found', 'failed']);

/** Shown when the check said no but its message was lost with the answer. */
const REFUSED_FALLBACK =
  'This photo can’t be posted. Our automatic check found it may break the photo rules in our Terms.';
const SAVE_FAILED = 'Couldn’t save the photo. Please try again.';
const WORKOUT_GONE = 'That workout isn’t there any more, so the photo wasn’t added.';

/**
 * Put a photo on a finished workout, replacing any there.
 *
 * Shrunk on the phone to 1600 px at 80% JPEG. Re-encoding it also leaves out
 * the location and camera details the original had (the server strips any
 * left as well). Waits for the workout's own queued writes first, since the
 * server only takes a photo for a workout it knows is finished.
 *
 * The file is uploaded to the uploads bucket, then the photo-check function
 * has Claude look at it and, if it passes, publishes it and puts it on the
 * workout (0054). Nothing reaches the feed any other way. A refused photo
 * never shows, and the workout keeps the photo it had. The server deletes
 * every file nothing needs, so nothing is deleted here.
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

  const path = uploadPath(userId, randomUUID());
  const upload = await supabase.storage
    .from(PHOTO_UPLOAD_BUCKET)
    .upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
  if (upload.error) throw new Error('Couldn’t upload the photo. Check your connection and try again.');

  const { data, error } = await supabase.functions.invoke('photo-check', {
    body: { workoutId, uploadPath: path },
  });
  let status: CheckStatus | undefined = (data as { status?: CheckStatus } | null)?.status;
  let message: string | undefined = (data as { message?: string } | null)?.message;
  let httpStatus = error ? 0 : 200;
  if (error instanceof FunctionsHttpError) {
    const res = error.context as Response;
    httpStatus = res.status;
    const body = (await res.json().catch(() => null)) as { status?: CheckStatus; message?: string } | null;
    status = body?.status;
    message = body?.message;
  }

  if (httpStatus === 200 && status === 'approved') return;
  // A clear answer from the function itself: say why.
  if (status && CLEAR_ANSWERS.has(status) && httpStatus > 0 && message) throw new Error(message);
  if (httpStatus >= 400 && httpStatus < 500 && status === 'error' && message) throw new Error(message);

  // No answer, a server error, or something the function didn't say (a
  // gateway, say): the check may have finished with only its answer lost.
  // Ask the server how this upload's check went.
  const { data: verdict } = await supabase.rpc('rpc_photo_check_status', { p_upload_path: path });
  if (verdict === 'approved') return;
  if (verdict === 'refused') throw new Error(REFUSED_FALLBACK);
  if (verdict === 'gone') throw new Error(WORKOUT_GONE);
  throw new Error(SAVE_FAILED);
}

export function useSetWorkoutPhoto() {
  const { userId } = useAuth();
  const client = useQueryClient();

  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async ({ workoutId, photo }: { workoutId: string; photo: PickedPhoto }) => {
      if (!userId) throw new Error('Sign in again to add a photo.');
      await setWorkoutPhoto(client, userId, workoutId, photo);
    },
    onSettled: (_data, _error, { workoutId }) => refreshPhoto(client, workoutId),
  });
}

/** Take the photo off a workout. The server deletes its file within a couple of hours. */
export function useRemoveWorkoutPhoto() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (workoutId: string) => {
      requireOnline();
      const { error } = await supabase.rpc('rpc_remove_workout_photo', { p_workout_id: workoutId });
      if (error) throw error;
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
 * away and stays off on this phone, and the server keeps that workout's
 * photos hidden from you.
 */
export function useReportPhoto() {
  const { userId } = useAuth();
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async ({ workoutId, path, details }: { workoutId: string; path: string; details?: string }) => {
      requireOnline();
      const { error } = await supabase.rpc('rpc_report_workout_photo', {
        p_workout_id: workoutId,
        p_object_path: path,
        p_details: details?.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: async (_data, { workoutId }) => {
      if (userId) await markPhotoReported(userId, workoutId);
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

/** The words shown before the first photo, as Apple guideline 5.1.2 asks. Also in the Privacy Policy. */
export const PHOTO_CHECK_NOTICE =
  'Rust Strength sends each workout photo you add to Anthropic, an AI company, for an automatic safety check before it’s added to your workout. This happens even when workout sharing is off. Anthropic only uses it for the check. You can choose not to add photos.';

/**
 * Before the first photo: whether the person has agreed to the check, and
 * if not, asks them (Agree and continue, Privacy Policy, Cancel). Resolves
 * true once they've agreed, now or before. Recorded on the server, which
 * refuses a check without it.
 */
export function usePhotoCheckConsent(): () => Promise<boolean> {
  const client = useQueryClient();
  return useCallback(async () => {
    const profile = client.getQueryData<Profile>(qk.profile);
    if (profile?.photo_check_agreed_at) return true;
    const agreed = await new Promise<boolean>((resolve) => {
      Alert.alert(
        'Photos are checked by Anthropic',
        PHOTO_CHECK_NOTICE,
        [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          {
            text: 'Privacy Policy',
            onPress: () => {
              resolve(false);
              router.push('/legal/privacy');
            },
          },
          { text: 'Agree and continue', onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      );
    });
    if (!agreed) return false;
    const { data, error } = await supabase.rpc('rpc_agree_photo_check');
    if (error) throw new Error('Couldn’t save that. Check your connection and try again.');
    client.setQueryData<Profile>(qk.profile, (p) => (p ? { ...p, photo_check_agreed_at: data as string } : p));
    return true;
  }, [client]);
}
