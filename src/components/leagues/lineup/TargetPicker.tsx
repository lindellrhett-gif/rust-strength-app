import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  formatGoalAmount,
  formatGoalTarget,
  goalLevel,
  goalTargetLine,
  keptGoal,
  levelTitle,
  maxGoalPoints,
  stepTarget,
  type SavedGoal,
} from '@/domain/leagues/goals';
import type { GoalLevel, GoalOption } from '@/domain/leagues/types';
import type { RunDistanceUnit } from '@/domain/running/units';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

const LEVELS: readonly GoalLevel[] = ['steady', 'push', 'stretch'];

/** "Your usual: 3 days a week". Steps read as a day's average too, which is how people know them. */
export function usualLine(option: Pick<GoalOption, 'kind' | 'usual'>, unit: RunDistanceUnit): string {
  return option.kind === 'steps'
    ? `Your usual week: ${goalTargetLine('steps', option.usual, unit)}`
    : `Your usual: ${formatGoalAmount(option.kind, option.usual, unit)} a week`;
}

/**
 * What a level without an amount says. With small numbers, like 2 workout days, one more is already Stretch
 * and there's nothing in between for Push.
 */
function missingAmount(option: GoalOption, level: GoalLevel): string {
  return level === 'push' && option.stretch != null ? 'One step up is already Stretch' : 'More than this week allows';
}

/** How much of one kind of goal: three ready-made amounts, and a stepper for anything between. */
export function TargetPicker({
  option,
  target,
  saved,
  unit,
  onChange,
}: {
  option: GoalOption;
  target: number;
  /** The goals in the lineup as the server has it: a target left as it is there keeps its level and usual. */
  saved: SavedGoal[];
  unit: RunDistanceUnit;
  onChange: (target: number) => void;
}) {
  const { kind } = option;
  const levelAt = (amount: number) => goalLevel({ kind, target: amount }, [option], saved);
  const level = levelAt(target);
  // Resting more than usual isn't harder, so rest only has the one level.
  const levels = option.kind === 'rest' ? LEVELS.slice(0, 1) : LEVELS;
  // The ready-made amount that's set, if it is one. Whole days round, so it can count as the next level up.
  const chosen = option[level] === target ? level : levels.find((l) => option[l] === target);
  const step = (direction: 1 | -1) => onChange(stepTarget(option, target, direction, unit));
  const line = goalTargetLine(option.kind, target, unit);
  const worth = `${levelTitle(level)} · up to ${maxGoalPoints(level)} points`;

  return (
    <>
      <Text style={text.body}>{usualLine(keptGoal({ kind, target }, saved) ?? option, unit)}</Text>

      <View style={styles.levels} accessibilityRole="radiogroup" accessibilityLabel="How much">
        {levels.map((l) => {
          const preset = option[l];
          const on = l === chosen;
          const amount = preset == null ? missingAmount(option, l) : goalTargetLine(option.kind, preset, unit);
          const points = `up to ${maxGoalPoints(preset == null ? l : levelAt(preset))}`;
          return (
            <Pressable
              key={l}
              disabled={preset == null}
              onPress={() => preset != null && onChange(preset)}
              style={({ pressed }) => [styles.level, on && styles.levelOn, pressed && styles.pressed]}
              accessibilityRole="radio"
              accessibilityLabel={`${levelTitle(l)}: ${amount}${preset == null ? '' : `, ${points} points`}`}
              accessibilityState={{ checked: on, disabled: preset == null }}
            >
              <Ionicons
                name={on ? 'radio-button-on' : 'radio-button-off'}
                size={22}
                color={on ? colors.primary : colors.textMuted}
              />
              <View style={styles.words}>
                <Text style={[styles.levelName, preset == null && styles.off]}>{levelTitle(l)}</Text>
                <Text style={[text.body, preset == null && styles.off]}>{amount}</Text>
              </View>
              {preset == null ? null : <Text style={styles.points}>{points}</Text>}
            </Pressable>
          );
        })}
      </View>

      <View style={styles.fine}>
        <Text style={text.label}>OR SET YOUR OWN</Text>
        <View style={styles.stepper}>
          <StepButton icon="remove" label="Less" disabled={target <= option.min} onPress={() => step(-1)} />
          <View
            style={styles.value}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel="Target"
            accessibilityValue={{ text: `${line}. ${worth}` }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
          >
            <Text style={styles.amount}>{line}</Text>
            <Text style={[text.caption, styles.center]}>{worth}</Text>
          </View>
          <StepButton icon="add" label="More" disabled={target >= option.max} onPress={() => step(1)} />
        </View>
        <Text style={text.caption}>
          {`This week it can be ${formatGoalTarget(option.kind, option.min, unit)} to ${formatGoalTarget(option.kind, option.max, unit)}. Going past your goal scores nothing extra.`}
        </Text>
      </View>
    </>
  );
}

function StepButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: 'add' | 'remove';
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.step, pressed && styles.stepPressed, disabled && styles.stepOff]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <Ionicons name={icon} size={24} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  levels: { gap: spacing.sm },
  level: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 68,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  levelOn: { borderColor: colors.primary, backgroundColor: colors.surfaceRaised },
  pressed: { backgroundColor: colors.surfaceRaised },
  words: { flex: 1, gap: 2 },
  levelName: { ...text.heading, fontSize: 17 },
  off: { color: colors.textMuted },
  points: { color: colors.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  fine: { gap: spacing.sm },
  stepper: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
  step: {
    width: 56,
    minHeight: 64,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  stepPressed: { backgroundColor: colors.border },
  stepOff: { opacity: 0.4 },
  value: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  amount: { ...text.heading, textAlign: 'center', fontVariant: ['tabular-nums'] },
  center: { textAlign: 'center' },
});
