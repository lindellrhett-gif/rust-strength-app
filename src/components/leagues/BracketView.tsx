import { StyleSheet, Text, View } from 'react-native';

import { TeamName } from './TeamName';
import { playoffBracket, pointsText, type BracketGame, type BracketSide } from '@/domain/leagues/standings';
import type { League } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** The playoffs, round by round. Before the places are settled it shows who'd be in them today. */
export function BracketView({ league }: { league: League }) {
  const rounds = playoffBracket(league);
  if (rounds.length === 0) return null;
  // Every place still open, rather than one waiting on a semifinal.
  const guess = rounds.every((r) => r.provisional);

  return (
    <View style={styles.wrap}>
      {guess ? <Text style={text.caption}>If the regular season ended today:</Text> : null}
      {rounds.map((round) => (
        <View key={round.week} style={styles.round}>
          <Text style={text.label}>{round.title.toUpperCase()}</Text>
          {round.games.map((game) => (
            <Game key={`${game.kind}-${game.slot}`} league={league} game={game} named={round.games.length > 1} />
          ))}
        </View>
      ))}
    </View>
  );
}

function Game({ league, game, named }: { league: League; game: BracketGame; named: boolean }) {
  const { matchup, home, away } = game;
  const settled = matchup?.final ?? false;
  return (
    <View style={styles.game}>
      {named ? <Text style={text.caption}>{game.title}</Text> : null}
      <Side
        league={league}
        side={home}
        points={settled ? (matchup?.home_points ?? null) : null}
        won={settled && matchup?.home_result === 'win'}
      />
      {away ? (
        <Side
          league={league}
          side={away}
          points={settled ? (matchup?.away_points ?? null) : null}
          won={settled && matchup?.away_result === 'win'}
        />
      ) : (
        <Text style={text.caption}>Goes through without a game</Text>
      )}
    </View>
  );
}

function Side({
  league,
  side,
  points,
  won,
}: {
  league: League;
  side: BracketSide;
  points: number | null;
  won: boolean;
}) {
  return (
    <View style={styles.side} accessible>
      <Text style={styles.seed} accessibilityLabel={side.seed ? `Seed ${side.seed}` : undefined}>
        {side.seed ?? ''}
      </Text>
      <View style={styles.name}>
        {side.name ? (
          <TeamName name={side.name} isMe={side.memberId === league.my_member_id} />
        ) : (
          <Text style={text.bodyMuted}>{side.label}</Text>
        )}
      </View>
      {won ? <Text style={text.caption}>Won</Text> : null}
      {points != null ? <Text style={styles.points}>{pointsText(points)}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  round: { gap: spacing.sm },
  game: {
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  side: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  seed: { ...text.caption, minWidth: 14, fontVariant: ['tabular-nums'] },
  name: { flex: 1 },
  points: { ...text.body, fontWeight: '700', fontVariant: ['tabular-nums'], textAlign: 'right' },
});
