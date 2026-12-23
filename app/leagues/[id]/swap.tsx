import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Field } from '@/components';
import { keyboardAware } from '@/components/keyboard';
import { LeagueSkeleton, LoadProblem } from '@/components/leagues/LoadState';
import { goBackOrFriends, refused, saying } from '@/components/leagues/leagueScreen';
import { leagueError, useLeague, useLeagueAction, useLeagueLineup, useLeaguePool } from '@/data/leagues';
import { itemIcon, itemSubtitle, searchPool } from '@/domain/leagues/draft';
import type { League, PoolItem, RosterItem } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** Trading one of your drafted exercises for one that nobody in the league has. */
export default function SwapScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const league = useLeague(id);
  const data = refused(league.error) ? undefined : league.data;

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      {data ? (
        <Swap league={data} />
      ) : (
        <View style={styles.content}>
          {league.isLoading ? (
            <LeagueSkeleton />
          ) : (
            <LoadProblem
              title="Couldn't open this league"
              message={leagueError(league.error)}
              retrying={league.isFetching}
              onRetry={() => void league.refetch()}
            />
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

function Swap({ league }: { league: League }) {
  const router = useRouter();
  const pool = useLeaguePool(league.id);
  const lineup = useLeagueLineup(league.id, league.current_week);
  const action = useLeagueAction(league.id);
  const [drop, setDrop] = useState<RosterItem | null>(null);
  const [query, setQuery] = useState('');

  const roster = league.members.find((m) => m.is_me)?.roster ?? [];
  // A starter in a locked lineup is scoring this week, so the server won't let it go.
  const scoring = new Set(lineup.data?.locked ? lineup.data.starters : []);
  const free = useMemo(() => {
    const taken = new Set(
      league.members.filter((m) => m.status === 'active').flatMap((m) => m.roster.map((r) => r.item)),
    );
    return searchPool(pool.data ?? [], { query, hideTaken: taken });
  }, [league.members, pool.data, query]);

  const confirm = (add: PoolItem) => {
    if (!drop) return;
    Alert.alert(
      `Swap ${drop.name} for ${add.name}?`,
      'You get one swap a week. Anyone can pick up what you drop.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Swap',
          onPress: () =>
            action.mutate(
              { type: 'swap', drop: drop.item, add: add.item },
              { onSuccess: () => goBackOrFriends(router), ...saying('Couldn’t swap') },
            ),
        },
      ],
      { cancelable: true },
    );
  };

  if (!league.swap_available) {
    return (
      <View style={styles.content}>
        <Text style={text.heading}>No swap right now</Text>
        <Text style={text.bodyMuted}>You get one a week during the season.</Text>
      </View>
    );
  }

  const head = (
    <View style={styles.head}>
      <View style={styles.section}>
        <Text style={text.heading} accessibilityRole="header">
          1. Pick one to drop
        </Text>
        <View style={styles.group} accessibilityRole="radiogroup">
          {roster.map((r) => {
            const locked = scoring.has(r.item);
            const on = drop?.item === r.item;
            return (
              <Pressable
                key={r.item}
                onPress={() => setDrop(r)}
                disabled={locked}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                accessibilityRole="radio"
                accessibilityLabel={locked ? `${r.name}. Starting this week` : r.name}
                accessibilityState={{ checked: on, disabled: locked }}
              >
                <Ionicons
                  name={on ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={on ? colors.primary : colors.textFaint}
                />
                <View style={styles.words}>
                  <Text style={[text.body, locked && styles.muted]}>{r.name}</Text>
                  {locked ? <Text style={text.caption}>Starting this week, so it stays</Text> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={styles.section}>
        <Text style={text.heading} accessibilityRole="header">
          2. Pick one to add
        </Text>
        <Text style={text.caption}>
          {drop ? `It takes the place of ${drop.name}. Nobody has any of these.` : 'Choose what to drop first.'}
        </Text>
        {drop ? (
          <Field
            label="Search"
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            returnKeyType="search"
            placeholder="Exercise, muscle or equipment"
            accessibilityLabel="Search exercises"
          />
        ) : null}
      </View>
    </View>
  );

  return (
    <FlatList
      data={drop ? free : []}
      keyExtractor={(p) => p.item}
      ListHeaderComponent={head}
      contentContainerStyle={styles.list}
      {...keyboardAware}
      renderItem={({ item }) => (
        <Pressable
          onPress={() => confirm(item)}
          disabled={action.isPending}
          style={({ pressed }) => [styles.card, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`${item.name}. ${itemSubtitle(item)}`}
          accessibilityState={{ disabled: action.isPending }}
        >
          <Ionicons name={itemIcon(item.item)} size={20} color={colors.textMuted} />
          <View style={styles.words}>
            <Text style={text.body}>{item.name}</Text>
            <Text style={text.caption}>{itemSubtitle(item)}</Text>
          </View>
        </Pressable>
      )}
      ListEmptyComponent={
        !drop ? null : pool.data ? (
          <Text style={text.bodyMuted}>Nothing free matches that.</Text>
        ) : pool.isLoading ? (
          <LeagueSkeleton label="Loading exercises" />
        ) : (
          <LoadProblem
            title="Couldn't load the exercises"
            message={leagueError(pool.error)}
            retrying={pool.isFetching}
            onRetry={() => void pool.refetch()}
          />
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md },
  list: { padding: spacing.lg, gap: spacing.sm },
  head: { gap: spacing.xl, paddingBottom: spacing.sm },
  section: { gap: spacing.md },
  group: {
    overflow: 'hidden',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 48,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    marginTop: -1,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 48,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pressed: { backgroundColor: colors.surfaceRaised },
  words: { flex: 1, gap: 2 },
  muted: { color: colors.textMuted },
});
