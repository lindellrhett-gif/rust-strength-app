import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { BoardView } from './BoardView';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { useLeague } from '@/data/leagues';
import { itemIcon, pickRound } from '@/domain/leagues/draft';
import { startText } from '@/domain/leagues/status';
import type { LeagueDraft } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** After the last pick: who you got, when it starts, and the way on to the first lineup. */
export function DraftDone({ draft }: { draft: LeagueDraft }) {
  const router = useRouter();
  const league = useLeague(draft.league_id).data;
  const mine = draft.picks.filter((p) => p.member_id === draft.my_member_id);
  const week = Math.max(1, league?.current_week ?? 1);
  const notStarted = !league?.current_week;
  const lineup = () =>
    // In place of the draft, so Back from the lineup goes to the league and not to a draft that's over.
    router.replace({ pathname: '/leagues/[id]/lineup', params: { id: draft.league_id, week: String(week) } });
  const back = () => router.dismissTo({ pathname: '/leagues/[id]', params: { id: draft.league_id } });

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.head}>
        <Text style={text.title} accessibilityRole="header">
          The draft is done
        </Text>
        {notStarted && league?.start_date ? (
          <Text style={text.bodyMuted}>{`${startText(league.start_date, new Date())}.`}</Text>
        ) : null}
      </View>

      <Card title="Your team">
        {mine.map((p) => (
          <View key={p.pick} style={styles.row}>
            <Ionicons name={itemIcon(p.item)} size={20} color={colors.textMuted} />
            <Text style={[text.body, styles.name]}>{p.name}</Text>
            <Text style={text.caption}>
              {`Round ${pickRound(p.pick, draft.teams.length)}${p.auto ? ' · auto' : ''}`}
            </Text>
          </View>
        ))}
      </Card>

      <View style={styles.actions}>
        {draft.status === 'active' ? <Button label="Set your lineup" size="lg" onPress={lineup} /> : null}
        <Button label="Back to the league" variant="secondary" onPress={back} />
      </View>

      <View style={styles.board}>
        <Text style={text.label}>EVERY PICK</Text>
        <View style={styles.boardEdge}>
          <BoardView draft={draft} />
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.lg },
  head: { gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 32 },
  name: { flex: 1 },
  actions: { gap: spacing.sm },
  board: { gap: spacing.sm },
  boardEdge: { marginHorizontal: -spacing.lg },
});
