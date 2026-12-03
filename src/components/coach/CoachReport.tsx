import { Alert, Pressable, StyleSheet, Text } from 'react-native';

import { type CoachReportReason, useReportCoachAnswer } from '@/data/coach';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** What's being reported, for the question and for when the report goes. */
export type ReportedThing = 'answer' | 'note' | 'check-in';

const GOES_WHEN: Record<ReportedThing, string> = {
  answer: 'It goes if you delete the chat.',
  note: 'It goes if you turn off the coach.',
  'check-in': 'It goes if you turn off the coach.',
};

/**
 * "Report" under something the coach wrote: asks why, then keeps the report
 * with it for review (migration 0041). Once reported, says so instead.
 * `messageId` null means the server's copy isn't there yet, so there's
 * nothing to report.
 */
export function ReportLink({
  messageId,
  reported,
  what,
}: {
  messageId: string | null;
  reported: boolean;
  what: ReportedThing;
}) {
  const reportAnswer = useReportCoachAnswer();

  if (reported) {
    return <Text style={[text.caption, styles.link]}>Reported. Thanks for telling us.</Text>;
  }

  const title = `Report this ${what}`;
  const report = () => {
    if (!messageId || messageId.startsWith('local-')) {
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
