import { useRouter } from 'expo-router';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { MemberRow } from '../MemberRow';
import { saying } from '../leagueScreen';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { useFriendships } from '@/data/friends';
import { useLeagueAction } from '@/data/leagues';
import { weekTitle } from '@/domain/leagues/standings';
import type { League } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** Your own team with what you can change about it, then everyone else's. */
export function TeamsView({ league }: { league: League }) {
  const router = useRouter();
  const friendships = useFriendships();
  const friends = new Set(
    (friendships.data ?? []).filter((e) => e.status === 'accepted').map((e) => e.otherUserId),
  );
  const me = league.members.find((m) => m.is_me);
  // Teams that are still playing first; one that left stays listed because it stays in the schedule.
  const others = league.members
    .filter((m) => !m.is_me)
    .sort((a, b) => Number(a.status === 'left') - Number(b.status === 'left'));

  return (
    <>
      {me ? (
        <Card title={me.team_name}>
          <View style={styles.roster}>
            {me.roster.map((r) => (
              <Text key={r.item} style={text.body}>
                {r.name}
              </Text>
            ))}
          </View>
          {league.swap_available ? (
            <>
              <Button
                label="Swap an exercise"
                variant="secondary"
                onPress={() => router.push(`/leagues/${league.id}/swap`)}
              />
              <Text style={text.caption}>One swap a week, for something nobody has.</Text>
            </>
          ) : (
            <Text style={text.caption}>No swap right now. You get one a week.</Text>
          )}
        </Card>
      ) : null}

      <WeekOff league={league} />

      <Card title={`Teams · ${league.members.filter((m) => m.status === 'active').length}`}>
        <View>
          {others.map((m) => {
            const friend = m.user_id != null && friends.has(m.user_id) ? m.user_id : null;
            return (
              <MemberRow
                key={m.member_id}
                member={m}
                showRoster
                onOpenProfile={friend ? () => router.push(`/friend/${friend}`) : undefined}
              />
            );
          })}
        </View>
      </Card>
    </>
  );
}

const WEEK_OFF_HELP =
  'One week a season, for illness, injury or travel. You get no result, and your opponent plays the league average.';

/** Taking the one week off, and taking it back while there's still time. */
function WeekOff({ league }: { league: League }) {
  const action = useLeagueAction(league.id);
  const { week, can_take, can_undo } = league.week_off;
  const current = Math.max(1, league.current_week ?? 1);
  const thisWeek = weekTitle(league, current).toLowerCase();

  const take = () =>
    Alert.alert(
      `Take ${thisWeek} off?`,
      'Your points this week won’t count and you get no win or loss. You have one week off a season.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Take it off',
          onPress: () => action.mutate({ type: 'week-off', on: true }, saying('Couldn’t take the week off')),
        },
      ],
      { cancelable: true },
    );

  if (week != null) {
    return (
      <Card title="Week off">
        <Text style={text.body}>{`You took ${weekTitle(league, week).toLowerCase()} off.`}</Text>
        {can_undo ? (
          <Button
            label="Play this week after all"
            variant="secondary"
            onPress={() => action.mutate({ type: 'week-off', on: false }, saying('Couldn’t change that'))}
            loading={action.isPending}
          />
        ) : null}
      </Card>
    );
  }
  // Too late to take it once the playoffs are on.
  if (current > league.season_weeks) return null;
  return (
    <Card title="Week off">
      <Text style={styles.muted}>{WEEK_OFF_HELP}</Text>
      {can_take ? (
        <Button label={`Take ${thisWeek} off`} variant="secondary" onPress={take} loading={action.isPending} />
      ) : (
        <Text style={text.caption}>You can take it by the end of Thursday, in the regular season.</Text>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  roster: { gap: spacing.sm },
  muted: { ...text.body, color: colors.textMuted },
});
