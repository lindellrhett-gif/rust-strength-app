import Ionicons from '@expo/vector-icons/Ionicons';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { itemIcon, itemSubtitle } from '@/domain/leagues/draft';
import type { PoolItem } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/**
 * One exercise or activity nobody has yet. Memoised, and given handlers that
 * stay the same between renders: the draft is asked about every 3 seconds, and
 * 400 of these shouldn't redraw when nothing about them changed.
 */
export const PoolRow = memo(function PoolRow({
  item,
  myTurn,
  queued,
  onDraft,
  onToggleQueue,
}: {
  item: PoolItem;
  myTurn: boolean;
  queued: boolean;
  onDraft: (item: PoolItem) => void;
  onToggleQueue: (item: PoolItem) => void;
}) {
  return (
    <View style={styles.row}>
      <Ionicons name={itemIcon(item.item)} size={20} color={colors.textMuted} />
      <View style={styles.words}>
        <Text style={text.body}>{item.name}</Text>
        <Text style={text.caption}>{itemSubtitle(item)}</Text>
      </View>
      <Pressable
        onPress={() => onToggleQueue(item)}
        style={({ pressed }) => [styles.star, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={queued ? `Remove ${item.name} from your queue` : `Add ${item.name} to your queue`}
        accessibilityState={{ selected: queued }}
      >
        <Ionicons name={queued ? 'star' : 'star-outline'} size={22} color={queued ? colors.warning : colors.textMuted} />
      </Pressable>
      {myTurn ? (
        <Button
          label="Draft"
          onPress={() => onDraft(item)}
          accessibilityLabel={`Draft ${item.name}`}
          style={styles.draft}
        />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 60,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  words: { flex: 1, gap: 2 },
  star: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: colors.surfaceRaised },
  draft: { minHeight: 44, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
});
