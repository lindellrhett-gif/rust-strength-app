/**
 * Android's back button, for screens where iOS has the back swipe switched
 * off (a run under way, a finished workout). Without this, back on Android
 * would leave the screen that iOS deliberately holds on to.
 *
 * Only while the screen is focused, so a screen pushed on top keeps the
 * normal back. `onBack` runs instead of going back; leave it out to make back
 * do nothing. iOS has no back button, so this does nothing there.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

export function useHardwareBack(enabled: boolean, onBack?: () => void): void {
  const handler = useRef(onBack);
  useEffect(() => {
    handler.current = onBack;
  });

  useFocusEffect(
    useCallback(() => {
      if (!enabled) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        handler.current?.();
        return true;
      });
      return () => sub.remove();
    }, [enabled]),
  );
}
