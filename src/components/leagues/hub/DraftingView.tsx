import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useOnScreen } from '../draft/onScreen';
import { MemberRow } from '../MemberRow';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { useLeagueDraft } from '@/data/leagues';
import { clockText, deadlineMsLeft, picksUntilMe } from '@/domain/leagues/draft';
import type { League, LeagueDraft } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { text } from '@/theme/typography';

/** With the slow clock a minute here or there says nothing, and the draft room counts the fast one. */
const SHOW_CLOCK_FROM_SECONDS = 3600;

function turn(draft: LeagueDraft): { title: string; mine: boolean } {
  if (draft.paused) return { title: 'The draft is paused', mine: false };
  const upNow = draft.teams.find((t) => t.member_id === draft.on_clock);
  if (!upNow) return { title: 'The draft is under way', mine: false };
  return upNow.is_me
    ? { title: 'It’s your pick', mine: true }
    : { title: `${upNow.team_name} is picking`, mine: false };
}

function detail(draft: LeagueDraft, fetchedAt: number, nowMs: number): string | null {
  if (draft.current_pick == null) return null;
  const parts = [`Pick ${draft.current_pick} of ${draft.total_picks}`];
  const wait = picksUntilMe(draft);
  if (wait != null && wait > 0) parts.push(`you pick in ${wait}`);
  if (!draft.paused && draft.pick_seconds >= SHOW_CLOCK_FROM_SECONDS && draft.deadline) {
    parts.push(`${clockText(deadlineMsLeft(draft.deadline, draft.server_now, fetchedAt, nowMs))} on the clock`);
  }
  return parts.join(' · ');
}

/** While the draft runs: whose turn it is and the way into the draft room. */
export function DraftingView({
  league,
  nowMs,
  onDraftOver,
}: {
  league: League;
  nowMs: number;
  /** The last pick has been made, so the league has moved on to its season. */
  onDraftOver: () => void;
}) {
  const router = useRouter();
  const draft = useLeagueDraft(league.id, useOnScreen());
  const over = draft.data != null && draft.data.status !== 'drafting';
  useEffect(() => {
    if (over) onDraftOver();
  }, [over, onDraftOver]);

  const now = draft.data && !over ? turn(draft.data) : null;
  const more = draft.data && !over ? detail(draft.data, draft.dataUpdatedAt, nowMs) : null;

  return (
    <>
      <Card style={now?.mine ? styles.mine : null}>
        <Text style={text.title} accessibilityLiveRegion="polite">
          {now?.title ?? 'The draft is under way'}
        </Text>
        {more ? <Text style={text.bodyMuted}>{more}</Text> : null}
        <Button label="Go to the draft room" size="lg" onPress={() => router.push(`/leagues/${league.id}/draft`)} />
      </Card>

      <Card title="Teams">
        <View>
          {league.members
            .filter((m) => m.status === 'active')
            .map((m) => (
              <MemberRow key={m.member_id} member={m} />
            ))}
        </View>
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  mine: { borderColor: colors.warning },
});
