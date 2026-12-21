import { readFileSync } from 'node:fs';

import { THIRD_PARTY_NOTICES } from '../src/legal/notices';
import { ANDROID_NOTICES } from '../src/legal/noticesAndroid';

/**
 * The Acknowledgements are generated (npm run notices). These checks catch a
 * dependency added without regenerating them, and keep the food data credits
 * the sources ask for.
 */

/** Only the Android app links these (package.json, expo.autolinking.ios). */
const ANDROID_ONLY = ['expo-system-ui'];

/**
 * Added with Apple Health and Health Connect sync (store/HEALTH_SYNC.md) and
 * not in the generated notices yet: `npm run notices` rewrites src/legal,
 * which is regenerated before the release that ships them. Take them out of
 * this list then; the last check fails once they are listed, as a reminder.
 */
const AWAITING_NOTICES = ['@kingstinct/react-native-healthkit', 'react-native-nitro-modules', 'react-native-health-connect'];

/** In package.json but not in the iOS release bundle: build-only, debug-only, web-only, or Android-only. */
const NOT_IN_RELEASE = ['@bacons/apple-targets', 'expo-build-properties', 'expo-dev-client', 'react-dom', 'react-hook-form', 'zod', ...ANDROID_ONLY];

describe('acknowledgements', () => {
  it('list every dependency the app ships', () => {
    const deps = Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).dependencies as Record<string, string>);
    const missing = deps.filter(
      (d) => !NOT_IN_RELEASE.includes(d) && !AWAITING_NOTICES.includes(d) && !THIRD_PARTY_NOTICES.includes(`- ${d} `),
    );
    expect(missing).toEqual([]);
  });

  it('list the native libraries that come from outside npm', () => {
    for (const name of ['RevenueCat and RevenueCatUI', 'PurchasesHybridCommon', 'ZXingObjC']) {
      expect(THIRD_PARTY_NOTICES).toContain(name);
    }
  });

  it('credit the food data the way its sources ask', () => {
    expect(THIRD_PARTY_NOTICES).toContain('Contains data from Open Food Facts, available under the Open Database License');
    expect(THIRD_PARTY_NOTICES).toContain('U.S. Department of Agriculture, Agricultural Research Service. FoodData Central');
  });

  it('credit what only the Android app includes, in the Android addition', () => {
    for (const name of ANDROID_ONLY) {
      expect(ANDROID_NOTICES).toContain(`- ${name} `);
      expect(THIRD_PARTY_NOTICES).not.toContain(`- ${name} `);
    }
    expect(ANDROID_NOTICES).toContain('Permission is hereby granted');
  });

  it('waits only for packages the notices really don’t list yet', () => {
    const listed = AWAITING_NOTICES.filter((d) => `${THIRD_PARTY_NOTICES}\n${ANDROID_NOTICES}`.includes(`- ${d} `));
    expect(listed).toEqual([]);
  });

  it('stays out of the renderer’s way: no tables, and only the headings it writes', () => {
    const lines = `${THIRD_PARTY_NOTICES}\n${ANDROID_NOTICES}`.split('\n');
    expect(lines.filter((l) => l.startsWith('|'))).toEqual([]);
    expect(lines.filter((l) => l.startsWith('#')).every((l) => /^#{1,3} \S/.test(l))).toBe(true);
  });
});
