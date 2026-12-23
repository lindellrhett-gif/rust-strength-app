import { useRouter } from 'expo-router';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card } from '@/components';
import { LeagueCard } from '@/components/leagues/LeagueCard';
import { LeagueSkeleton, LoadProblem } from '@/components/leagues/LoadState';
import { saying, useMinuteClock, useRefetchOnFocus } from '@/components/leagues/leagueScreen';
import { SectionHeader, SettingGroup, SettingRow } from '@/components/SettingRow';
import { leagueError, useDeclineLeagueInvite, useMyLeagues } from '@/data/leagues';
import { pickClockTitle } from '@/domain/leagues/names';
import type { LeagueInvite } from '@/domain/leagues/types';
import { usePullToRefresh } from '@/lib/pullRefresh';
import { qk } from '@/lib/queryClient';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** Your leagues, the invites waiting for you, and the ways into a new one. */
export default function LeaguesScreen() {
  const router = useRouter();
  const my = useMyLeagues();
  const pull = usePullToRefresh(my.refetch);
  const now = new Date(useMinuteClock());
  useRefetchOnFocus(qk.leagues, true);

  const leagues = my.data?.leagues ?? [];
  const open = leagues.filter((l) => l.status !== 'finished' && l.status !== 'cancelled');
  const past = leagues.filter((l) => l.status === 'finished' || l.status === 'cancelled');
  const invites = my.data?.invites ?? [];
  const nothingYet = leagues.length === 0 && invites.length === 0;

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} tintColor={colors.primary} />
        }
      >
        {my.isLoading ? (
          <LeagueSkeleton label="Loading your leagues" />
        ) : my.data === undefined ? (
          <LoadProblem
            title="Couldn't load your leagues"
            message={leagueError(my.error)}
            retrying={my.isFetching}
            onRetry={() => void my.refetch()}
          />
        ) : my.data === null ? (
          // The server doesn't have leagues yet.
          <Text style={text.bodyMuted}>Leagues aren&apos;t available yet. Check back soon.</Text>
        ) : (
          <>
            {invites.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader title={invites.length === 1 ? 'Invite' : 'Invites'} />
                {invites.map((invite) => (
                  <InviteCard key={invite.league_id} invite={invite} />
                ))}
              </View>
            ) : null}

            {nothingYet ? (
              <Card>
                <Text style={text.heading}>A season with your friends</Text>
                <Text style={text.bodyMuted}>
                  Everyone drafts exercises, sets their own weekly goals and plays one other team a week. Points come from
                  how you do against your own usual, so nobody has to be the strongest.
                </Text>
              </Card>
            ) : null}

            {open.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader title="Your leagues" />
                {open.map((item) => (
                  <LeagueCard key={item.id} item={item} now={now} onPress={() => router.push(`/leagues/${item.id}`)} />
                ))}
              </View>
            ) : null}

            <View style={styles.section}>
              <Button label="Start a league" size="lg" onPress={() => router.push('/leagues/new')} />
              <Button
                label="Join with a code"
                size="lg"
                variant="secondary"
                onPress={() => router.push('/leagues/join')}
              />
            </View>

            {past.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader title="Past leagues" />
                {past.map((item) => (
                  <LeagueCard key={item.id} item={item} now={now} onPress={() => router.push(`/leagues/${item.id}`)} />
                ))}
              </View>
            ) : null}

            <SettingGroup>
              <SettingRow label="How leagues work" onPress={() => router.push('/leagues/rules')} />
            </SettingGroup>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function InviteCard({ invite }: { invite: LeagueInvite }) {
  const router = useRouter();
  const decline = useDeclineLeagueInvite();
  const from = invite.invited_by ? `@${invite.invited_by} invited you.` : 'You have an invite.';

  const askDecline = () =>
    Alert.alert(
      `Decline the invite to ${invite.name}?`,
      undefined,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Decline',
          style: 'destructive',
          onPress: () => decline.mutate(invite.league_id, saying('Couldn’t decline')),
        },
      ],
      { cancelable: true },
    );

  return (
    <Card>
      <View style={styles.inviteWords}>
        <Text style={text.heading}>{invite.name}</Text>
        <Text style={text.body}>{from}</Text>
        <Text style={text.caption}>
          {[
            `${invite.members} ${invite.members === 1 ? 'team' : 'teams'} so far`,
            `${invite.season_weeks} weeks`,
            pickClockTitle(invite.pick_seconds),
          ].join(' · ')}
        </Text>
      </View>
      <View style={styles.actions}>
        <Button
          label="Decline"
          variant="ghost"
          onPress={askDecline}
          loading={decline.isPending}
          accessibilityLabel={`Decline ${invite.name}`}
        />
        <Button
          label="Look inside"
          onPress={() => router.push({ pathname: '/leagues/join', params: { league: invite.league_id } })}
          accessibilityLabel={`Look inside ${invite.name}`}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.xl },
  section: { gap: spacing.md },
  inviteWords: { gap: spacing.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm },
});
