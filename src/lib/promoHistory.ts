/**
 * When the Pro banners last showed and were dismissed (src/domain/proPromo.ts
 * has the rules). Kept on this phone only, in AsyncStorage; nothing about it
 * leaves the device. Every call fails soft: unreadable storage means no
 * history, and a write that fails just lets a banner show again sooner.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { parsePromoHistory, type PromoHistory, type PromoPlace } from '@/domain/proPromo';

const KEY = 'pro-promo-v1';

export async function readPromoHistory(): Promise<PromoHistory> {
  try {
    return parsePromoHistory(await AsyncStorage.getItem(KEY));
  } catch {
    return parsePromoHistory(null);
  }
}

// Every change waits for the one before it, so two banners noting at once
// can't each read the old history and the later write drop the other's note.
let queue: Promise<void> = Promise.resolve();

function update(change: (h: PromoHistory) => PromoHistory): Promise<void> {
  queue = queue.then(async () => {
    try {
      const next = change(await readPromoHistory());
      await AsyncStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Not remembered: the banner may show again sooner, nothing worse.
    }
  });
  return queue;
}

export function notePromoShown(place: PromoPlace, now: number = Date.now()): Promise<void> {
  return update((h) => ({ ...h, shown: { ...h.shown, [place]: now } }));
}

export function notePromoDismissed(place: PromoPlace, now: number = Date.now()): Promise<void> {
  return update((h) => ({ ...h, dismissed: { ...h.dismissed, [place]: now } }));
}
