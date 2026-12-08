import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from './Button';
import { Card } from './Card';
import { showPaywallResult } from './ProCard';
import { useProStatus, useShowPaywall, useTrialOffer } from '@/data/subscription';
import {
  promoButtonLabel,
  promoFeatureLine,
  promoFeatures,
  promoFinePrint,
  promoHeadline,
  shouldShowPromo,
  type PromoPlace,
} from '@/domain/proPromo';
import { PRO_FEATURE_LIST } from '@/domain/subscription';
import { usePhotosOfferedHere } from '@/lib/photosHere';
import { subscriptionsOn } from '@/lib/purchases';
import { notePromoDismissed, notePromoShown, readPromoHistory } from '@/lib/promoHistory';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/**
 * A Pro banner for people without Pro: the free trial when the store says
 * they can still get it, what Pro adds, and the price after the trial. Each
 * place keeps its own pace (src/domain/proPromo.ts), and "Not now" quiets it
 * for weeks. Shows nothing while subscriptions are off (the web, a build
 * without a store key), for Pro members, or until Pro is known.
 *
 * `today` lists every Pro feature with a line each; `summary` and `feed`
 * keep to one line so they don't crowd the screen.
 */
export function ProPromo({ place }: { place: PromoPlace }) {
  const status = useProStatus();
  const notPro = status.data != null && !status.data.active;
  const offer = useTrialOffer(notPro);
  const paywall = useShowPaywall();
  const photosHere = usePhotosOfferedHere();
  const [visible, setVisible] = useState(false);

  // Decided each time the screen comes into view, once Pro is known: a
  // banner doesn't appear and vanish while the screen is open, and a tab
  // that stays mounted asks again on the next visit instead of showing the
  // last visit's answer.
  useFocusEffect(
    useCallback(() => {
      if (!subscriptionsOn || !notPro) return;
      let live = true;
      void readPromoHistory().then((history) => {
        if (live && shouldShowPromo(place, history, Date.now())) setVisible(true);
      });
      return () => {
        live = false;
        setVisible(false);
      };
    }, [place, notPro]),
  );

  // Counted as seen only once it is actually on screen (the store's offer
  // has loaded), so leaving early doesn't use up the pace.
  const onScreen = visible && notPro && !offer.isLoading;
  useEffect(() => {
    if (onScreen) void notePromoShown(place);
  }, [onScreen, place]);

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
      {place === 'today' ? (
        <View style={styles.list} accessibilityRole="list">
          {features.map((f) => (
            <Text key={f.feature} style={text.bodyMuted}>
              <Text style={styles.featureTitle}>{f.title}.</Text> {f.detail}
            </Text>
          ))}
        </View>
      ) : (
        <Text style={text.bodyMuted}>
          {place === 'feed' ? 'Pro adds ' : 'Pro adds a coach note after every workout, plus '}
          {promoFeatureLine(place === 'feed' ? features : features.filter((f) => f.feature !== 'coach'))}.
        </Text>
      )}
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
  list: { gap: spacing.xs },
  featureTitle: { color: colors.text, fontWeight: '600' },
  footer: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  finePrint: { flex: 1 },
  link: { color: colors.primary, fontWeight: '600' },
});
