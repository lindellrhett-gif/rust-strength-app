import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { WarmupStep } from '@/domain/warmup';
import { trimWeight } from '@/lib/format';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/**
 * Warm-up sets before the first working set: folded to one line until opened,
 * then one tap a row logs that warm-up. A row already logged in this workout
 * shows a tick instead of the button.
 */
export function WarmupHelper({
  steps,
  unit,
  working,
  isLogged,
  onLog,
}: {
  steps: WarmupStep[];
  unit: string;
  working: number;
  isLogged: (step: WarmupStep) => boolean;
  onLog: (step: WarmupStep) => void;
}) {
  const [open, setOpen] = useState(false);
  if (steps.length === 0) return null;
  const done = steps.filter(isLogged).length;

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        style={styles.head}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityHint={`A ramp up to ${trimWeight(working)} ${unit}`}
      >
        <Text style={styles.headText}>
          Warm-up sets{done > 0 ? ` (${done} of ${steps.length} done)` : ''}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={colors.primary} />
      </Pressable>
      {open ? (
        <View style={styles.rows}>
          {steps.map((step) => {
            const logged = isLogged(step);
            const label = `${trimWeight(step.weight)} ${unit} × ${step.reps}`;
            return (
              <View key={`${step.weight}x${step.reps}`} style={styles.row}>
                <Text style={[text.body, styles.rowText]}>
                  {label}
                  <Text style={text.caption}>{step.percent === 0 ? '  empty bar' : `  ~${Math.round(step.percent * 100)}%`}</Text>
                </Text>
                {logged ? (
                  <View style={styles.logged} accessible accessibilityLabel={`${label}, logged`}>
                    <Ionicons name="checkmark" size={18} color={colors.success} />
                    <Text style={styles.loggedText}>Logged</Text>
                  </View>
                ) : (
                  <Pressable
                    onPress={() => onLog(step)}
                    accessibilityRole="button"
                    accessibilityLabel={`Log warm-up, ${label}`}
                    hitSlop={6}
                    style={({ pressed }) => [styles.log, pressed && styles.logPressed]}
                  >
                    <Text style={styles.logText}>Log</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
          <Text style={text.caption}>Warm-ups don&apos;t count toward records or suggestions.</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.xs },
  headText: { color: colors.primary, fontSize: 13, fontWeight: '600' },
  rows: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  rowText: { flex: 1 },
  log: {
    paddingVertical: spacing.xs + 2,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  logPressed: { backgroundColor: colors.surfaceRaised },
  logText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  logged: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.sm },
  loggedText: { color: colors.success, fontSize: 14, fontWeight: '600' },
});
