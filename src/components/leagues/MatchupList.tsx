import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { MatchupCard } from './MatchupCard';
import type { League, LeagueWeek, Matchup } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius } from '@/theme/typography';

/** Opens one matchup. A home team plays once a week, so that and the week name it. */
export function useOpenMatchup(leagueId: string): (matchup: Matchup) => void {
  const router = useRouter();
  return (m) =>
    router.push({ pathname: '/leagues/[id]/matchup', params: { id: leagueId, week: m.week, home: m.home } });
}

/** Games joined into one block. They open once their week has begun: before that there's nothing to see. */
export function MatchupList({
  league,
  matchups,
  week,
  begun,
}: {
  league: League;
  matchups: Matchup[];
  week?: LeagueWeek;
  begun: boolean;
}) {
  const open = useOpenMatchup(league.id);
  return (
    <View style={styles.group}>
      {matchups.map((m) => (
        <MatchupCard
          key={`${m.week}-${m.home}`}
          league={league}
          matchup={m}
          week={week}
          onPress={begun ? () => open(m) : undefined}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    overflow: 'hidden',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
});
