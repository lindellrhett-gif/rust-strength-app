import Ionicons from '@expo/vector-icons/Ionicons';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  useWindowDimensions,
  Vibration,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components';
import { AutopilotRow } from '@/components/leagues/draft/AutopilotRow';
import { BoardView } from '@/components/leagues/draft/BoardView';
import { DraftDone } from '@/components/leagues/draft/DraftDone';
import { Notice } from '@/components/leagues/draft/Notice';
import { useOnScreen, useRefetchOnReturn } from '@/components/leagues/draft/onScreen';
import { PickSheet, type PickChoice } from '@/components/leagues/draft/PickSheet';
import { PickStrip } from '@/components/leagues/draft/PickStrip';
import { PoolView } from '@/components/leagues/draft/PoolView';
import { QueueView } from '@/components/leagues/draft/QueueView';
import { TurnBar } from '@/components/leagues/draft/TurnBar';
import { useDraftQueue } from '@/components/leagues/draft/useDraftQueue';
import { saying, useMinuteClock } from '@/components/leagues/leagueScreen';
import { LeagueRefused, LeagueSkeleton, LoadProblem } from '@/components/leagues/LoadState';
import { ViewTabs } from '@/components/leagues/ViewTabs';
import { leagueError, useDraftAction, useLeagueDraft, useLeaguePool } from '@/data/leagues';
import { itemSubtitle } from '@/domain/leagues/draft';
import { refused } from '@/domain/leagues/refusal';
import { asOfText } from '@/domain/leagues/status';
import type { LeagueDraft, PoolItem, RosterItem } from '@/domain/leagues/types';
import { useIsOnline } from '@/lib/network';
import { isFromLastTime } from '@/lib/queryClient';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

type RoomView = 'pool' | 'queue' | 'board';
/** Why what's shown may be out of date. */
type Trouble = 'offline' | 'failed';

const KEEP_AWAKE_TAG = 'league-draft';
/** Text this much bigger than usual leaves no room to keep the pick strip above the list. */
const BIG_TEXT = 1.35;

/** The draft room, from the first pick to the last. */
export default function DraftScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const onScreen = useOnScreen();
  const query = useLeagueDraft(id, onScreen);
  const refresh = () => void query.refetch({ cancelRefetch: false });
  useRefetchOnReturn(onScreen, refresh);
  const online = useIsOnline();
  // Removed from the league, or it was deleted: the draft saved here has nothing left to press.
  const out = refused(query.error);
  const draft = out ? undefined : query.data;
  const trouble = !online ? 'offline' : query.isError ? 'failed' : null;

  const toLeague = () => router.dismissTo({ pathname: '/leagues/[id]', params: { id } });
  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      {draft?.status === 'drafting' && !isFromLastTime(query.dataUpdatedAt) ? (
        <Room
          draft={draft}
          fetchedAt={query.dataUpdatedAt}
          onScreen={onScreen}
          trouble={trouble}
          refresh={refresh}
        />
      ) : draft?.status === 'drafting' ? (
        <LastSeen draft={draft} fetchedAt={query.dataUpdatedAt} trouble={trouble} refresh={refresh} />
      ) : (
        <>
          {/* The commissioner's menu would stay in the header after the last pick. */}
          <Stack.Screen options={{ headerRight: undefined }} />
          {draft?.status === 'active' || draft?.status === 'finished' ? (
            <DraftDone draft={draft} />
          ) : (
            <View style={styles.message}>
              {draft ? (
                <>
                  <Text style={text.heading}>
                    {draft.status === 'forming' ? "The draft hasn't started" : 'This league has ended'}
                  </Text>
                  <Text style={text.bodyMuted}>
                    {draft.status === 'forming'
                      ? 'It starts when whoever runs the league says so, once everyone has joined.'
                      : 'Its draft ended with it.'}
                  </Text>
                  <Button label="Back to the league" variant="secondary" onPress={toLeague} />
                </>
              ) : out ? (
                <LeagueRefused title="Couldn't open the draft" error={query.error} />
              ) : query.isError || query.fetchStatus === 'paused' ? (
                <LoadProblem
                  title="Couldn't open the draft"
                  message={leagueError(query.error)}
                  retrying={query.isFetching}
                  onRetry={refresh}
                />
              ) : (
                <LeagueSkeleton label="Opening the draft" />
              )}
            </View>
          )}
        </>
      )}
    </SafeAreaView>
  );
}

/** Says that what's on screen is from earlier, and when. */
function OutOfDate({ trouble, fetchedAt, refresh }: { trouble: Trouble; fetchedAt: number; refresh: () => void }) {
  const from = asOfText(fetchedAt, new Date(useMinuteClock()));
  return (
    <Notice
      icon="cloud-offline-outline"
      words={
        trouble === 'offline'
          ? `You're offline. This is the draft as of ${from}. Picking needs a connection.`
          : `Couldn't refresh. This is the draft as of ${from}.`
      }
      action={trouble === 'failed' ? 'Try again' : undefined}
      onAction={refresh}
    />
  );
}

/**
 * The draft as it was the last time the app was open, until the server has
 * answered. It may be days old, so it shows only the picks already made, and
 * leaves out whose turn it was and everything there is to press.
 */
function LastSeen({
  draft,
  fetchedAt,
  trouble,
  refresh,
}: {
  draft: LeagueDraft;
  fetchedAt: number;
  trouble: Trouble | null;
  refresh: () => void;
}) {
  const picksMade = useMemo(() => ({ ...draft, current_pick: null }), [draft]);
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.board}>
      <View style={styles.top}>
        {trouble ? (
          <OutOfDate trouble={trouble} fetchedAt={fetchedAt} refresh={refresh} />
        ) : (
          <Notice icon="information-circle-outline" words="Checking whose pick it is." />
        )}
      </View>
      <BoardView draft={picksMade} />
    </ScrollView>
  );
}

function Room({
  draft,
  fetchedAt,
  onScreen,
  trouble,
  refresh,
}: {
  draft: LeagueDraft;
  fetchedAt: number;
  onScreen: boolean;
  trouble: Trouble | null;
  refresh: () => void;
}) {
  const { fontScale } = useWindowDimensions();
  const pool = useLeaguePool(draft.league_id);
  const pick = useDraftAction(draft.league_id);
  const queueSave = useDraftAction(draft.league_id);
  const control = useDraftAction(draft.league_id);

  const [view, setView] = useState<RoomView>('pool');
  const [searching, setSearching] = useState(false);
  const [choice, setChoice] = useState<PickChoice | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  // The last pick already on the board when you came in, or when you last closed the note about one.
  const [notedPick, setNotedPick] = useState(() => draft.picks.at(-1)?.pick ?? 0);

  const mine = draft.my_member_id;
  const me = draft.teams.find((t) => t.member_id === mine);
  const onClock = draft.teams.find((t) => t.member_id === draft.on_clock);
  const myTurn = draft.on_clock === mine && !draft.paused;
  const lastPick = draft.picks.at(-1);
  const lastTeam = draft.teams.find((t) => t.member_id === lastPick?.member_id);
  const autoPick = draft.picks.filter((p) => p.auto && p.member_id === mine && p.pick > notedPick).at(-1);

  useTurnAlert(myTurn, onScreen);
  // Drafting together goes fast, so the screen stays on for it. An 8-hour clock doesn't need that.
  useScreenOn(onScreen && !draft.paused && draft.pick_seconds > 0 && draft.pick_seconds <= 60);

  const taken = useMemo(() => new Set(draft.picks.map((p) => p.item)), [draft.picks]);
  const { queue, change: changeQueue } = useDraftQueue({
    saved: draft.queue,
    taken,
    save: (items) => queueSave.mutateAsync({ type: 'queue', items }),
    onError: saying("Your queue didn't save").onError,
  });
  const queueKey = queue.map((q) => q.item).join('\n');
  const queued = useMemo(() => new Set(queueKey ? queueKey.split('\n') : []), [queueKey]);

  const { reset: forgetLastTry } = pick;
  const askToDraft = useCallback(
    (next: PickChoice) => {
      forgetLastTry();
      setChoice(next);
      setSheetOpen(true);
    },
    [forgetLastTry],
  );
  const draftFromPool = useCallback(
    (item: PoolItem) => askToDraft({ item: item.item, name: item.name, about: itemSubtitle(item) }),
    [askToDraft],
  );
  const draftFromQueue = (item: RosterItem) => {
    const known = pool.data?.find((p) => p.item === item.item);
    askToDraft({ ...item, about: known && itemSubtitle(known) });
  };
  const confirmPick = (item: string) =>
    pick.mutate({ type: 'pick', item }, { onSuccess: () => setSheetOpen(false) });

  const toggleQueue = useCallback(
    (item: PoolItem) =>
      changeQueue((list) => {
        const rest = list.filter((q) => q.item !== item.item);
        return rest.length < list.length ? rest : [...list, { item: item.item, name: item.name }];
      }),
    [changeQueue],
  );

  const setAutopilot = (on: boolean) => {
    const go = () =>
      control.mutate({ type: 'autopilot', on }, saying(`Autopilot didn't turn ${on ? 'on' : 'off'}`));
    if (!on || !myTurn) {
      go();
      return;
    }
    Alert.alert(
      'Turn on autopilot?',
      "It's your pick, so the server picks for you now.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Turn on', onPress: go },
      ],
      { cancelable: true },
    );
  };

  const setPaused = (paused: boolean) =>
    control.mutate(
      { type: 'pause', paused },
      saying(paused ? "The draft didn't pause" : "The draft didn't resume"),
    );
  const pickForThem = () => {
    // This pick and no other: if they make it while the question is up, the server leaves their next one alone.
    const at = draft.current_pick;
    if (!onClock || at == null) return;
    Alert.alert(
      `Pick for ${onClock.team_name}?`,
      "The server drafts for them now, from their queue first. This can't be undone.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Pick for them',
          onPress: () =>
            control.mutate(
              { type: 'pick-for', memberId: onClock.member_id, pick: at },
              saying("That pick didn't go through"),
            ),
        },
      ],
      { cancelable: true },
    );
  };
  const openMenu = () =>
    Alert.alert(
      'Run the draft',
      draft.paused ? 'The clock is stopped.' : 'Pausing stops the clock for everyone.',
      [
        // First, since Android gives the last one the main place. iOS puts it last whatever the order.
        { text: 'Cancel', style: 'cancel' as const },
        ...(onClock && !onClock.is_me && !draft.paused
          ? [{ text: `Pick for ${onClock.team_name}`, onPress: pickForThem }]
          : []),
        draft.paused
          ? { text: 'Resume draft', onPress: () => setPaused(false) }
          : { text: 'Pause draft', onPress: () => setPaused(true) },
      ],
      { cancelable: true },
    );
  const nudge = () => {
    Share.share({
      message: `It's your pick in our ${draft.name} draft. Open Rust Strength and go to Leagues to make it.`,
    }).catch(() => Alert.alert("Couldn't open the share sheet", 'Please try again.'));
  };

  const strip = (
    <View style={styles.strip}>
      {draft.current_pick == null ? null : (
        <PickStrip current={draft.current_pick} total={draft.total_picks} teams={draft.teams} />
      )}
      {lastPick ? (
        <Text style={[text.caption, styles.last]} numberOfLines={2}>
          {`Last pick: ${lastPick.name}, ${lastTeam?.is_me ? 'you' : (lastTeam?.team_name ?? 'someone who left')}`}
        </Text>
      ) : null}
    </View>
  );
  const pinned = fontScale < BIG_TEXT;
  // The views pad their own content, and the strip runs to the edges of the screen.
  const scrolledStrip = pinned || searching ? null : <View style={styles.toEdges}>{strip}</View>;

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: draft.is_commissioner
            ? () => (
                <Pressable
                  onPress={openMenu}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel="Run the draft: pause, or pick for someone"
                >
                  <Ionicons name="ellipsis-horizontal" size={22} color={colors.primary} />
                </Pressable>
              )
            : undefined,
        }}
      />

      <View style={styles.top}>
        <TurnBar
          draft={draft}
          fetchedAt={fetchedAt}
          resuming={control.isPending}
          onTimeUp={refresh}
          onResume={() => setPaused(false)}
          onNudge={nudge}
        />
        {trouble ? <OutOfDate trouble={trouble} fetchedAt={fetchedAt} refresh={refresh} /> : null}
        {autoPick ? (
          <Notice
            icon="information-circle-outline"
            words={`Picked for you: ${autoPick.name}.`}
            action="OK"
            onAction={() => setNotedPick(autoPick.pick)}
          />
        ) : null}
        {me?.autopilot && view !== 'queue' ? (
          <Notice
            icon="information-circle-outline"
            words="Autopilot is on. It picks for you when your turn comes."
            action="Turn off"
            onAction={() => setAutopilot(false)}
          />
        ) : null}
      </View>

      {/* Out of the way while searching, so a small phone still has room for results above the keyboard. */}
      {pinned && !searching ? strip : null}
      {searching ? null : (
        <View style={styles.tabs}>
          <ViewTabs
            tabs={[
              { id: 'pool', label: 'Exercises' },
              { id: 'queue', label: queue.length > 0 ? `Queue (${queue.length})` : 'Queue' },
              { id: 'board', label: 'Board' },
            ]}
            value={view}
            onChange={setView}
          />
        </View>
      )}

      {/* Kept while another view is open, so the search, filters and place in the list are still there after. */}
      <View style={view === 'pool' ? styles.fill : styles.hidden}>
        <PoolView
          pool={pool.data}
          failed={pool.isError || pool.fetchStatus === 'paused'}
          onRetry={() => void pool.refetch()}
          taken={taken}
          queued={queued}
          myTurn={myTurn}
          header={scrolledStrip}
          searching={searching}
          onDraft={draftFromPool}
          onToggleQueue={toggleQueue}
          onSearching={setSearching}
        />
      </View>
      {view === 'queue' ? (
        <QueueView
          queue={queue}
          myTurn={myTurn}
          header={scrolledStrip}
          onChange={(next) => changeQueue(() => next)}
          onDraft={draftFromQueue}
        >
          <AutopilotRow
            on={control.isPending && control.variables.type === 'autopilot' ? control.variables.on : !!me?.autopilot}
            busy={control.isPending}
            onChange={setAutopilot}
          />
        </QueueView>
      ) : view === 'board' ? (
        <ScrollView style={styles.fill} contentContainerStyle={styles.board}>
          {scrolledStrip ? strip : null}
          <BoardView draft={draft} />
        </ScrollView>
      ) : null}

      <PickSheet
        visible={sheetOpen}
        choice={choice}
        draft={draft}
        fetchedAt={fetchedAt}
        busy={pick.isPending}
        error={pick.isError ? leagueError(pick.error) : null}
        onDraft={confirmPick}
        onClose={() => setSheetOpen(false)}
      />
    </>
  );
}

/**
 * A buzz when your turn comes while you're watching. Not for a turn that was
 * already yours when the screen opened: the bar at the top says that.
 */
function useTurnAlert(myTurn: boolean, onScreen: boolean): void {
  const wasMine = useRef(myTurn);
  useEffect(() => {
    if (myTurn && !wasMine.current && onScreen) {
      Vibration.vibrate(400);
      AccessibilityInfo.announceForAccessibility("It's your pick");
    }
    wasMine.current = myTurn;
  }, [myTurn, onScreen]);
}

function useScreenOn(on: boolean): void {
  useEffect(() => {
    if (!on) return undefined;
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [on]);
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  message: { gap: spacing.md, padding: spacing.lg },
  top: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.sm },
  strip: { gap: spacing.xs },
  last: { paddingHorizontal: spacing.lg },
  toEdges: { marginHorizontal: -spacing.lg },
  tabs: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  fill: { flex: 1 },
  hidden: { display: 'none' },
  board: { gap: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.xl },
});
