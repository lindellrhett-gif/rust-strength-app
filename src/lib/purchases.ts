/**
 * RevenueCat, for Rust Strength Pro. Everything about money goes through
 * here; the rules about what Pro unlocks are in src/domain/subscription.ts and
 * src/domain/entitlements.ts.
 *
 * Subscriptions are on only with the launch switch (EXPO_PUBLIC_SUBSCRIPTIONS
 * =on) and a key this build can use (EXPO_PUBLIC_REVENUECAT_IOS_KEY on iOS,
 * EXPO_PUBLIC_REVENUECAT_ANDROID_KEY on Android):
 *   - a Test Store key (test_) in a development build, to try the paywall
 *     with pretend products before anything is on sale. RevenueCat crashes
 *     any release build that has one, so here it is ignored outside
 *     development, and scripts/check-build-env.js refuses to build with it;
 *   - the platform's store key (appl_ for the App Store, goog_ for Google
 *     Play), once a paid feature exists to sell.
 * Until then the SDK is never started, so nothing at all reaches RevenueCat.
 * Once on, the account id (a random UUID) is the RevenueCat customer id, so
 * purchases follow the account across devices.
 *
 * The paywall is RevenueCat's own, designed in its dashboard; subscribers
 * manage their plan in RevenueCat's Customer Center. Both SDKs load on first
 * use, so an older build without them reports that it needs updating.
 */
import { applicationId } from 'expo-application';
import { Alert, Linking, Platform } from 'react-native';
import type { CustomerInfo } from 'react-native-purchases';

import {
  APPLE_FROM_ANDROID,
  PRO_ENTITLEMENT,
  hasSellableFeatures,
  manageStore,
  paywallOutcome,
  proStatusFrom,
  revenueCatKeyFor,
  subscriptionsEnabled,
  type PaywallOutcome,
  type ProStatus,
} from '@/domain/subscription';
import { trialOffer, type TrialEligibility, type TrialOffer } from '@/domain/proPromo';
import { LEGAL } from '@/legal/config';

import { env } from './env';

type PurchasesModule = typeof import('react-native-purchases');
type PurchasesUiModule = typeof import('react-native-purchases-ui');

/** This platform's RevenueCat key: iOS on iOS, Android on Android. */
const revenueCatKey = revenueCatKeyFor(Platform.OS, { ios: env.revenueCatIosKey, android: env.revenueCatAndroidKey });

export const subscriptionsOn = subscriptionsEnabled({
  platform: Platform.OS,
  switchOn: env.subscriptionsSwitch,
  key: revenueCatKey,
  devBuild: __DEV__,
  sellable: hasSellableFeatures(),
});

const UPDATE_APP = 'Update the app to subscribe.';

let sdk: Promise<PurchasesModule> | null = null;
let ui: Promise<PurchasesUiModule> | null = null;
let configuredFor: string | null = null;

function load(): Promise<PurchasesModule> {
  if (!subscriptionsOn) return Promise.reject(new Error('Subscriptions aren’t available yet.'));
  sdk ??= import('react-native-purchases').catch(() => {
    sdk = null;
    throw new Error(UPDATE_APP);
  });
  return sdk;
}

function loadUi(): Promise<PurchasesUiModule> {
  if (!subscriptionsOn) return Promise.reject(new Error('Subscriptions aren’t available yet.'));
  ui ??= import('react-native-purchases-ui').catch(() => {
    ui = null;
    throw new Error(UPDATE_APP);
  });
  return ui;
}

/**
 * Points RevenueCat at this account: configures the SDK the first time (once
 * per app run), then switches customers on sign-in as someone else.
 */
export async function identify(userId: string): Promise<void> {
  if (!subscriptionsOn || configuredFor === userId) return;
  const { default: Purchases, LOG_LEVEL } = await load();
  if (await Purchases.isConfigured()) {
    await Purchases.logIn(userId);
  } else {
    if (__DEV__) await Purchases.setLogLevel(LOG_LEVEL.DEBUG);
    Purchases.configure({ apiKey: revenueCatKey!, appUserID: userId });
  }
  configuredFor = userId;
}

/** Forgets the account on sign-out, so the next person starts clean. */
export async function forget(): Promise<void> {
  if (!subscriptionsOn || configuredFor == null) return;
  const { default: Purchases } = await load();
  configuredFor = null;
  // logOut makes RevenueCat start an anonymous customer; nothing is bought
  // on it, and the next identify() switches straight to the new account.
  await Purchases.logOut().catch(() => undefined);
}

/** Whether this account has rust_strength_pro, straight from RevenueCat. */
export async function getProStatus(): Promise<ProStatus> {
  const { default: Purchases } = await load();
  return proStatusFrom(await Purchases.getCustomerInfo());
}

/**
 * Makes the next status read ask RevenueCat rather than the copy the SDK
 * keeps. A month granted on the server (a referral reward) isn't pushed to
 * the phone, so a pull to refresh would otherwise keep the old answer.
 */
export async function forgetCachedProStatus(): Promise<void> {
  if (!subscriptionsOn || configuredFor == null) return;
  const { default: Purchases } = await load();
  await Purchases.invalidateCustomerInfoCache();
}

/** Calls back whenever RevenueCat learns of a change (a renewal, a refund). */
export async function onProStatusChange(listener: (status: ProStatus) => void): Promise<() => void> {
  const { default: Purchases } = await load();
  const wrapped = (info: CustomerInfo) => listener(proStatusFrom(info));
  Purchases.addCustomerInfoUpdateListener(wrapped);
  return () => {
    Purchases.removeCustomerInfoUpdateListener(wrapped);
  };
}

/**
 * Shows RevenueCat's paywall for the current offering, unless this account
 * already has Pro. It handles buying, restoring, the Terms and Privacy links
 * and Apple's renewal wording, all set up in the RevenueCat dashboard.
 */
export async function showPaywall(): Promise<PaywallOutcome> {
  const { default: RevenueCatUI } = await loadUi();
  const result = await RevenueCatUI.presentPaywallIfNeeded({
    requiredEntitlementIdentifier: PRO_ENTITLEMENT,
    displayCloseButton: true,
  });
  return paywallOutcome(String(result));
}

/**
 * What the Pro banners can promise: the free trial this account can still
 * get on Pro Monthly, and the price after it. Null when the store has no
 * offering to quote (offline, nothing set up); the banner then quotes nothing.
 */
export async function getTrialOffer(): Promise<TrialOffer | null> {
  const { default: Purchases } = await load();
  const offering = (await Purchases.getOfferings()).current;
  // Only ever Pro Monthly: the banner's words ("Pro Monthly is …") describe it.
  const pkg = offering?.monthly ?? offering?.availablePackages.find((p) => p.product.subscriptionPeriod === 'P1M') ?? null;
  if (!pkg) return null;
  let eligibility: TrialEligibility = 'unknown';
  if (Platform.OS === 'ios') {
    try {
      const status = (await Purchases.checkTrialOrIntroductoryPriceEligibility([pkg.product.identifier]))[
        pkg.product.identifier
      ]?.status;
      if (status === Purchases.INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE) eligibility = 'eligible';
      else if (status === Purchases.INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_INELIGIBLE) eligibility = 'ineligible';
    } catch {
      // Unknown: no trial is promised.
    }
  }
  return trialOffer(pkg, Platform.OS, eligibility);
}

/** Where a promo code goes on Android: Google Play takes it in its own purchase sheet. */
export const ANDROID_REDEEM_HELP =
  'Open the plans (See plans, or the free trial button) and pick a plan. In the Google Play sheet, tap the payment method, then Redeem code, and enter it there.';

/**
 * Redeems an App Store offer code (a Christmas code, a code from a gym) in
 * Apple's own sheet. RevenueCat hears of the purchase and updates Pro. On
 * Android, Google Play takes codes in its purchase sheet, so this explains
 * where instead.
 */
export async function redeemCode(): Promise<void> {
  if (Platform.OS !== 'ios') {
    Alert.alert('Redeem a code', ANDROID_REDEEM_HELP);
    return;
  }
  const { default: Purchases } = await load();
  await Purchases.presentCodeRedemptionSheet();
}

/** Where openCustomerCenter ended up, so a caller knows whether to wait for it. */
export type CustomerCenterOutcome = 'customerCenter' | 'manageSubscriptions' | 'emailSupport';

/** The email Lifetime owners get when RevenueCat's screen can't open. */
export const PURCHASE_HELP_MAILTO = `mailto:${LEGAL.contactEmail}?subject=${encodeURIComponent(
  `${LEGAL.appName} Pro purchase help`,
)}`;

/**
 * Google Play's subscription settings for this app, Android's fallback: the
 * installed app's package, so the dev app (com.ruststrength.app.dev) opens
 * its own.
 */
export function playSubscriptionsUrl(packageName: string | null = applicationId): string {
  return `https://play.google.com/store/account/subscriptions?package=${encodeURIComponent(
    packageName ?? 'com.ruststrength.app',
  )}`;
}

/**
 * RevenueCat's Customer Center: change or cancel the plan, restore, ask for
 * a refund, contact support. Resolves when it closes. If it can't open, a
 * subscriber gets Apple's subscription settings instead; a Lifetime purchase
 * isn't a subscription and isn't listed there, so its owner gets an email to
 * support. Those two resolve as soon as they are shown. RevenueCat's
 * subscription sheet is iOS only, so on Android a subscriber gets Google
 * Play's subscriptions page for this app, or, for Pro billed by Apple, a
 * note saying to cancel it on an iPhone or iPad.
 */
export async function openCustomerCenter({
  lifetime = false,
  store = null,
}: { lifetime?: boolean; store?: string | null } = {}): Promise<CustomerCenterOutcome> {
  try {
    const { default: RevenueCatUI } = await loadUi();
    await RevenueCatUI.presentCustomerCenter();
    return 'customerCenter';
  } catch {
    if (lifetime) {
      await Linking.openURL(PURCHASE_HELP_MAILTO);
      return 'emailSupport';
    }
    // The store that bills it, which needn't be this phone's: Pro bought on
    // an iPhone and used on Android is still Apple's to cancel.
    const where = manageStore(store, Platform.OS);
    if (where === 'google') {
      await Linking.openURL(playSubscriptionsUrl());
      return 'manageSubscriptions';
    }
    if (Platform.OS !== 'ios') {
      // Apple's subscription settings don't open from Android.
      Alert.alert('Manage your subscription', APPLE_FROM_ANDROID);
      return 'manageSubscriptions';
    }
    const { default: Purchases } = await load();
    await Purchases.showManageSubscriptions();
    return 'manageSubscriptions';
  }
}

/** Restores purchases made on this Apple ID or Google account, as the stores require. */
export async function restore(): Promise<ProStatus> {
  const { default: Purchases } = await load();
  return proStatusFrom(await Purchases.restorePurchases());
}
