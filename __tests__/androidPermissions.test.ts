/**
 * The Android permissions in app.json: what the app uses, and what the
 * libraries would add that it doesn't (each one Google Play asks about).
 */
import { readFileSync } from 'node:fs';

interface AppJson {
  expo: {
    android: { permissions: string[]; blockedPermissions: string[] };
    plugins: (string | [string, Record<string, unknown>])[];
  };
}

const { expo } = JSON.parse(readFileSync('app.json', 'utf8')) as AppJson;
const p = (name: string) => `android.permission.${name}`;
const pluginOptions = (name: string) =>
  (expo.plugins.find((x) => Array.isArray(x) && x[0] === name) as [string, Record<string, unknown>] | undefined)?.[1];

describe('Android permissions', () => {
  it('asks for vibration, which the rest timer, holds and run countdown use and no library declares', () => {
    expect(expo.android.permissions).toContain(p('VIBRATE'));
  });

  it('can hand run locations to the job scheduler, which needs the boot permission', () => {
    // expo-task-manager delivers location updates as a persisted job, and
    // Android refuses to schedule one without RECEIVE_BOOT_COMPLETED: a run
    // crashed as soon as its first locations arrived.
    expect(expo.android.permissions).toContain(p('RECEIVE_BOOT_COMPLETED'));
    expect(expo.android.blockedPermissions).not.toContain(p('RECEIVE_BOOT_COMPLETED'));
  });

  it('records a run with a foreground service, never background location', () => {
    expect(pluginOptions('expo-location')).toMatchObject({
      isAndroidForegroundServiceEnabled: true,
      isAndroidBackgroundLocationEnabled: false,
    });
    expect(expo.android.blockedPermissions).toContain(p('ACCESS_BACKGROUND_LOCATION'));
  });

  it('saves share cards without reading the photo library', () => {
    for (const name of ['READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_VISUAL_USER_SELECTED', 'READ_EXTERNAL_STORAGE']) {
      expect(expo.android.blockedPermissions).toContain(p(name));
    }
  });

  it('leaves out what it never uses: the microphone, step sensors, media playback service, overlays', () => {
    for (const name of [
      'RECORD_AUDIO',
      'ACTIVITY_RECOGNITION',
      'FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      'FOREGROUND_SERVICE_MICROPHONE',
      'SYSTEM_ALERT_WINDOW',
    ]) {
      expect(expo.android.blockedPermissions).toContain(p(name));
    }
  });

  it('never blocks one it needs', () => {
    for (const name of ['VIBRATE', 'CAMERA', 'ACCESS_FINE_LOCATION', 'POST_NOTIFICATIONS', 'FOREGROUND_SERVICE_LOCATION', 'INTERNET']) {
      expect(expo.android.blockedPermissions).not.toContain(p(name));
    }
  });
});
