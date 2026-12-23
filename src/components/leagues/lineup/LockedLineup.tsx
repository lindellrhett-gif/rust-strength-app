import { StyleSheet, Text, View } from 'react-native';

import { GoalResult } from '../matchup/GoalResult';
import { StarterResult } from '../matchup/StarterResult';
import { Card } from '@/components/Card';
import { goalTargetLine, goalTitle, levelTitle } from '@/domain/leagues/goals';
import { pointsText } from '@/domain/leagues/standings';
import type { LeagueLineup, TeamWeek } from '@/domain/leagues/types';
import type { RunDistanceUnit } from '@/domain/running/units';
import { text } from '@/theme/typography';

/** A lineup that can't change any more, with how it's going, or how it went. */
export function LockedLineup({
  lineup,
  score,
  final,
  unit,
}: {
  lineup: LeagueLineup;
  /** Your points that week. Undefined until they've loaded. */
  score: TeamWeek | undefined;
  final: boolean;
  unit: RunDistanceUnit;
}) {
  const names = new Map(lineup.roster.map((r) => [r.item, r.name]));
  return (
    <>
      {score ? (
        <View accessible accessibilityLabel={`${pointsText(score.points)} points${final ? ', final' : ' so far'}`}>
          <Text style={[text.hero, styles.numbers]}>{pointsText(score.points)}</Text>
          <Text style={text.bodyMuted}>{final ? 'points, final' : 'points so far'}</Text>
        </View>
      ) : null}
      <Card title="Goals">
        {score && score.goals.length > 0
          ? score.goals.map((g) => <GoalResult key={g.kind} goal={g} unit={unit} />)
          : lineup.goals.map((g) => (
              <View key={g.kind} style={styles.line}>
                <Text style={text.body}>{goalTargetLine(g.kind, g.target, unit)}</Text>
                <Text style={text.caption}>{`${goalTitle(g.kind)} · ${levelTitle(g.level)}`}</Text>
              </View>
            ))}
      </Card>
      <Card title="Starters">
        {score && score.starters.length > 0 ? (
          score.starters.map((s) => <StarterResult key={s.item} starter={s} />)
        ) : lineup.starters.length > 0 ? (
          lineup.starters.map((item) => (
            <Text key={item} style={text.body}>
              {/* Not on the roster: swapped away since that week. */}
              {names.get(item) ?? 'An exercise you swapped'}
            </Text>
          ))
        ) : (
          <Text style={text.bodyMuted}>No starters this week.</Text>
        )}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  numbers: { fontVariant: ['tabular-nums'] },
  line: { gap: 2 },
});
