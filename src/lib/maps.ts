/**
 * Whether this build can draw maps. iOS uses Apple Maps, which needs nothing.
 * Android uses Google Maps, which needs an API key built into the app
 * (GOOGLE_MAPS_ANDROID_API_KEY, see app.config.js) and crashes without one,
 * so a build without the key shows placeholders instead of maps.
 */
import Constants from 'expo-constants';
import { Platform } from 'react-native';

export const mapsAvailable: boolean =
  Platform.OS !== 'android' || Constants.expoConfig?.extra?.googleMapsAndroid === true;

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
