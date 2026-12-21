import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';

import { parseTableChoice, strengthTableKey, type TableChoice } from '@/domain/strengthScore';

/**
 * Which DOTS table the Strength Score uses (src/domain/strengthScore.ts),
 * kept on this phone only, per account, like the plate setup: read once, then
 * shared through a store so Progress and the detail screen agree. It is
 * never sent to the server: the score is worked out on the phone, and a
 * person's sex isn't something the app needs to hold for it.
 */

const choices = new Map<string, TableChoice | null>();
const loading = new Set<string>();
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

function load(userId: string): void {
  if (choices.has(userId) || loading.has(userId)) return;
  loading.add(userId);
  AsyncStorage.getItem(strengthTableKey(userId))
    .then((raw) => {
      // A choice made while the read was under way wins over what was stored.
      if (!choices.has(userId)) choices.set(userId, parseTableChoice(raw));
    })
    .catch(() => {
      if (!choices.has(userId)) choices.set(userId, null);
    })
    .finally(() => {
      loading.delete(userId);
      emit();
    });
}

export function setStrengthTable(userId: string, choice: TableChoice): void {
  choices.set(userId, choice);
  emit();
  AsyncStorage.setItem(strengthTableKey(userId), choice).catch(() => {});
}

/**
 * The saved choice: a table, 'none' when they chose to leave it out, null
 * when never asked. `loaded` is false until it has been read.
 */
export function useStrengthTable(userId: string | null | undefined): { choice: TableChoice | null; loaded: boolean } {
  useEffect(() => {
    if (userId) load(userId);
  }, [userId]);
  const state = useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => (userId && choices.has(userId) ? (choices.get(userId) ?? 'unset') : 'loading'),
    () => 'loading' as const,
  );
  return state === 'loading' ? { choice: null, loaded: false } : { choice: state === 'unset' ? null : state, loaded: true };
}
