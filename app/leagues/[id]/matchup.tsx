import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components';
import { useOnScreen, useRefetchOnReturn } from '@/components/leagues/draft/onScreen';
import { oneParam, useMinuteClock } from '@/components/leagues/leagueScreen';
import { LeagueRefused, LeagueSkeleton, LoadProblem } from '@/components/leagues/LoadState';
import { CheerList } from '@/components/leagues/matchup/CheerList';
import { cheersLeftText, CheerSheet } from '@/components/leagues/matchup/CheerSheet';
import { matchupNote } from '@/components/leagues/matchup/explain';
import { GoalResult } from '@/components/leagues/matchup/GoalResult';
import { SideBySide, type Column } from '@/components/leagues/matchup/SideBySide';
import { StarterResult } from '@/components/leagues/matchup/StarterResult';
import { finalText, weekDates } from '@/components/leagues/matchup/weekDates';
import { MatchupCard } from '@/components/leagues/MatchupCard';
import { SectionHeader } from '@/components/SettingRow';
import { leagueError, useLeague, useLeagueAction, useLeagueWeek } from '@/data/leagues';
import { useProfile } from '@/data/profile';
import { refused } from '@/domain/leagues/refusal';
import { matchupSides, memberById, myMatchup, teamName, weekTitle } from '@/domain/leagues/standings';
import type { League, LeagueWeek, Matchup, TeamWeek } from '@/domain/leagues/types';
import { runUnitFor } from '@/domain/running/units';
import { addDays } from '@/domain/stats';
import { usePullToRefresh } from '@/lib/pullRefresh';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** Two teams' week, goal by goal. */
export default function MatchupScreen() {
  const params = useLocalSearchParams<{ id: string; week?: string; home?: string }>();
  const { id } = params;
  const league = useLeague(id);
  const asked = Number(oneParam(params.week));
  const home = oneParam(params.home);
  // Opened without a week: the one that's on.
  const week = asked >= 1 ? Math.floor(asked) : league.data ? Math.max(1, league.data.current_week ?? 1) : null;
  const started = week != null && week <= (league.data?.current_week ?? 0);
  // Nobody has points, or a lineup to show, before the week starts.
  const scores = useLeagueWeek(id, started ? week : null);
  const refresh = () =>
    Promise.all([
      league.refetch({ cancelRefetch: false }),
      started ? scores.refetch({ cancelRefetch: false }) : null,
    ]);
  const pull = usePullToRefresh(refresh);
  // Points move while people train, so coming back to it asks again.
  useRefetchOnReturn(useOnScreen(), () => void refresh());

  // Out of the league, or it's gone. If only the week was refused, there's still the league to go back to.
  const out = refused(league.error);

  const matchup =
    league.data && week != null
      ? home
        ? (league.data.schedule.find((m) => m.week === week && m.home === home) ?? null)
        : myMatchup(league.data, week)
      : null;

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: league.data && week != null ? weekTitle(league.data, week) : 'Matchup' }} />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} tintColor={colors.primary} />
        }
      >
        {out || refused(scores.error) ? (
          <LeagueRefused
            title="Couldn't open this matchup"
            error={out ? league.error : scores.error}
            leagueId={out ? undefined : id}
          />
        ) : league.data && week != null ? (
          matchup ? (
            <MatchupView
              league={league.data}
              matchup={matchup}
              week={scores.data}
              started={started}
              trouble={scores.isError ? leagueError(scores.error) : null}
            />
          ) : (
            <View style={styles.section}>
              <Text style={text.heading}>No matchup here</Text>
              <Text style={text.bodyMuted}>
                {week > league.data.season_weeks
                  ? "This playoff game isn't set yet. It fills in once the week before is final."
                  : "There's no matchup for this week."}
              </Text>
            </View>
          )
        ) : league.isError || league.fetchStatus === 'paused' ? (
          <LoadProblem
            title="Couldn't load this matchup"
            message={leagueError(league.error)}
            retrying={league.isFetching}
            onRetry={() => void refresh()}
          />
        ) : (
          <LeagueSkeleton label="Loading the matchup" />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function MatchupView({
  league,
  matchup,
  week,
  started,
  trouble,
}: {
  league: League;
  matchup: Matchup;
  /** Undefined until everyone's points have loaded. */
  week: LeagueWeek | undefined;
  started: boolean;
  /** Why the points didn't load, or didn't refresh. */
  trouble: string | null;
}) {
  const router = useRouter();
  const unit = runUnitFor(useProfile().data?.unit ?? 'lb');
  const cheer = useLeagueAction(league.id);
  const [cheering, setCheering] = useState(false);
  const now = new Date(useMinuteClock());

  const me = league.my_member_id;
  const sides = matchupSides(matchup, week, league);
  const note = matchupNote(sides, me);
  const mine = matchup.home === me || matchup.away === me;
  // Yours on the left, as on the card above.
  const ids = [matchup.home, matchup.away].filter((x) => x != null).sort((a, b) => Number(b === me) - Number(a === me));
  const opponent = mine ? memberById(league, ids.find((x) => x !== me) ?? null) : null;

  const thisWeek = league.status === 'active' && matchup.week === league.current_week;
  // No username: they've left, or one of you blocked the other.
  const canCheer = thisWeek && opponent?.status === 'active' && opponent.username != null;
  const cheers = league.cheers.filter((c) => c.week === matchup.week && ids.includes(c.from) && ids.includes(c.to));

  const teams = ids.map((id) => ({
    id,
    name: teamName(league, id),
    isMe: id === me,
    score: week?.teams.find((t) => t.member_id === id),
  }));
  const columns = (cells: (t: TeamWeek) => Column['cells'], none: string): Column[] =>
    teams.map(({ id, name, isMe, score }) => ({
      key: id,
      name,
      isMe,
      cells: score && !score.week_off && !score.left ? cells(score) : [],
      empty: <Text style={text.bodyMuted}>{emptyWords(score, none)}</Text>,
    }));

  const start = league.start_date && addDays(league.start_date, (matchup.week - 1) * 7);
  const when = [
    start && weekDates(start, addDays(start, 6)),
    matchup.final || week?.final ? 'Final' : !started ? 'Not started' : week && finalText(week.final_at, now),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <View style={styles.section}>
        <Text style={[text.bodyMuted, styles.center]}>{when}</Text>
        <MatchupCard league={league} matchup={matchup} week={week} size="hero" />
        {note ? <Text style={text.bodyMuted}>{note}</Text> : null}
      </View>

      {cheers.length > 0 || canCheer ? (
        <View style={styles.section}>
          {cheers.length > 0 ? <CheerList league={league} cheers={cheers} /> : null}
          {canCheer ? (
            <>
              <Button
                label={league.cheers_left > 0 ? `Send a cheer · ${league.cheers_left} left` : 'Send a cheer'}
                variant="secondary"
                onPress={() => {
                  cheer.reset();
                  setCheering(true);
                }}
                disabled={league.cheers_left <= 0}
                accessibilityLabel={`Send ${opponent.team_name} a cheer, ${league.cheers_left} left this week`}
              />
              {league.cheers_left > 0 ? null : (
                <Text style={[text.caption, styles.center]}>{cheersLeftText(league.cheers_left)}</Text>
              )}
            </>
          ) : null}
        </View>
      ) : null}

      {!started ? (
        <Text style={text.bodyMuted}>Goals, starters and points show up here once the week starts.</Text>
      ) : week ? (
        <>
          <View style={styles.section}>
            <SectionHeader
              title="Goals"
              help={{
                title: 'How goals score',
                body: [
                  'Each goal scores up to 15 points for how far along it is, and a bonus for meeting it: 5 for Steady, 8 for Push and 11 for Stretch.',
                  "The levels compare a goal with that person's own usual week, so the same level can mean very different amounts. Only you see the numbers behind yours.",
                ],
              }}
            />
            <SideBySide
              columns={columns(
                (t) => t.goals.map((g) => <GoalResult key={g.kind} goal={g} unit={unit} />),
                'No goals to show yet.',
              )}
            />
          </View>
          <View style={styles.section}>
            <SectionHeader title="Starters" />
            <SideBySide
              columns={columns(
                (t) => t.starters.map((s) => <StarterResult key={s.item} starter={s} />),
                'No starters to show yet.',
              )}
            />
          </View>
        </>
      ) : trouble ? (
        <Text style={text.bodyMuted}>{`The points didn't load. ${trouble}`}</Text>
      ) : (
        <LeagueSkeleton label="Loading the points" />
      )}

      {mine && !matchup.final ? (
        <Button
          label="Your lineup"
          variant="secondary"
          onPress={() =>
            router.push({ pathname: '/leagues/[id]/lineup', params: { id: league.id, week: String(matchup.week) } })
          }
        />
      ) : null}

      {opponent ? (
        <CheerSheet
          visible={cheering && canCheer}
          toName={opponent.team_name}
          left={league.cheers_left}
          busy={cheer.isPending}
          error={cheer.isError ? leagueError(cheer.error) : null}
          onSend={(phrase) =>
            cheer.mutate(
              { type: 'cheer', toMemberId: opponent.member_id, phrase },
              { onSuccess: () => setCheering(false) },
            )
          }
          onClose={() => setCheering(false)}
        />
      ) : null}
    </>
  );
}

function emptyWords(score: TeamWeek | undefined, none: string): string {
  if (score?.left) return 'Left the league.';
  if (score?.week_off) return 'Took this week off.';
  return none;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.xl },
  section: { gap: spacing.sm },
  center: { textAlign: 'center' },
});
