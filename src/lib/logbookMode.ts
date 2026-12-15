import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { LOGBOOK_MODE_KEY, parseLogbookMode, serializeLogbookMode } from '@/domain/logbookMode';

/**
 * Logbook mode on the phone (src/domain/logbookMode.ts). Kept like the
 * reminder settings: read once at startup, then shared through a store so the
 * tab bar and the Profile switch agree.
 */

let on: boolean | null = null;
const listeners = new Set<() => void>();
let loaded = false;

function emit(): void {
  listeners.forEach((listener) => listener());
}

/** Reads the saved choice once at startup. A failed read leaves the tab shown. */
export function loadLogbookMode(): void {
  if (loaded) return;
  loaded = true;
  AsyncStorage.getItem(LOGBOOK_MODE_KEY)
    .then((raw) => {
      // A change made while the read was under way wins over what was stored.
      if (on == null) on = parseLogbookMode(raw);
      emit();
    })
    .catch(() => {
      if (on == null) on = false;
      emit();
    });
}

export function setLogbookMode(value: boolean): void {
  on = value;
  emit();
  AsyncStorage.setItem(LOGBOOK_MODE_KEY, serializeLogbookMode(value)).catch(() => {});
}

/** True when the Friends tab is hidden. False while the choice is still being read. */
export function useLogbookMode(): boolean {
  return (
    useSyncExternalStore(
      (onChange) => {
        listeners.add(onChange);
        return () => listeners.delete(onChange);
      },
      () => on,
      () => null,
    ) === true
  );
}
