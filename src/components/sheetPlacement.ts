import { Platform, StyleSheet, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { radius, spacing } from '@/theme/typography';

/**
 * Where a small pop-up sheet with a text field sits. iOS keeps it at the
 * bottom and lifts it with the keyboard (KeyboardAvoidingView). On Android a
 * pop-up is a window of its own, which isn't resized for the keyboard edge to
 * edge and may not hear about it, so a sheet at the bottom could end up under
 * the keyboard; there it sits near the top instead, as a card.
 */
export function useKeyboardSafeSheet(): { backdrop: ViewStyle[] | null; sheet: ViewStyle | null } {
  const insets = useSafeAreaInsets();
  if (Platform.OS !== 'android') return { backdrop: null, sheet: null };
  return { backdrop: [styles.backdrop, { paddingTop: insets.top + spacing.lg }], sheet: styles.sheet };
}

const styles = StyleSheet.create({
  backdrop: { justifyContent: 'flex-start', paddingHorizontal: spacing.md },
  sheet: { borderRadius: radius.lg },
});
