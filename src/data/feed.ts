import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  buildFeed,
  isReactionId,
  toggleReaction,
  type FeedPost,
  type FeedRow,
  type ReactionId,
} from '@/domain/feed';
import type { FeedRpcRow } from '@/lib/database.types';
import { qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from './profile';
import { fetchPhotosQuietly } from './workoutPhotos';
import { attachPhotos } from '@/domain/workoutPhoto';
import { photosOfferedHere, usePhotosOfferedHere } from '@/lib/photosHere';

const PAGE_SIZE = 30;

/**
 * The friend feed.
 *
 * Everything about who may appear here is decided server-side by
 * `rpc_friend_feed` — accepted friendships, the author's sharing preference and
 * blocks in both directions. Nothing is filtered in the app, so a change to the
 * client cannot widen what is visible.
 */
export function useFriendFeed() {
  const { userId } = useAuth();
  const profile = useProfile();
  const unit = profile.data?.unit ?? 'lb';
  // In the key, so moving to where photos are offered fetches them.
  const photosHere = usePhotosOfferedHere();

  return useQuery({
    // 'posts' because the shape changed in 1.2: a post saved on the phone by an
    // older version, with no poster, must never be read as a new one.
    queryKey: [...qk.feed, 'posts', unit, photosHere],
    enabled: !!userId,
    // A feed that never refreshes feels dead; a feed that refreshes constantly
    // burns the user's data plan for very little.
    staleTime: 60_000,
    queryFn: async (): Promise<FeedPost[]> => {
      const { data, error } = await supabase.rpc('rpc_friend_feed', { p_limit: PAGE_SIZE });
      if (error) throw error;
      return withPhotos(buildFeed((data ?? []).map(toFeedRow), unit));
    },
  });
}

/** Most the feed function returns at once; only used while 0035 isn't applied. */
const FEED_MAX = 100;

/**
 * One friend's sessions, for the grid on their profile. One page and no more:
 * there's no endless scrolling here, as there's none in the feed.
 *
 * Under the feed's query key, so a reaction updates both. From migration 0035
 * they come through rpc_friend_posts, by the same rules as the feed. Until that
 * is on the database the function doesn't exist, so the feed stands in.
 */
export function useFriendPosts(target: string | undefined) {
  const profile = useProfile();
  const unit = profile.data?.unit ?? 'lb';
  const photosHere = usePhotosOfferedHere();

  return useQuery({
    queryKey: [...qk.feed, 'author', target ?? 'none', unit, photosHere],
    enabled: !!target,
    staleTime: 60_000,
    queryFn: async (): Promise<FeedPost[]> => {
      const posts = await supabase.rpc('rpc_friend_posts', { target: target!, p_limit: PAGE_SIZE });
      if (!posts.error) return withPhotos(buildFeed((posts.data ?? []).map(toFeedRow), unit));
      // PGRST202: no such function (yet). Anything else is a real failure.
      if (posts.error.code !== 'PGRST202') throw posts.error;

      const feed = await supabase.rpc('rpc_friend_feed', { p_limit: FEED_MAX });
      if (feed.error) throw feed.error;
      const theirs = (feed.data ?? []).filter((r) => r.user_id === target).slice(0, PAGE_SIZE);
      return withPhotos(buildFeed(theirs.map(toFeedRow), unit));
    },
  });
}

/**
 * The workouts' photos on their posts (0055). The server decides which
 * photos come back, by the same rule as the feed; a failure just leaves them off.
 * Where photos are held back (src/domain/photoRegions.ts) none are fetched.
 */
async function withPhotos(posts: FeedPost[]): Promise<FeedPost[]> {
  if (!photosOfferedHere()) return posts;
  const workoutIds = posts.filter((p) => p.subjectType === 'workout').map((p) => p.subjectId);
  return attachPhotos(posts, await fetchPhotosQuietly(workoutIds));
}

/** One row as the database returns it, in the app's words. */
function toFeedRow(r: FeedRpcRow): FeedRow {
  return {
    subjectType: r.subject_type,
    subjectId: r.subject_id,
    userId: r.user_id,
    username: r.username,
    displayName: r.display_name,
    occurredAt: r.occurred_at,
    name: r.name,
    durationSeconds: Number(r.duration_seconds) || 0,
    volume: Number(r.volume) || 0,
    totalSets: Number(r.total_sets) || 0,
    totalReps: Number(r.total_reps) || 0,
    exerciseNames: r.exercise_names ?? [],
    recordCount: Number(r.record_count) || 0,
    badgeIds: r.badge_ids ?? [],
    activityKind: r.activity_kind,
    distance: r.distance == null ? null : Number(r.distance),
    distanceUnit: r.distance_unit,
    reactionCounts: normaliseCounts(r.reaction_counts),
    myReaction: r.my_reaction && isReactionId(r.my_reaction) ? r.my_reaction : null,
    routePreview: r.route_preview ?? null,
    featuredTrophies: r.featured_trophies ?? [],
    authorUnit: r.unit === 'kg' || r.unit === 'lb' ? r.unit : null,
  };
}

/** jsonb arrives as a plain object; drop anything this build does not know. */
function normaliseCounts(raw: Record<string, number> | null): Partial<Record<ReactionId, number>> {
  const out: Partial<Record<ReactionId, number>> = {};
  for (const [key, value] of Object.entries(raw ?? {})) {
    if (isReactionId(key)) out[key] = Number(value) || 0;
  }
  return out;
}

export interface ReactInput {
  post: FeedPost;
  reaction: ReactionId;
}

/**
 * Add, change or clear your reaction to a post.
 *
 * The cache is updated straight away so the tap feels instant, and rolled back
 * if the write fails. One row per person per post is enforced by a unique index,
 * so the upsert cannot stack reactions even if a double tap races.
 */
export function useReact() {
  const { userId } = useAuth();
  const client = useQueryClient();

  return useMutation({
    mutationFn: async ({ post, reaction }: ReactInput) => {
      const clearing = post.myReaction === reaction;

      if (clearing) {
        const { error } = await supabase
          .from('feed_reactions')
          .delete()
          .eq('subject_type', post.subjectType)
          .eq('subject_id', post.subjectId)
          .eq('user_id', userId!);
        if (error) throw error;
        return;
      }

      const { error } = await supabase.from('feed_reactions').upsert(
        {
          subject_type: post.subjectType,
          subject_id: post.subjectId,
          user_id: userId!,
          reaction,
        },
        { onConflict: 'subject_type,subject_id,user_id' },
      );
      if (error) throw error;
    },

    onMutate: async ({ post, reaction }) => {
      await client.cancelQueries({ queryKey: qk.feed });
      const snapshots = client.getQueriesData<FeedPost[]>({ queryKey: qk.feed });

      for (const [key, posts] of snapshots) {
        if (!posts) continue;
        client.setQueryData<FeedPost[]>(
          key,
          posts.map((p) => (p.key === post.key ? toggleReaction(p, reaction) : p)),
        );
      }

      return { snapshots };
    },

    // Puts back only this post's reactions. Anything else that changed
    // meanwhile stays as it is now: a photo reported since, say, doesn't
    // come back.
    onError: (_error, { post }, context) => {
      for (const [key, before] of context?.snapshots ?? []) {
        const old = before?.find((p) => p.key === post.key);
        if (!old) continue;
        client.setQueryData<FeedPost[]>(key, (now) =>
          now?.map((p) =>
            p.key === post.key
              ? {
                  ...p,
                  reactionCounts: old.reactionCounts,
                  totalReactions: old.totalReactions,
                  myReaction: old.myReaction,
                }
              : p,
          ),
        );
      }
    },

    onSettled: () => client.invalidateQueries({ queryKey: qk.feed }),
  });
}
