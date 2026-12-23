import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useRecapPromptHidden } from '@/data/monthlyRecap';
import { useTrainedDates } from '@/data/stats';
import { monthName, recapPromptMonth } from '@/domain/monthlyRecap';
import { todayLocal } from '@/lib/dates';
import { useAuth } from '@/providers/AuthProvider';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/typography';

/**
 * One line on Today in the first week of a month: last month's recap is
 * ready, if anything was trained in it. Kept to a single row so Today still
 * fits without scrolling; hidden for that month on this phone with the ×.
 */
export function RecapPromptCard() {
  const router = useRouter();
  const { userId } = useAuth();
  const dates = useTrainedDates();
  const month = dates.data ? recapPromptMonth(todayLocal(), dates.data) : null;
  const [hidden, hide] = useRecapPromptHidden(userId, month);

  // Nothing until storage has answered, so a hidden card never flashes up.
  if (!month || hidden !== false) return null;

  return (
    <View style={styles.row}>
      <Pressable
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
        onPress={() => router.push({ pathname: '/recap', params: { month } })}
        accessibilityRole="button"
        accessibilityLabel={`Your ${monthName(month)} recap is ready. Open it.`}
      >
        <Ionicons name="calendar" size={18} color={colors.primary} />
        <Text style={styles.text} numberOfLines={1}>
          Your {monthName(month)} recap is ready
        </Text>
        <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
      </Pressable>
      <Pressable
        onPress={hide}
        hitSlop={10}
        style={styles.close}
        accessibilityRole="button"
        accessibilityLabel={`Hide the ${monthName(month)} recap`}
      >
        <Ionicons name="close" size={18} color={colors.textMuted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm + 2,
    paddingLeft: spacing.md,
  },
  pressed: { backgroundColor: colors.surfaceRaised },
  text: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' },
  close: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2 },
});
