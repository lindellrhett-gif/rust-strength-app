import { Pressable, StyleSheet, Text } from 'react-native';

import { BottomSheet } from '../draft/BottomSheet';
import { Button } from '@/components/Button';
import { CHEERS } from '@/domain/leagues/cheers';
import { CHEERS_A_WEEK } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** Choosing what to send. One tap sends it, so the sheet says so. */
export function CheerSheet({
  visible,
  toName,
  left,
  busy,
  error,
  onSend,
  onClose,
}: {
  visible: boolean;
  toName: string;
  /** Cheers left to send this week. */
  left: number;
  busy: boolean;
  /** What the server said about the last try. */
  error: string | null;
  onSend: (phrase: string) => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet
      visible={visible}
      title={`Cheer for ${toName}`}
      onClose={onClose}
      footer={<Button label="Cancel" variant="secondary" onPress={onClose} />}
    >
      <Text style={text.bodyMuted}>{`Tap one to send it. ${cheersLeftText(left)}`}</Text>
      {error ? (
        <Text style={styles.problem} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {CHEERS.map((cheer) => {
        const off = busy || left <= 0;
        return (
          <Pressable
            key={cheer.id}
            onPress={() => onSend(cheer.id)}
            disabled={off}
            style={({ pressed }) => [styles.cheer, pressed && styles.pressed, off && styles.off]}
            accessibilityRole="button"
            accessibilityLabel={`Send: ${cheer.text}`}
            accessibilityState={{ disabled: off, busy }}
          >
            <Text style={text.body}>{cheer.text}</Text>
          </Pressable>
        );
      })}
    </BottomSheet>
  );
}

export function cheersLeftText(left: number): string {
  return left > 0 ? `You have ${left} left this week.` : `You've sent all ${CHEERS_A_WEEK} for this week.`;
}

const styles = StyleSheet.create({
  cheer: {
    minHeight: 48,
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  pressed: { backgroundColor: colors.border },
  off: { opacity: 0.5 },
  problem: { ...text.body, color: colors.danger },
});
