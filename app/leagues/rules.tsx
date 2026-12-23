import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RULES } from '@/domain/leagues/rules';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** How a league works, from the draft to the final. The words are in src/domain/leagues/rules.ts. */
export default function LeagueRulesScreen() {
  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {RULES.map((section) => (
          <View key={section.title} style={styles.section}>
            <Text style={text.heading} accessibilityRole="header">
              {section.title}
            </Text>
            {section.lines.map((line) => (
              <Text key={line} style={text.bodyMuted}>
                {line}
              </Text>
            ))}
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.xl },
  section: { gap: spacing.sm },
});
