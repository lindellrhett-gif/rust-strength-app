import Ionicons from '@expo/vector-icons/Ionicons';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from './Button';
import { Card } from './Card';
import { ProLinks, showPaywallResult } from './ProCard';
import { useProStatus, useShowPaywall, useTrialOffer } from '@/data/subscription';
import { promoFinePrint, upsellButtonLabel, upsellFeatures } from '@/domain/proPromo';
import { PRO_FEATURE_LIST } from '@/domain/subscription';
import { usePhotosOfferedHere } from '@/lib/photosHere';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/**
 * The Pro page that Coach and the food diary show someone without Pro:
 * everything Pro includes (the feature they tapped into first, and workout
 * photos only where photos are offered), one "Try one month free" button
 * while the store offers the trial ("See plans" otherwise) that opens
 * RevenueCat's paywall, the price after the trial, and Restore / Redeem code.
 */
export function ProUpsell({ first }: { first?: string }) {
  const status = useProStatus();
  const notPro = status.data != null && !status.data.active;
  const offer = useTrialOffer(notPro);
  const paywall = useShowPaywall();
  const photosHere = usePhotosOfferedHere();
  const trial = offer.data ?? null;
  const finePrint = promoFinePrint(trial);
  const features = upsellFeatures(PRO_FEATURE_LIST, photosHere, first);

  return (
    <Card title="Everything in Rust Strength Pro">
      <View style={styles.list} accessibilityRole="list">
        {features.map((f) => (
          <View key={f.feature} style={styles.item}>
            <Ionicons name="checkmark-circle" size={20} color={colors.primary} style={styles.icon} />
            <Text style={[text.body, styles.itemText]}>
              <Text style={styles.featureTitle}>{f.title}.</Text> {f.detail}
            </Text>
          </View>
        ))}
      </View>
      <Button
        label={upsellButtonLabel(trial)}
        onPress={() =>
          paywall.mutate(undefined, {
            onSuccess: showPaywallResult,
            onError: (e) =>
              Alert.alert('Couldn’t show the plans', e instanceof Error ? e.message : 'Please try again.'),
          })
        }
        loading={paywall.isPending || (notPro && offer.isLoading)}
      />
      {finePrint ? <Text style={text.caption}>{finePrint}</Text> : null}
      <ProLinks redeem={notPro} />
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  item: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  icon: { marginTop: 1 },
  itemText: { flex: 1 },
  featureTitle: { color: colors.text, fontWeight: '600' },
});
