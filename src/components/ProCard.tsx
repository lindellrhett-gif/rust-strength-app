import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from './Button';
import { Card } from './Card';
import {
  useCustomerCenter,
  useProStatus,
  useRedeemCode,
  useRestorePurchases,
  useShowPaywall,
  useTrialOffer,
} from '@/data/subscription';
import { promoFinePrint } from '@/domain/proPromo';
import { statusLine, storeWording, type PaywallOutcome } from '@/domain/subscription';
import { formatDate } from '@/lib/dates';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** What to tell someone once RevenueCat's paywall closes. */
export function showPaywallResult(outcome: PaywallOutcome): void {
  if (outcome === 'purchased') Alert.alert('Welcome to Pro', 'Thanks for supporting Rust Strength.');
  if (outcome === 'restored') Alert.alert('Purchases restored', 'Rust Strength Pro is active.');
  if (outcome === 'error') Alert.alert('Couldn’t show the plans', 'Check your connection and try again.');
}

/**
 * Rust Strength Pro on the Profile tab: the status, RevenueCat's paywall for
 * anyone without Pro, its Customer Center for subscribers, and Restore. Only
 * shown while subscriptions are on.
 *
 * Inside a sheet, pass onOpenCustomerCenter: RevenueCat presents the Customer
 * Center from the window's root view controller, and iOS refuses while a
 * sheet is already presented there, so the button would spin forever. The
 * sheet's owner closes the sheet first and opens it after.
 */
export function ProCard({ onOpenCustomerCenter }: { onOpenCustomerCenter?: () => void } = {}) {
  const status = useProStatus();
  const paywall = useShowPaywall();
  const customerCenter = useCustomerCenter();
  const pro = status.data;
  const offer = useTrialOffer(pro != null && !pro.active);
  const finePrint = pro && !pro.active ? promoFinePrint(offer.data ?? null) : null;

  const fail = (title: string) => (e: unknown) =>
    Alert.alert(title, e instanceof Error ? e.message : 'Please try again.');

  return (
    <Card title="Rust Strength Pro">
      <Text style={text.body}>{pro ? statusLine(pro, formatDate) : 'Checking…'}</Text>
      {finePrint ? <Text style={text.caption}>{finePrint}</Text> : null}
      {/* Given Pro (a free month, or for life) has nothing to manage, and the
          paywall won't open while Pro is active. */}
      {pro?.active && pro.given ? null : pro?.active ? (
        <Button
          label={pro.lifetime ? 'Purchase help' : 'Manage subscription'}
          variant="secondary"
          onPress={
            onOpenCustomerCenter ??
            (() =>
              customerCenter.mutate(
                { lifetime: pro.lifetime, store: pro.store },
                { onError: fail('Couldn’t open subscriptions') },
              ))
          }
          loading={customerCenter.isPending}
        />
      ) : (
        <Button
          label="See plans"
          variant="secondary"
          onPress={() =>
            paywall.mutate(undefined, {
              onSuccess: showPaywallResult,
              onError: fail('Couldn’t show the plans'),
            })
          }
          loading={paywall.isPending}
        />
      )}
      <ProLinks redeem={!!pro && !pro.active} />
    </Card>
  );
}

/**
 * Restore purchases, and Redeem code for someone without Pro: under the
 * Pro buttons on Profile and on the Pro page.
 */
export function ProLinks({ redeem: showRedeem }: { redeem: boolean }) {
  const restore = useRestorePurchases();
  const redeem = useRedeemCode();
  const fail = (title: string) => (e: unknown) =>
    Alert.alert(title, e instanceof Error ? e.message : 'Please try again.');
  return (
    <View style={styles.row}>
      <Pressable
        onPress={() =>
          restore.mutate(undefined, {
            onSuccess: (s) =>
              Alert.alert(
                s.active ? 'Purchases restored' : 'Nothing to restore',
                s.active ? undefined : `No Rust Strength Pro purchase was found for this ${storeWording(Platform.OS).account}.`,
              ),
            onError: fail('Couldn’t restore purchases'),
          })
        }
        disabled={restore.isPending}
        accessibilityRole="button"
        hitSlop={8}
      >
        <Text style={styles.link}>{restore.isPending ? 'Restoring…' : 'Restore purchases'}</Text>
      </Pressable>
      {showRedeem ? (
        <Pressable
          onPress={() => redeem.mutate(undefined, { onError: fail('Couldn’t open the code sheet') })}
          disabled={redeem.isPending}
          accessibilityRole="button"
          hitSlop={8}
        >
          <Text style={styles.link}>Redeem code</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg, paddingTop: spacing.xs },
  link: { color: colors.primary, fontWeight: '600' },
});
