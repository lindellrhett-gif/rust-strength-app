import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { formatGoalAmount, goalIcon, goalTitle, levelTitle } from '@/domain/leagues/goals';
import { pointsText } from '@/domain/leagues/standings';
import type { GoalScore } from '@/domain/leagues/types';
import type { RunDistanceUnit } from '@/domain/running/units';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** "3 of 4 days", when the numbers are yours to see. */
function amounts(goal: GoalScore, unit: RunDistanceUnit): string | null {
  if (goal.actual == null || goal.target == null) return null;
  const [done] = formatGoalAmount(goal.kind, goal.actual, unit).split(' ');
  return `${done} of ${formatGoalAmount(goal.kind, goal.target, unit)}`;
}

/**
 * How one goal is going: a percentage for everyone, and the numbers behind it
 * on your own.
 */
export function GoalResult({ goal, unit }: { goal: GoalScore; unit: RunDistanceUnit }) {
  const percent = Math.min(100, Math.max(0, Math.round(goal.percent)));
  const mine = amounts(goal, unit);
  const points = `${pointsText(goal.points)} of ${pointsText(goal.max_points)}`;
  return (
    <View
      style={styles.goal}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={[
        goalTitle(goal.kind),
        levelTitle(goal.level),
        goal.met ? 'met' : null,
        mine,
        `${points} points`,
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityValue={{ min: 0, max: 100, now: percent, text: `${percent}%` }}
    >
      <View style={styles.row}>
        <Ionicons name={goalIcon(goal.kind)} size={16} color={colors.textMuted} />
        <Text style={styles.title}>{goalTitle(goal.kind)}</Text>
      </View>
      <View style={styles.row}>
        <Text style={[text.caption, styles.grow]}>{levelTitle(goal.level)}</Text>
        {goal.met ? (
          <>
            <Ionicons name="checkmark-circle" size={14} color={colors.success} />
            <Text style={styles.met}>Met</Text>
          </>
        ) : null}
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${percent}%` }, goal.met && styles.fillMet]} />
      </View>
      <View style={styles.row}>
        <Text style={[text.caption, styles.grow, styles.numbers]}>{`${percent}%`}</Text>
        <Text style={[text.caption, styles.points]}>{`${points} pts`}</Text>
      </View>
      {mine ? <Text style={[text.caption, styles.numbers]}>{mine}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  goal: { gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  grow: { flex: 1 },
  title: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '700' },
  met: { color: colors.success, fontSize: 13, fontWeight: '700' },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill, backgroundColor: colors.primary },
  fillMet: { backgroundColor: colors.success },
  numbers: { fontVariant: ['tabular-nums'] },
  points: { color: colors.text, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
