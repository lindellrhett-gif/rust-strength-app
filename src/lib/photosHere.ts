/**
 * Whether this phone gets workout photos (src/domain/photoRegions.ts).
 *
 * Reads the region code and time zone the same careful way as
 * deviceRegion.ts: expo-localization is only required once Expo confirms
 * its native code is in this build. Unlike deviceRegion, the answer is read
 * again whenever the app comes back to the front, so changing the phone's
 * region or travelling takes effect without a restart.
 *
 * Privacy: neither value leaves the phone or is saved.
 */
import { requireOptionalNativeModule } from 'expo';
import { AppState } from 'react-native';

import { photosOfferedIn } from '@/domain/photoRegions';

let cached: boolean | undefined;

AppState.addEventListener('change', (next) => {
  if (next === 'active') cached = undefined;
});

export function photosOfferedHere(): boolean {
  if (cached === undefined) cached = read();
  return cached;
}

function read(): boolean {
  let region: string | null = null;
  let timeZone: string | null = null;
  try {
    if (requireOptionalNativeModule('ExpoLocalization') != null) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getLocales, getCalendars } = require('expo-localization') as typeof import('expo-localization');
      region = getLocales()[0]?.regionCode ?? null;
      timeZone = getCalendars()[0]?.timeZone ?? null;
    }
  } catch {
    // Fall through to what's known.
  }
  return photosOfferedIn(region, timeZone ?? intlTimeZone());
}

function intlTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    return null;
  }
}
