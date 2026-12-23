import { StyleSheet, Text, View } from 'react-native';

import { cheerText } from '@/domain/leagues/cheers';
import { teamName } from '@/domain/leagues/standings';
import type { Cheer, League } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** What the two teams have said to each other this week, newest first. */
export function CheerList({ league, cheers }: { league: League; cheers: Cheer[] }) {
  return (
    <View style={styles.list}>
      {cheers.map((cheer) => {
        const mine = cheer.from === league.my_member_id;
        const from = mine ? 'You' : teamName(league, cheer.from);
        return (
          <View
            key={cheer.id}
            style={[styles.cheer, mine && styles.mine]}
            accessible
            accessibilityLabel={`${from}: ${cheerText(cheer.phrase)}`}
          >
            <Text style={text.caption}>{from}</Text>
            <Text style={text.body}>{cheerText(cheer.phrase)}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  cheer: {
    alignSelf: 'flex-start',
    maxWidth: '85%',
    gap: 2,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceRaised,
  },
  mine: { alignSelf: 'flex-end' },
});
