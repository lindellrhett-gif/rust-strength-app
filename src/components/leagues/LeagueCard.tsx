import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ordinal, recordText } from '@/domain/leagues/standings';
import { leagueLine } from '@/domain/leagues/status';
import type { LeagueListItem } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** "Your team · 6 teams · 3-1, 2nd": the quieter line under what's happening now. */
function aboutLine(item: LeagueListItem): string {
  const place =
    item.my_rank != null && item.status !== 'forming' && item.status !== 'drafting'
      ? `${recordText(item)}, ${ordinal(item.my_rank)}`
      : null;
  return [item.my_team, `${item.members} ${item.members === 1 ? 'team' : 'teams'}`, place].filter(Boolean).join(' · ');
}

/**
 * One of your leagues. `strip` is the small card on the Friends tab: the name
 * and what's happening. The full one adds your team and where it stands.
 */
export function LeagueCard({
  item,
  now,
  strip = false,
  onPress,
}: {
  item: LeagueListItem;
  now: Date;
  strip?: boolean;
  onPress: () => void;
}) {
  const line = leagueLine(item, now);
  const about = aboutLine(item);
  // The dot is only a second sign: the words already ask for something.
  const waiting = line.tone === 'action';

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, strip && styles.strip, waiting && styles.waiting, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${item.name}. ${line.text}${strip ? '' : `. ${about}`}`}
    >
      <View style={styles.words}>
        <Text style={strip ? styles.stripName : text.heading} numberOfLines={strip ? 1 : 2}>
          {item.name}
        </Text>
        <View style={styles.line}>
          {waiting ? <Ionicons name="alert-circle" size={15} color={colors.warning} /> : null}
          <Text
            style={[strip ? text.caption : text.body, styles.lineText, line.tone === 'quiet' && styles.quiet]}
            numberOfLines={strip ? 2 : 3}
          >
            {line.text}
          </Text>
        </View>
        {strip ? null : (
          <Text style={text.caption} numberOfLines={2}>
            {about}
          </Text>
        )}
      </View>
      {strip ? null : <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  strip: { width: 210, alignItems: 'flex-start', padding: spacing.md, borderRadius: radius.md },
  waiting: { borderColor: colors.warning },
  pressed: { backgroundColor: colors.surfaceRaised },
  words: { flex: 1, gap: spacing.xs },
  stripName: { color: colors.text, fontSize: 15, fontWeight: '700' },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  lineText: { color: colors.text, flexShrink: 1 },
  quiet: { color: colors.textMuted },
});
