import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { CoachCard, CoachThinking } from './CoachParts';
import { CoachError, useCoachReady, useWeeklyCheckIn, useWorkoutNote } from '@/data/coach';
import { splitCheckIn } from '@/domain/coach';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/**
 * Today's way into the coach: the Monday check-in on last week once the coach
 * is on, or a single "Ask your coach" row before that. Without Pro the row
 * leads to the coach's preview and the paywall.
 */
export function TodayCoach() {
  const router = useRouter();
  const { ready, locked, loading } = useCoachReady();
  const checkIn = useWeeklyCheckIn(ready);

  if (loading) return null;

  if (!ready) {
    return (
      <Pressable
        onPress={() => router.push('/coach')}
        accessibilityRole="button"
        style={({ pressed }) => [styles.askRow, pressed && styles.pressed]}
      >
        <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.primary} />
        <View style={styles.askMain}>
          <Text style={text.body}>Ask your coach</Text>
          <Text style={text.caption}>{locked ? 'Advice from your own training, with Pro' : 'Advice from your own training'}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
      </Pressable>
    );
  }

  const parts = checkIn.data ? splitCheckIn(checkIn.data) : null;
  return (
    <CoachCard
      title="Your week"
      linkLabel="Talk it through"
      onLink={() =>
        router.push({
          pathname: '/coach',
          params: { ask: parts?.focus ? `About my focus this week: ${parts.focus}` : 'How did my last week go?' },
        })
      }
    >
      {checkIn.isLoading ? (
        <CoachThinking label="Looking at last week…" />
      ) : parts ? (
        <>
          <Text style={text.bodyMuted}>{parts.summary}</Text>
          {parts.focus ? (
            <View style={styles.focus}>
              <Text style={text.label}>FOCUS THIS WEEK</Text>
              <Text style={text.body}>{parts.focus}</Text>
            </View>
          ) : null}
        </>
      ) : (
        <Text style={text.bodyMuted}>Ask your coach anything about your training.</Text>
      )}
    </CoachCard>
  );
}

/**
 * The note on the summary screen after a workout. Says nothing at all if the
 * coach is off, or if the note can't be made (no working sets, offline): the
 * summary stands on its own.
 */
export function WorkoutCoachNote({ workoutId, empty }: { workoutId: string; empty: boolean }) {
  const router = useRouter();
  const { ready } = useCoachReady();
  const note = useWorkoutNote(workoutId, ready && !empty);

  if (!ready || empty) return null;
  const notReady = note.error instanceof CoachError && note.error.reason === 'not_ready';
  // No working sets, a note already made and deleted, offline, at the cap:
  // the summary stands on its own.
  if (note.isError && !notReady) return null;

  return (
    <CoachCard
      title="Coach note"
      linkLabel={note.data ? 'Ask about this workout' : undefined}
      onLink={() => router.push({ pathname: '/coach', params: { ask: 'About the workout I just finished: ' } })}
    >
      {note.data ? (
        <Text style={text.bodyMuted}>{note.data}</Text>
      ) : notReady && !note.isFetching ? (
        <Text style={text.caption}>Your coach will have a note once this workout has synced.</Text>
      ) : (
        <CoachThinking label="Your coach is reading this workout…" />
      )}
    </CoachCard>
  );
}

const styles = StyleSheet.create({
  askRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  askMain: { flex: 1, gap: 2 },
  pressed: { backgroundColor: colors.surfaceRaised },
  focus: { gap: spacing.xs, marginTop: spacing.xs },
});
