import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { TeamName } from './TeamName';
import { memberById, playoffSpots, pointsText, recordText, teamName } from '@/domain/leagues/standings';
import type { League } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** From this text size up, the record and points go under the name instead of squeezing it out. */
const STACK_FROM_SCALE = 1.4;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Everyone's record and points over the weeks that are final, with the playoff places marked. */
export function StandingsTable({ league }: { league: League }) {
  const stacked = useWindowDimensions().fontScale >= STACK_FROM_SCALE;
  const spots = playoffSpots(league);
  // A team that left keeps its row but not a place, so the line goes under the last team still playing for one.
  const inIt = league.standings.filter((s) => memberById(league, s.member_id)?.status === 'active');
  const ties = league.standings.some((s) => s.ties > 0);
  const firstOut = league.status === 'finished' ? null : (inIt[spots]?.member_id ?? null);

  return (
    <View style={styles.wrap}>
      <View style={styles.table}>
        {stacked ? null : (
          <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Text style={[styles.rank, styles.head]}>#</Text>
            <Text style={[styles.team, styles.head]}>Team</Text>
            <Text style={[styles.record, styles.head]}>{ties ? 'W-L-T' : 'W-L'}</Text>
            <Text style={[styles.points, styles.head]}>Points</Text>
          </View>
        )}
        {league.standings.map((s) => {
          const member = memberById(league, s.member_id);
          const name = teamName(league, s.member_id);
          return (
            <View
              key={s.member_id}
              style={[styles.row, styles.divided, member?.is_me && styles.mine, s.member_id === firstOut && styles.cut]}
              accessible
              accessibilityLabel={[
                `${s.rank}`,
                member?.is_me ? `${name}, you` : name,
                count(s.wins, 'win', 'wins'),
                count(s.losses, 'loss', 'losses'),
                ...(s.ties > 0 ? [count(s.ties, 'tie', 'ties')] : []),
                `${pointsText(s.points)} points`,
              ].join(', ')}
            >
              <Text style={styles.rank}>{s.rank}</Text>
              <View style={styles.team}>
                <TeamName name={name} isMe={member?.is_me} />
                {stacked ? <Text style={text.caption}>{`${recordText(s)} · ${pointsText(s.points)} points`}</Text> : null}
              </View>
              {stacked ? null : (
                <>
                  <Text style={styles.record}>{recordText(s)}</Text>
                  <Text style={styles.points}>{pointsText(s.points)}</Text>
                </>
              )}
            </View>
          );
        })}
      </View>
      {/* Once it's over, the bracket shows who was in the playoffs. */}
      {league.status === 'finished' ? null : (
        <Text style={text.caption}>
          {firstOut != null ? `The top ${spots} make the playoffs, above the thicker line. ` : 'Everyone makes the playoffs. '}
          Ties in the record go to whoever has more points.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  table: {
    overflow: 'hidden',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  divided: { borderTopWidth: 1, borderTopColor: colors.border },
  cut: { borderTopWidth: 3, borderTopColor: colors.textFaint },
  mine: { backgroundColor: colors.surfaceRaised },
  head: { ...text.label },
  rank: { ...text.body, color: colors.textMuted, minWidth: 22, fontVariant: ['tabular-nums'] },
  team: { flex: 1 },
  record: { ...text.body, minWidth: 48, textAlign: 'right', fontVariant: ['tabular-nums'] },
  points: { ...text.body, fontWeight: '700', minWidth: 60, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
