import { StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/Card';
import type { Award } from '@/domain/leagues/recap';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** What went well in a week or a season, and whose it was. Nothing at all when there's nothing to name. */
export function AwardList({ title, awards }: { title: string; awards: Award[] }) {
  if (awards.length === 0) return null;
  return (
    <Card title={title}>
      <View style={styles.list}>
        {awards.map((award) => (
          <View key={award.id} style={styles.award} accessible>
            <Text style={styles.title}>{award.title}</Text>
            <Text style={styles.team}>{award.team}</Text>
            <Text style={text.caption}>{award.detail}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  award: { gap: 2 },
  title: { ...text.label, color: colors.warning },
  team: { ...text.body, fontWeight: '700' },
});
