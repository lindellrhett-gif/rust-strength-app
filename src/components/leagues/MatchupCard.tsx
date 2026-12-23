import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { TeamName } from './TeamName';
import { matchKindTitle, matchupSides, pointsText, roundPoints, type NamedMatchupSide } from '@/domain/leagues/standings';
import type { League, LeagueWeek, Matchup } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

const RESULT_WORD = { ahead: 'Won', behind: 'Lost', level: 'Tied' } as const;

/** Where the matchup stands, in words: yours if you're in it, else only how far along it is. */
function stateLine(mine: NamedMatchupSide | null, final: boolean, started: boolean): string {
  if (final) {
    if (!mine) return 'Final';
    if (!mine.standing) return 'Final. No result for you this week';
    return mine.standing === 'ahead' ? 'Final. You won' : mine.standing === 'behind' ? 'Final. You lost' : 'Final. A tie';
  }
  if (!started) return 'Not started';
  if (!mine?.standing || mine.points == null || mine.against == null) return 'So far';
  if (mine.standing === 'level') return 'Level so far';
  const by = pointsText(Math.abs(roundPoints(mine.points - mine.against)));
  return mine.standing === 'ahead' ? `You're ahead by ${by}` : `You're behind by ${by}`;
}

const isMine = (league: League, side: NamedMatchupSide | null) => !!side && side.memberId === league.my_member_id;

function spoken(side: NamedMatchupSide, me: boolean): string {
  const points = side.points == null ? null : `${pointsText(side.points)} points`;
  return [me ? `${side.name}, you` : side.name, points, side.note].filter(Boolean).join(', ');
}

/**
 * One matchup. `hero` is your own at the top of the league: big points side by
 * side. `row` is one line per team, for lists of the week's games. Points come
 * from the live week until the server settles it, then from the matchup.
 */
export function MatchupCard({
  league,
  matchup,
  week,
  size = 'row',
  onPress,
}: {
  league: League;
  matchup: Matchup;
  /** Everyone's points for the matchup's week. Leave out for weeks that haven't started. */
  week?: LeagueWeek;
  size?: 'hero' | 'row';
  onPress?: () => void;
}) {
  const { home, away, final } = matchupSides(matchup, week, league);
  const mine = isMine(league, home) ? home : isMine(league, away) ? away : null;
  // Nobody to play means there is no game to describe: the note says they go through.
  const state = away ? stateLine(mine, final, home.points != null || away.points != null) : null;
  // Every game in a regular week is just a matchup, so only the others are named.
  const kind = matchup.kind === 'regular' ? null : matchKindTitle(matchup.kind);
  const label = [kind, spoken(home, mine === home), away && spoken(away, mine === away), state]
    .filter(Boolean)
    .join('. ');

  const body =
    size === 'hero' ? (
      <>
        {kind ? <Text style={[text.label, styles.center]}>{kind}</Text> : null}
        <View style={styles.heroTeams}>
          {/* Yours on the left, whichever side of the schedule you're on. */}
          {(away && mine === away ? [away, home] : [home, away]).map((side) =>
            side ? <HeroSide key={side.memberId ?? 'average'} side={side} me={side === mine} /> : null,
          )}
        </View>
        {state || onPress ? (
          <View style={styles.foot}>
            <Text style={styles.heroState}>{state ?? 'See the matchup'}</Text>
            {onPress ? <Ionicons name="chevron-forward" size={18} color={colors.textMuted} /> : null}
          </View>
        ) : null}
      </>
    ) : (
      <View style={styles.rowInner}>
        <View style={styles.rowTeams}>
          {kind ? <Text style={text.label}>{kind}</Text> : null}
          <RowSide side={home} me={mine === home} final={final} />
          {away ? <RowSide side={away} me={mine === away} final={final} /> : null}
          {state ? <Text style={text.caption}>{state}</Text> : null}
        </View>
        {onPress ? <Ionicons name="chevron-forward" size={18} color={colors.textFaint} /> : null}
      </View>
    );

  const box = size === 'hero' ? styles.hero : styles.row;
  if (!onPress) {
    return (
      <View style={box} accessible accessibilityLabel={label}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [box, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens the matchup"
    >
      {body}
    </Pressable>
  );
}

function HeroSide({ side, me }: { side: NamedMatchupSide; me: boolean }) {
  return (
    <View style={styles.heroSide}>
      <TeamName name={side.name} isMe={me} style={styles.center} />
      {side.points == null && side.note ? null : (
        <Text style={styles.heroPoints} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
          {side.points == null ? '–' : pointsText(side.points)}
        </Text>
      )}
      {side.note ? <Text style={[text.caption, styles.center]}>{side.note}</Text> : null}
    </View>
  );
}

function RowSide({ side, me, final }: { side: NamedMatchupSide; me: boolean; final: boolean }) {
  return (
    <View style={styles.rowSide}>
      <View style={styles.rowName}>
        <TeamName name={side.name} isMe={me} />
        {side.note ? <Text style={text.caption}>{side.note}</Text> : null}
      </View>
      {final && side.memberId && side.standing ? <Text style={text.caption}>{RESULT_WORD[side.standing]}</Text> : null}
      {side.points == null && side.note ? null : (
        <Text style={styles.rowPoints}>{side.points == null ? '–' : pointsText(side.points)}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pressed: { backgroundColor: colors.surfaceRaised },
  heroTeams: { flexDirection: 'row', gap: spacing.md },
  heroSide: { flex: 1, alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  center: { textAlign: 'center' },
  heroPoints: { color: colors.text, fontSize: 40, fontWeight: '800', fontVariant: ['tabular-nums'] },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  heroState: { ...text.body, color: colors.textMuted, textAlign: 'center', flexShrink: 1 },
  row: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    marginTop: -1,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  rowInner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowTeams: { flex: 1, gap: spacing.xs },
  rowSide: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  rowName: { flex: 1, gap: 2 },
  rowPoints: { color: colors.text, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'], textAlign: 'right' },
});
