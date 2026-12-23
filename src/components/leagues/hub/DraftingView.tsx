import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useOnScreen } from '../draft/onScreen';
import { MemberRow } from '../MemberRow';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { useLeagueDraft } from '@/data/leagues';
import { clockStopsOvernight, picksUntilMe, serverTime, waitText } from '@/domain/leagues/draft';
import { refused } from '@/domain/leagues/refusal';
import { pickByText } from '@/domain/leagues/status';
import type { League, LeagueDraft } from '@/domain/leagues/types';
import { isFromLastTime } from '@/lib/queryClient';
import { colors } from '@/theme/colors';
import { text } from '@/theme/typography';

function turn(draft: LeagueDraft): { title: string; mine: boolean } {
  if (draft.paused) return { title: 'The draft is paused', mine: false };
  const upNow = draft.teams.find((t) => t.member_id === draft.on_clock);
  if (!upNow) return { title: 'The draft is under way', mine: false };
  return upNow.is_me
    ? { title: 'It’s your pick', mine: true }
    : { title: `${upNow.team_name} is picking`, mine: false };
}

/** When the slow clock runs out. The draft room counts the fast one down. */
function clockLine(draft: LeagueDraft, fetchedAt: number, nowMs: number): string | null {
  if (!draft.deadline || !clockStopsOvernight(draft.pick_seconds)) return null;
  const now = new Date(serverTime(draft.server_now, fetchedAt, nowMs));
  return pickByText(draft.deadline, now, draft.on_clock === draft.my_member_id);
}

function placeLine(draft: LeagueDraft): string | null {
  if (draft.current_pick == null) return null;
  const wait = picksUntilMe(draft);
  const place = `Pick ${draft.current_pick} of ${draft.total_picks}`;
  return wait === 0 ? place : `${place} · ${waitText(wait)}`;
}

/** While the draft runs: whose turn it is and the way into the draft room. */
export function DraftingView({
  league,
  nowMs,
  onDraftOver,
}: {
  league: League;
  nowMs: number;
  /** The last pick has been made, or you're out of the league: either way, it isn't drafting for you any more. */
  onDraftOver: () => void;
}) {
  const router = useRouter();
  const draft = useLeagueDraft(league.id, useOnScreen());
  const over = refused(draft.error) || (draft.data != null && draft.data.status !== 'drafting');
  useEffect(() => {
    if (over) onDraftOver();
  }, [over, onDraftOver]);

  // Whose pick it was when the app was last open says nothing about now.
  const live = draft.data && !over && !isFromLastTime(draft.dataUpdatedAt) ? draft.data : null;
  const now = live && turn(live);
  const by = live && clockLine(live, draft.dataUpdatedAt, nowMs);
  const place = live && placeLine(live);

  return (
    <>
      <Card style={now?.mine ? styles.mine : null}>
        <Text style={text.title} accessibilityLiveRegion="polite">
          {now?.title ?? 'The draft is under way'}
        </Text>
        {by ? <Text style={styles.by}>{by}</Text> : null}
        {place ? <Text style={text.bodyMuted}>{place}</Text> : null}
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
  by: { ...text.body, fontWeight: '700' },
});
