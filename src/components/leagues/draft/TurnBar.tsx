import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { DraftClock, PickBy } from './DraftClock';
import { Button } from '@/components/Button';
import { clockStopsOvernight, pickRound, picksUntilMe, waitText } from '@/domain/leagues/draft';
import type { LeagueDraft } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/**
 * Whose turn it is and how long they have. Your own turn fills the bar with
 * colour and says so in the biggest words on the screen.
 */
export function TurnBar({
  draft,
  fetchedAt,
  resuming,
  onTimeUp,
  onResume,
  onNudge,
}: {
  draft: LeagueDraft;
  fetchedAt: number;
  resuming: boolean;
  onTimeUp: () => void;
  onResume: () => void;
  onNudge: () => void;
}) {
  const { fontScale } = useWindowDimensions();
  const pick = draft.current_pick;
  if (pick == null) return null;
  const mine = draft.on_clock === draft.my_member_id;
  const team = draft.teams.find((t) => t.member_id === draft.on_clock);
  const name = team?.team_name ?? 'Someone';
  const place = `Round ${pickRound(pick, draft.teams.length)}, pick ${pick} of ${draft.total_picks}`;

  if (draft.paused) {
    return (
      <View style={styles.bar}>
        <View style={styles.row}>
          <Ionicons name="pause" size={22} color={colors.textMuted} />
          <View style={styles.words}>
            <Text style={text.heading} accessibilityRole="header" accessibilityLiveRegion="polite">
              Draft paused
            </Text>
            <Text style={text.caption}>
              {draft.is_commissioner
                ? `${mine ? 'You pick' : `${name} picks`} next, once you resume.`
                : `${mine ? 'You pick' : `${name} picks`} next, once the commissioner resumes.`}
            </Text>
          </View>
        </View>
        {draft.is_commissioner ? <Button label="Resume draft" onPress={onResume} loading={resuming} /> : null}
      </View>
    );
  }

  // Large text needs the whole width, so the clock and button go under the words.
  const large = fontScale > 1.3;
  const row = large ? styles.stack : styles.row;
  const words = large ? null : styles.words;
  const slow = clockStopsOvernight(draft.pick_seconds);
  // Someone with no username has left, or is hidden by a block between the two of you.
  const canNudge = slow && !mine && !!team?.username && !team.left && !team.autopilot;
  return (
    <View style={[styles.bar, mine && styles.barMine]}>
      <View style={row}>
        <View style={words}>
          <Text
            style={[text.heading, mine && styles.titleMine]}
            numberOfLines={large ? 4 : 2}
            accessibilityRole="header"
            accessibilityLiveRegion="polite"
          >
            {mine ? 'Your pick' : `${name} is picking`}
          </Text>
          {slow && draft.deadline ? (
            <PickBy
              deadline={draft.deadline}
              serverNow={draft.server_now}
              fetchedAt={fetchedAt}
              mine={mine}
              onTimeUp={onTimeUp}
              style={[styles.by, mine && styles.inkMine]}
            />
          ) : null}
          <Text style={[text.caption, styles.numbers, mine && styles.inkMine]}>
            {mine ? place : `${place} · ${waitText(picksUntilMe(draft))}`}
          </Text>
        </View>
        {!slow && draft.deadline ? (
          <DraftClock
            deadline={draft.deadline}
            serverNow={draft.server_now}
            fetchedAt={fetchedAt}
            onTimeUp={onTimeUp}
            style={[styles.clock, mine && styles.inkMine]}
          />
        ) : null}
      </View>
      {slow || canNudge ? (
        <View style={row}>
          <Text style={[text.caption, words, mine && styles.inkMine]}>
            {slow ? `The clock stops from 11\u00a0PM to 7\u00a0AM, ${mine ? 'your' : 'their'} time.` : ''}
          </Text>
          {canNudge ? (
            <Button
              label="Text them"
              variant="secondary"
              onPress={onNudge}
              accessibilityLabel={`Text ${name} that it's their pick`}
              style={styles.nudge}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  barMine: { backgroundColor: colors.primary, borderColor: colors.primary },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  stack: { gap: spacing.sm },
  words: { flex: 1, gap: 2 },
  titleMine: { color: colors.onPrimary, fontSize: 24, fontWeight: '800' },
  inkMine: { color: colors.onPrimary },
  numbers: { fontVariant: ['tabular-nums'] },
  by: { ...text.body, fontWeight: '700' },
  clock: { color: colors.text, fontSize: 24, fontWeight: '800' },
  nudge: { minHeight: 44, paddingVertical: spacing.sm },
});
