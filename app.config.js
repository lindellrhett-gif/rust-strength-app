/**
 * App config. Every setting lives in app.json; this file adds one fix-up for
 * all builds and adjusts development builds, so "Rust Strength Dev" installs
 * next to the real app on the same phone instead of replacing it.
 *
 * EAS sets APP_VARIANT from the build profile in eas.json. Production and
 * preview builds otherwise get app.json unchanged.
 */
const { withAndroidManifest, withAndroidStyles, withGradleProperties, withInfoPlist } = require('expo/config-plugins');

/**
 * expo-task-manager declares the "fetch" background mode for every app that
 * installs it. Rust Strength never fetches in the background; it only needs
 * "location" (recording a run with the screen locked) and "audio" (spoken
 * splits). App Review asks about background modes an app does not use, so
 * this one is removed.
 */
const withoutBackgroundFetch = (config) =>
  withInfoPlist(config, (c) => {
    const modes = c.modResults.UIBackgroundModes;
    if (Array.isArray(modes)) c.modResults.UIBackgroundModes = modes.filter((m) => m !== 'fetch');
    return c;
  });

/**
 * expo-dev-client adds a local-network (Bonjour) entry so the dev app can find
 * the dev server on your PC. Store builds have no dev server to find.
 */
const withoutDevServerDiscovery = (config) =>
  withInfoPlist(config, (c) => {
    delete c.modResults.NSBonjourServices;
    delete c.modResults.NSLocalNetworkUsageDescription;
    return c;
  });

/**
 * expo-audio's background playback is for iOS: it keeps spoken splits going
 * with the screen locked. On Android it also declares a media-playback
 * foreground service, which the app never starts (it plays no audio through
 * expo-audio; the run's location service keeps speech going) and which Google
 * Play would ask to have justified. Its permission is blocked in app.json;
 * this takes the service out. Listed before app.json's plugins so it runs
 * after expo-audio's own change (Expo runs the newest manifest change first).
 */
const AUDIO_PLAYBACK_SERVICE = 'expo.modules.audio.service.AudioControlsService';
const withoutAndroidAudioPlaybackService = (config) =>
  withAndroidManifest(config, (c) => {
    for (const app of c.modResults.manifest.application ?? []) {
      if (app.service) app.service = app.service.filter((s) => s.$?.['android:name'] !== AUDIO_PLAYBACK_SERVICE);
    }
    return c;
  });

/**
 * expo-system-ui is what makes Android follow app.json's userInterfaceStyle
 * ("dark": dark system dialogs, pickers and navigation bar) and backgroundColor.
 * iOS already gets both from Info.plist and the app's own views, so the
 * package is left out of the iOS build (package.json, autolinking) and the
 * one Info.plist key its plugin would add there is taken out again, which
 * keeps the iOS app exactly as it was.
 */
const withoutIosRootViewBackgroundColor = (config) =>
  withInfoPlist(config, (c) => {
    delete c.modResults.RCTRootViewBackgroundColor;
    return c;
  });

/**
 * The app is always dark, but Android's own dialogs (Alert, the permission
 * explainers it shows itself) follow the activity's theme, which is DayNight
 * and was set up in day mode: expo-system-ui only switches to night mode
 * after the activity has started, and MainActivity handles uiMode changes
 * itself, so the theme is never rebuilt and alerts came up white. The theme
 * is made dark outright, with the app's blue for dialog buttons. Android only.
 */
const ANDROID_ACCENT = '#4F8CFF';
const withDarkAndroidTheme = (config) =>
  withAndroidStyles(config, (c) => {
    const theme = (c.modResults.resources.style ?? []).find((s) => s.$?.name === 'AppTheme');
    if (theme) {
      theme.$.parent = 'Theme.AppCompat.NoActionBar';
      theme.item = (theme.item ?? []).filter((i) => i.$?.name !== 'colorAccent');
      theme.item.push({ $: { name: 'colorAccent' }, _: ANDROID_ACCENT });
    }
    return c;
  });

/**
 * Release builds shrink and obfuscate the Java and Kotlin code with R8
 * (app.json, expo-build-properties: enableMinifyInReleaseBuilds), which Google
 * Play asks for. R8 runs inside Gradle and ran out of memory with the
 * template's 2 GB heap, so Gradle gets 4 GB. Android only.
 */
const GRADLE_JVM_ARGS = '-Xmx4096m -XX:MaxMetaspaceSize=1024m';
const withGradleHeapForR8 = (config) =>
  withGradleProperties(config, (c) => {
    const props = c.modResults.filter((p) => !(p.type === 'property' && p.key === 'org.gradle.jvmargs'));
    props.push({ type: 'property', key: 'org.gradle.jvmargs', value: GRADLE_JVM_ARGS });
    c.modResults = props;
    return c;
  });

/**
 * Sign in with Google needs Google's iOS client id, which differs between the
 * real app and the dev app (each is tied to its bundle id). They come from
 * the EAS environment as EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID and, for the dev
 * app, EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID_DEV; Google's sheet returns to the
 * app on that id reversed. A build without one leaves Google out, and the app
 * then doesn't offer it (src/lib/socialSignIn.ts).
 */
function googleSignIn(clientId) {
  const suffix = '.apps.googleusercontent.com';
  if (!clientId || !clientId.endsWith(suffix)) return [];
  const iosUrlScheme = `com.googleusercontent.apps.${clientId.slice(0, -suffix.length)}`;
  return [['@react-native-google-signin/google-signin', { iosUrlScheme }]];
}

/**
 * react-native-maps draws with Google Maps on Android, which needs an API key
 * in the manifest. It comes from the EAS environment as
 * GOOGLE_MAPS_ANDROID_API_KEY (a plain EAS variable, not EXPO_PUBLIC: the app
 * code never reads it). Without one, Google Maps would crash the first screen
 * that shows a map, so extra.googleMapsAndroid, read from the config built
 * into the app, tells it to show a placeholder instead (src/lib/maps.ts).
 * iOS uses Apple Maps and needs no key.
 */
function withGoogleMaps(config) {
  const apiKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY || '';
  const extra = { ...config.extra, googleMapsAndroid: apiKey.length > 0 };
  if (!apiKey) return { extra };
  const android = config.android ?? {};
  return {
    extra,
    android: { ...android, config: { ...android.config, googleMaps: { apiKey } } },
  };
}

/**
 * EAS keeps the build number on its servers (appVersionSource "remote") and
 * passes it to the build as EAS_BUILD_IOS_BUILD_NUMBER. The app gets it from
 * EAS, but @bacons/apple-targets only reads ios.buildNumber, so without this
 * the widget extension is built as 1 and Xcode warns that it doesn't match the
 * app. Outside EAS builds this leaves the config as it is.
 */
function withBuildNumber(ios) {
  const buildNumber = process.env.EAS_BUILD_IOS_BUILD_NUMBER;
  return buildNumber ? { ...ios, buildNumber } : ios;
}

module.exports = ({ config }) => {
  const isDev = process.env.APP_VARIANT === 'development';
  const base = {
    ...config,
    ...withGoogleMaps(config),
    ios: withBuildNumber(config.ios),
    plugins: [
      withoutAndroidAudioPlaybackService,
      ...(config.plugins ?? []),
      withDarkAndroidTheme,
      withGradleHeapForR8,
      // In this order: Expo runs the newest Info.plist change first, so this
      // removal, added before expo-system-ui, runs after it.
      withoutIosRootViewBackgroundColor,
      'expo-system-ui',
      ...googleSignIn(
        isDev ? process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID_DEV : process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
      ),
      withoutBackgroundFetch,
      ...(isDev ? [] : [withoutDevServerDiscovery]),
    ],
  };
  if (!isDev) return base;
  return {
    ...base,
    name: 'Rust Strength Dev',
    scheme: 'ruststrength-dev',
    ios: { ...base.ios, bundleIdentifier: 'com.ruststrength.app.dev' },
    android: { ...base.android, package: 'com.ruststrength.app.dev' },
  };
};
