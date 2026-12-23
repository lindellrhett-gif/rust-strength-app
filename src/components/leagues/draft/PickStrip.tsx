import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { pickOwner, pickRound } from '@/domain/leagues/draft';
import type { DraftTeam } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { spacing } from '@/theme/typography';

const CELL = 64;

/** The picks coming up, in snake order, starting with the one on the clock. */
export function PickStrip({
  current,
  total,
  teams,
}: {
  current: number;
  total: number;
  teams: DraftTeam[];
}) {
  const { fontScale } = useWindowDimensions();
  // Two rounds ahead: enough to see the order turn round and come back.
  const upcoming = useMemo(() => {
    const last = Math.min(total, current + teams.length * 2 - 1);
    return Array.from({ length: Math.max(0, last - current + 1) }, (_, i) => {
      const pick = current + i;
      const round = pickRound(pick, teams.length);
      return {
        pick,
        round,
        team: pickOwner(pick, teams),
        newRound: i > 0 && round !== pickRound(pick - 1, teams.length),
      };
    });
  }, [current, total, teams]);

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroller}
      contentContainerStyle={styles.row}
      // Back to the pick on the clock when it moves on.
      key={current}
      accessibilityLabel="Next picks"
    >
      {upcoming.map(({ pick, round, team, newRound }) => {
        const now = pick === current;
        const name = team.is_me ? 'You' : team.team_name;
        return (
          <View key={pick} style={styles.group}>
            {newRound ? <Text style={styles.round}>{`Round\n${round}`}</Text> : null}
            <View
              style={[styles.cell, { width: CELL * Math.min(fontScale, 1.6) }]}
              accessible
              accessibilityLabel={`${now ? 'On the clock' : `Pick ${pick}`}, round ${round}: ${name}`}
            >
              <Avatar
                name={team.team_name}
                size={40}
                ringColor={now ? colors.primary : team.is_me ? colors.warning : null}
              />
              <Text style={[styles.name, team.is_me && styles.me]} numberOfLines={1}>
                {name}
              </Text>
              <Text style={[styles.pick, now && styles.now]} numberOfLines={1}>
                {now ? 'Now' : `Pick ${pick}`}
              </Text>
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroller: { flexGrow: 0 },
  row: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  group: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  round: { color: colors.textMuted, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  cell: { alignItems: 'center', gap: 2 },
  name: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  me: { color: colors.text, fontWeight: '800' },
  pick: { color: colors.textMuted, fontSize: 12, fontVariant: ['tabular-nums'] },
  now: { color: colors.primary, fontWeight: '800' },
});
