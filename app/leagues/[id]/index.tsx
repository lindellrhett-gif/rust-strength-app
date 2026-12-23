import Ionicons from '@expo/vector-icons/Ionicons';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card } from '@/components';
import { DraftingView } from '@/components/leagues/hub/DraftingView';
import { FinishedView } from '@/components/leagues/hub/FinishedView';
import { FormingView } from '@/components/leagues/hub/FormingView';
import { SeasonView } from '@/components/leagues/hub/SeasonView';
import { useOnScreen } from '@/components/leagues/draft/onScreen';
import { useLeaveWhenGone, useMinuteClock, useRefetchOnFocus } from '@/components/leagues/leagueScreen';
import { NoLeague } from '@/components/leagues/LoadState';
import { useLeague } from '@/data/leagues';
import { refused } from '@/domain/leagues/refusal';
import type { League } from '@/domain/leagues/types';
import { usePullToRefresh } from '@/lib/pullRefresh';
import { qk } from '@/lib/queryClient';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** One league. What it shows depends on where the league is: filling up, drafting, playing or over. */
export default function LeagueHub() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const client = useQueryClient();
  const onScreen = useOnScreen();
  const league = useLeague(id, onScreen);
  const nowMs = useMinuteClock();
  useRefetchOnFocus(qk.league(id));
  // Whatever part of it is on screen: the league, its week, the lineup or the draft.
  const pull = usePullToRefresh(() => client.refetchQueries({ queryKey: qk.league(id), type: 'active' }));

  const { refetch } = league;
  const refetchLeague = useCallback(() => void refetch(), [refetch]);
  // Removed by whoever runs it, or left on another phone: what's saved here isn't theirs to see any more.
  const data = refused(league.error) ? undefined : league.data;
  // Left or deleted from the settings, and already back here when the server answered.
  useLeaveWhenGone(league.data, onScreen);

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <Stack.Screen
        options={{
          title: data?.name ?? 'League',
          headerRight: data
            ? () => (
                <Pressable
                  onPress={() => router.push(`/leagues/${id}/settings`)}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel="League settings"
                >
                  <Ionicons name="settings-outline" size={22} color={colors.primary} />
                </Pressable>
              )
            : undefined,
        }}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} tintColor={colors.primary} />
        }
      >
        {data ? (
          <HubBody league={data} nowMs={nowMs} onDraftOver={refetchLeague} />
        ) : (
          <NoLeague league={league} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function HubBody({ league, nowMs, onDraftOver }: { league: League; nowMs: number; onDraftOver: () => void }) {
  switch (league.status) {
    case 'forming':
      return <FormingView league={league} />;
    case 'drafting':
      return <DraftingView league={league} nowMs={nowMs} onDraftOver={onDraftOver} />;
    case 'active':
      return <SeasonView league={league} nowMs={nowMs} />;
    case 'finished':
      return <FinishedView league={league} />;
    case 'cancelled':
      return <Ended />;
  }
}

function Ended() {
  const router = useRouter();
  return (
    <Card>
      <Text style={text.heading}>This league ended early</Text>
      <Text style={text.bodyMuted}>Fewer than two teams were left, so there was nobody to play.</Text>
      <Button label="Start a new league" variant="secondary" onPress={() => router.push('/leagues/new')} />
    </Card>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.xl },
});
