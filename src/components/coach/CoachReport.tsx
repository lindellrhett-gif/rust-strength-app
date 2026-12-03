import { Alert, Linking, Pressable, StyleSheet, Text } from 'react-native';

import { type CoachReportReason, LOCAL_PREFIX, UNSAVED_PREFIX, useReportCoachAnswer } from '@/data/coach';
import { LEGAL } from '@/legal/config';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** What's being reported, for the question and for when the report goes. */
export type ReportedThing = 'answer' | 'note' | 'check-in';

const GOES_WHEN: Record<ReportedThing, string> = {
  answer: 'It goes if you delete the chat.',
  note: 'It goes if you turn off the coach.',
  'check-in': 'It goes if you turn off the coach.',
};

/** The longest answer put in a report email, so the link stays a size mail apps open. */
const EMAIL_TEXT_CHARS = 1500;

/** An email to support with the answer in it, for one the server couldn't save. */
export function reportEmailUrl(what: ReportedThing, content: string): string {
  const quoted = content.length > EMAIL_TEXT_CHARS ? `${content.slice(0, EMAIL_TEXT_CHARS)}…` : content;
  const subject = `Report a coach ${what}`;
  const body = `What’s wrong with it:\n\n\nThe coach’s ${what}:\n${quoted}`;
  return `mailto:${LEGAL.contactEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * "Report" under something the coach wrote: asks why, then keeps the report
 * with it for review (migration 0041). Once reported, says so instead.
 * `messageId` null means the server didn't save it (and an id starting
 * UNSAVED_PREFIX is a chat answer it couldn't save): there's no copy to
 * report in the app, so it offers an email with the text instead. An id
 * starting LOCAL_PREFIX is still on its way to the server.
 */
export function ReportLink({
  messageId,
  reported,
  what,
  content,
}: {
  messageId: string | null;
  reported: boolean;
  what: ReportedThing;
  /** The text, for the email when it can't be reported in the app. */
  content?: string;
}) {
  const reportAnswer = useReportCoachAnswer();

  if (reported) {
    return <Text style={[text.caption, styles.link]}>Reported. Thanks for telling us.</Text>;
  }

  const title = `Report this ${what}`;
  const report = () => {
    if (!messageId || messageId.startsWith(UNSAVED_PREFIX)) {
      Alert.alert(
        title,
        `This ${what} couldn’t be saved, so it can’t be reported in the app. You can email it to us instead: we read every report.`,
        [
          {
            text: 'Email it to us',
            onPress: () =>
              void Linking.openURL(reportEmailUrl(what, content ?? '')).catch(() =>
                Alert.alert('No email app', `Email ${LEGAL.contactEmail} and tell us what was wrong.`),
              ),
          },
          { text: 'Cancel', style: 'cancel' },
        ],
      );
      return;
    }
    if (messageId.startsWith(LOCAL_PREFIX)) {
      Alert.alert(title, `This ${what} is still being saved. Try again in a moment.`);
      return;
    }
    const file = (reason: CoachReportReason) =>
      reportAnswer.mutate(
        { id: messageId, reason },
        { onError: (e) => Alert.alert('Couldn’t send the report', e.message) },
      );
    Alert.alert(
      title,
      `What’s wrong with it? The ${what} is kept with your report so it can be checked. ${GOES_WHEN[what]}`,
      [
        { text: 'Unsafe or harmful', onPress: () => file('unsafe') },
        { text: 'Wrong about my training', onPress: () => file('wrong') },
        { text: 'Something else', onPress: () => file('other') },
        { text: 'Cancel', style: 'cancel' },
      ],
      // Android shows at most three buttons, so there the three reasons stay
      // and Cancel doesn't: back or a tap outside closes the dialog instead.
      { cancelable: true },
    );
  };

  return (
    <Pressable
      onPress={report}
      disabled={reportAnswer.isPending}
      accessibilityRole="button"
      accessibilityLabel={title}
      hitSlop={8}
      style={styles.link}
    >
      <Text style={styles.linkText}>Report</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: { alignSelf: 'flex-start', paddingHorizontal: spacing.sm, paddingVertical: 2 },
  linkText: { color: colors.textFaint, fontSize: 13 },
});
