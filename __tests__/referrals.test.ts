import {
  REFERRAL_RULES,
  referralDetail,
  referralHeadline,
  referralThreshold,
  rungProgress,
  setReferrerMessage,
  type ReferralStatus,
} from '@/domain/referrals';

import { REWARD_DAYS, grantUrl, rewardEndMs } from '../supabase/functions/_shared/referral';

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

  it('explains every answer to "who invited you"', () => {
    expect(setReferrerMessage('ok').ok).toBe(true);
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

  it('builds RevenueCat’s grant URL, escaping the ids', () => {
    expect(grantUrl('a b', 'rust_strength_pro')).toBe(
      'https://api.revenuecat.com/v1/subscribers/a%20b/entitlements/rust_strength_pro/promotional',
    );
  });
});
