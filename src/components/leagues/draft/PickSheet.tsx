import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { DraftClock, PickBy } from './DraftClock';
import { Button } from '@/components/Button';
import { clockStopsOvernight } from '@/domain/leagues/draft';
import type { LeagueDraft, RosterItem } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

export type PickChoice = RosterItem & { about?: string };

/** Why this can't be drafted now. The draft moves on under the open sheet: someone else can pick, or the clock can run out. */
function refusal(draft: LeagueDraft, item: string): string | null {
  const made = draft.picks.find((p) => p.item === item);
  if (made?.member_id === draft.my_member_id) return "It's on your team.";
  if (made) {
    const team = draft.teams.find((t) => t.member_id === made.member_id)?.team_name ?? 'Someone else';
    return `${team} already drafted it. Pick something else.`;
  }
  if (draft.paused) return 'The draft is paused.';
  if (draft.on_clock !== draft.my_member_id) return "It isn't your turn any more.";
  return null;
}

/** Asks before a pick, so a stray tap never drafts. */
export function PickSheet({
  visible,
  choice,
  draft,
  fetchedAt,
  busy,
  error,
  onDraft,
  onClose,
}: {
  visible: boolean;
  /** Stays set while the sheet fades away. */
  choice: PickChoice | null;
  draft: LeagueDraft;
  fetchedAt: number;
  busy: boolean;
  /** What the server said about the last try. */
  error: string | null;
  onDraft: (item: string) => void;
  onClose: () => void;
}) {
  const stop = choice ? refusal(draft, choice.item) : null;
  const words = stop ?? error;
  return (
    <BottomSheet
      visible={visible && choice != null}
      title={choice ? `Draft ${choice.name}?` : ''}
      onClose={onClose}
      footer={
        <View style={styles.actions}>
          <Button label={stop ? 'Close' : 'Not yet'} variant="secondary" onPress={onClose} style={styles.action} />
          {stop ? null : (
            <Button
              label="Draft"
              onPress={() => choice && onDraft(choice.item)}
              loading={busy}
              accessibilityLabel={choice ? `Draft ${choice.name}` : undefined}
              style={styles.action}
            />
          )}
        </View>
      }
    >
      {choice?.about ? <Text style={text.bodyMuted}>{choice.about}</Text> : null}
      {words ? (
        <Text style={styles.problem} accessibilityRole="alert">
          {words}
        </Text>
      ) : (
        <Text style={text.bodyMuted}>{"Nobody else in this league can have it while it's on your team."}</Text>
      )}
      {stop || !draft.deadline ? null : clockStopsOvernight(draft.pick_seconds) ? (
        <PickBy
          deadline={draft.deadline}
          serverNow={draft.server_now}
          fetchedAt={fetchedAt}
          mine
          style={text.heading}
        />
      ) : (
        <View style={styles.clock}>
          <Text style={text.bodyMuted}>Time left</Text>
          <DraftClock
            deadline={draft.deadline}
            serverNow={draft.server_now}
            fetchedAt={fetchedAt}
            style={text.heading}
          />
        </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1 },
  problem: { ...text.body, color: colors.danger },
  clock: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
