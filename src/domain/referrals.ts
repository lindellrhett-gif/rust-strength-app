/**
 * Invite friends, earn free Pro (migration 0056): what the app says about it.
 * Pure, no I/O. The rules themselves live on the server; this only reads the
 * counts rpc_my_referrals returns.
 */

/** rpc_my_referrals, as the app reads it. */
export interface ReferralStatus {
  /** Friends who count: joined, named you, are your friend and trained. */
  counted: number;
  /** Friends who named you and haven't counted yet. */
  waiting: number;
  /** Counted friends the next free month needs. */
  next_at: number;
  to_next: number;
  months_granted: number;
  months_banked: number;
  months_pending: number;
  /** A lifetime member: nothing to earn, since Pro never ends. */
  lifetime?: boolean;
  /** You named who invited you. */
  invited_by_set: boolean;
  /** You can still name who invited you (a new account that hasn't). */
  can_name_inviter: boolean;
}

/** Counted friends rung n needs: 1, 4, 9, 14… Mirrors private.referral_threshold. */
export function referralThreshold(rung: number): number {
  if (rung <= 1) return 1;
  if (rung === 2) return 4;
  return 9 + 5 * (rung - 3);
}

/** How far through the current rung: 0 to 1, for the progress bar. */
export function rungProgress(s: Pick<ReferralStatus, 'counted' | 'next_at'>): number {
  let rung = 1;
  while (referralThreshold(rung) < s.next_at && rung < 1000) rung += 1;
  const from = rung > 1 ? referralThreshold(rung - 1) : 0;
  const span = s.next_at - from;
  if (span <= 0) return 0;
  return Math.min(1, Math.max(0, (s.counted - from) / span));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The card's title. */
export function referralHeadline(s: ReferralStatus): string {
  if (s.counted === 0) return 'Invite a friend, get a free month of Pro';
  return `${plural(s.to_next, 'more friend')} to your next free month`;
}

/** The line under it: what you've earned, and who is on the way. */
export function referralDetail(s: ReferralStatus): string {
  const parts: string[] = [];
  const earned = s.months_granted + s.months_banked + s.months_pending;
  if (earned > 0) parts.push(`You've earned ${plural(earned, 'free month')}.`);
  if (s.months_banked > 0) {
    parts.push(`${plural(s.months_banked, 'month')} ${s.months_banked === 1 ? 'starts' : 'start'} when your current plan ends.`);
  }
  if (s.months_pending > 0) parts.push('New months usually arrive within a few hours.');
  if (s.waiting > 0) parts.push(`${plural(s.waiting, 'friend')} on the way.`);
  return parts.join(' ');
}

/** How a friend counts, in one sentence. */
export const REFERRAL_RULES =
  'A friend counts once they join, enter your @username in their first week when the app asks who invited you, add you as a friend, and in their first 2 weeks finish 3 workouts with at least 3 working sets each, on at least 2 different days. Free months go to the person who invited, up to 6 a year.';

/** What rpc_set_referrer answered, for the person who typed the name. */
export function setReferrerMessage(result: string): { ok: boolean; message: string } {
  switch (result) {
    case 'ok':
      return { ok: true, message: 'Thanks! We sent them a friend request from you.' };
    case 'ok_friends':
      return { ok: true, message: 'Thanks! You’re already friends, so you’re all set.' };
    case 'ok_accept':
      return {
        ok: true,
        message: 'Thanks! They’ve already sent you a friend request. Accept it in Friend requests so you count for them.',
      };
    case 'already_set':
      return { ok: true, message: 'You’ve already told us who invited you.' };
    case 'too_late':
      return { ok: false, message: 'This can only be set in your first week.' };
    case 'self':
      return { ok: false, message: 'That’s your own username.' };
    case 'not_eligible':
      return { ok: false, message: 'That account joined after yours, so it can’t be the one who invited you.' };
    default:
      return { ok: false, message: 'No one has that username. Check the spelling in their invite.' };
  }
}
