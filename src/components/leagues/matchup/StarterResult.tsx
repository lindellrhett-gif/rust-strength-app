import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { itemIcon } from '@/domain/leagues/draft';
import { pointsText } from '@/domain/leagues/standings';
import type { StarterScore } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** What one starter has scored, with the sets or minutes behind it on your own. */
export function StarterResult({ starter }: { starter: StarterScore }) {
  const activity = starter.item.startsWith('act:');
  const bonus = starter.bonus ? (activity ? 'Second day' : 'Record') : null;
  const done =
    starter.actual == null
      ? null
      : activity
        ? `${Math.floor(starter.actual)} min`
        : `${starter.actual} ${starter.actual === 1 ? 'set' : 'sets'}`;
  const points = `${pointsText(starter.points)} pts`;
  return (
    <View
      style={styles.starter}
      accessible
      accessibilityLabel={[starter.name, done, bonus, `${pointsText(starter.points)} points`].filter(Boolean).join(', ')}
    >
      <View style={styles.row}>
        <Ionicons name={itemIcon(starter.item)} size={16} color={colors.textMuted} />
        <Text style={styles.name}>{starter.name}</Text>
      </View>
      <View style={styles.row}>
        <Text style={styles.points}>{points}</Text>
        {done ? <Text style={[text.caption, styles.numbers]}>{done}</Text> : null}
        {bonus ? (
          <View style={styles.tag}>
            <Text style={styles.tagText}>{bonus}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  starter: { gap: spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs, columnGap: spacing.sm },
  name: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' },
  points: { color: colors.text, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  numbers: { fontVariant: ['tabular-nums'] },
  tag: {
    paddingVertical: 2,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.warning,
  },
  tagText: { color: colors.warning, fontSize: 12, fontWeight: '700' },
});
