// app.config.js adds Google's native setup only for a build given its client id.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const appConfig = require('../app.config.js') as (ctx: { config: Record<string, unknown> }) => {
  plugins: unknown[];
  ios?: { bundleIdentifier?: string };
  android?: { package?: string; config?: { googleMaps?: { apiKey?: string } } };
  extra?: Record<string, unknown>;
};

const config = {
  name: 'Rust Strength',
  plugins: ['expo-router'],
  ios: { bundleIdentifier: 'com.ruststrength.app' },
  android: { package: 'com.ruststrength.app' },
  extra: { eas: { projectId: 'test' } },
};

const googlePlugin = (plugins: unknown[]) =>
  plugins.find((p) => Array.isArray(p) && p[0] === '@react-native-google-signin/google-signin') as
    | [string, { iosUrlScheme: string }]
    | undefined;

describe('app.config.js', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('leaves Google out of a build without a client id', () => {
    delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
    expect(googlePlugin(appConfig({ config }).plugins)).toBeUndefined();
  });

  it('returns to the app on the client id reversed', () => {
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = '123456-abcdef.apps.googleusercontent.com';
    expect(googlePlugin(appConfig({ config }).plugins)?.[1]).toEqual({
      iosUrlScheme: 'com.googleusercontent.apps.123456-abcdef',
    });
  });

  it('ignores something that is not a Google iOS client id', () => {
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = 'not-a-client-id';
    expect(googlePlugin(appConfig({ config }).plugins)).toBeUndefined();
  });

  it('gives the dev app its own bundle id and its own Google client', () => {
    process.env.APP_VARIANT = 'development';
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = '123456-real.apps.googleusercontent.com';
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID_DEV = '123456-dev.apps.googleusercontent.com';
    const dev = appConfig({ config });
    expect(dev.ios?.bundleIdentifier).toBe('com.ruststrength.app.dev');
    expect(googlePlugin(dev.plugins)?.[1].iosUrlScheme).toBe('com.googleusercontent.apps.123456-dev');
  });

  it('leaves the Google Maps key out, and tells the app, when the build has none', () => {
    delete process.env.GOOGLE_MAPS_ANDROID_API_KEY;
    const built = appConfig({ config });
    expect(built.android?.config?.googleMaps).toBeUndefined();
    expect(built.extra).toEqual({ eas: { projectId: 'test' }, googleMapsAndroid: false });
  });

  it('puts the Google Maps key in the Android config when the build has one', () => {
    process.env.GOOGLE_MAPS_ANDROID_API_KEY = 'maps-key';
    const built = appConfig({ config });
    expect(built.android?.config?.googleMaps?.apiKey).toBe('maps-key');
    expect(built.android?.package).toBe('com.ruststrength.app');
    expect(built.extra?.googleMapsAndroid).toBe(true);
  });

  it('keeps the Google Maps key in the dev app', () => {
    process.env.APP_VARIANT = 'development';
    process.env.GOOGLE_MAPS_ANDROID_API_KEY = 'maps-key';
    const dev = appConfig({ config });
    expect(dev.android?.package).toBe('com.ruststrength.app.dev');
    expect(dev.android?.config?.googleMaps?.apiKey).toBe('maps-key');
  });
});
