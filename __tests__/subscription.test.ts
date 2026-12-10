import { OPEN_ACCESS, PRO_FEATURES, hasFeature } from '../src/domain/entitlements';
import {
  cancelInstructions,
  manageStore,
  NO_PRO,
  PRO_ENTITLEMENT,
  proForLife,
  PRO_FEATURE_LIST,
  hasSellableFeatures,
  keyKind,
  paywallOutcome,
  proStatusFrom,
  statusLine,
  storeWording,
  revenueCatKeyFor,
  subscriptionsEnabled,
  type EntitlementLike,
} from '../src/domain/subscription';

describe('hasFeature', () => {
  it('keeps everything from 1.0 and 1.1 free, subscribed or not', () => {
    expect(hasFeature('running')).toBe(true);
    expect(hasFeature('running', { subscriptionsOn: true, pro: false })).toBe(true);
  });

  it('opens paid features to everyone until subscriptions are on', () => {
    for (const f of PRO_FEATURES) expect(hasFeature(f, OPEN_ACCESS)).toBe(true);
  });

  it('needs Pro for paid features once subscriptions are on', () => {
    expect(hasFeature('coach', { subscriptionsOn: true, pro: false })).toBe(false);
    expect(hasFeature('coach', { subscriptionsOn: true, pro: true })).toBe(true);
  });

  it('describes every paid feature', () => {
    expect(PRO_FEATURE_LIST.map((f) => f.feature).sort()).toEqual([...PRO_FEATURES].sort());
  });
});

describe('hasSellableFeatures', () => {
  it('sells nothing until a paid feature exists', () => {
    expect(hasSellableFeatures(PRO_FEATURE_LIST.map((f) => ({ ...f, available: false })))).toBe(false);
    expect(hasSellableFeatures([{ ...PRO_FEATURE_LIST[0], available: true }])).toBe(true);
  });

  it('has the food diary, the coach and workout photos to sell', () => {
    expect(PRO_FEATURE_LIST.find((f) => f.feature === 'nutrition')?.available).toBe(true);
    expect(PRO_FEATURE_LIST.find((f) => f.feature === 'coach')?.available).toBe(true);
    expect(PRO_FEATURE_LIST.find((f) => f.feature === 'photos')?.available).toBe(true);
    expect(hasSellableFeatures()).toBe(true);
  });
});

describe('proStatusFrom', () => {
  const pro = (over: Partial<EntitlementLike> = {}): EntitlementLike => ({
    isActive: true,
    willRenew: true,
    periodType: 'NORMAL',
    expirationDate: '2027-10-03T12:00:00Z',
    productIdentifier: 'yearly',
    ...over,
  });

  it('reads the rust_strength_pro entitlement', () => {
    expect(PRO_ENTITLEMENT).toBe('rust_strength_pro');
    expect(proStatusFrom({ entitlements: { active: { rust_strength_pro: pro() } } })).toEqual({
      active: true,
      lifetime: false,
      willRenew: true,
      trial: false,
      expiresAt: '2027-10-03T12:00:00Z',
      productId: 'yearly',
      store: null,
      given: false,
    });
  });

  it('reads Pro given for life (ends ~200 years out) as lifetime, with nothing to manage', () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    const s = proStatusFrom(
      {
        entitlements: {
          active: {
            rust_strength_pro: pro({ expirationDate: '2226-10-22T04:10:00Z', willRenew: false, store: 'PROMOTIONAL', productIdentifier: 'rc_promo_rust_strength_pro_lifetime' }),
          },
        },
        activeSubscriptions: ['rc_promo_rust_strength_pro_lifetime'],
      },
      now,
    );
    expect(s.lifetime).toBe(true);
    expect(s.given).toBe(true);
    expect(statusLine(s, (iso) => iso.slice(0, 10))).toBe('Pro · lifetime');
    expect(cancelInstructions(s)).toBeNull();
  });

  it('says a free month ends, and offers nothing to manage or cancel', () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    const s = proStatusFrom(
      {
        entitlements: {
          active: { rust_strength_pro: pro({ expirationDate: '2027-01-09T00:00:00Z', willRenew: false, store: 'PROMOTIONAL' }) },
        },
        activeSubscriptions: ['rc_promo_rust_strength_pro_custom'],
      },
      now,
    );
    expect(s.lifetime).toBe(false);
    expect(s.given).toBe(true);
    expect(statusLine(s, (iso) => iso.slice(0, 10))).toBe('Pro · free until 2027-01-09');
    expect(cancelInstructions(s)).toBeNull();
  });

  it('still treats a grant as bought when a store plan runs alongside it', () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    const s = proStatusFrom(
      {
        entitlements: {
          active: { rust_strength_pro: pro({ expirationDate: '2227-01-01T00:00:00Z', willRenew: false, store: 'PROMOTIONAL' }) },
        },
        activeSubscriptions: ['rc_promo_rust_strength_pro_lifetime', 'monthly'],
      },
      now,
    );
    expect(s.given).toBe(false);
    expect(s.lifetime).toBe(false);
    expect(statusLine(s, (iso) => iso.slice(0, 10))).toBe('Pro · active');
    expect(cancelInstructions(s)).not.toBeNull();
    expect(proForLife(s, now)).toBe(true);
    expect(proForLife({ ...s, expiresAt: '2027-01-09T00:00:00Z' }, now)).toBe(false);
    expect(proForLife(NO_PRO, now)).toBe(false);
  });

  it('knows a lifetime purchase never expires', () => {
    const s = proStatusFrom({
      entitlements: { active: { rust_strength_pro: pro({ expirationDate: null, willRenew: false, productIdentifier: 'lifetime' }) } },
    });
    expect(s.active && s.lifetime).toBe(true);
  });

  it('spots a free trial', () => {
    expect(proStatusFrom({ entitlements: { active: { rust_strength_pro: pro({ periodType: 'TRIAL' }) } } }).trial).toBe(true);
  });

  it('is not Pro without the entitlement, or before RevenueCat answers', () => {
    expect(proStatusFrom({ entitlements: { active: {} } })).toEqual(NO_PRO);
    expect(proStatusFrom({ entitlements: { active: { pro: pro() } } })).toEqual(NO_PRO);
    expect(proStatusFrom(null)).toEqual(NO_PRO);
  });
});

describe('statusLine', () => {
  const date = (iso: string) => iso.slice(0, 10);
  const base = { ...NO_PRO, active: true, expiresAt: '2027-10-03T00:00:00Z', productId: 'yearly' };

  it('says when it renews or ends, that a trial converts, or that it is for life', () => {
    expect(statusLine({ ...base, willRenew: true }, date)).toBe('Pro · renews 2027-10-03');
    expect(statusLine({ ...base, willRenew: false }, date)).toBe('Pro · ends 2027-10-03');
    expect(statusLine({ ...base, willRenew: true, trial: true }, date)).toBe('Free trial · then renews 2027-10-03');
    expect(statusLine({ ...base, lifetime: true, expiresAt: null, productId: 'lifetime' }, date)).toBe('Pro · lifetime');
    expect(statusLine(NO_PRO, date)).toBe('Not subscribed');
  });
});

describe('paywallOutcome', () => {
  it("maps RevenueCat's paywall results", () => {
    expect(paywallOutcome('PURCHASED')).toBe('purchased');
    expect(paywallOutcome('RESTORED')).toBe('restored');
    expect(paywallOutcome('NOT_PRESENTED')).toBe('not-needed');
    expect(paywallOutcome('ERROR')).toBe('error');
    expect(paywallOutcome('CANCELLED')).toBe('cancelled');
    expect(paywallOutcome('SOMETHING_NEW')).toBe('cancelled');
  });
});

describe('subscriptionsEnabled', () => {
  const base = { platform: 'ios', switchOn: true, key: 'test_abc', devBuild: true, sellable: false };

  it('tells the keys apart', () => {
    expect(keyKind('test_abc')).toBe('test-store');
    expect(keyKind('appl_abc')).toBe('app-store');
    expect(keyKind('goog_abc')).toBe('play-store');
    expect(keyKind('strp_abc')).toBe('other');
    expect(keyKind(null)).toBe('none');
  });

  it('lets a development build try the Test Store before anything is on sale', () => {
    expect(subscriptionsEnabled(base)).toBe(true);
  });

  it('never uses a Test Store key in a release build, which RevenueCat would crash', () => {
    expect(subscriptionsEnabled({ ...base, devBuild: false })).toBe(false);
    expect(subscriptionsEnabled({ ...base, devBuild: false, sellable: true })).toBe(false);
  });

  it('turns on with the App Store key only once there is something to sell', () => {
    expect(subscriptionsEnabled({ ...base, key: 'appl_abc', devBuild: false })).toBe(false);
    expect(subscriptionsEnabled({ ...base, key: 'appl_abc', devBuild: false, sellable: true })).toBe(true);
  });

  it('stays off without the switch or a key', () => {
    expect(subscriptionsEnabled({ ...base, switchOn: false })).toBe(false);
    expect(subscriptionsEnabled({ ...base, key: null })).toBe(false);
  });

  it('turns on with the Google Play key on Android, once there is something to sell', () => {
    const android = { ...base, platform: 'android', key: 'goog_abc', devBuild: false };
    expect(subscriptionsEnabled(android)).toBe(false);
    expect(subscriptionsEnabled({ ...android, sellable: true })).toBe(true);
  });

  it('lets an Android development build try the Test Store, never a release build', () => {
    const android = { ...base, platform: 'android' };
    expect(subscriptionsEnabled(android)).toBe(true);
    expect(subscriptionsEnabled({ ...android, devBuild: false, sellable: true })).toBe(false);
  });

  it("never uses one store's key on the other platform", () => {
    expect(subscriptionsEnabled({ ...base, key: 'goog_abc', devBuild: false, sellable: true })).toBe(false);
    expect(subscriptionsEnabled({ ...base, platform: 'android', key: 'appl_abc', devBuild: false, sellable: true })).toBe(
      false,
    );
  });

  it('stays off on Android without the Android key, and on the web', () => {
    expect(subscriptionsEnabled({ ...base, platform: 'android', key: null, sellable: true })).toBe(false);
    expect(subscriptionsEnabled({ ...base, platform: 'web', key: 'appl_abc', sellable: true })).toBe(false);
  });
});

describe('revenueCatKeyFor', () => {
  const keys = { ios: 'appl_abc', android: 'goog_abc' };

  it('picks the key by platform', () => {
    expect(revenueCatKeyFor('ios', keys)).toBe('appl_abc');
    expect(revenueCatKeyFor('android', keys)).toBe('goog_abc');
    expect(revenueCatKeyFor('web', keys)).toBeNull();
  });

  it("gives Android no key when only the iOS one is set", () => {
    expect(revenueCatKeyFor('android', { ios: 'appl_abc', android: null })).toBeNull();
    expect(revenueCatKeyFor('android', { ios: 'appl_abc', android: '' })).toBeNull();
  });
});

describe('storeWording', () => {
  it('keeps the iOS wording', () => {
    expect(storeWording('ios').account).toBe('Apple ID');
    expect(storeWording('ios').cancel).toBe(
      'Apple keeps charging until you cancel it in Settings > your name > Subscriptions.',
    );
  });

  it('names Google Play on Android', () => {
    expect(storeWording('android').account).toBe('Google account');
    expect(storeWording('android').cancel).toMatch(/^Google Play keeps charging/);
  });
});

describe('where to cancel: the store that bills Pro, not the phone in hand', () => {
  const active = (store: string | null, lifetime = false) => ({
    ...NO_PRO,
    active: true,
    lifetime,
    expiresAt: lifetime ? null : '2027-10-03T12:00:00Z',
    store,
  });

  it('reads the store from the entitlement', () => {
    const s = proStatusFrom({
      entitlements: {
        active: {
          rust_strength_pro: {
            isActive: true,
            willRenew: true,
            periodType: 'NORMAL',
            expirationDate: '2027-10-03T12:00:00Z',
            productIdentifier: 'yearly',
            store: 'APP_STORE',
          },
        },
      },
    });
    expect(s.store).toBe('APP_STORE');
  });

  it('bought from Apple, now on Android: Apple’s instructions', () => {
    const words = cancelInstructions(active('APP_STORE'))!;
    expect(words).toContain('Apple');
    expect(words).not.toContain('Google Play');
    expect(manageStore('APP_STORE', 'android')).toBe('apple');
  });

  it('bought on Google Play, now on an iPhone: Google’s', () => {
    const words = cancelInstructions(active('PLAY_STORE'))!;
    expect(words).toContain('Google Play');
    expect(words).not.toContain('Apple');
    expect(manageStore('PLAY_STORE', 'ios')).toBe('google');
  });

  it('not known: both', () => {
    for (const s of [undefined, null, NO_PRO, active(null), active('STRIPE')]) {
      const words = cancelInstructions(s)!;
      expect(words).toContain('Apple');
      expect(words).toContain('Google Play');
    }
    expect(manageStore(null, 'android')).toBe('google');
    expect(manageStore(null, 'ios')).toBe('apple');
  });

  it('nothing to cancel for a lifetime purchase', () => {
    expect(cancelInstructions(active('APP_STORE', true))).toBeNull();
  });
});
