import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { draftBoard } from '@/domain/leagues/draft';
import type { LeagueDraft } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

const COLUMN = 118;

/**
 * Every pick so far: a row for each round, a column for each team. Snake order
 * turns round every other row, so the pick numbers do too while each team
 * keeps its own column.
 */
export function BoardView({ draft }: { draft: LeagueDraft }) {
  const { fontScale, width: screen } = useWindowDimensions();
  const teams = useMemo(() => [...draft.teams].sort((a, b) => a.position - b.position), [draft.teams]);
  const rounds = useMemo(() => draftBoard(draft), [draft]);
  // Two teams fill the screen; twelve scroll.
  const column = Math.max(
    COLUMN * Math.min(Math.max(fontScale, 1), 1.6),
    (screen - spacing.lg * 2 - spacing.xs * (teams.length - 1)) / teams.length,
  );
  const mine = teams.findIndex((t) => t.is_me);
  // Opens on your column, with the one before it when both fit, and never past the last team.
  const step = column + spacing.xs;
  const before = step + column + spacing.lg * 2 <= screen ? 1 : 0;
  const end = spacing.lg * 2 + step * teams.length - spacing.xs - screen;
  const startX = Math.max(0, Math.min((mine - before) * step, end));

  return (
    <ScrollView horizontal contentOffset={{ x: startX, y: 0 }} contentContainerStyle={styles.board}>
      <View style={styles.row}>
        {teams.map((team) => (
          <View key={team.member_id} style={[styles.head, { width: column }, team.is_me && styles.headMine]}>
            <Text style={[styles.team, team.is_me && styles.teamMine]} numberOfLines={2} accessibilityRole="header">
              {team.is_me ? 'You' : team.team_name}
            </Text>
          </View>
        ))}
      </View>
      {rounds.map(({ round, cells }) => (
        <View key={round} style={styles.row}>
          {teams.map((team) => {
            const cell = cells.find((c) => c.team.member_id === team.member_id);
            if (!cell) return <View key={team.member_id} style={{ width: column }} />;
            const what = cell.made ? cell.made.name : cell.current ? 'On the clock' : '';
            return (
              <View
                key={team.member_id}
                style={[
                  styles.cell,
                  { width: column },
                  team.is_me && styles.cellMine,
                  cell.current && styles.cellNow,
                ]}
                accessible
                accessibilityLabel={`Round ${round}, pick ${cell.pick}, ${team.is_me ? 'you' : team.team_name}: ${
                  what || 'not picked yet'
                }${cell.made?.auto ? ', picked automatically' : ''}`}
              >
                <Text style={styles.pick}>
                  {cell.pick}
                  {cell.made?.auto ? ' · auto' : ''}
                </Text>
                {what ? <Text style={cell.made ? styles.item : styles.now}>{what}</Text> : null}
              </View>
            );
          })}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  board: { flexDirection: 'column', gap: spacing.xs, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.xs },
  head: {
    justifyContent: 'center',
    minHeight: 44,
    padding: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceRaised,
  },
  headMine: { backgroundColor: colors.primary },
  team: { color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  teamMine: { color: colors.onPrimary, fontWeight: '800' },
  cell: {
    minHeight: 64,
    gap: 2,
    padding: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cellMine: { backgroundColor: colors.surfaceRaised },
  cellNow: { borderColor: colors.primary, borderWidth: 2 },
  pick: { ...text.caption, fontSize: 12, fontVariant: ['tabular-nums'] },
  item: { color: colors.text, fontSize: 14, fontWeight: '600' },
  now: { color: colors.primary, fontSize: 14, fontWeight: '800' },
});
