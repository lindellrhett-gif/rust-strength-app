import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { TeamName } from '../TeamName';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/typography';

export interface Column {
  key: string;
  name: string;
  isMe: boolean;
  cells: ReactNode[];
  /** Shown when there are no cells. */
  empty: ReactNode;
}

/**
 * One team's list beside the other's, first against first. Bigger text or a
 * narrow phone puts one team under the other instead, where the words fit.
 */
export function SideBySide({ columns }: { columns: Column[] }) {
  const { fontScale, width } = useWindowDimensions();
  const stacked = columns.length < 2 || fontScale > 1.2 || width < 350;

  if (stacked) {
    return (
      <View style={styles.stack}>
        {columns.map((c) => (
          <View key={c.key} style={styles.card}>
            <TeamName name={c.name} isMe={c.isMe} />
            {c.cells.length > 0 ? c.cells : c.empty}
          </View>
        ))}
      </View>
    );
  }

  const rows = Math.max(...columns.map((c) => c.cells.length));
  return (
    <View style={styles.card}>
      <View style={styles.pair}>
        {columns.map((c) => (
          <View key={c.key} style={styles.half}>
            <TeamName name={c.name} isMe={c.isMe} />
            {c.cells.length > 0 ? null : c.empty}
          </View>
        ))}
      </View>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={[styles.pair, styles.line]}>
          {columns.map((c) => (
            <View key={c.key} style={styles.half}>
              {c.cells[i] ?? null}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  card: {
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pair: { flexDirection: 'row', gap: spacing.lg },
  line: { paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  half: { flex: 1, gap: spacing.xs },
});
