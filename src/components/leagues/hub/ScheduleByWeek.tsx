import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { MatchupList } from '../MatchupList';
import { WeekPicker } from '../WeekPicker';
import { SectionHeader } from '@/components/SettingRow';
import { useLeagueWeek } from '@/data/leagues';
import { matchupsIn } from '@/domain/leagues/standings';
import type { League } from '@/domain/leagues/types';
import { spacing, text } from '@/theme/typography';

/** Every week's games, one week at a time. Opens on this week. */
export function ScheduleByWeek({ league }: { league: League }) {
  const current = league.current_week ?? 0;
  const [picked, setPicked] = useState<number | null>(null);
  const week = picked ?? Math.max(1, current);
  const games = matchupsIn(league, week);
  const begun = week <= current;
  // A settled week carries its points on the schedule already.
  const live = begun && games.some((m) => !m.final);
  const scores = useLeagueWeek(league.id, live ? week : null);

  return (
    <View style={styles.section}>
      <SectionHeader title="Schedule" />
      <WeekPicker league={league} week={week} onChange={setPicked} />
      {games.length > 0 ? (
        <MatchupList league={league} matchups={games} week={scores.data} begun={begun} />
      ) : (
        <Text style={text.bodyMuted}>
          {week > league.season_weeks ? 'These games are set once the week before is final.' : 'No games this week.'}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
});
