import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { useOnScreen } from './draft/onScreen';
import { leagueError } from '@/data/leagues';
import { serverTime } from '@/domain/leagues/draft';
import type { League } from '@/domain/leagues/types';
import { TAB_TITLES } from '@/domain/tabs';
import { useLogbookMode } from '@/lib/logbookMode';

/** Small things every league screen does the same way. */

/**
 * The ways into and out of a league. Leagues are reached from the Friends tab,
 * or from Profile while that tab is hidden (src/domain/logbookMode.ts), so
 * those are where the way out leads.
 */
export function useLeagueNav() {
  const router = useRouter();
  const tab = useLogbookMode() ? 'profile' : 'friends';
  return useMemo(() => {
    const home = `/(tabs)/${tab}` as const;
    return {
      /** The name of the tab `leave` goes to. */
      home: TAB_TITLES[tab],
      /**
       * Opens a league in place of the form that led to it, so back doesn't
       * return to a form that has done its job. From a link that launched the
       * app there is nothing underneath, so the tab goes in first.
       */
      openLeague: (leagueId: string) => {
        if (router.canGoBack()) {
          router.replace(`/leagues/${leagueId}`);
          return;
        }
        router.replace(home);
        router.push(`/leagues/${leagueId}`);
      },
      /** Back, or to the tab from a link that launched the app. */
      goBack: () => {
        if (router.canGoBack()) router.back();
        else router.replace(home);
      },
      /** Past all of a league's screens in one step, once they have nothing left to show. */
      leave: () => router.dismissTo(home),
    };
  }, [router, tab]);
}

/**
 * Leaves a league's screens once you're out of it (see useExitLeague), from
 * whichever of them is in front when the server answers: a swipe back can beat
 * it. Only for a league that was on screen: one you've joined again since
 * starts from the same null, and is on its way.
 */
export function useLeaveWhenGone(league: League | null | undefined, onScreen: boolean): void {
  const { leave } = useLeagueNav();
  const had = useRef(false);
  useEffect(() => {
    if (league) had.current = true;
    else if (league === null && had.current && onScreen) leave();
  }, [league, onScreen, leave]);
}

/**
 * Asks again for what the screen shows each time it's looked at, from another
 * screen or another app: a matchup moves while someone is training, and the
 * screen stays mounted under the lineup and the draft room. Anything fresh
 * from seconds ago is left alone.
 */
export function useRefetchOnFocus(queryKey: QueryKey, exact = false): void {
  const client = useQueryClient();
  const onScreen = useOnScreen();
  // One string, so a key built during render doesn't restart the effect.
  const id = JSON.stringify(queryKey);
  useEffect(() => {
    if (!onScreen) return;
    void client.refetchQueries(
      { queryKey: JSON.parse(id) as QueryKey, exact, type: 'active', stale: true },
      { cancelRefetch: false },
    );
  }, [client, id, exact, onScreen]);
}

/** The time, moved on once a minute, so "Locks today" and the pick clock don't go stale on an open screen. */
export function useMinuteClock(): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return nowMs;
}

const MINUTE = 60_000;

/**
 * The server's time in ms, whatever the phone's clock says. It moves on once a
 * minute, and again right at `deadline`, so what depends on it changes then
 * and not up to a minute late.
 */
export function useServerTime(serverNow: string, fetchedAt: number, deadline: string): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const now = serverTime(serverNow, fetchedAt, nowMs);
  const end = new Date(deadline).getTime();
  const passed = now >= end;
  useEffect(() => {
    // From the time as it is here: what was rendered can be a little behind it.
    const left = passed ? MINUTE : end - serverTime(serverNow, fetchedAt, Date.now());
    const id = setTimeout(() => setNowMs(Date.now()), Math.min(MINUTE, Math.max(0, left)));
    return () => clearTimeout(id);
  }, [nowMs, passed, end, serverNow, fetchedAt]);
  return now;
}

/** Once for each deadline, when it passes: the server has moved on by the time it's asked. */
export function useTimeUp(up: boolean, deadline: string, onTimeUp?: () => void): void {
  const latest = useRef(onTimeUp);
  useEffect(() => {
    latest.current = onTimeUp;
  });
  useEffect(() => {
    if (up) latest.current?.();
  }, [up, deadline]);
}

/** For a mutate call: says what went wrong in the server's own plain words. */
export function saying(title: string): { onError: (error: unknown) => void } {
  return { onError: (error) => Alert.alert(title, leagueError(error)) };
}

/** `?code=` can arrive twice in a hand-made link; the first one counts. */
export function oneParam(value: string | string[] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first?.trim() || undefined;
}
