import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Share, StyleSheet, Text, View } from 'react-native';

import { BracketView } from '../BracketView';
import { ConsentCheck } from '../ConsentCheck';
import { BottomSheet } from '../draft/BottomSheet';
import { StandingsTable } from '../StandingsTable';
import { TeamName } from '../TeamName';
import { AwardList } from './AwardList';
import { ScheduleByWeek } from './ScheduleByWeek';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { SectionHeader } from '@/components/SettingRow';
import { leagueError, useRunItBack } from '@/data/leagues';
import { storeUrlFor } from '@/domain/invite';
import { seasonAwards } from '@/domain/leagues/recap';
import { memberById, ordinal, recordText } from '@/domain/leagues/standings';
import type { League } from '@/domain/leagues/types';
import { LEGAL } from '@/legal/config';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** Only your own result: the people you played agreed to be seen by the league, not by whoever you send this to. */
function resultText(league: League): string | null {
  const me = memberById(league, league.my_member_id);
  if (me?.final_rank == null) return null;
  const placed = league.members.filter((m) => m.final_rank != null).length;
  const record = league.standings.find((s) => s.member_id === me.member_id);
  const place =
    me.final_rank === 1
      ? `I won ${league.name}`
      : `I finished ${ordinal(me.final_rank)} of ${placed} in ${league.name}`;
  const regular = record ? `, ${recordText(record)} in the regular season` : '';
  return `${place}, our league on ${LEGAL.appName}${regular}.\n${storeUrlFor(Platform.OS)}`;
}

/** The season is over: who won it, where everyone finished, and another one if they want it. */
export function FinishedView({ league }: { league: League }) {
  const [again, setAgain] = useState(false);
  const champion = league.members.find((m) => m.final_rank === 1);
  const places = league.members
    .filter((m) => m.final_rank != null)
    .sort((a, b) => (a.final_rank ?? 0) - (b.final_rank ?? 0));
  const result = resultText(league);

  const share = () => {
    if (!result) return;
    Share.share({ message: result }).catch(() =>
      Alert.alert('Couldn’t open the share sheet', 'Please try again.'),
    );
  };

  return (
    <>
      <Card style={styles.champion}>
        <Text style={styles.label}>CHAMPION</Text>
        {champion ? (
          <TeamName name={champion.team_name} isMe={champion.is_me} style={styles.winner} numberOfLines={3} />
        ) : (
          <Text style={text.title}>Season over</Text>
        )}
        <Button label="Run it back" size="lg" onPress={() => setAgain(true)} style={styles.wide} />
        {result ? (
          <Button label="Share your result" variant="secondary" onPress={share} style={styles.wide} />
        ) : null}
      </Card>

      {places.length > 0 ? (
        <Card title="Final places">
          <View style={styles.places}>
            {places.map((m) => (
              <View key={m.member_id} style={styles.place} accessible>
                <Text style={styles.rank}>{ordinal(m.final_rank ?? 0)}</Text>
                <TeamName name={m.team_name} isMe={m.is_me} />
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      <AwardList title="Season awards" awards={seasonAwards(league).filter((a) => a.id !== 'champion')} />

      <View style={styles.section}>
        <SectionHeader title="Playoffs" />
        <BracketView league={league} />
      </View>
      <View style={styles.section}>
        <SectionHeader title="Regular season" />
        <StandingsTable league={league} />
      </View>
      <ScheduleByWeek league={league} />

      {again ? <RunItBackSheet league={league} onClose={() => setAgain(false)} /> : null}
    </>
  );
}

/** Mounted only while it's open, so the box is unticked every time: a new league is a new agreement. */
function RunItBackSheet({ league, onClose }: { league: League; onClose: () => void }) {
  const router = useRouter();
  const runBack = useRunItBack(league.id);
  const [agreed, setAgreed] = useState(false);

  const start = () =>
    runBack.mutate(undefined, {
      onSuccess: (id) => {
        onClose();
        router.replace(`/leagues/${id}`);
      },
    });

  return (
    <BottomSheet
      visible
      title="Run it back?"
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          <Button
            label="Start the new league"
            size="lg"
            onPress={start}
            disabled={!agreed}
            loading={runBack.isPending}
          />
          <Button label="Not now" variant="ghost" onPress={onClose} />
        </View>
      }
    >
      <Text style={text.bodyMuted}>
        This starts a new league with the same settings and invites everyone who was in this one. They choose whether to
        join.
      </Text>
      <ConsentCheck checked={agreed} onToggle={() => setAgreed((on) => !on)} />
      {runBack.isError ? <Text style={styles.error}>{leagueError(runBack.error)}</Text> : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  champion: { alignItems: 'center', borderColor: colors.warning },
  label: { ...text.label, color: colors.warning },
  winner: { ...text.title, textAlign: 'center' },
  wide: { alignSelf: 'stretch' },
  places: { gap: spacing.sm },
  place: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.md },
  rank: { ...text.body, color: colors.textMuted, minWidth: 40, fontVariant: ['tabular-nums'] },
  section: { gap: spacing.md },
  footer: { gap: spacing.sm },
  error: { color: colors.danger, fontSize: 14 },
});
