import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { CoachCard, CoachThinking } from './CoachParts';
import { ReportLink } from './CoachReport';
import {
  CoachError,
  useCoachReady,
  useFreeCoachNote,
  useFreeWorkoutNote,
  useReviewWeek,
  useSavedCoachMessage,
  useWeeklyCheckIn,
  useWorkoutNote,
} from '@/data/coach';
import { splitCheckIn } from '@/domain/coach';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/**
 * The coach button in the Today, Food and Progress headers and on an active
 * workout, so a question is one tap away there. Without Pro it leads to the
 * coach's preview and the paywall, like the row on Today.
 *
 * `inStack` is for a stack screen's header, where the system already spaces
 * the button from the edge (and on iOS draws it in its own pill), so the tab
 * headers' right margin would only push the icon off centre.
 */
export function CoachHeaderButton({ inStack = false }: { inStack?: boolean }) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push('/coach')}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel="Ask your coach"
      style={inStack ? undefined : styles.headerButton}
    >
      <Ionicons name="chatbubble-ellipses-outline" size={23} color={colors.text} />
    </Pressable>
  );
}

/**
 * Today's way into the coach, kept to one row so Today fits without
 * scrolling: this week's focus once the coach is on (the whole check-in is at
 * the top of the chat), or "Ask your coach" before that. Without Pro the row
 * leads to the coach's preview and the paywall.
 */
export function TodayCoach() {
  const router = useRouter();
  const { ready, locked, loading } = useCoachReady();
  const checkIn = useWeeklyCheckIn(ready);

  if (loading) return null;

  let title = 'Ask your coach';
  let line = locked ? 'Advice from your own training, with Pro' : 'Advice from your own training';
  if (ready) {
    const parts = checkIn.data ? splitCheckIn(checkIn.data) : null;
    title = 'Your week';
    line = checkIn.isLoading
      ? 'Looking at last week…'
      : parts?.focus
        ? `Focus: ${parts.focus}`
        : parts?.summary || 'Ask your coach anything about your training.';
  }

  return (
    <Pressable
      onPress={() => router.push('/coach')}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${line}`}
      style={({ pressed }) => [styles.askRow, pressed && styles.pressed]}
    >
      <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.primary} />
      <View style={styles.askMain}>
        <Text style={text.body}>{title}</Text>
        <Text style={text.caption} numberOfLines={1}>
          {line}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
    </Pressable>
  );
}

/**
 * The Monday check-in on last week in full, at the top of the coach's chat.
 * "Talk it through" puts a question about it in the message box.
 */
export function WeeklyCheckIn({ onAsk }: { onAsk: (question: string) => void }) {
  const checkIn = useWeeklyCheckIn(true);
  const week = useReviewWeek();
  const saved = useSavedCoachMessage({ kind: 'weekly', week }, !!checkIn.data);
  const parts = checkIn.data ? splitCheckIn(checkIn.data) : null;
  // Nothing to show if it couldn't be made: the chat still works.
  if (!checkIn.isLoading && !parts) return null;
  return (
    <CoachCard
      title="Your week"
      linkLabel={parts ? 'Talk it through' : undefined}
      onLink={() => onAsk(parts?.focus ? `About my focus this week: ${parts.focus}` : 'How did my last week go?')}
      footer={
        // Null once looked up: the server didn't save it, so Report offers an email.
        parts && saved.data !== undefined ? (
          <ReportLink
            messageId={saved.data?.id ?? null}
            reported={!!saved.data?.reported_at}
            what="check-in"
            content={checkIn.data}
          />
        ) : null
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
  const { locked } = useCoachReady();
  return locked ? <FreeCoachNote workoutId={workoutId} empty={empty} /> : <ProCoachNote workoutId={workoutId} empty={empty} />;
}

function ProCoachNote({ workoutId, empty }: { workoutId: string; empty: boolean }) {
  const router = useRouter();
  const { ready } = useCoachReady();
  const note = useWorkoutNote(workoutId, ready && !empty);
  const saved = useSavedCoachMessage({ kind: 'workout_note', workoutId }, ready && !empty && !!note.data);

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
      footer={
        note.data && saved.data !== undefined ? (
          <ReportLink
            messageId={saved.data?.id ?? null}
            reported={!!saved.data?.reported_at}
            what="note"
            content={note.data}
          />
        ) : null
      }
    >
      {note.data ? (
        <Text style={text.bodyMuted}>{note.data}</Text>
      ) : notReady && !note.isFetching ? (
        <Text style={text.caption}>No note this time: this workout hasn’t finished syncing.</Text>
      ) : (
        <CoachThinking label="Your coach is reading this workout…" />
      )}
    </CoachCard>
  );
}

/**
 * Without Pro: one note after a workout, free, to try the coach on real
 * training (migration 0061). Offered only while it's unused, asked for with a
 * tap (the coach has to be turned on first, on the coach's own consent
 * screen), and the note stays on this summary once it's written. No Pro
 * button here: the summary's own Pro card is the one pitch on this screen.
 */
function FreeCoachNote({ workoutId, empty }: { workoutId: string; empty: boolean }) {
  const router = useRouter();
  // Only shown while locked, which means subscriptions are on and this
  // account has no Pro (useCoachReady).
  const { consented, loading } = useCoachReady();
  const [asked, setAsked] = useState(false);
  const offered = !empty;
  const free = useFreeCoachNote(offered);
  const note = useFreeWorkoutNote(workoutId, offered && asked && consented);
  // The server's copy, read straight from the account's notes: for the Report
  // link, and for a note written on another phone (or whose copy on this one
  // has gone). Shown as it is, with no call to the coach.
  const saved = useSavedCoachMessage({ kind: 'workout_note', workoutId }, offered && (asked || free.data === false));
  const fromServer = !note.data && !!saved.data?.content;
  const shown = note.data ?? (fromServer ? saved.data!.content : null);
  const notReady = note.error instanceof CoachError && note.error.reason === 'not_ready';

  if (!offered || loading) return null;
  // A note written earlier stays (on the phone for a day, and on the server).
  if (!asked && !shown && free.data !== true) return null;
  // A note the server saved shows even if its answer was lost on the way.
  if (note.isError && !notReady && !shown) {
    // Used up meanwhile (on another phone): the summary stands on its own.
    if (note.error instanceof CoachError && note.error.reason === 'not_pro') return null;
    // Warm-ups only: nothing to write about, and the free note is still there.
    if (note.error instanceof CoachError && note.error.reason === 'no_working_sets') return null;
    return (
      <CoachCard title="Coach note">
        <Text style={text.caption}>
          Your coach couldn’t write this note. If nothing came back, your free note is still there for your next
          workout.
        </Text>
      </CoachCard>
    );
  }

  const ask = () => {
    setAsked(true);
    if (!consented) router.push({ pathname: '/coach', params: { free: '1' } });
  };

  if (!shown && (!asked || !consented)) {
    return (
      <CoachCard title="Try your coach, free">
        <Text style={text.bodyMuted}>
          Get a note on this workout from the AI coach: what went well and what to aim for next time, from your own
          training. Your first note is free; after that, the coach comes with Pro.
        </Text>
        <Pressable onPress={ask} accessibilityRole="button" hitSlop={8} style={styles.freeLink}>
          <Text style={styles.freeLinkText}>Get my free note ›</Text>
        </Pressable>
      </CoachCard>
    );
  }

  return (
    <CoachCard
      title="Coach note"
      footer={
        shown ? (
          <>
            {/* Not said of a note read back from the server: it may be from a time with Pro. */}
            {note.data ? (
              <Text style={text.caption}>
                That was your free note. With Pro, the coach writes one after every workout and answers your
                questions.
              </Text>
            ) : null}
            {saved.data !== undefined ? (
              <ReportLink
                messageId={saved.data?.id ?? null}
                reported={!!saved.data?.reported_at}
                what="note"
                content={shown}
              />
            ) : null}
          </>
        ) : null
      }
    >
      {shown ? (
        <Text style={text.bodyMuted}>{shown}</Text>
      ) : notReady && !note.isFetching ? (
        <Text style={text.caption}>No note yet: this workout hasn’t finished syncing. Your free note is still there.</Text>
      ) : (
        <CoachThinking label="Your coach is reading this workout…" />
      )}
    </CoachCard>
  );
}

const styles = StyleSheet.create({
  freeLink: { marginTop: spacing.xs },
  freeLinkText: { color: colors.primary, fontSize: 15, fontWeight: '700' },
  askRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  askMain: { flex: 1, gap: 2 },
  headerButton: { marginRight: spacing.lg },
  pressed: { backgroundColor: colors.surfaceRaised },
  focus: { gap: spacing.xs, marginTop: spacing.xs },
});
