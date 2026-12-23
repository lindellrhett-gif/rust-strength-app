import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { weekTitle } from '@/domain/leagues/standings';
import type { League } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** Steps through the season a week at a time. */
export function WeekPicker({
  league,
  week,
  onChange,
}: {
  league: League;
  week: number;
  onChange: (week: number) => void;
}) {
  const now = week === league.current_week && league.status === 'active';
  return (
    <View style={styles.row}>
      <Step
        icon="chevron-back"
        label="Previous week"
        disabled={week <= 1}
        onPress={() => onChange(week - 1)}
      />
      <Text style={styles.title} accessibilityLiveRegion="polite">
        {weekTitle(league, week)}
        {now ? <Text style={styles.now}> · this week</Text> : null}
      </Text>
      <Step
        icon="chevron-forward"
        label="Next week"
        disabled={week >= league.total_weeks}
        onPress={() => onChange(week + 1)}
      />
    </View>
  );
}

function Step({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: 'chevron-back' | 'chevron-forward';
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.step, pressed && styles.pressed, disabled && styles.disabled]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <Ionicons name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { ...text.heading, flex: 1, textAlign: 'center' },
  now: { color: colors.textMuted, fontWeight: '400' },
  step: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pressed: { backgroundColor: colors.surfaceRaised },
  disabled: { opacity: 0.4 },
});
