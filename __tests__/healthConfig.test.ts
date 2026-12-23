/**
 * The native setup for Apple Health and Health Connect in app.json and
 * package.json: the usage strings, no more access than the sync uses, and
 * Health Connect's privacy policy link pointing at the real policy.
 */
import { readFileSync } from 'node:fs';

import { LEGAL } from '@/legal/config';

type Plugin = string | [string, Record<string, unknown>];
interface AppJson {
  expo: {
    android: { permissions: string[]; blockedPermissions: string[] };
    plugins: Plugin[];
  };
}

const { expo } = JSON.parse(readFileSync('app.json', 'utf8')) as AppJson;
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
  dependencies: Record<string, string>;
  expo: { autolinking: { ios: { exclude: string[] }; android: { exclude: string[] } } };
};
const pluginOptions = (name: string) =>
  (expo.plugins.find((x) => Array.isArray(x) && x[0] === name) as [string, Record<string, unknown>] | undefined)?.[1];
const pluginNames = expo.plugins.map((p) => (Array.isArray(p) ? p[0] : p));

describe('Apple Health', () => {
  const options = pluginOptions('@kingstinct/react-native-healthkit');

  it('says in plain words what is read and what is written', () => {
    expect(options?.NSHealthShareUsageDescription).toMatch(/^Rust Strength reads your body weight/);
    expect(options?.NSHealthUpdateUsageDescription).toMatch(/^Rust Strength saves the workouts and runs/);
  });

  it('asks for no background delivery: nothing reads Health in the background', () => {
    expect(options?.background).toBe(false);
  });
});

describe('Health Connect', () => {
  const health = expo.android.permissions.filter((p) => p.startsWith('android.permission.health.'));

  it('declares exactly the data types the sync uses, each one in the Play declaration', () => {
    expect(health.sort()).toEqual(
      [
        'android.permission.health.READ_STEPS',
        'android.permission.health.READ_WEIGHT',
        'android.permission.health.WRITE_ACTIVE_CALORIES_BURNED',
        'android.permission.health.WRITE_DISTANCE',
        'android.permission.health.WRITE_EXERCISE',
      ].sort(),
    );
  });

  it('still reads no step sensor itself', () => {
    expect(expo.android.blockedPermissions).toContain('android.permission.ACTIVITY_RECOGNITION');
  });

  it('links its permission screen to the same privacy policy as the store listing', () => {
    expect(pluginOptions('./plugins/withHealthConnectRationale')?.policyUrl).toBe(LEGAL.privacyPolicyUrl);
  });

  it('uses its own rationale activity, not the library plugin that would just open the app', () => {
    expect(pluginNames).not.toContain('react-native-health-connect');
    expect(pkg.dependencies).not.toHaveProperty('expo-health-connect');
  });

  it('builds for Android 8 and later, which the Health Connect SDK needs', () => {
    const android = pluginOptions('expo-build-properties')?.android as { minSdkVersion?: number } | undefined;
    expect(android?.minSdkVersion).toBe(26);
  });

  it('writes a rationale activity that opens the policy and closes', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const plugin = require('../plugins/withHealthConnectRationale.js') as {
      kotlinSource: (url: string) => string;
      ACTIVITY: string;
    };
    const source = plugin.kotlinSource('https://example.com/privacy.html');
    expect(source).toContain('package com.ruststrength.health');
    expect(source).toContain('class HealthPermissionsRationaleActivity : Activity()');
    expect(source).toContain('"https://example.com/privacy.html"');
    expect(source).toContain('finish()');
    expect(plugin.ACTIVITY).toBe('com.ruststrength.health.HealthPermissionsRationaleActivity');
  });

  it('refuses a policy link that isn’t https', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const plugin = require('../plugins/withHealthConnectRationale.js') as (c: object, p?: object) => unknown;
    expect(() => plugin({}, {})).toThrow(/policyUrl/);
    expect(() => plugin({}, { policyUrl: 'http://example.com' })).toThrow(/policyUrl/);
  });
});

describe('each platform links only its own health library', () => {
  it('keeps HealthKit and its Nitro runtime out of Android', () => {
    expect(pkg.expo.autolinking.android.exclude).toEqual(
      expect.arrayContaining(['@kingstinct/react-native-healthkit', '@react-native-healthkit/core', 'react-native-nitro-modules']),
    );
  });

  it('keeps Health Connect out of iOS', () => {
    expect(pkg.expo.autolinking.ios.exclude).toContain('react-native-health-connect');
  });

  it('pins Health Connect to the 5.x line, the last for React Native below 0.89', () => {
    expect(pkg.dependencies['react-native-health-connect']).toMatch(/^5\./);
  });
});
