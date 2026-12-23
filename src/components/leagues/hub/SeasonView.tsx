import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BracketView } from '../BracketView';
import { MatchupCard } from '../MatchupCard';
import { MatchupList, useOpenMatchup } from '../MatchupList';
import { StandingsTable } from '../StandingsTable';
import { ViewTabs } from '../ViewTabs';
import { AwardList } from './AwardList';
import { ScheduleByWeek } from './ScheduleByWeek';
import { TeamsView } from './TeamsView';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { SectionHeader } from '@/components/SettingRow';
import { useLeagueLineup, useLeagueWeek } from '@/data/leagues';
import { cheerText } from '@/domain/leagues/cheers';
import { serverTime } from '@/domain/leagues/draft';
import { weekAwards } from '@/domain/leagues/recap';
import { isPlayoff, matchupsIn, myMatchup, teamName, weekTitle } from '@/domain/leagues/standings';
import { lockText, nextLineupWeek, startText } from '@/domain/leagues/status';
import type { League, LeagueLineup } from '@/domain/leagues/types';
import { formatTime } from '@/lib/dates';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

const TABS = [
  { id: 'week', label: 'This week' },
  { id: 'table', label: 'Table' },
  { id: 'teams', label: 'Teams' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const CHEERS_SHOWN = 5;

/** The season under way: your matchup first, with the table and the teams a tap away. */
export function SeasonView({ league, nowMs }: { league: League; nowMs: number }) {
  const [tab, setTab] = useState<Tab>('week');
  return (
    <>
      <ViewTabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'week' ? <ThisWeek league={league} nowMs={nowMs} /> : null}
      {tab === 'table' ? <Table league={league} /> : null}
      {tab === 'teams' ? <TeamsView league={league} /> : null}
    </>
  );
}

function ThisWeek({ league, nowMs }: { league: League; nowMs: number }) {
  const open = useOpenMatchup(league.id);
  const now = new Date(nowMs);
  const current = league.current_week ?? 0;
  const started = current >= 1;
  // Before the season starts, the week to get ready for.
  const week = started ? current : 1;
  const scores = useLeagueWeek(league.id, started ? current : null);
  const last = useLeagueWeek(league.id, current > 1 ? current - 1 : null);

  const mine = myMatchup(league, week);
  const others = matchupsIn(league, week).filter((m) => m !== mine);
  const off = league.week_off.week === week;
  const cheers = league.cheers.filter((c) => c.to === league.my_member_id).slice(0, CHEERS_SHOWN);

  return (
    <>
      <View style={styles.section}>
        <Text style={text.title} accessibilityRole="header">
          {started ? weekTitle(league, week) : startText(league.start_date, now)}
        </Text>
        {mine ? (
          <MatchupCard
            league={league}
            matchup={mine}
            week={scores.data}
            size="hero"
            onPress={started ? () => open(mine) : undefined}
          />
        ) : (
          <Text style={text.bodyMuted}>
            {week > league.season_weeks
              ? 'Your next game is set once last week’s scores are final.'
              : 'You don’t have a game this week.'}
          </Text>
        )}
        {started && !scores.data && scores.isError ? (
          <View style={styles.retry}>
            <Text style={[text.caption, styles.grow]}>Couldn&apos;t load this week&apos;s points.</Text>
            <Button label="Try again" variant="ghost" onPress={() => void scores.refetch()} />
          </View>
        ) : null}
      </View>

      <LineupCard league={league} week={week} nowMs={nowMs} off={off} />

      {others.length > 0 ? (
        <View style={styles.section}>
          <SectionHeader title={week > league.season_weeks ? 'Other games' : 'Other matchups'} />
          <MatchupList league={league} matchups={others} week={scores.data} begun={started} />
        </View>
      ) : null}

      {last.data?.final ? (
        <AwardList title={`${weekTitle(league, last.data.week)} awards`} awards={weekAwards(league, last.data)} />
      ) : last.data ? (
        <Text style={text.caption}>{settlesLine(weekTitle(league, last.data.week), last.data.final_at)}</Text>
      ) : null}

      {cheers.length > 0 ? (
        <Card title="Cheers for you">
          {cheers.map((c) => (
            <View key={c.id} style={styles.cheer}>
              <Text style={text.body}>{cheerText(c.phrase)}</Text>
              <Text style={text.caption}>{`${teamName(league, c.from)}, ${weekTitle(league, c.week).toLowerCase()}`}</Text>
            </View>
          ))}
        </Card>
      ) : null}
    </>
  );
}

/** Last week stays open a while so workouts logged without a signal can arrive. */
function settlesLine(title: string, finalAt: string): string {
  const at = new Date(finalAt);
  const day = at.toLocaleDateString(undefined, { weekday: 'long' });
  return `${title} can still change until ${day} at ${formatTime(at)}, while late workouts come in.`;
}

/** Where a lineup came from, when it wasn't you who set it. */
const NOT_YOURS_YET: Record<LeagueLineup['source'], string | null> = {
  set: null,
  carried: "This is last week's, carried over. Change anything you like.",
  auto: 'We picked this one from your history. Change anything you like.',
};

function LineupCard({ league, week, nowMs, off }: { league: League; week: number; nowMs: number; off: boolean }) {
  const router = useRouter();
  const lineup = useLeagueLineup(league.id, off ? null : week);
  const open = (which: number) =>
    router.push({ pathname: '/leagues/[id]/lineup', params: { id: league.id, week: which } });
  const next = nextLineupWeek(league, week);
  const setNext = next ? (
    <Button label="Set next week's lineup" variant="secondary" onPress={() => open(next)} />
  ) : null;
  if (off) {
    return (
      <Card>
        <Text style={text.heading}>{`You're taking ${weekTitle(league, week).toLowerCase()} off`}</Text>
        <Text style={text.bodyMuted}>
          No points and no result for you this week. Your opponent plays the league average.
        </Text>
        {league.week_off.can_undo ? <Text style={text.caption}>Changed your mind? Undo it under Teams.</Text> : null}
        {setNext}
      </Card>
    );
  }
  const data = lineup.data;
  const now = data ? new Date(serverTime(data.server_now, lineup.dataUpdatedAt, nowMs)) : new Date(nowMs);
  const locked = data ? data.locked || now >= new Date(data.locks_at) : false;
  const unseen = data && !locked ? NOT_YOURS_YET[data.source] : null;
  return (
    <Card style={unseen ? styles.waiting : null}>
      <Text style={text.heading}>{unseen ? 'Check your lineup' : 'Your lineup'}</Text>
      {unseen ? <Text style={text.body}>{unseen}</Text> : null}
      {data ? <Text style={text.bodyMuted}>{locked ? 'Locked for this week' : lockText(data.locks_at, now)}</Text> : null}
      <Button
        label={locked ? 'See your lineup' : data?.source === 'set' ? 'Change your lineup' : 'Set your lineup'}
        variant={unseen || !data ? 'primary' : 'secondary'}
        onPress={() => open(week)}
      />
      {locked ? setNext : null}
    </Card>
  );
}

/** The bracket shows from the week before the last regular one, once the places start to matter. */
const BRACKET_WEEKS_EARLY = 2;

function Table({ league }: { league: League }) {
  const current = league.current_week ?? 0;
  const nearPlayoffs =
    current > league.season_weeks - BRACKET_WEEKS_EARLY || league.schedule.some((m) => isPlayoff(m.kind));
  const played = league.schedule.some((m) => m.final);
  return (
    <>
      <View style={styles.section}>
        {played ? null : <Text style={text.caption}>The table fills in once week 1 is final.</Text>}
        <StandingsTable league={league} />
      </View>
      {nearPlayoffs ? (
        <View style={styles.section}>
          <SectionHeader title="Playoffs" />
          <BracketView league={league} />
        </View>
      ) : null}
      <ScheduleByWeek league={league} />
    </>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  retry: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flex: 1 },
  waiting: { borderColor: colors.warning },
  cheer: { gap: 2 },
});
