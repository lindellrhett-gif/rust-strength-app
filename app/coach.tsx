import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { LoadingView } from '@/components';
import { WeeklyCheckIn } from '@/components/coach/CoachCards';
import { AiTag, CoachConsent, CoachLocked, CoachThinking } from '@/components/coach/CoachParts';
import {
  type CoachReportReason,
  useCoachChat,
  useCoachQuota,
  useCoachReady,
  useDeleteCoachChat,
  useReportCoachAnswer,
  useSendCoachMessage,
  useTurnOffCoach,
} from '@/data/coach';
import { COACH_MAX_MESSAGE_CHARS, messagesLeft, quotaLabel, STARTER_QUESTIONS } from '@/domain/coach';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/**
 * The AI coach (store/COACH.md). Without Pro: a preview and the paywall.
 * Before consent: what it reads and the age question. Then the chat.
 * `?ask=` starts the box with a question, from "Ask about this workout". The
 * weekly check-in sits at the top of the chat; its "Talk it through" fills the box.
 */
export default function CoachScreen() {
  const { ready, locked, loading } = useCoachReady();
  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      {locked ? <CoachLocked /> : loading ? <LoadingView /> : ready ? <CoachChat /> : <CoachConsent />}
    </SafeAreaView>
  );
}

/**
 * iOS's standard navigation bar height, below the status bar. The coach's
 * header is a plain one (no large title), so this matches it; the header-height
 * hook from React Navigation isn't a dependency of this app.
 */
const NAV_BAR_HEIGHT = 44;

function CoachChat() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ ask?: string }>();
  const chat = useCoachChat();
  const quota = useCoachQuota();
  const send = useSendCoachMessage();
  const deleteChat = useDeleteCoachChat();
  const turnOff = useTurnOffCoach();
  const reportAnswer = useReportCoachAnswer();
  const [draft, setDraft] = useState(typeof params.ask === 'string' ? params.ask.slice(0, COACH_MAX_MESSAGE_CHARS) : '');
  const scroll = useRef<ScrollView>(null);

  const messages = chat.data ?? [];
  const left = messagesLeft(quota.data);
  const outOfMessages = left === 0;
  const label = quotaLabel(quota.data);

  /** A starter question leaves anything typed in the box alone. */
  const submit = (message: string, fromBox: boolean) => {
    const trimmed = message.trim();
    if (!trimmed || send.isPending || outOfMessages) return;
    if (fromBox) setDraft('');
    send.mutate(trimmed, {
      onError: (e) => {
        if (fromBox) setDraft(trimmed);
        Alert.alert('Message not sent', e.message);
      },
    });
  };

  /** Asks why, then keeps the report with the answer for review. */
  const report = (id: string) => {
    if (id.startsWith('local-')) {
      Alert.alert('Report this answer', 'This answer is still being saved. Try again in a moment.');
      return;
    }
    const fileReport = (reason: CoachReportReason) =>
      reportAnswer.mutate(
        { id, reason },
        { onError: (e) => Alert.alert('Couldn’t send the report', e.message) },
      );
    Alert.alert(
      'Report this answer',
      'What’s wrong with it? The answer is kept with your report so it can be checked. It goes if you delete the chat.',
      [
        { text: 'Unsafe or harmful', onPress: () => fileReport('unsafe') },
        { text: 'Wrong about my training', onPress: () => fileReport('wrong') },
        { text: 'Something else', onPress: () => fileReport('other') },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  };

  const openOptions = () =>
    Alert.alert('Coach', undefined, [
      {
        text: 'Delete chat history',
        onPress: () =>
          Alert.alert('Delete your chat with the coach?', 'This can’t be undone.', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete',
              style: 'destructive',
              onPress: () =>
                deleteChat.mutate(undefined, {
                  onError: (e) => Alert.alert('Couldn’t delete the chat', e.message),
                }),
            },
          ]),
      },
      {
        text: 'Turn off coach',
        style: 'destructive',
        onPress: () =>
          Alert.alert(
            'Turn off the coach?',
            'Your chat, workout notes and check-ins are deleted, and nothing more is sent to the AI. You can turn it on again later.',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Turn off',
                style: 'destructive',
                onPress: () =>
                  turnOff.mutate(undefined, {
                    onError: (e) => Alert.alert('Couldn’t turn off the coach', e.message),
                  }),
              },
            ],
          ),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);

  if (chat.isLoading) return <LoadingView />;

  return (
    // The message box sits below the scrolling chat, so the whole screen moves
    // up with the keyboard rather than only the scroll content.
    <KeyboardAvoidingView style={styles.flex} behavior="padding" keyboardVerticalOffset={insets.top + NAV_BAR_HEIGHT}>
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
              {m.reported_at ? (
                <Text style={[text.caption, styles.reportLink]}>Reported. Thanks for telling us.</Text>
              ) : (
                <Pressable
                  onPress={() => report(m.id)}
                  accessibilityRole="button"
                  accessibilityLabel="Report this answer"
                  hitSlop={8}
                  style={styles.reportLink}
                >
                  <Text style={styles.reportText}>Report</Text>
                </Pressable>
              )}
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
        {label ? <Text style={[text.caption, styles.quota]}>{label}</Text> : null}
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={setDraft}
            placeholder={outOfMessages ? 'No messages left for now' : 'Ask your coach'}
            placeholderTextColor={colors.textFaint}
            multiline
            maxLength={COACH_MAX_MESSAGE_CHARS}
            editable={!outOfMessages}
            accessibilityLabel="Message to your coach"
          />
          <Pressable
            onPress={() => submit(draft, true)}
            disabled={!draft.trim() || send.isPending || outOfMessages}
            accessibilityRole="button"
            accessibilityLabel="Send"
            hitSlop={8}
            style={({ pressed }) => [styles.send, pressed && styles.sendPressed]}
          >
            <Ionicons
              name="arrow-up-circle"
              size={34}
              color={!draft.trim() || send.isPending || outOfMessages ? colors.textFaint : colors.primary}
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
  reportLink: { alignSelf: 'flex-start', paddingHorizontal: spacing.sm, paddingVertical: 2 },
  reportText: { color: colors.textFaint, fontSize: 13 },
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
  quota: { textAlign: 'right' },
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
