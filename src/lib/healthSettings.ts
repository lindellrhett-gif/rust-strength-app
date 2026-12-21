import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';

import {
  DEFAULT_HEALTH_SETTINGS,
  parseHealthSettings,
  parseLedger,
  type HealthLedger,
  type HealthSettings,
} from '@/domain/healthSync';

/**
 * The Health switches and the record of what was written, kept on this
 * phone for each account (src/domain/healthSync.ts). On the phone because
 * the health store is: another phone has its own Health, and the ids Health
 * gives back mean nothing anywhere else. Nothing here goes to the server.
 * A reinstall forgets both; the switches start off again, and what was
 * written is found again by the session id it carries.
 */
const settingsKey = (userId: string) => `health-sync:settings:v1:${userId}`;
const ledgerKey = (userId: string) => `health-sync:ledger:v1:${userId}`;

const cache = new Map<string, HealthSettings>();
const loading = new Map<string, Promise<HealthSettings>>();
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((l) => l());
}

/** The account's settings, read once and then kept in memory. All off if unreadable. */
export function loadHealthSettings(userId: string): Promise<HealthSettings> {
  const known = cache.get(userId);
  if (known) return Promise.resolve(known);
  let p = loading.get(userId);
  if (!p) {
    p = AsyncStorage.getItem(settingsKey(userId))
      .then(parseHealthSettings)
      .catch(() => ({ ...DEFAULT_HEALTH_SETTINGS }))
      .then((s) => {
        // A change made while the read was under way wins over what was stored.
        if (!cache.has(userId)) cache.set(userId, s);
        loading.delete(userId);
        emit();
        return cache.get(userId)!;
      });
    loading.set(userId, p);
  }
  return p;
}

export function saveHealthSettings(userId: string, settings: HealthSettings): void {
  cache.set(userId, settings);
  emit();
  AsyncStorage.setItem(settingsKey(userId), JSON.stringify(settings)).catch(() => {});
}

/** The account's settings; null while they're still being read. */
export function useHealthSettings(userId: string | null | undefined): HealthSettings | null {
  useEffect(() => {
    if (userId) void loadHealthSettings(userId);
  }, [userId]);
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => (userId ? (cache.get(userId) ?? null) : null),
    () => null,
  );
}

export async function loadHealthLedger(userId: string): Promise<HealthLedger> {
  try {
    return parseLedger(await AsyncStorage.getItem(ledgerKey(userId)));
  } catch {
    return parseLedger(null);
  }
}

export async function saveHealthLedger(userId: string, ledger: HealthLedger): Promise<void> {
  await AsyncStorage.setItem(ledgerKey(userId), JSON.stringify(ledger));
}

/** For tests. */
export function resetHealthSettingsForTests(): void {
  cache.clear();
  loading.clear();
}
