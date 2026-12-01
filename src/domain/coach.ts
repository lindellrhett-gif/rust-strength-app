/**
 * The AI coach in the app (store/COACH.md): pure helpers, no I/O. The caps
 * match coach_reserve in migration 0040 and supabase/functions/_shared/coach.ts:
 * 20 chat messages in any 24 hours, 150 in any 30 days.
 */

export const COACH_DAILY_LIMIT = 20;
export const COACH_MONTHLY_LIMIT = 150;
export const COACH_MAX_MESSAGE_CHARS = 1000;

export interface CoachQuota {
  day_used: number;
  day_limit: number;
  month_used: number;
  month_limit: number;
}

/** Messages left before either cap, never below zero. */
export function messagesLeft(q: CoachQuota | undefined): number | null {
  if (!q) return null;
  return Math.max(0, Math.min(q.day_limit - q.day_used, q.month_limit - q.month_used));
}

/**
 * The line above the message box. The caps are rolling (any 24 hours, any 30
 * days), so it says how many are left rather than naming a day.
 */
export function quotaLabel(q: CoachQuota | undefined): string | null {
  const left = messagesLeft(q);
  if (left == null || !q) return null;
  if (left > 0) return `${left} message${left === 1 ? '' : 's'} left`;
  return q.month_used >= q.month_limit ? 'None left this month. More in a few days.' : 'None left for now. More within 24 hours.';
}

/** Starter questions shown under an empty chat, and above the box later. */
export const STARTER_QUESTIONS = [
  'What should I train today?',
  'Why is my bench stuck?',
  'Am I eating enough protein?',
  'How did my last week go?',
] as const;

/** A weekly check-in reply split into its two lines: the week, then the focus. */
export function splitCheckIn(reply: string): { summary: string; focus: string | null } {
  const lines = reply
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const focusAt = lines.findIndex((l) => /^focus:/i.test(l));
  if (focusAt === -1) return { summary: lines.join(' '), focus: null };
  return {
    summary: lines.slice(0, focusAt).join(' '),
    focus: lines
      .slice(focusAt)
      .join(' ')
      .replace(/^focus:\s*/i, ''),
  };
}

/** The Monday of the week before `today` (YYYY-MM-DD): the week a check-in reviews. */
export function reviewWeekStart(today: string): string {
  const d = new Date(`${today}T12:00:00Z`);
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - sinceMonday - 7);
  return d.toISOString().slice(0, 10);
}

/** The phone's time zone, which the server uses for "today" in the summary (the caps are rolling, so it doesn't move them). */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Whether the coach is switched on for this profile. */
export function coachConsented(profile: { coach_consented_at?: string | null } | undefined): boolean {
  return profile?.coach_consented_at != null;
}
