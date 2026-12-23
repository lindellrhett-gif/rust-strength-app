import { useCallback, useEffect, useRef, useState } from 'react';

import type { DraftItem, RosterItem } from '@/domain/leagues/types';

/**
 * The queue as it's being changed. Every save sends the whole list, so taps in
 * quick succession have to build on each other and go out one at a time:
 * otherwise the second would undo the first, or an older list could land last.
 */
export function useDraftQueue({
  saved,
  taken,
  save,
  onError,
}: {
  /** The server's copy. */
  saved: RosterItem[];
  taken: Set<DraftItem>;
  save: (items: DraftItem[]) => Promise<unknown>;
  onError: (error: unknown) => void;
}): {
  queue: RosterItem[];
  /** Given the queue as it is at that moment. The same function every render, for memoised rows. */
  change: (edit: (queue: RosterItem[]) => RosterItem[]) => void;
} {
  // What's been tapped but not answered yet; null when the server's copy is the latest.
  const [edited, setEdited] = useState<RosterItem[] | null>(null);
  // Someone can take one of these before the server hears about a change.
  const queue = (edited ?? saved).filter((q) => !taken.has(q.item));

  const live = useRef({ queue, save, onError });
  useEffect(() => {
    live.current = { queue, save, onError };
  });
  const waiting = useRef<DraftItem[] | null>(null);
  const sending = useRef(false);

  const change = useCallback((edit: (queue: RosterItem[]) => RosterItem[]) => {
    const next = edit(live.current.queue);
    live.current = { ...live.current, queue: next };
    waiting.current = next.map((q) => q.item);
    setEdited(next);

    const send = async () => {
      if (sending.current) return;
      sending.current = true;
      try {
        while (waiting.current) {
          const items = waiting.current;
          waiting.current = null;
          await live.current.save(items);
        }
      } catch (error) {
        waiting.current = null;
        live.current.onError(error);
      }
      sending.current = false;
      setEdited(null);
    };
    void send();
  }, []);

  return { queue, change };
}
