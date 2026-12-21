/**
 * Rust Strength Pro: what it unlocks, and how its status reads in the app.
 * Pure, no I/O: RevenueCat itself is wrapped in src/lib/purchases.ts, and
 * these functions take plain shapes that match it.
 *
 * Decided with Rhett (October 2026): only new features are paid. Everything
 * in 1.0 and 1.1 (lifting, running, friends, trophies) stays free. Pro is
 * sold monthly, yearly, or once for life; prices and any free trial are set
 * in App Store Connect, and the paywall itself is designed in RevenueCat.
 */

import type { Feature } from './entitlements';

/** The RevenueCat entitlement that every Pro product grants. */
export const PRO_ENTITLEMENT = 'rust_strength_pro';

/** RevenueCat product identifiers, as set up in its product catalog. */
export const PRO_PRODUCTS = { monthly: 'monthly', yearly: 'yearly', lifetime: 'lifetime' } as const;

export interface ProFeature {
  feature: Feature;
  title: string;
  detail: string;
  /**
   * Whether the feature exists in this build. With none available there is
   * nothing to sell, so subscriptions stay off with a real App Store key (App
   * Review rejects a subscription to features that aren't there yet). Update
   * the wording when a feature ships, then set this to true.
   */
  available: boolean;
}

export const PRO_FEATURE_LIST: readonly ProFeature[] = [
  {
    feature: 'nutrition',
    title: 'Food diary',
    detail: 'Log meals from a food database or a barcode, and track calories, macros, water and weight.',
    available: true,
  },
  {
    feature: 'coach',
    title: 'AI coach',
    detail: 'Plans and advice built from your own lifting and running.',
    available: true,
  },
  {
    feature: 'photos',
    title: 'Workout photos',
    detail: 'Add a photo to your workouts for your friends to see on the feed, and keep private progress photos only you can see.',
    available: true,
  },
];

/** Whether there is anything to sell yet. */
export function hasSellableFeatures(list: readonly ProFeature[] = PRO_FEATURE_LIST): boolean {
  return list.some((f) => f.available);
}

// --- Status ----------------------------------------------------------------

/** The parts of a RevenueCat entitlement the app reads. */
export interface EntitlementLike {
  isActive: boolean;
  willRenew: boolean;
  /** "NORMAL", "TRIAL" or "INTRO". */
  periodType: string;
  /** Null for a lifetime purchase, which never expires. */
  expirationDate: string | null;
  productIdentifier: string;
  /** Where it was bought: "APP_STORE", "PLAY_STORE"… Missing in older test shapes. */
  store?: string;
}

export interface CustomerInfoLike {
  entitlements: { active: Record<string, EntitlementLike | undefined> };
  /** Store subscriptions running now; RevenueCat's own grants show as "rc_promo_…". */
  activeSubscriptions?: readonly string[];
}

export interface ProStatus {
  active: boolean;
  /** Bought once, for life: no renewal, nothing to manage. */
  lifetime: boolean;
  willRenew: boolean;
  trial: boolean;
  /** When the current period ends; null for lifetime. */
  expiresAt: string | null;
  productId: string | null;
  /**
   * The store that bills it: "APP_STORE", "PLAY_STORE", or another of
   * RevenueCat's names. Null when not Pro or not known. Someone can buy on an
   * iPhone and later use Android, so this, not the phone, says where to cancel.
   */
  store: string | null;
  /**
   * Given rather than bought: a promotional grant (a free month for inviting
   * friends, or Pro given by hand) with no store subscription running
   * alongside it, so there is nothing to manage or cancel.
   */
  given: boolean;
}

export const NO_PRO: ProStatus = {
  active: false,
  lifetime: false,
  willRenew: false,
  trial: false,
  expiresAt: null,
  productId: null,
  store: null,
  given: false,
};

/**
 * RevenueCat's "lifetime" grant is one that ends about 200 years out, not one
 * with no end, so anything ending this far ahead counts as for life.
 */
const FOR_LIFE_MS = 100 * 365.25 * 24 * 60 * 60 * 1000;

/**
 * Whether this Pro never runs out: bought for life, or granted for life,
 * even with a store plan running alongside the grant.
 */
export function proForLife(status: ProStatus | null | undefined, now: number = Date.now()): boolean {
  if (!status?.active) return false;
  if (status.lifetime || status.expiresAt == null) return true;
  return Date.parse(status.expiresAt) - now > FOR_LIFE_MS;
}

export function proStatusFrom(info: CustomerInfoLike | null | undefined, now: number = Date.now()): ProStatus {
  const e = info?.entitlements.active[PRO_ENTITLEMENT];
  if (!e || !e.isActive) return NO_PRO;
  const ends = e.expirationDate == null ? NaN : Date.parse(e.expirationDate);
  const promotional = (e.store ?? '').toUpperCase() === 'PROMOTIONAL';
  const paidAlongside = (info?.activeSubscriptions ?? []).some((id) => !id.startsWith('rc_promo'));
  return {
    active: true,
    lifetime: e.expirationDate == null || (promotional && !paidAlongside && ends - now > FOR_LIFE_MS),
    willRenew: e.willRenew,
    trial: e.periodType.toUpperCase() === 'TRIAL',
    expiresAt: e.expirationDate,
    productId: e.productIdentifier,
    store: e.store ?? null,
    given: promotional && !paidAlongside,
  };
}

/** One line for Profile: "Pro · renews Oct 3, 2027", "Pro · lifetime". */
export function statusLine(status: ProStatus, formatDate: (iso: string) => string): string {
  if (!status.active) return 'Not subscribed';
  if (status.lifetime || !status.expiresAt) return 'Pro · lifetime';
  if (status.given) return `Pro · free until ${formatDate(status.expiresAt)}`;
  // A grant on top of a store plan: RevenueCat reports the grant (it ends
  // later), so its end date and "won't renew" say nothing about the plan.
  if (status.store?.toUpperCase() === 'PROMOTIONAL') return 'Pro · active';
  const label = status.trial ? 'Free trial' : 'Pro';
  const verb = status.willRenew ? (status.trial ? 'then renews' : 'renews') : 'ends';
  return `${label} · ${verb} ${formatDate(status.expiresAt)}`;
}

// --- Store wording -------------------------------------------------------

/**
 * The words for the store that bills Pro on this platform: Apple on iOS,
 * Google Play on Android. Used where the app tells someone where a purchase
 * lives or how to cancel it.
 */
export function storeWording(platform: string): { account: string; cancel: string } {
  if (platform === 'android') {
    return {
      account: 'Google account',
      cancel:
        'Google Play keeps charging until you cancel it in the Play Store app > your profile > Payments & subscriptions > Subscriptions.',
    };
  }
  return {
    account: 'Apple ID',
    cancel: 'Apple keeps charging until you cancel it in Settings > your name > Subscriptions.',
  };
}

const APPLE_CANCEL = 'Apple keeps charging until you cancel it in Settings > your name > Subscriptions on an iPhone or iPad.';
const GOOGLE_CANCEL =
  'Google Play keeps charging until you cancel it in the Play Store app > your profile > Payments & subscriptions > Subscriptions.';

/**
 * How to stop paying for Pro, for the store that actually bills it rather
 * than the phone in hand: Pro bought on an iPhone is still billed by Apple
 * when its owner is on Android. When the store isn't known (Pro not loaded,
 * not active here, or bought somewhere else), both are given. Null for a
 * lifetime purchase, which never charges again, and for Pro that was given
 * with nothing bought alongside it.
 */
export function cancelInstructions(status: ProStatus | null | undefined): string | null {
  if (status?.active && (status.lifetime || status.given)) return null;
  const store = status?.active ? status.store : null;
  if (store === 'APP_STORE' || store === 'MAC_APP_STORE') return APPLE_CANCEL;
  if (store === 'PLAY_STORE') return GOOGLE_CANCEL;
  return `If you bought it on an iPhone or iPad: ${APPLE_CANCEL} If you bought it on Android: ${GOOGLE_CANCEL}`;
}

/**
 * Pro billed by Apple but managed from an Android phone: Apple's settings
 * only open on an iPhone, iPad or Mac, so this says where to go instead.
 */
export const APPLE_FROM_ANDROID =
  'Your Pro is billed by Apple, so it’s changed or cancelled on an iPhone or iPad: Settings > your name > Subscriptions.';

/** Which store's subscription settings to send someone to: the billing store when known, else this phone's. */
export function manageStore(store: string | null | undefined, platform: string): 'apple' | 'google' {
  if (store === 'APP_STORE' || store === 'MAC_APP_STORE') return 'apple';
  if (store === 'PLAY_STORE') return 'google';
  return platform === 'android' ? 'google' : 'apple';
}

// --- Paywall ---------------------------------------------------------------

/** How a paywall ended, in the app's terms. */
export type PaywallOutcome = 'purchased' | 'restored' | 'cancelled' | 'not-needed' | 'error';

/** RevenueCat's PAYWALL_RESULT values, mapped. Unknown values count as cancelled. */
export function paywallOutcome(result: string): PaywallOutcome {
  switch (result) {
    case 'PURCHASED':
      return 'purchased';
    case 'RESTORED':
      return 'restored';
    case 'NOT_PRESENTED':
      return 'not-needed';
    case 'ERROR':
      return 'error';
    default:
      return 'cancelled';
  }
}

// --- Keys ------------------------------------------------------------------

/**
 * Which RevenueCat key the build has. A Test Store key (test_) sells
 * pretend products with no store involved, for development; RevenueCat's
 * SDK deliberately crashes a release build that uses one (TestFlight and
 * Play testing tracks count), so it is only ever used in a development build.
 * An App Store key starts appl_, a Google Play key goog_.
 */
export type KeyKind = 'none' | 'test-store' | 'app-store' | 'play-store' | 'other';

export function keyKind(key: string | null | undefined): KeyKind {
  if (!key) return 'none';
  if (key.startsWith('test_')) return 'test-store';
  if (key.startsWith('appl_')) return 'app-store';
  if (key.startsWith('goog_')) return 'play-store';
  return 'other';
}

/** The store key each platform sells through; any other platform sells nothing. */
const STORE_KEY: Partial<Record<string, KeyKind>> = { ios: 'app-store', android: 'play-store' };

/**
 * The RevenueCat key for this platform: the iOS key on iOS, the Android key
 * on Android, none anywhere else.
 */
export function revenueCatKeyFor(
  platform: string,
  keys: { ios: string | null | undefined; android: string | null | undefined },
): string | null {
  if (platform === 'ios') return keys.ios || null;
  if (platform === 'android') return keys.android || null;
  return null;
}

/**
 * Whether subscriptions are on: the launch switch, a key this build can use,
 * and either something real to sell (the platform's own store key) or a
 * development build on the Test Store, where the paywall can be tried before
 * any feature exists. A store key for the other platform (an appl_ key in an
 * Android build) counts as no key.
 */
export function subscriptionsEnabled(input: {
  platform: string;
  switchOn: boolean;
  key: string | null | undefined;
  devBuild: boolean;
  sellable: boolean;
}): boolean {
  const storeKey = STORE_KEY[input.platform];
  if (!storeKey || !input.switchOn) return false;
  const kind = keyKind(input.key);
  if (kind === 'test-store') return input.devBuild;
  if (kind === storeKey) return input.sellable;
  return false;
}
