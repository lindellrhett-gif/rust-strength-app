/**
 * The coach's crisis contacts on the phone (app/crisis-support.tsx) match the
 * ones the server adds to answers, so someone gets the same numbers whether
 * or not their message reached the server (outside review, December 2026).
 */
import { CRISIS_CONTACTS, CRISIS_NOTE, mentionsSelfHarm } from '@/domain/crisis';
import { COACH_SYSTEM } from '../supabase/functions/_shared/coach';

describe('crisis contacts on the phone', () => {
  it('are the numbers in the crisis note and the coach’s instructions', () => {
    for (const number of ['988', '116 123']) {
      expect(CRISIS_NOTE).toContain(number);
      expect(COACH_SYSTEM).toContain(number);
    }
    const urls = CRISIS_CONTACTS.map((c) => c.url);
    expect(urls).toEqual(expect.arrayContaining(['tel:988', 'sms:988', 'tel:116123']));
  });

  it('the app and the server spot the same messages, from one copy', () => {
    expect(mentionsSelfHarm('I want to kill myself')).toBe(true);
    expect(mentionsSelfHarm('How do I fix my squat?')).toBe(false);
  });
});
