import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Linking } from 'react-native';

import { isCompleteCode, normalizeCode } from '@/domain/leagues/names';

/** The join code in a ruststrength://leagues/join?code=ABCD2345 link, in any build's scheme. */
export function codeFromLink(url: string | null): string | null {
  if (!url || !/^[a-z][a-z0-9+.-]*:\/\/\/?leagues\/join\/?\?/i.test(url)) return null;
  const code = normalizeCode(url);
  return isCompleteCode(code) ? code : null;
}

/**
 * Opens a league invite link that arrived before the app could show it.
 *
 * The league screens sit behind the consent check, and the router drops a link
 * to a screen that isn't there yet. That is every start from a link: the check
 * takes a moment even for someone signed in, and a friend who has just made an
 * account has to agree first. So the code is kept here and the join screen
 * opens once `ready`. While ready, links are the router's and this does nothing.
 */
export function useLeagueLink(ready: boolean): void {
  const router = useRouter();
  const isReady = useRef(false);
  const readyAtStart = useRef(ready);
  const waiting = useRef<string | null>(null);

  useEffect(() => {
    isReady.current = ready;
    const code = waiting.current;
    if (!ready || !code) return;
    waiting.current = null;
    router.push({ pathname: '/leagues/join', params: { code } });
  }, [ready, router]);

  useEffect(() => {
    let live = true;
    if (!readyAtStart.current) {
      Linking.getInitialURL()
        .then((url) => {
          const code = codeFromLink(url);
          if (!live || !code) return;
          // The check can finish before the phone answers.
          if (isReady.current) router.push({ pathname: '/leagues/join', params: { code } });
          else waiting.current = code;
        })
        .catch(() => undefined);
    }
    const sub = Linking.addEventListener('url', ({ url }) => {
      if (!isReady.current) waiting.current = codeFromLink(url) ?? waiting.current;
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, [router]);
}
