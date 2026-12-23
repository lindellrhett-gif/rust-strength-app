import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { useOnScreen } from './draft/onScreen';
import { leagueError } from '@/data/leagues';

/** Small things every league screen does the same way. */

type Router = ReturnType<typeof useRouter>;

/**
 * Opens a league in place of the form that led to it, so back doesn't return
 * to a form that has done its job. From a link that launched the app there is
 * nothing underneath, so the Friends tab goes in first.
 */
export function openLeague(router: Router, leagueId: string): void {
  if (router.canGoBack()) {
    router.replace(`/leagues/${leagueId}`);
    return;
  }
  router.replace('/(tabs)/friends');
  router.push(`/leagues/${leagueId}`);
}

/** Back, or to the Friends tab from a link that launched the app. */
export function goBackOrFriends(router: Router): void {
  if (router.canGoBack()) router.back();
  else router.replace('/(tabs)/friends');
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

/** For a mutate call: says what went wrong in the server's own plain words. */
export function saying(title: string): { onError: (error: unknown) => void } {
  return { onError: (error) => Alert.alert(title, leagueError(error)) };
}

/** The server said no, in words of its own, rather than not being reached. */
export function refused(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === 'P0001' || code === '42501';
}

/** `?code=` can arrive twice in a hand-made link; the first one counts. */
export function oneParam(value: string | string[] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first?.trim() || undefined;
}
