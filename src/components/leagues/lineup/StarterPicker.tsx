import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SectionHeader } from '@/components/SettingRow';
import { itemIcon } from '@/domain/leagues/draft';
import { LINEUP_STARTERS, type DraftItem, type RosterItem } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

const HOW_STARTERS_SCORE = {
  title: 'How starters score',
  body: [
    'An exercise scores 2 points a working set, up to 3 sets, and 4 more if you beat your own record on it. Doing it for the first time sets a record to beat, so it adds nothing yet.',
    'An activity scores 3 points for each 10 minutes, up to 20 minutes, and 4 more if you do it on a second day.',
    'Workouts you import count toward your usual, not toward points.',
  ],
};

/** Three of the exercises you drafted, to score a bonus on this week. */
export function StarterPicker({
  roster,
  starters,
  onChange,
}: {
  roster: RosterItem[];
  starters: DraftItem[];
  onChange: (next: DraftItem[]) => void;
}) {
  const full = starters.length >= LINEUP_STARTERS;
  return (
    <View style={styles.wrap}>
      <SectionHeader title={`Starters · ${starters.length} of ${LINEUP_STARTERS}`} help={HOW_STARTERS_SCORE} />
      <Text style={text.caption}>
        {`Up to 10 points each, for sets on an exercise or minutes of an activity, with a bonus for beating your own record.${full ? ' Take one off to choose another.' : ''}`}
      </Text>
      <View style={styles.list}>
        {roster.map((r) => {
          const on = starters.includes(r.item);
          const off = !on && full;
          return (
            <Pressable
              key={r.item}
              disabled={off}
              onPress={() => onChange(on ? starters.filter((s) => s !== r.item) : [...starters, r.item])}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              accessibilityRole="checkbox"
              accessibilityLabel={r.name}
              accessibilityState={{ checked: on, disabled: off }}
            >
              <Ionicons name={itemIcon(r.item)} size={20} color={colors.textMuted} />
              <Text style={[text.body, styles.name, on && styles.on, off && styles.off]}>{r.name}</Text>
              <Ionicons
                name={on ? 'checkbox' : 'square-outline'}
                size={24}
                color={on ? colors.primary : off ? colors.border : colors.textMuted}
              />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  list: {
    overflow: 'hidden',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 52,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    // The first row's border slides under the block's own edge.
    marginTop: -1,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  pressed: { backgroundColor: colors.surfaceRaised },
  name: { flex: 1 },
  on: { fontWeight: '700' },
  off: { color: colors.textMuted },
});
