import { StyleSheet, Text, View } from 'react-native';

import { ProUpsell } from '@/components/ProUpsell';
import { spacing, text } from '@/theme/typography';

/**
 * What the food diary shows to someone without Pro, once subscriptions are
 * on: what the diary does, then the Pro page with everything Pro includes. Until then nobody sees this: Pro features are open to everyone.
 */
export function NutritionLocked() {
  return (
    <View style={styles.wrap}>
      <Text style={text.title}>Food diary</Text>
      <Text style={text.bodyMuted}>
        Log meals, scan barcodes and track calories and macros next to your training. The food diary is part of
        Rust Strength Pro.
      </Text>
      <ProUpsell first="nutrition" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.lg },
});
