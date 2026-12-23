import {
  NO_PROMO_HISTORY,
  parsePromoHistory,
  promoButtonLabel,
  promoFeatureLine,
  promoFeatures,
  promoFinePrint,
  promoHeadline,
  proPitch,
  shouldShowPromo,
  trialEndDate,
  trialOffer,
  trialTimeline,
  upsellButtonLabel,
  upsellFeatures,
  type PromoPackageLike,
} from '../src/domain/proPromo';
import { PRO_FEATURE_LIST } from '../src/domain/subscription';

const DAY = 24 * 60 * 60 * 1000;

const iosMonthly = (intro: PromoPackageLike['product']['introPrice']): PromoPackageLike => ({
  product: { priceString: '$4.99', subscriptionPeriod: 'P1M', introPrice: intro },
});
const androidMonthly = (free: { unit: string; value: number } | null): PromoPackageLike => ({
  product: {
    priceString: '$4.99',
    subscriptionPeriod: 'P1M',
    introPrice: null,
    defaultOption: { freePhase: free ? { billingPeriod: free } : null },
  },
});
const MONTH_FREE = { price: 0, periodUnit: 'MONTH', periodNumberOfUnits: 1, cycles: 1 };

describe('trialOffer', () => {
  it('promises the free month on iOS only when Apple says this account is eligible', () => {
    expect(trialOffer(iosMonthly(MONTH_FREE), 'ios', 'eligible')).toEqual({ free: '1 month', price: '$4.99', per: 'month' });
    expect(trialOffer(iosMonthly(MONTH_FREE), 'ios', 'ineligible')?.free).toBeNull();
    expect(trialOffer(iosMonthly(MONTH_FREE), 'ios', 'unknown')?.free).toBeNull();
  });

  it('quotes nothing for a paid intro offer, whose next charge is not the regular price', () => {
    expect(trialOffer(iosMonthly({ ...MONTH_FREE, price: 0.99 }), 'ios', 'eligible')).toBeNull();
    expect(trialOffer(iosMonthly({ ...MONTH_FREE, price: 0.99 }), 'ios', 'unknown')).toBeNull();
    // Already used: they pay the regular price, so that is quoted.
    expect(trialOffer(iosMonthly({ ...MONTH_FREE, price: 0.99 }), 'ios', 'ineligible')).toEqual({
      free: null,
      price: '$4.99',
      per: 'month',
    });
    const discounted = {
      product: {
        priceString: '$4.99',
        subscriptionPeriod: 'P1M',
        defaultOption: { freePhase: { billingPeriod: { unit: 'WEEK', value: 1 } }, introPhase: { price: 1.99 } },
      },
    };
    expect(trialOffer(discounted, 'android', 'unknown')).toBeNull();
  });

  it('counts every free cycle', () => {
    expect(trialOffer(iosMonthly({ price: 0, periodUnit: 'WEEK', periodNumberOfUnits: 1, cycles: 2 }), 'ios', 'eligible')?.free).toBe(
      '2 weeks',
    );
  });

  it('reads the free phase Google Play offers on Android', () => {
    expect(trialOffer(androidMonthly({ unit: 'MONTH', value: 1 }), 'android', 'unknown')?.free).toBe('1 month');
    expect(trialOffer(androidMonthly({ unit: 'DAY', value: 7 }), 'android', 'unknown')?.free).toBe('7 days');
    expect(trialOffer(androidMonthly(null), 'android', 'unknown')).toEqual({ free: null, price: '$4.99', per: 'month' });
  });

  it('quotes nothing without a subscription period or a package', () => {
    expect(trialOffer(null, 'ios', 'eligible')).toBeNull();
    expect(trialOffer({ product: { priceString: '$59.99', subscriptionPeriod: null } }, 'ios', 'eligible')).toBeNull();
    expect(trialOffer(iosMonthly(MONTH_FREE), 'web', 'eligible')?.free).toBeNull();
  });

  it('names a yearly period', () => {
    expect(trialOffer({ product: { priceString: '$39.99', subscriptionPeriod: 'P1Y' } }, 'ios', 'unknown')?.per).toBe('year');
  });
});

describe('banner wording', () => {
  const free = { free: '1 month', price: '$4.99', per: 'month' };
  const paid = { free: null, price: '$4.99', per: 'month' };

  it('leads with the trial when there is one', () => {
    expect(promoHeadline(free)).toBe('Try Pro free for 1 month');
    expect(promoButtonLabel(free)).toBe('Start free trial');
    expect(promoHeadline(paid)).toBe('Get Rust Strength Pro');
    expect(promoButtonLabel(null)).toBe('See plans');
  });

  it('always says the price after the trial', () => {
    expect(promoFinePrint(free)).toBe('Free for 1 month, then $4.99 a month. Cancel any time.');
    expect(promoFinePrint(paid)).toBe('Pro Monthly is $4.99 a month.');
    expect(promoFinePrint(null)).toBeNull();
  });

  it('lists only the Pro features this build has', () => {
    const list = promoFeatures(PRO_FEATURE_LIST, true);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((f) => f.available)).toBe(true);
    expect(list.map((f) => f.feature)).toEqual(expect.arrayContaining(['coach', 'photos']));
  });

  it('leaves workout photos out where photos are not offered', () => {
    const list = promoFeatures(PRO_FEATURE_LIST, false).map((f) => f.feature);
    expect(list).not.toContain('photos');
    expect(list).toEqual(expect.arrayContaining(['nutrition', 'coach']));
  });

  it('puts the feature you tapped into first on the Pro page, and lists all the rest', () => {
    const coachFirst = upsellFeatures(PRO_FEATURE_LIST, true, 'coach').map((f) => f.feature);
    expect(coachFirst[0]).toBe('coach');
    expect(coachFirst).toEqual(expect.arrayContaining(['nutrition', 'coach', 'photos']));
    expect(upsellFeatures(PRO_FEATURE_LIST, true, 'nutrition')[0].feature).toBe('nutrition');
    expect(upsellFeatures(PRO_FEATURE_LIST, false, 'coach').map((f) => f.feature)).not.toContain('photos');
    expect(upsellFeatures(PRO_FEATURE_LIST, true).length).toBe(promoFeatures(PRO_FEATURE_LIST, true).length);
  });

  it('offers the trial on the Pro page button while the store does', () => {
    expect(upsellButtonLabel({ free: '1 month', price: '$4.99', per: 'month' })).toBe('Try one month free');
    expect(upsellButtonLabel({ free: '2 weeks', price: '$4.99', per: 'month' })).toBe('Try 2 weeks free');
    expect(upsellButtonLabel({ free: null, price: '$4.99', per: 'month' })).toBe('See plans');
    expect(upsellButtonLabel(null)).toBe('See plans');
  });

  it('reads the list as a sentence', () => {
    const f = (feature: string, title: string) => ({ feature, title, detail: '', available: true }) as never;
    expect(promoFeatureLine([f('nutrition', 'Food diary')])).toBe('the food diary');
    expect(promoFeatureLine([f('nutrition', 'Food diary'), f('coach', 'AI coach')])).toBe('the food diary and the AI coach');
    expect(promoFeatureLine([f('nutrition', 'Food diary'), f('coach', 'AI coach'), f('photos', 'Workout photos')])).toBe(
      'the food diary, the AI coach and workout photos',
    );
    expect(promoFeatureLine([])).toBe('');
  });

  it('pitches Pro in the same words everywhere', () => {
    const f = (feature: string, title: string) => ({ feature, title, detail: '', available: true }) as never;
    expect(proPitch([f('nutrition', 'Food diary'), f('coach', 'AI coach'), f('photos', 'Workout photos')])).toBe(
      'Pro adds the food diary, the AI coach and workout photos.',
    );
    expect(proPitch([f('nutrition', 'Food diary'), f('coach', 'AI coach')])).toBe('Pro adds the food diary and the AI coach.');
    expect(proPitch([])).toBe('See what Pro adds.');
  });
});

describe('shouldShowPromo', () => {
  const now = 100 * DAY;

  it('shows each place the first time', () => {
    for (const place of ['summary', 'feed'] as const) expect(shouldShowPromo(place, NO_PROMO_HISTORY, now)).toBe(true);
  });

  it('shows after a workout at most once a week', () => {
    expect(shouldShowPromo('summary', { shown: { summary: now - 6 * DAY }, dismissed: {} }, now)).toBe(false);
    expect(shouldShowPromo('summary', { shown: { summary: now - 7 * DAY }, dismissed: {} }, now)).toBe(true);
    expect(shouldShowPromo('summary', { shown: {}, dismissed: { summary: now - 20 * DAY } }, now)).toBe(false);
  });

  it('shows on the feed at most once a day', () => {
    expect(shouldShowPromo('feed', { shown: { feed: now - DAY / 2 }, dismissed: {} }, now)).toBe(false);
    expect(shouldShowPromo('feed', { shown: { feed: now - DAY }, dismissed: {} }, now)).toBe(true);
  });

  it('counts a time in the future as just now', () => {
    expect(shouldShowPromo('feed', { shown: {}, dismissed: { feed: now + 5 * DAY } }, now)).toBe(false);
  });

  it('keeps places apart', () => {
    expect(shouldShowPromo('feed', { shown: {}, dismissed: { summary: now } }, now)).toBe(true);
  });
});

describe('parsePromoHistory', () => {
  it('reads what it wrote and drops anything malformed', () => {
    expect(parsePromoHistory(JSON.stringify({ shown: { summary: 5, feed: 'x', today: 3 }, dismissed: { summary: 7 } }))).toEqual({
      shown: { summary: 5 },
      dismissed: { summary: 7 },
    });
    expect(parsePromoHistory('not json')).toEqual(NO_PROMO_HISTORY);
    expect(parsePromoHistory(null)).toEqual(NO_PROMO_HISTORY);
    expect(parsePromoHistory('null')).toEqual(NO_PROMO_HISTORY);
  });
});

describe('trial timeline', () => {
  const offer = { free: '1 month', price: '$5.99', per: 'month' };

  it('counts months the way the stores do', () => {
    expect(trialEndDate('1 month', new Date(2027, 0, 15))).toEqual(new Date(2027, 1, 15));
    expect(trialEndDate('1 month', new Date(2027, 0, 31))).toEqual(new Date(2027, 1, 28));
    expect(trialEndDate('1 month', new Date(2027, 11, 20))).toEqual(new Date(2028, 0, 20));
    expect(trialEndDate('7 days', new Date(2027, 0, 28))).toEqual(new Date(2027, 1, 4));
    expect(trialEndDate('2 weeks', new Date(2027, 0, 1))).toEqual(new Date(2027, 0, 15));
    expect(trialEndDate('1 year', new Date(2028, 1, 29))).toEqual(new Date(2029, 1, 28));
    expect(trialEndDate('a while', new Date(2027, 0, 1))).toBeNull();
  });

  it('says today, the cancel deadline and the first charge', () => {
    const steps = trialTimeline(offer, new Date(2027, 0, 15, 21, 30), 'ios');
    expect(steps).toEqual([
      { when: 'Today', what: 'Everything in Pro unlocks. Nothing to pay today.' },
      { when: 'By Feb 15', what: 'Cancel at least a day before in your App Store subscriptions and you pay nothing.' },
      { when: 'Feb 15', what: 'Pro Monthly starts at $5.99 a month.' },
    ]);
    expect(trialTimeline(offer, new Date(2027, 0, 15), 'android')?.at(1)?.what).toContain('Google Play');
  });

  it('shows nothing without a free trial', () => {
    expect(trialTimeline(null, new Date(), 'ios')).toBeNull();
    expect(trialTimeline({ ...offer, free: null }, new Date(), 'ios')).toBeNull();
  });
});
