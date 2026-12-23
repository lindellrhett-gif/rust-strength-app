import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** A short list of numbers to choose one from, all on show, with a line about the one that's picked. */
export function ChoiceChips({
  label,
  value,
  choices,
  help,
  onChange,
}: {
  label: string;
  value: number;
  choices: readonly { value: number; label: string }[];
  help?: string;
  onChange: (next: number) => void;
}) {
  return (
    <View style={styles.wrap}>
      <Text style={text.label}>{label.toUpperCase()}</Text>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {choices.map((choice) => {
          const on = choice.value === value;
          return (
            <Pressable
              key={choice.value}
              onPress={() => onChange(choice.value)}
              style={[styles.chip, on && styles.chipOn]}
              accessibilityRole="radio"
              accessibilityLabel={choice.label}
              accessibilityState={{ checked: on }}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{choice.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {help ? <Text style={text.caption}>{help}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  chipTextOn: { color: colors.onPrimary, fontWeight: '800' },
});
