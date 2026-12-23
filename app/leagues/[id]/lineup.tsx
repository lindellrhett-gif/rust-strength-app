import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components';
import { Notice } from '@/components/leagues/draft/Notice';
import { useOnScreen, useRefetchOnReturn } from '@/components/leagues/draft/onScreen';
import { oneParam, useMinuteClock } from '@/components/leagues/leagueScreen';
import { GoalSheet } from '@/components/leagues/lineup/GoalSheet';
import { GoalSlot } from '@/components/leagues/lineup/GoalSlot';
import { LockedLineup } from '@/components/leagues/lineup/LockedLineup';
import { StarterPicker } from '@/components/leagues/lineup/StarterPicker';
import { LeagueSkeleton, LoadProblem } from '@/components/leagues/LoadState';
import { weekDates } from '@/components/leagues/matchup/weekDates';
import { SectionHeader } from '@/components/SettingRow';
import { leagueError, useLeague, useLeagueLineup, useLeagueWeek, useSaveLineup } from '@/data/leagues';
import { useProfile } from '@/data/profile';
import { levelOf, lineupMax, lineupProblem } from '@/domain/leagues/goals';
import { pointsText, weekTitle } from '@/domain/leagues/standings';
import { lockText } from '@/domain/leagues/status';
import {
  LINEUP_GOALS,
  LINEUP_STARTERS,
  type DraftItem,
  type League,
  type LeagueLineup,
  type LineupGoal,
} from '@/domain/leagues/types';
import { runUnitFor } from '@/domain/running/units';
import { useIsOnline } from '@/lib/network';
import { usePullToRefresh } from '@/lib/pullRefresh';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** Your goals and starters for one week. */
export default function LineupScreen() {
  const params = useLocalSearchParams<{ id: string; week?: string }>();
  const { id } = params;
  const league = useLeague(id);
  const asked = Number(oneParam(params.week));
  // Opened without a week: the one that's on, or the first.
  const week = asked >= 1 ? Math.floor(asked) : league.data ? Math.max(1, league.data.current_week ?? 1) : null;
  const lineup = useLeagueLineup(id, week);
  const onScreen = useOnScreen();
  // It can lock, or a workout can count, while the app is away.
  useRefetchOnReturn(onScreen, () => void lineup.refetch({ cancelRefetch: false }));

  if (lineup.data) {
    return (
      <Lineup
        key={lineup.data.week}
        lineup={lineup.data}
        fetchedAt={lineup.dataUpdatedAt}
        league={league.data}
        refresh={() => Promise.all([lineup.refetch(), league.refetch()])}
      />
    );
  }
  const failed = lineup.isError ? lineup : league.isError && week == null ? league : null;
  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {failed || lineup.fetchStatus === 'paused' || league.fetchStatus === 'paused' ? (
          <LoadProblem
            title="Couldn't load your lineup"
            message={leagueError(failed?.error)}
            retrying={lineup.isFetching || league.isFetching}
            onRetry={() => void (week == null ? league.refetch() : lineup.refetch())}
          />
        ) : (
          <LeagueSkeleton label="Loading your lineup" />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

interface Edit {
  /** Four places, null where nothing has been chosen. */
  goals: (LineupGoal | null)[];
  starters: DraftItem[];
}

/** The lineup as the server has it, with its empty places. */
function savedEdit(lineup: LeagueLineup): Edit {
  return {
    goals: Array.from({ length: LINEUP_GOALS }, (_, i) => {
      const goal = lineup.goals[i];
      return goal ? { kind: goal.kind, target: goal.target } : null;
    }),
    starters: lineup.starters,
  };
}

/** One string for the same goals and starters in any order: the places don't mean anything. */
const fingerprint = ({ goals, starters }: Edit) =>
  [...goals.map((g) => (g ? `${g.kind}=${g.target}` : '')), ...starters].sort().join(' ');

const SOURCE_LINE: Record<LeagueLineup['source'], string | null> = {
  set: null,
  carried: 'Carried over from last week.',
  auto: 'Picked for you from your training.',
};

function Lineup({
  lineup,
  fetchedAt,
  league,
  refresh,
}: {
  lineup: LeagueLineup;
  fetchedAt: number;
  league: League | undefined;
  refresh: () => Promise<unknown>;
}) {
  const router = useRouter();
  const navigation = useNavigation();
  const online = useIsOnline();
  const unit = runUnitFor(useProfile().data?.unit ?? 'lb');
  const save = useSaveLineup(lineup.league_id, lineup.week);
  const editable = !lineup.locked && !lineup.week_off;
  const scores = useLeagueWeek(lineup.league_id, lineup.locked && !lineup.week_off ? lineup.week : null);
  const pull = usePullToRefresh(refresh, () => (lineup.locked ? scores.refetch() : Promise.resolve()));
  // The server's time, whatever the phone's clock says.
  const now = Math.max(useMinuteClock(), fetchedAt) - fetchedAt + new Date(lineup.server_now).getTime();

  const [edit, setEdit] = useState<Edit | null>(null);
  const [slot, setSlot] = useState(0);
  const [choosing, setChoosing] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [done, setDone] = useState(false);

  const saved = savedEdit(lineup);
  const shown = edit ?? saved;
  const dirty = editable && !done && edit != null && fingerprint(edit) !== fingerprint(saved);

  usePreventRemove(dirty, ({ data }) =>
    Alert.alert(
      'Leave without saving?',
      "Your changes to this lineup won't be kept.",
      [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
      ],
      { cancelable: true },
    ),
  );
  // After the render that lets the screen go, or the guard above would still stop it.
  useEffect(() => {
    if (!done) return;
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/leagues/[id]', params: { id: lineup.league_id } });
  }, [done, router, lineup.league_id]);

  const goals = shown.goals.filter((g) => g != null);
  const withLevel = (goal: LineupGoal) => ({
    ...goal,
    level: levelOf(goal.kind, goal.target, lineup.options.find((o) => o.kind === goal.kind)?.usual ?? 0),
  });
  const problem = lineupProblem(goals, lineup.options);
  const most = lineupMax(goals.map(withLevel), shown.starters.length);

  const openSlot = (index: number) => {
    setSlot(index);
    setChoosing(shown.goals[index] == null);
    setSheetOpen(true);
  };
  const submit = () =>
    save.mutate(
      { goals, starters: shown.starters },
      {
        onSuccess: () => {
          setEdit(null);
          setDone(true);
        },
        onError: (error) => {
          Alert.alert("Your lineup didn't save", leagueError(error));
          // Usually it locked, or the limits moved, since it was opened.
          void refresh();
        },
      },
    );

  const title = league ? weekTitle(league, lineup.week) : `Week ${lineup.week}`;
  const source = !editable || dirty ? null : SOURCE_LINE[lineup.source];
  const mine = scores.data?.teams.find((t) => t.member_id === league?.my_member_id);

  let body: ReactNode;
  if (lineup.week_off) {
    body = (
      <View style={styles.off}>
        <Text style={text.heading}>This is your week off</Text>
        <Text style={text.bodyMuted}>
          {`Nothing counts for or against you, and whoever you were due to play takes on the league average instead.${
            league?.week_off.can_undo ? ' You can still undo it on the league page.' : ''
          }`}
        </Text>
      </View>
    );
  } else if (lineup.locked) {
    body = <LockedLineup lineup={lineup} score={mine} final={scores.data?.final ?? false} unit={unit} />;
  } else {
    body = (
      <>
        <View style={styles.section}>
          <SectionHeader
            title="Goals"
            help={{
              title: 'Your goals',
              body: [
                "Pick four different goals. Each scores for how far along it you get, and nothing past the goal, so there's nothing to gain from doing more than you chose.",
                'Steady is close to your usual. Push and Stretch are above it, and are worth more only if you meet them.',
                'Rest days are a goal like any other.',
              ],
            }}
          />
          {shown.goals.map((goal, i) => (
            <GoalSlot
              key={i}
              place={i + 1}
              goal={goal && withLevel(goal)}
              unit={unit}
              onPress={() => openSlot(i)}
            />
          ))}
        </View>
        <StarterPicker
          roster={lineup.roster}
          starters={shown.starters}
          onChange={(starters) => setEdit({ ...shown, starters })}
        />
      </>
    );
  }

  const unchanged = !dirty && lineup.source === 'set';
  const more = LINEUP_STARTERS - shown.starters.length;
  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: `${title} lineup` }} />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} tintColor={colors.primary} />
        }
      >
        <View style={styles.head}>
          <Text style={text.title} accessibilityRole="header">
            {weekDates(lineup.start, lineup.end)}
          </Text>
          {lineup.week_off ? null : (
            <Text style={text.bodyMuted}>{lineup.locked ? 'Locked' : lockText(lineup.locks_at, new Date(now))}</Text>
          )}
          {source ? <Text style={text.bodyMuted}>{source}</Text> : null}
        </View>
        {online ? null : (
          <Notice
            icon="cloud-offline-outline"
            words={editable ? "You're offline. Saving needs a connection." : "You're offline. This may be out of date."}
          />
        )}
        {body}
      </ScrollView>

      {editable ? (
        <View style={styles.footer}>
          <Text style={[text.body, styles.most]} accessibilityLiveRegion="polite">
            {`Most you can score: ${pointsText(most)}`}
          </Text>
          {problem || more > 0 ? (
            <Text style={[text.caption, styles.center]} accessibilityLiveRegion="polite">
              {problem ? `${problem}.` : `You can choose ${more} more ${more === 1 ? 'starter' : 'starters'}.`}
            </Text>
          ) : null}
          <Button
            label={unchanged ? 'Saved' : dirty ? 'Save lineup' : 'Keep this lineup'}
            size="lg"
            onPress={submit}
            disabled={unchanged || problem != null}
            loading={save.isPending}
          />
        </View>
      ) : null}

      <GoalSheet
        visible={sheetOpen && editable}
        goal={shown.goals[slot]}
        choosing={choosing}
        others={shown.goals.flatMap((g, i) => (g && i !== slot ? [g.kind] : []))}
        options={lineup.options}
        unit={unit}
        onChoosing={setChoosing}
        onChange={(goal) => setEdit({ ...shown, goals: shown.goals.map((g, i) => (i === slot ? goal : g)) })}
        onClose={() => setSheetOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.xl },
  head: { gap: spacing.xs },
  section: { gap: spacing.sm },
  off: { gap: spacing.sm },
  footer: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
  },
  most: { textAlign: 'center', fontWeight: '700', fontVariant: ['tabular-nums'] },
  center: { textAlign: 'center' },
});
