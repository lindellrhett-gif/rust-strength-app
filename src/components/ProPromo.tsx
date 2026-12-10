import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from './Button';
import { Card } from './Card';
import { showPaywallResult } from './ProCard';
import { useProStatus, useShowPaywall, useTrialOffer } from '@/data/subscription';
import {
  promoButtonLabel,
  promoFeatures,
  promoFinePrint,
  promoHeadline,
  proPitch,
  shouldShowPromo,
  type PromoPlace,
} from '@/domain/proPromo';
import { PRO_FEATURE_LIST } from '@/domain/subscription';
import { usePhotosOfferedHere } from '@/lib/photosHere';
import { subscriptionsOn } from '@/lib/purchases';
import { notePromoDismissed, notePromoShown, readPromoHistory } from '@/lib/promoHistory';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** Whether the banner is on screen, or hasn't decided yet. */
export type PromoState = 'pending' | 'shown' | 'hidden';

/**
 * A Pro banner for people without Pro: the free trial when the store says
 * they can still get it, what Pro adds, and the price after the trial. Each
 * place keeps its own pace (src/domain/proPromo.ts), and "Not now" quiets it
 * for weeks. Shows nothing while subscriptions are off (the web, a build
 * without a store key), for Pro members, or until Pro is known.
 *
 * Each keeps to one line so it doesn't crowd the screen; the full list is
 * on the Pro page (ProUpsell) that Coach and the food diary show.
 */
export function ProPromo({ place, onState }: { place: PromoPlace; onState?: (state: PromoState) => void }) {
  const status = useProStatus();
  const notPro = status.data != null && !status.data.active;
  const offer = useTrialOffer(notPro);
  const paywall = useShowPaywall();
  const photosHere = usePhotosOfferedHere();
  const [visible, setVisible] = useState(false);
  // This visit's answer from the pace (null until the history is read).
  const [due, setDue] = useState<boolean | null>(null);

  // Decided each time the screen comes into view, once Pro is known: a
  // banner doesn't appear and vanish while the screen is open, and a tab
  // that stays mounted asks again on the next visit instead of showing the
  // last visit's answer.
  useFocusEffect(
    useCallback(() => {
      if (!subscriptionsOn || !notPro) return;
      let live = true;
      void readPromoHistory().then((history) => {
        if (!live) return;
        const show = shouldShowPromo(place, history, Date.now());
        setDue(show);
        if (show) setVisible(true);
      });
      return () => {
        live = false;
        setVisible(false);
        setDue(null);
      };
    }, [place, notPro]),
  );

  // Counted as seen only once it is actually on screen (the store's offer
  // has loaded), so leaving early doesn't use up the pace.
  const onScreen = visible && notPro && !offer.isLoading;
  useEffect(() => {
    if (onScreen) void notePromoShown(place);
  }, [onScreen, place]);
  // Lets the screen hold back its other Pro pitch while this one shows, or
  // until it is known that this one won't, so nothing appears and vanishes.
  const state: PromoState =
    !subscriptionsOn || (status.data == null && status.isError) || (status.data != null && !notPro)
      ? 'hidden'
      : onScreen
        ? 'shown'
        : due === false || (due && !visible)
          ? 'hidden'
          : 'pending';
  useEffect(() => {
    onState?.(state);
  }, [state, onState]);
  useEffect(() => () => onState?.('hidden'), [onState]);

  if (!onScreen) return null;

  const trial = offer.data ?? null;
  const features = promoFeatures(PRO_FEATURE_LIST, photosHere);
  const finePrint = promoFinePrint(trial);
  const dismiss = () => {
    setVisible(false);
    void notePromoDismissed(place);
  };

  return (
    <Card>
      <Text style={text.heading}>{promoHeadline(trial)}</Text>
      <Text style={text.bodyMuted}>{proPitch(features)}</Text>
      <Button
        label={promoButtonLabel(trial)}
        onPress={() =>
          paywall.mutate(undefined, {
            onSuccess: showPaywallResult,
            onError: (e) =>
              Alert.alert('Couldn’t show the plans', e instanceof Error ? e.message : 'Please try again.'),
          })
        }
        loading={paywall.isPending}
      />
      <View style={styles.footer}>
        {finePrint ? <Text style={[text.caption, styles.finePrint]}>{finePrint}</Text> : <View style={styles.finePrint} />}
        <Pressable onPress={dismiss} accessibilityRole="button" accessibilityLabel="Not now, hide this" hitSlop={8}>
          <Text style={styles.link}>Not now</Text>
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  footer: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  finePrint: { flex: 1 },
  link: { color: colors.primary, fontWeight: '600' },
});
