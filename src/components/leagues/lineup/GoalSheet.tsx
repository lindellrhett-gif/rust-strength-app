import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { TargetPicker, usualLine } from './TargetPicker';
import { Button } from '@/components/Button';
import { SettingsSheet } from '@/components/SettingsSheet';
import { GOAL_KINDS, goalHelp, goalIcon, goalTitle, type SavedGoal } from '@/domain/leagues/goals';
import type { GoalKind, GoalOption, LineupGoal } from '@/domain/leagues/types';
import type { RunDistanceUnit } from '@/domain/running/units';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** Why a kind can't be chosen, or null when it can. */
function blocked(kind: GoalKind, option: GoalOption | undefined, usedElsewhere: boolean): string | null {
  if (usedElsewhere) return 'Already one of your goals.';
  if (option?.available) return null;
  return kind === 'steps'
    ? 'To use it, turn on "Share daily steps" on the Profile tab.'
    : 'Not available this week.';
}

/**
 * Choosing one goal: what to count, then how much. Changes apply to the lineup
 * under the sheet as they're made, and the lineup's own Save sends them.
 */
export function GoalSheet({
  visible,
  goal,
  choosing,
  others,
  options,
  saved,
  unit,
  onChoosing,
  onChange,
  onClose,
}: {
  visible: boolean;
  /** Null while nothing has been chosen for this place. */
  goal: LineupGoal | null;
  /** Showing the list of kinds and not the target. */
  choosing: boolean;
  /** Kinds in the other three places. */
  others: GoalKind[];
  options: GoalOption[];
  /** The goals in the lineup as the server has it. */
  saved: SavedGoal[];
  unit: RunDistanceUnit;
  onChoosing: (on: boolean) => void;
  onChange: (goal: LineupGoal) => void;
  onClose: () => void;
}) {
  const option = goal ? options.find((o) => o.kind === goal.kind) : undefined;
  const listing = choosing || !goal || !option;

  return (
    <SettingsSheet visible={visible} title={listing ? 'Choose a goal' : goalTitle(goal.kind)} onClose={onClose}>
      {listing ? (
        <>
          {GOAL_KINDS.map((kind) => {
            const o = options.find((x) => x.kind === kind);
            const why = blocked(kind, o, others.includes(kind));
            const on = goal?.kind === kind;
            const usual = o?.available ? usualLine(o, unit) : null;
            return (
              <Pressable
                key={kind}
                disabled={why != null}
                onPress={() => {
                  // The same kind again keeps the target it has.
                  if (o && !on) onChange({ kind, target: o.steady });
                  onChoosing(false);
                }}
                style={({ pressed }) => [styles.kind, on && styles.kindOn, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={[goalTitle(kind), goalHelp(kind), why ?? usual].filter(Boolean).join(' ')}
                accessibilityState={{ selected: on, disabled: why != null }}
              >
                <Ionicons name={goalIcon(kind)} size={24} color={why ? colors.textMuted : colors.text} />
                <View style={styles.words}>
                  <Text style={[styles.title, why != null && styles.off]}>{goalTitle(kind)}</Text>
                  <Text style={text.caption}>{goalHelp(kind)}</Text>
                  <Text style={[text.caption, styles.usual, why != null && styles.off]}>{why ?? usual}</Text>
                </View>
                {on ? <Ionicons name="checkmark" size={20} color={colors.primary} /> : null}
              </Pressable>
            );
          })}
        </>
      ) : (
        <>
          <Text style={text.bodyMuted}>{goalHelp(goal.kind)}</Text>
          <TargetPicker
            option={option}
            target={goal.target}
            saved={saved}
            unit={unit}
            onChange={(target) => onChange({ kind: goal.kind, target })}
          />
          <Button label="Choose a different goal" variant="secondary" onPress={() => onChoosing(true)} />
        </>
      )}
    </SettingsSheet>
  );
}

const styles = StyleSheet.create({
  kind: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 64,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  kindOn: { borderColor: colors.primary },
  pressed: { backgroundColor: colors.surfaceRaised },
  words: { flex: 1, gap: 2 },
  title: { ...text.body, fontWeight: '700' },
  usual: { color: colors.text },
  // The words say why it's off, so they stay readable.
  off: { color: colors.textMuted },
});
