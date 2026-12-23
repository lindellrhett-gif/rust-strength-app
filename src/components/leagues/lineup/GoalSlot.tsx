import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { goalIcon, goalTargetLine, goalTitle, levelTitle, maxGoalPoints } from '@/domain/leagues/goals';
import type { GoalLevel, LineupGoal } from '@/domain/leagues/types';
import type { RunDistanceUnit } from '@/domain/running/units';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** One of the four goals. Tapping it opens the choices. */
export function GoalSlot({
  place,
  goal,
  unit,
  onPress,
}: {
  /** 1 to 4. */
  place: number;
  /** Null while nothing has been chosen for it. */
  goal: (LineupGoal & { level: GoalLevel }) | null;
  unit: RunDistanceUnit;
  onPress: () => void;
}) {
  const title = goal ? goalTitle(goal.kind) : 'Choose a goal';
  const lines = goal
    ? [
        goalTargetLine(goal.kind, goal.target, unit),
        `${levelTitle(goal.level)} · up to ${maxGoalPoints(goal.level)} points`,
      ]
    : [];
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.slot, !goal && styles.empty, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={[`Goal ${place}: ${title}`, ...lines].join('. ')}
      accessibilityHint={goal ? 'Changes this goal' : undefined}
    >
      <Ionicons
        name={goal ? goalIcon(goal.kind) : 'add'}
        size={24}
        color={goal ? colors.text : colors.primary}
      />
      <View style={styles.words}>
        <Text style={goal ? styles.title : styles.add}>{title}</Text>
        {goal ? (
          <>
            <Text style={text.body}>{lines[0]}</Text>
            <Text style={[text.caption, styles.numbers]}>{lines[1]}</Text>
          </>
        ) : null}
      </View>
      <Text style={styles.chev}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  slot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 64,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  empty: { borderStyle: 'dashed', borderColor: colors.primary },
  pressed: { backgroundColor: colors.surfaceRaised },
  words: { flex: 1, gap: 2 },
  title: { ...text.label },
  add: { ...text.body, color: colors.primary, fontWeight: '700' },
  numbers: { fontVariant: ['tabular-nums'] },
  chev: { color: colors.textFaint, fontSize: 22, fontWeight: '700' },
});
