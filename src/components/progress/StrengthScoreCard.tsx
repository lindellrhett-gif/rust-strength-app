import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useStrengthScore } from '@/data/strengthScore';
import {
  FAMILY_LABEL,
  LEVEL_LABEL,
  blockerMessage,
  formatMultiple,
  formatScore,
  scoreLabel,
  type LiftResult,
  type StrengthLevel,
} from '@/domain/strengthScore';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** A level's colour, cool to warm as it climbs, on the app's dark ground. */
export const LEVEL_COLOR: Record<StrengthLevel, string> = {
  beginner: colors.textMuted,
  novice: '#C7D2DC',
  intermediate: '#59C2FF',
  advanced: '#3ECF8E',
  elite: '#F5B14C',
};

/** "Intermediate" for a lift with a level, else its bodyweight multiple, else nothing. */
export function liftBadge(lift: LiftResult): { label: string; color: string } | null {
  if (lift.level) return { label: LEVEL_LABEL[lift.level.level], color: LEVEL_COLOR[lift.level.level] };
  if (lift.multiple != null) return { label: `${formatMultiple(lift.multiple)} BW`, color: colors.textMuted };
  return null;
}

/**
 * Progress's compact Strength Score: the number, or what it still needs,
 * and the main lifts' levels. Opens the detail screen. Hidden until a main
 * lift has been logged.
 */
export function StrengthScoreCard() {
  const router = useRouter();
  const { score } = useStrengthScore();
  // Shown too when every lift was left out as a typo: this is the way to the list.
  if (!score || (score.lifts.length === 0 && score.excluded.length === 0)) return null;

  const value = score.score;
  const badges = score.lifts
    .map((l) => ({ lift: l, badge: liftBadge(l) }))
    .filter((b): b is { lift: LiftResult; badge: NonNullable<ReturnType<typeof liftBadge>> } => b.badge != null)
    .slice(0, 3);
  const spoken = value
    ? `Strength Score, ${formatScore(value)} ${scoreLabel(value)}`
    : `Strength Score. ${blockerMessage(score) ?? ''}`;

  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      onPress={() => router.push('/strength')}
      accessibilityRole="button"
      accessibilityLabel={`${spoken}. ${badges.map((b) => `${FAMILY_LABEL[b.lift.family]} ${b.badge.label}`).join(', ')}`}
    >
      <View style={styles.top}>
        <Text style={text.label}>STRENGTH SCORE</Text>
        <Text style={styles.chev}>›</Text>
      </View>
      {value ? (
        <View style={styles.valueRow}>
          <Text style={styles.value}>{formatScore(value)}</Text>
          <Text style={text.caption}>{scoreLabel(value)}</Text>
        </View>
      ) : (
        <Text style={text.bodyMuted}>{blockerMessage(score)}</Text>
      )}
      {badges.length > 0 ? (
        <View style={styles.badges}>
          {badges.map(({ lift, badge }) => (
            <Text key={lift.family} style={styles.badge} numberOfLines={1}>
              {FAMILY_LABEL[lift.family]} <Text style={{ color: badge.color }}>{badge.label}</Text>
            </Text>
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.xs,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  pressed: { backgroundColor: colors.border },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  chev: { color: colors.textMuted, fontSize: 22, fontWeight: '700' },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  value: { color: colors.text, fontSize: 32, fontWeight: '800', fontVariant: ['tabular-nums'] },
  badges: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: 2 },
  badge: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },
});
