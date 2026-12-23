import { useIsFocused } from 'expo-router';
import { useEffect, useRef } from 'react';

import { useAppActive } from '@/lib/useAppActive';

/** True while this is the screen being looked at: in front, with the app open and the phone unlocked. */
export function useOnScreen(): boolean {
  const focused = useIsFocused();
  const active = useAppActive();
  return focused && active;
}

/**
 * Asks again each time someone comes back to the screen, from another screen
 * or another app. Not on the first look: mounting has already asked.
 */
export function useRefetchOnReturn(onScreen: boolean, refetch: () => unknown): void {
  const latest = useRef(refetch);
  const away = useRef(false);
  useEffect(() => {
    latest.current = refetch;
  });
  useEffect(() => {
    if (!onScreen) {
      away.current = true;
    } else if (away.current) {
      away.current = false;
      latest.current();
    }
  }, [onScreen]);
}
