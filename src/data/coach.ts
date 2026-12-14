import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { FunctionsHttpError } from '@supabase/supabase-js';

import { useProfile } from './profile';
import { useAccess, useProStatus } from './subscription';
import { coachConsented, deviceTimeZone, reviewWeekStart, type CoachQuota } from '@/domain/coach';
import { profileHasTrainingGoal } from '@/domain/trainingGoal';
import { hasFeature } from '@/domain/entitlements';
import type { Database, Profile } from '@/lib/database.types';
import { qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { useToday } from '@/lib/useToday';
import { useAuth } from '@/providers/AuthProvider';

export type CoachMessage = Database['public']['Tables']['coach_messages']['Row'];

/** What the coach function said went wrong, in words for the person. */
export class CoachError extends Error {
  constructor(
    message: string,
    /** coach_reserve's reason ('limit_day', 'not_pro'…), or 'not_ready'. */
    readonly reason: string | null = null,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = 'CoachError';
  }
}

type CoachBody =
  | { kind: 'chat'; message: string }
  | { kind: 'workout_note'; workoutId: string }
  | { kind: 'weekly' };

interface CoachReply {
  reply: string;
  /** An existing note or check-in, returned as it was. */
  saved: boolean;
  /** For a chat message: whether the server kept it in the history. */
  stored?: boolean;
}

/** One call to supabase/functions/coach. */
export async function askCoach(body: CoachBody): Promise<CoachReply> {
  const { data, error } = await supabase.functions.invoke('coach', {
    body: { ...body, timeZone: deviceTimeZone() },
  });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const res = error.context as Response;
      let payload: { message?: string; reason?: string } = {};
      try {
        payload = await res.json();
      } catch {
        // Not JSON: keep the general message.
      }
      if (payload.reason === 'not_ready' || payload.reason === 'no_working_sets' || payload.reason === 'done_before') {
        throw new CoachError('No note for this one.', payload.reason, res.status);
      }
      throw new CoachError(
        payload.message ?? 'The coach couldn’t answer just now. Try again.',
        payload.reason ?? null,
        res.status,
      );
    }
    throw new CoachError('No connection. Try again when you’re back online.');
  }
  return data as CoachReply;
}

/** Pro (or Pro features open, before subscriptions are on) and the coach turned on. */
export function useCoachReady(): { ready: boolean; locked: boolean; consented: boolean; loading: boolean } {
  const access = useAccess();
  const proStatus = useProStatus();
  const profile = useProfile();
  const locked = !hasFeature('coach', access);
  const consented = coachConsented(profile.data);
  // Until the Pro status is in, a Pro account would look locked for a moment.
  return { ready: !locked && consented, locked, consented, loading: profile.isLoading || proStatus.isLoading };
}

/** The chat, oldest first: the last 100 messages. */
export function useCoachChat() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.coachChat,
    enabled: !!userId,
    queryFn: async (): Promise<CoachMessage[]> => {
      const { data, error } = await supabase
        .from('coach_messages')
        .select('*')
        .eq('kind', 'chat')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []).reverse();
    },
  });
}

export function useCoachQuota(enabled = true) {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.coachQuota,
    enabled: enabled && !!userId,
    queryFn: async (): Promise<CoachQuota> => {
      const { data, error } = await supabase.rpc('rpc_coach_quota');
      if (error) throw error;
      return data as CoachQuota;
    },
  });
}

/**
 * Sends a chat message. The question shows at once and the answer is added
 * as soon as it lands. A refused or failed message is taken back out, so the
 * person can send it again.
 *
 * Never retried or queued: the server may already have answered (and counted
 * it) when the connection drops, so a retry could ask and charge twice, and a
 * question sent hours later from a queue would surprise the person.
 */
export function useSendCoachMessage() {
  const client = useQueryClient();
  const { userId } = useAuth();
  return useMutation<CoachReply, Error, string, { previous: CoachMessage[] | undefined }>({
    mutationFn: (message) => askCoach({ kind: 'chat', message }),
    retry: false,
    networkMode: 'always',
    onMutate: async (message) => {
      await client.cancelQueries({ queryKey: qk.coachChat });
      const previous = client.getQueryData<CoachMessage[]>(qk.coachChat);
      client.setQueryData<CoachMessage[]>(qk.coachChat, [...(previous ?? []), localMessage(userId, 'user', message)]);
      return { previous };
    },
    onSuccess: (answer) => {
      // One the server couldn't save is marked so: it can't be reported in
      // the app, and its Report link offers an email instead.
      client.setQueryData<CoachMessage[]>(qk.coachChat, (now) => [
        ...(now ?? []),
        localMessage(userId, 'assistant', answer.reply, answer.stored === false ? UNSAVED_PREFIX : LOCAL_PREFIX),
      ]);
      // Refetch for the saved copies, unless the server couldn't save them:
      // then the refetch would take the answer off screen.
      if (answer.stored !== false) void client.invalidateQueries({ queryKey: qk.coachChat });
    },
    onError: (_e, _message, context) => {
      client.setQueryData(qk.coachChat, context?.previous);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: qk.coachQuota });
    },
  });
}

/** The id of a message shown before the server's copy arrives. */
export const LOCAL_PREFIX = 'local-';
/** The id of an answer the server showed but couldn't save: there's no copy to come. */
export const UNSAVED_PREFIX = 'unsaved-';

/** A message shown before the server's copy arrives, or one it couldn't save. */
function localMessage(
  userId: string | null,
  role: 'user' | 'assistant',
  content: string,
  prefix: string = LOCAL_PREFIX,
): CoachMessage {
  return {
    id: `${prefix}${role}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    user_id: userId ?? '',
    kind: 'chat',
    role,
    content,
    workout_id: null,
    week_start: null,
    created_at: new Date().toISOString(),
  };
}

/**
 * The note after a workout. The sets may still be on their way to the server
 * when the summary opens, so "not ready" is tried again a few times.
 */
export function useWorkoutNote(workoutId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: qk.coachNote(workoutId ?? ''),
    enabled: enabled && !!workoutId,
    staleTime: Infinity,
    gcTime: 24 * 60 * 60 * 1000,
    queryFn: async () => (await askCoach({ kind: 'workout_note', workoutId: workoutId! })).reply,
    // Only "not ready" is worth asking again; the server counts each try only
    // if it gets as far as the AI. Eight tries, 3 to 24 seconds apart, give a
    // slow upload almost two minutes.
    retry: (failures, error) => error instanceof CoachError && error.reason === 'not_ready' && failures < 8,
    retryDelay: (attempt) => 3000 * (attempt + 1),
  });
}

/**
 * Without Pro, the coach writes one workout note, ever (migration 0061): true
 * while this account has never had one. Read from the account's own coach
 * usage, which the server checks again before writing it.
 */
export function useFreeCoachNote(enabled: boolean) {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.coachFreeNote,
    enabled: enabled && !!userId,
    queryFn: async (): Promise<boolean> => {
      // The same test as coach_reserve: a note delivered, or one under way
      // (under 10 minutes old).
      const recent = new Date(Date.now() - 10 * 60_000).toISOString();
      const { data, error } = await supabase
        .from('coach_usage')
        .select('id')
        .eq('kind', 'workout_note')
        .or(`delivered_at.not.is.null,and(workout_id.not.is.null,created_at.gt.${recent})`)
        .limit(1);
      if (error) throw error;
      return (data ?? []).length === 0;
    },
  });
}

/**
 * The free note itself: the usual workout note, and once it's written (or
 * refused), the free-note answer is looked up again so the offer doesn't come
 * back on the next summary.
 */
export function useFreeWorkoutNote(workoutId: string, enabled: boolean) {
  const client = useQueryClient();
  const note = useWorkoutNote(workoutId, enabled);
  const notReady = note.error instanceof CoachError && note.error.reason === 'not_ready';
  const settled = note.isSuccess || (note.isError && !notReady);
  useEffect(() => {
    if (!settled) return;
    void client.invalidateQueries({ queryKey: qk.coachFreeNote });
    // Read before the note was written, the saved copy was "none".
    void client.invalidateQueries({ queryKey: qk.coachSaved('workout_note', workoutId) });
  }, [settled, client, workoutId]);
  return note;
}

/** The Monday of the week the current check-in covers, as the coach function works it out. */
export function useReviewWeek(): string {
  return reviewWeekStart(useToday());
}

/** The check-in on last week, made the first time it's asked for this week. */
export function useWeeklyCheckIn(enabled: boolean) {
  const week = useReviewWeek();
  return useQuery({
    queryKey: qk.coachWeekly(week),
    enabled,
    staleTime: Infinity,
    gcTime: 7 * 24 * 60 * 60 * 1000,
    queryFn: async () => (await askCoach({ kind: 'weekly' })).reply,
    // One more go for a network failure, or for "no consent" and "not Pro":
    // just after turning the coach on or buying Pro, the server may not have
    // caught up yet. Any other answer from the server stands.
    retry: (failures, error) =>
      failures < 1 &&
      error instanceof CoachError &&
      (error.status == null || error.reason === 'no_consent' || error.reason === 'not_pro'),
    retryDelay: 5000,
  });
}

/**
 * Turns the coach on, with the answer to "Are you 18 or older?". Saved
 * straight away rather than queued like other profile changes: the chat opens
 * only once the server has the consent, so nothing is refused for lack of it,
 * and with no connection the person is told instead.
 */
export function useTurnOnCoach() {
  const client = useQueryClient();
  const { userId } = useAuth();
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (adult: boolean) => {
      const now = new Date().toISOString();
      // The consent screen lists the first-run answers too, so it covers them
      // (migration 0060), on a server that has the column.
      const hasGoal = profileHasTrainingGoal(client.getQueryData<Profile>(qk.profile));
      const patch = {
        coach_consented_at: now,
        coach_adult: adult,
        ...(hasGoal ? { coach_goal_consented_at: now } : {}),
      };
      const { error } = await supabase.from('profiles').update(patch).eq('user_id', userId!);
      if (error) throw error;
      return patch;
    },
    onSuccess: (patch) => {
      client.setQueryData<Profile>(qk.profile, (now) => (now ? ({ ...now, ...patch } as Profile) : now));
      void client.invalidateQueries({ queryKey: qk.profile });
    },
  });
  return {
    turnOn: (adult: boolean, callbacks?: { onSuccess?: () => void; onError?: (e: Error) => void }) =>
      mutation.mutate(adult, {
        onSuccess: () => callbacks?.onSuccess?.(),
        onError: (e) => callbacks?.onError?.(e),
      }),
    isPending: mutation.isPending,
  };
}

export type CoachReportReason = 'unsafe' | 'wrong' | 'other';

/** A saved note or check-in: what its Report link needs. */
export type SavedCoachMessage = Pick<CoachMessage, 'id' | 'reported_at' | 'report_reason' | 'content'>;

/**
 * The server's copy of a note or check-in, for its Report link (and, for the
 * free note, its text when this phone has none). The note and check-in
 * queries keep only the text, as the coach function returns it, so the id
 * comes from here. Null if it wasn't saved.
 */
export function useSavedCoachMessage(
  target: { kind: 'workout_note'; workoutId: string } | { kind: 'weekly'; week: string },
  enabled: boolean,
) {
  const { userId } = useAuth();
  const key = target.kind === 'workout_note' ? target.workoutId : target.week;
  return useQuery({
    queryKey: qk.coachSaved(target.kind, key),
    enabled: enabled && !!userId && !!key,
    queryFn: async (): Promise<SavedCoachMessage | null> => {
      const query = supabase
        .from('coach_messages')
        .select('id, reported_at, report_reason, content')
        .eq('kind', target.kind)
        .eq('role', 'assistant');
      const { data, error } = await (target.kind === 'workout_note'
        ? query.eq('workout_id', key)
        : query.eq('week_start', key)
      ).maybeSingle();
      if (error) throw error;
      return (data as SavedCoachMessage | null) ?? null;
    },
  });
}

/**
 * Reports one of the coach's answers, notes or check-ins (migration 0041),
 * kept on the message for review. Needs the server's copy, so a just-arrived
 * answer can be reported once the chat has refreshed.
 */
export function useReportCoachAnswer() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async ({ id, reason }: { id: string; reason: CoachReportReason }) => {
      const { error } = await supabase.rpc('rpc_coach_report', { p_message: id, p_reason: reason });
      if (error) throw new Error(error.message || 'Couldn’t send the report. Try again.');
      return { id, reason };
    },
    onSuccess: ({ id, reason }) => {
      const reported = { reported_at: new Date().toISOString(), report_reason: reason };
      client.setQueryData<CoachMessage[]>(qk.coachChat, (now) =>
        now?.map((m) => (m.id === id ? { ...m, ...reported } : m)),
      );
      client.setQueriesData<SavedCoachMessage | null>({ queryKey: qk.coachSavedAll }, (now) =>
        now && now.id === id ? { ...now, ...reported } : now,
      );
    },
  });
}

/** PostgREST: no such function, so the server doesn't have migration 0053 yet. */
const NO_FUNCTION = 'PGRST202';

/**
 * Deletes the chat (notes and check-ins stay unless the coach is turned off).
 * One locked step on the server (migration 0053), so an answer still being
 * written can't be saved into the chat afterwards.
 */
export function useDeleteCoachChat() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async () => {
      const { error } = await supabase.rpc('rpc_coach_delete_chat');
      if (error?.code === NO_FUNCTION) {
        const { error: deleteError } = await supabase.from('coach_messages').delete().eq('kind', 'chat');
        if (deleteError) throw deleteError;
        return;
      }
      if (error) throw new Error(offlineOr(error.message));
    },
    onSuccess: () => client.setQueryData(qk.coachChat, []),
  });
}

/**
 * Turns the coach off: every coach message is deleted and consent is taken
 * back together, in one locked step on the server (migration 0053), so an
 * answer still being written isn't saved afterwards and nothing more is sent
 * until it's turned on again. The usage record stays, since the caps count
 * it. Works with or without Pro: Privacy & legal offers it too.
 */
export function useTurnOffCoach() {
  const client = useQueryClient();
  const { userId } = useAuth();
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async () => {
      const { error } = await supabase.rpc('rpc_coach_turn_off');
      if (error?.code === NO_FUNCTION) {
        // A server without 0053: the two steps it replaced.
        const { error: deleteError } = await supabase.from('coach_messages').delete().not('id', 'is', null);
        if (deleteError) throw deleteError;
        const { error: profileError } = await supabase
          .from('profiles')
          .update({ coach_consented_at: null })
          .eq('user_id', userId!);
        if (profileError) throw profileError;
        return;
      }
      if (error) throw new Error(offlineOr(error.message));
    },
    onSuccess: () => {
      client.setQueryData<Profile>(qk.profile, (now) => (now ? ({ ...now, coach_consented_at: null } as Profile) : now));
      void client.invalidateQueries({ queryKey: qk.profile });
      client.removeQueries({ queryKey: ['coach'] });
    },
  });
}

/** A failed request with no connection says so; anything else keeps the server's words. */
function offlineOr(message: string): string {
  return /fetch|network/i.test(message) ? 'No connection. Try again when you’re back online.' : message;
}
