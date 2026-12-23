import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/typography';

/** One line about something that changed or isn't working, with an optional way to deal with it. */
export function Notice({
  icon,
  words,
  action,
  onAction,
}: {
  icon: 'cloud-offline-outline' | 'information-circle-outline';
  words: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.box}>
      <Ionicons name={icon} size={18} color={colors.textMuted} />
      <Text style={styles.words} accessibilityLiveRegion="polite">
        {words}
      </Text>
      {action ? (
        <Pressable onPress={onAction} style={styles.action} accessibilityRole="button" accessibilityLabel={action}>
          <Text style={styles.actionText}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
    paddingLeft: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  words: { flex: 1, paddingVertical: spacing.sm, paddingRight: spacing.sm, color: colors.text, fontSize: 14 },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md },
  actionText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
});
