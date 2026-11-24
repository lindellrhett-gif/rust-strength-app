/**
 * Whether this build can draw maps. iOS uses Apple Maps, which needs nothing.
 * Android uses Google Maps, which needs an API key built into the app
 * (GOOGLE_MAPS_ANDROID_API_KEY, see app.config.js) and crashes without one,
 * so a build without the key shows placeholders instead of maps.
 *
 * The answer comes from the app config embedded in the installed build
 * (expo-constants writes it when the native app is built, with the same
 * environment as the manifest), not Constants.expoConfig: in a dev build that
 * one comes from the dev server and your local .env, which may not match the
 * build on the phone.
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/** The embedded app config says the build has a Google Maps key. Android passes it as JSON text. */
export function hasGoogleMapsKey(embedded: unknown): boolean {
  let config: unknown = embedded;
  if (typeof embedded === 'string') {
    try {
      config = JSON.parse(embedded);
    } catch {
      return false;
    }
  }
  const extra = (config as { extra?: { googleMapsAndroid?: unknown } } | null)?.extra;
  return extra?.googleMapsAndroid === true;
}

function embeddedAppConfig(): unknown {
  return requireOptionalNativeModule<{ manifest?: unknown }>('ExponentConstants')?.manifest ?? null;
}

export const mapsAvailable: boolean = Platform.OS !== 'android' || hasGoogleMapsKey(embeddedAppConfig());

/**
 * Google Maps in the app's dark colours, with shops and other points of
 * interest hidden, to match Apple Maps' dark style on iOS (Google Maps
 * ignores userInterfaceStyle and showsPointsOfInterests).
 */
export const DARK_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#14181D' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#9AA7B4' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0B0D10' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#1C222A' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#14181D' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#2A323C' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0B0D10' }] },
  { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{ color: '#14181D' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#2A323C' }] },
];
