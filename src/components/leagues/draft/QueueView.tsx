import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { itemIcon } from '@/domain/leagues/draft';
import type { RosterItem } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** What you'd like next, best first. The server picks from the top of it when it has to pick for you. */
export function QueueView({
  queue,
  myTurn,
  header,
  onChange,
  onDraft,
  children,
}: {
  queue: RosterItem[];
  myTurn: boolean;
  /** Scrolls with the list, for when it doesn't fit above it. */
  header?: ReactNode;
  onChange: (next: RosterItem[]) => void;
  onDraft: (item: RosterItem) => void;
  /** Below the list: the autopilot switch. */
  children: ReactNode;
}) {
  const move = (index: number, by: 1 | -1) => {
    const next = [...queue];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  };
  const first = queue[0];

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content}>
      {header}
      {myTurn && first ? (
        <View style={styles.next}>
          <View style={styles.words}>
            <Text style={text.label}>TOP OF YOUR QUEUE</Text>
            <Text style={text.heading}>{first.name}</Text>
          </View>
          <Button label="Draft" onPress={() => onDraft(first)} accessibilityLabel={`Draft ${first.name}`} />
        </View>
      ) : null}
      <Text style={text.bodyMuted}>
        {queue.length === 0
          ? 'Your queue is empty. Under Exercises, tap the star on anything you want to draft later.'
          : 'If your clock runs out, the server drafts the first one on this list that nobody has taken.'}
      </Text>
      {queue.length > 0 ? (
        <View style={styles.list}>
          {queue.map((item, i) => (
            <View key={item.item} style={styles.row}>
              <Text style={styles.place}>{i + 1}</Text>
              <Ionicons name={itemIcon(item.item)} size={18} color={colors.textMuted} />
              <Text style={[text.body, styles.name]}>{item.name}</Text>
              <View style={styles.controls}>
                <Control
                  icon="arrow-up"
                  label={`Move ${item.name} up`}
                  disabled={i === 0}
                  onPress={() => move(i, -1)}
                />
                <Control
                  icon="arrow-down"
                  label={`Move ${item.name} down`}
                  disabled={i === queue.length - 1}
                  onPress={() => move(i, 1)}
                />
                <Control
                  icon="close"
                  label={`Remove ${item.name} from your queue`}
                  onPress={() => onChange(queue.filter((q) => q.item !== item.item))}
                />
              </View>
            </View>
          ))}
        </View>
      ) : null}
      {children}
    </ScrollView>
  );
}

function Control({
  icon,
  label,
  disabled = false,
  onPress,
}: {
  icon: 'arrow-up' | 'arrow-down' | 'close';
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.control, pressed && styles.pressed, disabled && styles.disabled]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <Ionicons name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { gap: spacing.lg, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xl },
  next: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  words: { flex: 1, gap: 2 },
  list: {
    overflow: 'hidden',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 56,
    paddingLeft: spacing.md,
    // The first row's border slides under the block's own edge.
    marginTop: -1,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  place: {
    minWidth: 20,
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  name: { flex: 1, paddingVertical: spacing.sm },
  controls: { flexDirection: 'row' },
  control: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: colors.surfaceRaised },
  disabled: { opacity: 0.3 },
});
