import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FlatList, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { PoolRow } from './PoolRow';
import { Button } from '@/components/Button';
import { ChoicePill } from '@/components/ChoicePill';
import { keyboardAware } from '@/components/keyboard';
import { SkeletonBlock, SkeletonPulse } from '@/components/Skeleton';
import { searchPool } from '@/domain/leagues/draft';
import type { DraftItem, PoolItem } from '@/domain/leagues/types';
import { MUSCLE_GROUPS } from '@/domain/stats';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

type TypeFilter = 'all' | 'exercise' | 'activity';

const TYPE_CHOICES: readonly { id: TypeFilter; label: string }[] = [
  { id: 'all', label: 'Everything' },
  { id: 'exercise', label: 'Exercises' },
  { id: 'activity', label: 'Activities' },
];

const titled = (muscle: string) => muscle.charAt(0).toUpperCase() + muscle.slice(1);

/** Everything still up for drafting, what you do most first. */
export function PoolView({
  pool,
  failed,
  onRetry,
  taken,
  queued,
  myTurn,
  header,
  searching,
  onDraft,
  onToggleQueue,
  onSearching,
}: {
  /** Undefined until it has loaded. */
  pool: PoolItem[] | undefined;
  failed: boolean;
  onRetry: () => void;
  taken: Set<DraftItem>;
  queued: Set<DraftItem>;
  myTurn: boolean;
  /** Scrolls with the list, for when it doesn't fit above it. */
  header?: ReactNode;
  /** The search field is in use, and the screen has cleared room for the results. */
  searching: boolean;
  onDraft: (item: PoolItem) => void;
  onToggleQueue: (item: PoolItem) => void;
  onSearching: (on: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const [muscle, setMuscle] = useState<string | null>(null);
  const [type, setType] = useState<TypeFilter>('all');

  // Android's back button closes the keyboard and leaves the field focused,
  // which would keep the rest of the screen out of the way.
  const field = useRef<TextInput>(null);
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => field.current?.blur());
    return () => sub.remove();
  }, []);

  const shown = useMemo(
    () =>
      searchPool(pool ?? [], {
        query,
        muscle,
        type: type === 'all' ? null : type,
        hideTaken: taken,
      }),
    [pool, query, muscle, type, taken],
  );

  return (
    <View style={styles.wrap}>
      <View style={styles.searchRow}>
        <TextInput
          ref={field}
          value={query}
          onChangeText={setQuery}
          onFocus={() => onSearching(true)}
          onBlur={() => onSearching(false)}
          placeholder="Search exercises and activities"
          placeholderTextColor={colors.textMuted}
          style={styles.search}
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          accessibilityLabel="Search exercises and activities"
        />
        {searching ? (
          <Pressable
            onPress={() => field.current?.blur()}
            style={styles.done}
            accessibilityRole="button"
            accessibilityLabel="Done searching"
          >
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
        ) : null}
      </View>
      <FlatList
        data={shown}
        keyExtractor={(item) => item.item}
        {...keyboardAware}
        style={styles.wrap}
        contentContainerStyle={styles.list}
        initialNumToRender={12}
        ListHeaderComponent={
          <View style={styles.header}>
            {header}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.filters}
              style={styles.filterRow}
            >
              <ChoicePill
                title="Show"
                value={type}
                choices={TYPE_CHOICES}
                onChange={(next) => {
                  setType(next);
                  // Activities have no muscle group, so the two filters together would show nothing.
                  if (next === 'activity') setMuscle(null);
                }}
              />
              {type === 'activity'
                ? null
                : MUSCLE_GROUPS.map((group) => {
                    const on = muscle === group;
                    return (
                      <Pressable
                        key={group}
                        onPress={() => setMuscle(on ? null : group)}
                        style={[styles.chip, on && styles.chipOn]}
                        accessibilityRole="button"
                        accessibilityLabel={`Only ${group}`}
                        accessibilityState={{ selected: on }}
                      >
                        <Text style={[styles.chipText, on && styles.chipTextOn]}>{titled(group)}</Text>
                      </Pressable>
                    );
                  })}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          pool ? (
            <Text style={[text.bodyMuted, styles.none]}>
              {query.trim() || muscle || type !== 'all'
                ? 'Nothing left that matches. Try another word or filter.'
                : 'Everything has been drafted.'}
            </Text>
          ) : failed ? (
            <View style={styles.none}>
              <Text style={text.bodyMuted}>{"The exercises didn't load."}</Text>
              <Button label="Try again" variant="secondary" onPress={onRetry} />
            </View>
          ) : (
            <SkeletonPulse label="Loading exercises" style={styles.none}>
              {ROWS.map((width) => (
                <View key={width} style={styles.ghost}>
                  <SkeletonBlock width={width} height={16} />
                  <SkeletonBlock width="40%" height={12} />
                </View>
              ))}
            </SkeletonPulse>
          )
        }
        renderItem={({ item }) => (
          <PoolRow
            item={item}
            myTurn={myTurn}
            queued={queued.has(item.item)}
            onDraft={onDraft}
            onToggleQueue={onToggleQueue}
          />
        )}
      />
    </View>
  );
}

// Uneven, like real names.
const ROWS = ['70%', '55%', '62%', '48%', '66%', '58%'] as const;

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
  done: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
  doneText: { color: colors.primary, fontSize: 16, fontWeight: '700' },
  search: {
    flex: 1,
    minHeight: 48,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
    color: colors.text,
    fontSize: 16,
  },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  header: { gap: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.sm },
  // To the edges of the screen, so chips slide under them and not under the padding.
  filterRow: { marginHorizontal: -spacing.lg, flexGrow: 0 },
  filters: { alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  chipTextOn: { color: colors.onPrimary, fontWeight: '800' },
  none: { gap: spacing.md, paddingVertical: spacing.lg },
  ghost: { gap: spacing.sm },
});
