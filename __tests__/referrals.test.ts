import {
  REFERRAL_RULES,
  referralDetail,
  referralHeadline,
  referralThreshold,
  rungProgress,
  setReferrerMessage,
  type ReferralStatus,
} from '@/domain/referrals';

import {
  REWARD_DAYS,
  entitlementEndMs,
  grantCovers,
  grantUrl,
  rewardEndMs,
  subscriberUrl,
} from '../supabase/functions/_shared/referral';
import { paidProNow, rowFromSubscriber } from '../supabase/functions/_shared/subscriber';

const status = (over: Partial<ReferralStatus> = {}): ReferralStatus => ({
  counted: 0,
  waiting: 0,
  next_at: 1,
  to_next: 1,
  months_granted: 0,
  months_banked: 0,
  months_pending: 0,
  invited_by_set: false,
  can_name_inviter: false,
  ...over,
});

describe('the ladder', () => {
  it('needs 1, then 3 more, then 5 more, then 5 each time', () => {
    expect([1, 2, 3, 4, 5].map(referralThreshold)).toEqual([1, 4, 9, 14, 19]);
  });

  it('measures progress within the current rung', () => {
    expect(rungProgress({ counted: 0, next_at: 1 })).toBe(0);
    expect(rungProgress({ counted: 1, next_at: 4 })).toBe(0);
    expect(rungProgress({ counted: 2, next_at: 4 })).toBeCloseTo(1 / 3);
    expect(rungProgress({ counted: 7, next_at: 9 })).toBeCloseTo(3 / 5);
    expect(rungProgress({ counted: 12, next_at: 14 })).toBeCloseTo(3 / 5);
    expect(rungProgress({ counted: 20, next_at: 14 })).toBe(1);
  });
});

describe('what the card says', () => {
  it('starts with the first free month', () => {
    expect(referralHeadline(status())).toBe('Invite a friend, get a free month of Pro');
  });

  it('then counts down to the next one', () => {
    expect(referralHeadline(status({ counted: 1, next_at: 4, to_next: 3 }))).toBe('3 more friends to your next free month');
    expect(referralHeadline(status({ counted: 3, next_at: 4, to_next: 1 }))).toBe('1 more friend to your next free month');
  });

  it('says what you earned and who is on the way', () => {
    expect(referralDetail(status())).toBe('');
    expect(referralDetail(status({ months_granted: 1, waiting: 2 }))).toBe("You've earned 1 free month. 2 friends on the way.");
    expect(referralDetail(status({ months_granted: 1, months_banked: 1 }))).toContain('1 month starts when your current plan ends.');
    expect(referralDetail(status({ months_pending: 1 }))).toContain('within a few hours');
  });

  it('promises the invited friend nothing', () => {
    expect(REFERRAL_RULES).toMatch(/go to the person who invited/);
  });

  it('states every condition the server checks', () => {
    expect(REFERRAL_RULES).toMatch(/first week/);
    expect(REFERRAL_RULES).toMatch(/3 workouts with at least 3 working sets each/);
    expect(REFERRAL_RULES).toMatch(/at least 2 different days/);
    expect(REFERRAL_RULES).toMatch(/first 2 weeks/);
  });

  it('explains every answer to "who invited you"', () => {
    expect(setReferrerMessage('ok').ok).toBe(true);
    expect(setReferrerMessage('ok_friends').message).toMatch(/already friends/);
    expect(setReferrerMessage('ok_accept').message).toMatch(/Accept it/);
    expect(setReferrerMessage('ok_accept').message).not.toMatch(/We sent/);
    expect(setReferrerMessage('already_set').ok).toBe(true);
    for (const r of ['too_late', 'self', 'not_eligible', 'not_found', 'anything']) {
      expect(setReferrerMessage(r).ok).toBe(false);
      expect(setReferrerMessage(r).message.length).toBeGreaterThan(10);
    }
  });
});

describe('granting a month', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  const day = 24 * 60 * 60 * 1000;

  it('runs 30 days from now', () => {
    expect(REWARD_DAYS).toBe(30);
    expect(rewardEndMs(null, now)).toBe(now.getTime() + 30 * day);
    expect(rewardEndMs('2026-12-01T00:00:00Z', now)).toBe(now.getTime() + 30 * day);
  });

  it('starts after a granted month still running', () => {
    expect(rewardEndMs('2026-12-20T12:00:00Z', now)).toBe(Date.parse('2026-12-20T12:00:00Z') + 30 * day);
  });

  it('ignores a date it cannot read', () => {
    expect(rewardEndMs('soon', now)).toBe(now.getTime() + 30 * day);
  });

  it('starts after Pro RevenueCat already has, such as a month granted by hand', () => {
    const handGranted = Date.parse('2026-12-25T00:00:00Z');
    expect(rewardEndMs(null, now, handGranted)).toBe(handGranted + 30 * day);
    expect(rewardEndMs('2027-01-10T00:00:00Z', now, handGranted)).toBe(Date.parse('2027-01-10T00:00:00Z') + 30 * day);
    expect(rewardEndMs(null, now, Date.parse('2026-11-01T00:00:00Z'))).toBe(now.getTime() + 30 * day);
  });

  it('reads when RevenueCat’s Pro ends', () => {
    const sub = (ent: object | undefined) => ({ subscriber: { entitlements: { rust_strength_pro: ent } } }) as never;
    expect(entitlementEndMs(null, 'rust_strength_pro')).toBeNull();
    expect(entitlementEndMs(sub(undefined), 'rust_strength_pro')).toBeNull();
    expect(entitlementEndMs(sub({ expires_date: '2027-01-01T00:00:00Z' }), 'rust_strength_pro')).toBe(
      Date.parse('2027-01-01T00:00:00Z'),
    );
    expect(
      entitlementEndMs(
        sub({ expires_date: '2027-01-01T00:00:00Z', grace_period_expires_date: '2027-01-05T00:00:00Z' }),
        'rust_strength_pro',
      ),
    ).toBe(Date.parse('2027-01-05T00:00:00Z'));
    expect(entitlementEndMs(sub({ expires_date: null }), 'rust_strength_pro')).toBe(Infinity);
  });

  it('counts a grant as there only when a promotional grant runs to within 2 hours of its end', () => {
    const end = Date.parse('2027-01-01T00:00:00Z');
    const sub = (store: string, iso: string) =>
      ({ subscriber: { subscriptions: { p: { store, expires_date: iso } } } }) as never;
    expect(grantCovers(sub('promotional', '2027-01-01T00:00:00Z'), end)).toBe(true);
    expect(grantCovers(sub('promotional', '2026-12-31T23:00:00Z'), end)).toBe(true);
    expect(grantCovers(sub('promotional', '2026-12-31T21:00:00Z'), end)).toBe(false);
    // A yearly plan bought meanwhile runs past it, but isn't the month.
    expect(grantCovers(sub('app_store', '2027-12-01T00:00:00Z'), end)).toBe(false);
    expect(grantCovers(null, end)).toBe(false);
  });

  it('knows when RevenueCat has a paid plan the database may not have heard of', () => {
    const now = new Date('2026-12-08T12:00:00Z');
    const pro = (store: string, expires: string | null) =>
      ({
        subscriber: {
          entitlements: { rust_strength_pro: { expires_date: expires, product_identifier: 'p' } },
          subscriptions: { p: { store, expires_date: expires } },
        },
      }) as never;
    expect(paidProNow(pro('app_store', '2027-01-08T12:00:00Z'), now)).toBe(true);
    expect(paidProNow(pro('play_store', '2027-01-08T12:00:00Z'), now)).toBe(true);
    expect(paidProNow(pro('promotional', '2027-01-08T12:00:00Z'), now)).toBe(false);
    expect(paidProNow(pro('app_store', '2026-11-08T12:00:00Z'), now)).toBe(false);
    expect(paidProNow({ subscriber: {} } as never, now)).toBe(false);
    expect(paidProNow(null, now)).toBe(false);
  });

  it('sees a paid plan behind a referral month that ends later', () => {
    const now = new Date('2026-12-08T12:00:00Z');
    // RevenueCat names the grant that ends last, here the referral month.
    const data = {
      subscriber: {
        entitlements: { rust_strength_pro: { expires_date: '2027-02-06T12:00:00Z', product_identifier: 'rc_promo_pro_monthly' } },
        subscriptions: {
          rc_promo_pro_monthly: { store: 'promotional', expires_date: '2027-02-06T12:00:00Z' },
          pro_monthly: { store: 'app_store', expires_date: '2027-01-08T12:00:00Z', period_type: 'normal' },
        },
      },
    } as never;
    expect(paidProNow(data, now)).toBe(true);
    // The mirror stays as RevenueCat names it (has_pro reads its end).
    const row = rowFromSubscriber('6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b', data, now);
    expect(row.store).toBe('promotional');
    expect(row.expires_at).toBe('2027-02-06T12:00:00Z');
    // Once that plan has ended (or was refunded), only the month is left.
    expect(paidProNow(data, new Date('2027-01-09T12:00:00Z'))).toBe(false);
    const refunded = {
      subscriber: {
        entitlements: { rust_strength_pro: { expires_date: '2027-02-06T12:00:00Z', product_identifier: 'rc_promo_pro_monthly' } },
        subscriptions: {
          rc_promo_pro_monthly: { store: 'promotional', expires_date: '2027-02-06T12:00:00Z' },
          pro_monthly: { store: 'app_store', expires_date: '2027-01-08T12:00:00Z', refunded_at: '2026-12-08T00:00:00Z' },
        },
      },
    } as never;
    expect(paidProNow(refunded, now)).toBe(false);
    // Lifetime bought on top of a month.
    const lifetime = {
      subscriber: {
        entitlements: { rust_strength_pro: { expires_date: '2027-02-06T12:00:00Z', product_identifier: 'rc_promo_pro_monthly' } },
        subscriptions: { rc_promo_pro_monthly: { store: 'promotional', expires_date: '2027-02-06T12:00:00Z' } },
        non_subscriptions: { pro_lifetime: [{ store: 'play_store', purchase_date: '2026-12-01T00:00:00Z' }] },
      },
    } as never;
    expect(paidProNow(lifetime, now)).toBe(true);
    // A free trial or a test purchase behind the month isn't paying.
    const behind = (sub: Record<string, unknown>) =>
      ({
        subscriber: {
          entitlements: { rust_strength_pro: { expires_date: '2027-02-06T12:00:00Z', product_identifier: 'rc_promo_pro_monthly' } },
          subscriptions: {
            rc_promo_pro_monthly: { store: 'promotional', expires_date: '2027-02-06T12:00:00Z' },
            pro_monthly: { store: 'app_store', expires_date: '2027-01-08T12:00:00Z', ...sub },
          },
        },
      }) as never;
    expect(paidProNow(behind({ period_type: 'trial' }), now)).toBe(false);
    expect(paidProNow(behind({ is_sandbox: true }), now)).toBe(false);
    expect(paidProNow(behind({ period_type: 'normal' }), now)).toBe(true);
    // Nor when the entitlement names the trial or test purchase itself.
    const named = (sub: Record<string, unknown>) =>
      ({
        subscriber: {
          entitlements: { rust_strength_pro: { expires_date: '2027-01-08T12:00:00Z', product_identifier: 'pro_monthly' } },
          subscriptions: { pro_monthly: { store: 'app_store', expires_date: '2027-01-08T12:00:00Z', ...sub } },
        },
      }) as never;
    expect(paidProNow(named({ period_type: 'trial' }), now)).toBe(false);
    expect(paidProNow(named({ is_sandbox: true }), now)).toBe(false);
    expect(paidProNow(named({ period_type: 'normal' }), now)).toBe(true);
  });

  it('builds RevenueCat’s URLs, escaping the ids', () => {
    expect(subscriberUrl('a b')).toBe('https://api.revenuecat.com/v1/subscribers/a%20b');
    expect(grantUrl('a b', 'rust_strength_pro')).toBe(
      'https://api.revenuecat.com/v1/subscribers/a%20b/entitlements/rust_strength_pro/promotional',
    );
  });
});
