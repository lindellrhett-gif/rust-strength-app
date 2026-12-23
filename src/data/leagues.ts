import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { draftPollMs, laterDraft } from '@/domain/leagues/draft';
import { refused } from '@/domain/leagues/refusal';
import {
  LEAGUE_CONSENT_VERSION,
  type League,
  type LeagueDraft,
  type LeagueLineup,
  type LeaguePreview,
  type LeagueWeek,
  type LineupGoal,
  type MyLeagues,
  type PoolItem,
} from '@/domain/leagues/types';
import { isFromLastTime, qk } from '@/lib/queryClient';
import { shouldRetry } from '@/lib/sessionGuard';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';

/**
 * Leagues (migration 0067). The tables are closed to the app: everything goes
 * through these functions, and the server decides every pick, lock and score.
 *
 * Writes here never wait for a connection. A pick or a lineup sent an hour
 * later, when the signal comes back, could land after the clock ran out or on
 * the wrong week, so with no signal they fail at once and the screen says so.
 */
const NOW_OR_NEVER = { networkMode: 'always', retry: false } as const;

/** For every query here: what the server refused once it refuses again, so only a failure to reach it is retried. */
const UNLESS_REFUSED = {
  retry: (failures: number, error: unknown) => !refused(error) && shouldRetry(failures, error),
} as const;

/** The server says these in plain words; anything else gets a plain line of ours. */
export function leagueError(error: unknown): string {
  const message = (error as { message?: string } | null)?.message;
  if (message && refused(error)) return message;
  return "That didn't go through. Check your connection and try again.";
}

/** Your leagues and the invites waiting for you. Null while the server doesn't have leagues yet. */
export function useMyLeagues() {
  const { userId } = useAuth();
  return useQuery({
    ...UNLESS_REFUSED,
    queryKey: qk.leagues,
    enabled: !!userId,
    queryFn: async (): Promise<MyLeagues | null> => {
      const { data, error } = await supabase.rpc('rpc_my_leagues');
      // PGRST202: no such function (yet).
      if (error?.code === 'PGRST202') return null;
      if (error) throw error;
      return data as unknown as MyLeagues;
    },
  });
}

/**
 * One league, or null once you've left or deleted it here (useExitLeague).
 *
 * While people are joining, a screen that says it's `onScreen` asks again
 * every so often, so others' names appear without a pull.
 */
export function useLeague(leagueId: string | undefined, onScreen = false) {
  return useQuery({
    ...UNLESS_REFUSED,
    queryKey: qk.league(leagueId ?? ''),
    enabled: !!leagueId,
    refetchInterval: ({ state }) =>
      onScreen && state.data?.status === 'forming' && !refused(state.error) ? 15_000 : false,
    queryFn: async (): Promise<League | null> => {
      const { data, error } = await supabase.rpc('rpc_league', { p_league_id: leagueId! });
      if (error) throw error;
      return data as unknown as League;
    },
  });
}

/** Everyone's points for one week, live until it's final. */
export function useLeagueWeek(leagueId: string | undefined, week: number | null | undefined) {
  return useQuery({
    ...UNLESS_REFUSED,
    queryKey: qk.leagueWeek(leagueId ?? '', week ?? 0),
    enabled: !!leagueId && !!week && week > 0,
    queryFn: async (): Promise<LeagueWeek> => {
      const { data, error } = await supabase.rpc('rpc_league_week', { p_league_id: leagueId!, p_week: week! });
      if (error) throw error;
      return data as unknown as LeagueWeek;
    },
  });
}

/** Your lineup for one week, with what each goal can be set to. */
export function useLeagueLineup(leagueId: string | undefined, week: number | null | undefined) {
  return useQuery({
    ...UNLESS_REFUSED,
    queryKey: qk.leagueLineup(leagueId ?? '', week ?? 0),
    enabled: !!leagueId && !!week && week > 0,
    queryFn: async (): Promise<LeagueLineup> => {
      const { data, error } = await supabase.rpc('rpc_league_lineup', { p_league_id: leagueId!, p_week: week! });
      if (error) throw error;
      return data as unknown as LeagueLineup;
    },
  });
}

/**
 * The draft room. Asks again every few seconds while someone is drafting with
 * the 60-second clock, and much less often with the 8-hour one; the server
 * makes any overdue pick when it's asked. Not after a refusal: you're out of
 * the league, or it's gone.
 */
export function useLeagueDraft(leagueId: string | undefined, focused: boolean) {
  return useQuery({
    ...UNLESS_REFUSED,
    queryKey: qk.leagueDraft(leagueId ?? ''),
    enabled: !!leagueId,
    // One kept from the last launch isn't shown as current, so it's asked for again even seconds later.
    refetchOnMount: ({ state }) => (isFromLastTime(state.dataUpdatedAt) ? 'always' : true),
    refetchInterval: ({ state }) =>
      focused && state.data && !refused(state.error) ? draftPollMs(state.data) : false,
    queryFn: async (): Promise<LeagueDraft> => {
      const { data, error } = await supabase.rpc('rpc_league_draft', { p_league_id: leagueId! });
      if (error) throw error;
      return data as unknown as LeagueDraft;
    },
  });
}

/** Everything that can be drafted, with how often you've done it. */
export function useLeaguePool(leagueId: string | undefined) {
  return useQuery({
    ...UNLESS_REFUSED,
    queryKey: qk.leaguePool(leagueId ?? ''),
    enabled: !!leagueId,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<PoolItem[]> => {
      const { data, error } = await supabase.rpc('rpc_league_pool', { p_league_id: leagueId! });
      if (error) throw error;
      return data as unknown as PoolItem[];
    },
  });
}

/**
 * The server answers a code that doesn't work with nothing rather than an
 * error (an error would undo its count of wrong codes), and doesn't say why:
 * wrong, already started, or not meant for you.
 */
function noSuchLeague(byCode: boolean): { code: string; message: string } {
  return {
    code: 'P0001',
    message: byCode
      ? "That code isn't working. Check it with whoever sent it. Codes stop working once the draft starts."
      : "This invite isn't open anymore. The draft may have started.",
  };
}

/** What you'd be joining, from an invite (id) or a code. */
export function useLeaguePreview(source: { leagueId?: string; code?: string } | null) {
  return useQuery({
    queryKey: qk.leaguePreview(source?.leagueId ?? source?.code ?? ''),
    enabled: !!source && !!(source.leagueId || source.code),
    // A wrong code counts toward the limit on guesses, so it isn't tried again by itself.
    retry: false,
    staleTime: 0,
    gcTime: 0,
    queryFn: async (): Promise<LeaguePreview> => {
      const { data, error } = await supabase.rpc('rpc_league_preview', {
        p_league_id: source?.leagueId ?? null,
        p_code: source?.leagueId ? null : (source?.code ?? null),
      });
      if (error) throw error;
      if (data == null) throw noSuchLeague(!source?.leagueId);
      return data as unknown as LeaguePreview;
    },
  });
}

function refreshLeague(client: QueryClient, leagueId?: string): void {
  void client.invalidateQueries({ queryKey: qk.leagues, exact: true });
  if (leagueId) void client.invalidateQueries({ queryKey: qk.league(leagueId) });
}

export interface NewLeague {
  name: string;
  teamName: string;
  seasonWeeks: number;
  draftRounds: number;
  pickSeconds: number;
}

/** Makes a league with you in it, and returns its id. The form has already asked for the join consent. */
export function useCreateLeague() {
  const client = useQueryClient();
  return useMutation({
    ...NOW_OR_NEVER,
    mutationFn: async (input: NewLeague): Promise<string> => {
      const { data, error } = await supabase.rpc('rpc_create_league', {
        p_name: input.name,
        p_team_name: input.teamName,
        p_season_weeks: input.seasonWeeks,
        p_draft_rounds: input.draftRounds,
        p_pick_seconds: input.pickSeconds,
        p_consent: true,
        p_consent_version: LEAGUE_CONSENT_VERSION,
      });
      if (error) throw error;
      return String(data);
    },
    onSuccess: () => refreshLeague(client),
  });
}

export function useJoinLeague() {
  const client = useQueryClient();
  return useMutation({
    ...NOW_OR_NEVER,
    mutationFn: async (input: { leagueId?: string; code?: string; teamName: string }): Promise<string> => {
      const { data, error } = await supabase.rpc('rpc_join_league', {
        p_league_id: input.leagueId ?? null,
        p_code: input.leagueId ? null : (input.code ?? null),
        p_team_name: input.teamName,
        p_consent: true,
        p_consent_version: LEAGUE_CONSENT_VERSION,
      });
      if (error) throw error;
      if (data == null) throw noSuchLeague(!input.leagueId);
      return String(data);
    },
    onSuccess: (id) => refreshLeague(client, id),
  });
}

/** Everything a member or the commissioner can do that only needs the league refreshed after. */
export type LeagueAction =
  | { type: 'update'; name?: string; seasonWeeks?: number; draftRounds?: number; pickSeconds?: number }
  | { type: 'invite'; userId: string }
  | { type: 'cancel-invite'; userId: string }
  | { type: 'remove-member'; memberId: string }
  | { type: 'start-draft' }
  | { type: 'rename-team'; teamName: string }
  | { type: 'week-off'; on: boolean }
  | { type: 'swap'; drop: string; add: string }
  | { type: 'cheer'; toMemberId: string; phrase: string };

async function runAction(leagueId: string, action: LeagueAction): Promise<void> {
  const call = () => {
    switch (action.type) {
      case 'update':
        return supabase.rpc('rpc_update_league', {
          p_league_id: leagueId,
          p_name: action.name ?? null,
          p_season_weeks: action.seasonWeeks ?? null,
          p_draft_rounds: action.draftRounds ?? null,
          p_pick_seconds: action.pickSeconds ?? null,
        });
      case 'invite':
        return supabase.rpc('rpc_invite_to_league', { p_league_id: leagueId, p_user_id: action.userId });
      case 'cancel-invite':
        return supabase.rpc('rpc_cancel_league_invite', { p_league_id: leagueId, p_user_id: action.userId });
      case 'remove-member':
        return supabase.rpc('rpc_remove_league_member', { p_league_id: leagueId, p_member_id: action.memberId });
      case 'start-draft':
        return supabase.rpc('rpc_start_league_draft', { p_league_id: leagueId });
      case 'rename-team':
        return supabase.rpc('rpc_rename_league_team', { p_league_id: leagueId, p_team_name: action.teamName });
      case 'week-off':
        return supabase.rpc('rpc_league_week_off', { p_league_id: leagueId, p_on: action.on });
      case 'swap':
        return supabase.rpc('rpc_league_swap', { p_league_id: leagueId, p_drop: action.drop, p_add: action.add });
      case 'cheer':
        return supabase.rpc('rpc_league_cheer', {
          p_league_id: leagueId,
          p_to_member: action.toMemberId,
          p_phrase: action.phrase,
        });
    }
  };
  const { error } = await call();
  if (error) throw error;
}

export function useLeagueAction(leagueId: string) {
  const client = useQueryClient();
  return useMutation({
    ...NOW_OR_NEVER,
    mutationFn: (action: LeagueAction) => runAction(leagueId, action),
    onSuccess: (_, action) => {
      if (action.type !== 'update') return;
      // The refetch below takes a moment, and until it lands the setting would show what it was before.
      client.setQueryData<League | null>(
        qk.league(leagueId),
        (league) =>
          league && {
            ...league,
            name: action.name ?? league.name,
            season_weeks: action.seasonWeeks ?? league.season_weeks,
            draft_rounds: action.draftRounds ?? league.draft_rounds,
            pick_seconds: action.pickSeconds ?? league.pick_seconds,
          },
      );
    },
    // After a refusal too: it usually means the league moved on under the screen.
    onSettled: () => refreshLeague(client, leagueId),
  });
}

/**
 * Leave a league, or delete one you run before its season starts.
 *
 * Everything that follows happens here and not in the caller's mutate: the
 * settings screen can be swiped away before the server answers, and callbacks
 * given to mutate don't run after that. `onFailed` is run either way.
 */
export function useExitLeague(leagueId: string, onFailed: (how: 'leave' | 'delete', error: unknown) => void) {
  const client = useQueryClient();
  return useMutation({
    ...NOW_OR_NEVER,
    mutationFn: async (how: 'leave' | 'delete'): Promise<void> => {
      const { error } = await supabase.rpc(how === 'leave' ? 'rpc_leave_league' : 'rpc_delete_league', {
        p_league_id: leagueId,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      const queryKey = qk.league(leagueId);
      // Anything on its way would put back what is cleared here.
      await client.cancelQueries({ queryKey });
      client.removeQueries({ queryKey, predicate: (query) => query.queryKey.length > queryKey.length });
      // Null rather than refetched, which the server would refuse: the league's
      // screens see it and leave (useLeaveWhenGone). Dated long ago, so it's
      // never saved to the phone or taken for the answer after joining again.
      client.setQueryData(queryKey, null, { updatedAt: 0 });
      void client.invalidateQueries({ queryKey: qk.leagues, exact: true });
    },
    onError: (error, how) => onFailed(how, error),
  });
}

export function useDeclineLeagueInvite() {
  const client = useQueryClient();
  return useMutation({
    ...NOW_OR_NEVER,
    mutationFn: async (leagueId: string): Promise<void> => {
      const { error } = await supabase.rpc('rpc_decline_league_invite', { p_league_id: leagueId });
      if (error) throw error;
    },
    onSettled: () => refreshLeague(client),
  });
}

/** A new league with the same settings, and an invite to everyone who was in this one. Returns its id. */
export function useRunItBack(leagueId: string) {
  const client = useQueryClient();
  return useMutation({
    ...NOW_OR_NEVER,
    mutationFn: async (): Promise<string> => {
      const { data, error } = await supabase.rpc('rpc_league_run_it_back', {
        p_league_id: leagueId,
        p_consent: true,
        p_consent_version: LEAGUE_CONSENT_VERSION,
      });
      if (error) throw error;
      return String(data);
    },
    onSuccess: () => refreshLeague(client, leagueId),
  });
}

/** Everything you can do in the draft room. Each one answers with the draft as it is now. */
export type DraftAction =
  | { type: 'pick'; item: string }
  | { type: 'queue'; items: string[] }
  | { type: 'autopilot'; on: boolean }
  | { type: 'pause'; paused: boolean }
  /**
   * The commissioner has the server pick for whoever is on the clock. `pick` is
   * the one they were looking at when they asked: with two picks in a row for
   * the same person, their name alone wouldn't say which.
   */
  | { type: 'pick-for'; memberId: string; pick: number };

export function useDraftAction(leagueId: string) {
  const client = useQueryClient();
  return useMutation({
    ...NOW_OR_NEVER,
    mutationFn: async (action: DraftAction): Promise<LeagueDraft> => {
      const call = () => {
        switch (action.type) {
          case 'pick':
            return supabase.rpc('rpc_league_pick', { p_league_id: leagueId, p_item: action.item });
          case 'queue':
            return supabase.rpc('rpc_league_set_queue', { p_league_id: leagueId, p_items: action.items });
          case 'autopilot':
            return supabase.rpc('rpc_league_set_autopilot', { p_league_id: leagueId, p_on: action.on });
          case 'pause':
            return supabase.rpc('rpc_league_pause_draft', { p_league_id: leagueId, p_paused: action.paused });
          case 'pick-for':
            return supabase.rpc('rpc_league_force_pick', {
              p_league_id: leagueId,
              p_member_id: action.memberId,
              p_pick: action.pick,
            });
        }
      };
      const { data, error } = await call();
      if (error) throw error;
      return data as unknown as LeagueDraft;
    },
    onMutate: () => client.cancelQueries({ queryKey: qk.leagueDraft(leagueId) }),
    onSuccess: async (draft, action) => {
      const queryKey = qk.leagueDraft(leagueId);
      // A poll that set off after this did may have read the draft from before it, and would undo it on screen.
      await client.cancelQueries({ queryKey });
      if (laterDraft(client.getQueryData<LeagueDraft>(queryKey), draft) === draft) {
        client.setQueryData(queryKey, draft);
      } else {
        void client.invalidateQueries({ queryKey });
      }
      const over = draft.status !== 'drafting';
      // The list of leagues says whose pick it is, and nothing about anyone's queue.
      if (over || action.type !== 'queue') void client.invalidateQueries({ queryKey: qk.leagues, exact: true });
      // The last pick starts the season.
      if (over) void client.invalidateQueries({ queryKey: qk.league(leagueId) });
    },
    onError: () => void client.invalidateQueries({ queryKey: qk.leagueDraft(leagueId) }),
  });
}

export function useSaveLineup(leagueId: string, week: number) {
  const client = useQueryClient();
  return useMutation({
    ...NOW_OR_NEVER,
    mutationFn: async (input: { goals: LineupGoal[]; starters: string[] }): Promise<LeagueLineup> => {
      const { data, error } = await supabase.rpc('rpc_save_league_lineup', {
        p_league_id: leagueId,
        p_week: week,
        p_goals: input.goals as unknown as never,
        p_starters: input.starters,
      });
      if (error) throw error;
      return data as unknown as LeagueLineup;
    },
    onSuccess: (lineup) => {
      client.setQueryData(qk.leagueLineup(leagueId, week), lineup);
      void client.invalidateQueries({ queryKey: qk.leagueWeek(leagueId, week) });
      void client.invalidateQueries({ queryKey: qk.leagues, exact: true });
    },
    // Refused: the limits or the roster moved on, so show what they are now.
    onError: () => void client.invalidateQueries({ queryKey: qk.leagueLineup(leagueId, week) }),
  });
}
