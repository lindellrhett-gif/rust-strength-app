import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Program } from '@/domain/programs/library';
import { setsLabel, type PlannedProgramSet } from '@/domain/programs/plan';
import { WEEKDAY_ORDER, weekdayLetter, weekdayShort, type Weekday } from '@/domain/reminders';
import { restLabel } from '@/domain/restTimer';
import { trimWeight } from '@/lib/format';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** "3 days a week", "2 or 3 days a week". */
export function daysText(program: Pick<Program, 'dayOptions'>): string {
  const d = program.dayOptions;
  return `${d.length === 1 ? d[0] : `${d.slice(0, -1).join(', ')} or ${d[d.length - 1]}`} days a week`;
}

/** The program's lifts for one session: sets, reps, weight and rest. */
export function SessionItems({ items, unit }: { items: PlannedProgramSet[]; unit: string }) {
  return (
    <View style={styles.items}>
      {items.map((item) => (
        <View key={item.key} style={styles.item}>
          <Text style={[text.body, styles.itemName]} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={styles.itemDetail}>
            {setsLabel(item)} · {trimWeight(item.weight)} {unit}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The same, without weights: for a program not started yet. */
export function SessionOutline({ program, sessionIndex }: { program: Program; sessionIndex: number }) {
  const session = program.sessions[sessionIndex];
  return (
    <View style={styles.items}>
      {session.exercises.map((e) => {
        const rule =
          e.rule.kind === 'linear'
            ? `${e.rule.sets}×${e.rule.reps}`
            : e.rule.kind === 'double'
              ? `${e.rule.sets}×${e.rule.repLow}–${e.rule.repHigh}`
              : 'Wave';
        return (
          <View key={e.key} style={styles.item}>
            <Text style={[text.body, styles.itemName]} numberOfLines={1}>
              {e.name}
            </Text>
            <Text style={styles.itemDetail}>
              {rule} · rest {restLabel(e.restSeconds)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** One letter per weekday, Monday first; tap to choose. */
export function WeekdayPicker({ days, onChange }: { days: Weekday[]; onChange: (days: Weekday[]) => void }) {
  const toggle = (day: Weekday) => onChange(days.includes(day) ? days.filter((d) => d !== day) : [...days, day]);
  return (
    <View style={styles.days} accessibilityRole="none">
      {WEEKDAY_ORDER.map((day) => {
        const on = days.includes(day);
        return (
          <Pressable
            key={day}
            onPress={() => toggle(day)}
            style={[styles.day, on && styles.dayOn]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            accessibilityLabel={weekdayShort(day)}
            hitSlop={4}
          >
            <Text style={[styles.dayText, on && styles.dayTextOn]}>{weekdayLetter(day)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A row of chips to pick one from, "Any" first. */
export function FilterChips<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: { id: T; label: string }[];
  onChange: (next: T | null) => void;
}) {
  const all = [{ id: null, label: 'Any' }, ...options] as { id: T | null; label: string }[];
  return (
    <View style={styles.filter}>
      <Text style={text.label}>{label.toUpperCase()}</Text>
      <View style={styles.chips}>
        {all.map((o) => {
          const on = o.id === value;
          return (
            <Pressable
              key={String(o.id)}
              onPress={() => onChange(o.id)}
              style={[styles.chip, on && styles.chipOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${label}: ${o.label}`}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A program in a list: name, days, the one-line summary. */
export function ProgramRow({
  program,
  note,
  onPress,
}: {
  program: Program;
  /** "Recommended for you", "Following". */
  note?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      accessibilityRole="button"
      accessibilityLabel={`${program.name}, ${daysText(program)}${note ? `, ${note}` : ''}`}
    >
      <View style={styles.cardHead}>
        <Text style={[text.heading, styles.cardTitle]}>{program.name}</Text>
        <Text style={styles.chev}>›</Text>
      </View>
      {note ? <Text style={styles.note}>{note}</Text> : null}
      <Text style={text.caption}>
        {daysText(program)} · {program.sessions.length} workout{program.sessions.length === 1 ? '' : 's'} in turn
      </Text>
      <Text style={text.bodyMuted}>{program.summary}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  items: { gap: spacing.xs },
  item: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.md },
  itemName: { flexShrink: 1 },
  itemDetail: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
  days: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.xs },
  day: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayText: { color: colors.textMuted, fontSize: 15, fontWeight: '700' },
  dayTextOn: { color: colors.onPrimary },
  filter: { gap: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.surface },
  chipText: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
  chipTextOn: { color: colors.primary },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  cardPressed: { backgroundColor: colors.surfaceRaised },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  cardTitle: { flexShrink: 1 },
  chev: { color: colors.textMuted, fontSize: 22, fontWeight: '700' },
  note: { color: colors.primary, fontSize: 13, fontWeight: '700' },
});
