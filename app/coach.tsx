import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { LoadingView } from '@/components';
import { WeeklyCheckIn } from '@/components/coach/CoachCards';
import { AiTag, CoachConsent, CoachLocked, CoachThinking, CrisisLink } from '@/components/coach/CoachParts';
import { ReportLink } from '@/components/coach/CoachReport';
import { confirmDeleteCoachChat, confirmTurnOffCoach } from '@/components/coach/coachControls';
import {
  useCoachChat,
  useCoachQuota,
  useCoachReady,
  useDeleteCoachChat,
  useSendCoachMessage,
  useTurnOffCoach,
} from '@/data/coach';
import { COACH_MAX_MESSAGE_CHARS, messagesLeft, quotaLabel, STARTER_QUESTIONS } from '@/domain/coach';
import { CRISIS_NOTE, hasCrisisContacts, mentionsSelfHarm } from '@/domain/crisis';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/**
 * The AI coach (store/COACH.md). Without Pro: a preview and the paywall.
 * Before consent: what it reads and the age question. Then the chat.
 * `?ask=` starts the box with a question, from "Ask about this workout". The
 * weekly check-in sits at the top of the chat; its "Talk it through" fills the box.
 * `?free=1` (without Pro) is the consent screen for the one free workout note.
 * Crisis contacts are a tap away in every state (CrisisLink), and a message
 * about self-harm that can't be answered (no signal, signed out, out of
 * messages, any error) gets them on the phone, not only from the server.
 */
export default function CoachScreen() {
  const { ready, locked, loading, consented } = useCoachReady();
  const router = useRouter();
  // From a workout summary's free note offer, without Pro: turn the coach on,
  // then back to the summary, which asks for the note (migration 0061).
  const { free } = useLocalSearchParams<{ free?: string }>();
  // Latched, so the consent screen stays up from "Turn on coach" until the
  // screen has gone, rather than the Pro page showing for a moment.
  const [askingFree, setAskingFree] = useState(false);
  if (!askingFree && free === '1' && locked && !loading && !consented) setAskingFree(true);
  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      {askingFree ? (
        <CoachConsent onTurnedOn={() => router.back()} />
      ) : free === '1' && loading ? (
        <LoadingView />
      ) : locked ? (
        <CoachLocked consented={consented} />
      ) : loading ? (
        <LoadingView />
      ) : ready ? (
        <CoachChat />
      ) : (
        <CoachConsent />
      )}
    </SafeAreaView>
  );
}

/**
 * iOS's standard navigation bar height, below the status bar. The coach's
 * header is a plain one (no large title), so this matches it; the header-height
 * hook from React Navigation isn't a dependency of this app.
 */
const NAV_BAR_HEIGHT = 44;

/**
 * The message couldn't be answered. If it was about self-harm, the crisis
 * contacts come with the reason, from the phone, and a way to the full list.
 */
function notAnswered(title: string, reason: string, aboutSelfHarm: boolean, openHelp: () => void) {
  if (!aboutSelfHarm) {
    Alert.alert(title, reason);
    return;
  }
  Alert.alert(title, hasCrisisContacts(reason) ? reason : reason + CRISIS_NOTE, [
    { text: 'Get help now', onPress: openHelp },
    { text: 'OK', style: 'cancel' },
  ]);
}

function CoachChat() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ ask?: string }>();
  const chat = useCoachChat();
  const quota = useCoachQuota();
  const send = useSendCoachMessage();
  const deleteChat = useDeleteCoachChat();
  const turnOff = useTurnOffCoach();
  const [draft, setDraft] = useState(typeof params.ask === 'string' ? params.ask.slice(0, COACH_MAX_MESSAGE_CHARS) : '');
  const scroll = useRef<ScrollView>(null);

  const messages = chat.data ?? [];
  const left = messagesLeft(quota.data);
  const outOfMessages = left === 0;
  const label = quotaLabel(quota.data);

  const openHelp = () => router.push('/crisis-support');

  /** A starter question leaves anything typed in the box alone. */
  const submit = (message: string, fromBox: boolean) => {
    const trimmed = message.trim();
    if (!trimmed || send.isPending) return;
    // Checked on the phone, so the contacts never depend on reaching the server.
    const aboutSelfHarm = mentionsSelfHarm(trimmed);
    if (outOfMessages) {
      // The box stays open with no messages left, so this can still be said.
      notAnswered('No messages left', label ?? 'That’s all your coach messages for now.', aboutSelfHarm, openHelp);
      return;
    }
    if (fromBox) setDraft('');
    send.mutate(trimmed, {
      onError: (e) => {
        if (fromBox) setDraft(trimmed);
        notAnswered('Message not sent', e.message, aboutSelfHarm, openHelp);
      },
    });
  };

  const openOptions = () =>
    Alert.alert('Coach', undefined, [
      {
        text: 'Delete chat history',
        onPress: () =>
          confirmDeleteCoachChat(() =>
            deleteChat.mutate(undefined, {
              onError: (e) => Alert.alert('Couldn’t delete the chat', e.message),
            }),
          ),
      },
      {
        text: 'Turn off coach',
        style: 'destructive',
        onPress: () =>
          confirmTurnOffCoach(() =>
            turnOff.mutate(undefined, {
              onError: (e) => Alert.alert('Couldn’t turn off the coach', e.message),
            }),
          ),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);

  if (chat.isLoading) return <LoadingView />;

  return (
    // The message box sits below the scrolling chat, so the whole screen moves
    // up with the keyboard rather than only the scroll content. iOS only: on
    // Android, AndroidKeyboardRoom already shrinks the whole app, and this one
    // would add the header's height again as a gap above the keyboard.
    <KeyboardAvoidingView
      style={styles.flex}
      behavior="padding"
      enabled={Platform.OS === 'ios'}
      keyboardVerticalOffset={insets.top + NAV_BAR_HEIGHT}
    >
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={openOptions} hitSlop={10} accessibilityRole="button" accessibilityLabel="Coach options">
              <Ionicons name="ellipsis-horizontal" size={22} color={colors.primary} />
            </Pressable>
          ),
        }}
      />
      <ScrollView
        ref={scroll}
        style={styles.flex}
        contentContainerStyle={styles.content}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
        // Not keyboardAware's automatic insets: the KeyboardAvoidingView
        // already makes room, and both would leave a gap.
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
      >
        <WeeklyCheckIn onAsk={(q) => setDraft(q.slice(0, COACH_MAX_MESSAGE_CHARS))} />

        {messages.length === 0 ? (
          <View style={styles.empty}>
            <Text style={text.heading}>Ask about your training</Text>
            <Text style={text.bodyMuted}>
              Your coach reads your last 8 weeks of workouts, runs and food, so ask it anything about them.
            </Text>
          </View>
        ) : null}

        {messages.map((m) =>
          m.role === 'user' ? (
            <View key={m.id} style={styles.mine}>
              <Text style={styles.mineText}>{m.content}</Text>
            </View>
          ) : (
            <View key={m.id} style={styles.coachGroup}>
              <View style={styles.coach}>
                <Text style={styles.coachText} selectable>
                  {m.content}
                </Text>
              </View>
              <ReportLink messageId={m.id} reported={!!m.reported_at} what="answer" content={m.content} />
            </View>
          ),
        )}

        {send.isPending ? <CoachThinking /> : null}

        {messages.length > 0 ? (
          <View style={styles.note}>
            <AiTag />
            <Text style={[text.caption, styles.noteText]}>From your last 8 weeks. AI can be wrong, and it isn’t medical advice.</Text>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.composer}>
        {!send.isPending && !outOfMessages ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.starters}>
            {STARTER_QUESTIONS.map((q) => (
              <Pressable key={q} onPress={() => submit(q, false)} style={styles.starter} accessibilityRole="button">
                <Text style={styles.starterText}>{q}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <View style={styles.composerFoot}>
          <CrisisLink />
          {label ? <Text style={[text.caption, styles.quota]}>{label}</Text> : null}
        </View>
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={setDraft}
            placeholder={outOfMessages ? 'No messages left for now' : 'Ask your coach'}
            placeholderTextColor={colors.textFaint}
            multiline
            maxLength={COACH_MAX_MESSAGE_CHARS}
            accessibilityLabel="Message to your coach"
          />
          <Pressable
            onPress={() => submit(draft, true)}
            disabled={!draft.trim() || send.isPending}
            accessibilityRole="button"
            accessibilityLabel="Send"
            hitSlop={8}
            style={({ pressed }) => [styles.send, pressed && styles.sendPressed]}
          >
            <Ionicons
              name="arrow-up-circle"
              size={34}
              color={!draft.trim() || send.isPending ? colors.textFaint : colors.primary}
            />
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, flexGrow: 1 },
  empty: { gap: spacing.sm, paddingVertical: spacing.lg },
  mine: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.lg,
    borderBottomRightRadius: 4,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  mineText: { color: colors.text, fontSize: 16, lineHeight: 22 },
  // A set width (not maxWidth) so the bubble inside wraps its text at 92% of the screen.
  coachGroup: { width: '92%', gap: 2 },
  coach: {
    maxWidth: '100%',
    alignSelf: 'flex-start',
    backgroundColor: colors.posterLift,
    borderRadius: radius.lg,
    borderBottomLeftRadius: 4,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  coachText: { color: colors.posterTitle, fontSize: 16, lineHeight: 23 },
  note: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
  noteText: { flex: 1 },
  composer: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
    backgroundColor: colors.background,
  },
  starters: { gap: spacing.sm },
  starter: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingVertical: 6,
    paddingHorizontal: spacing.md,
  },
  starterText: { color: colors.textMuted, fontSize: 14 },
  composerFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  quota: { textAlign: 'right', flexShrink: 1 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 10,
    color: colors.text,
    fontSize: 16,
  },
  send: { paddingBottom: 3 },
  sendPressed: { opacity: 0.6 },
});
