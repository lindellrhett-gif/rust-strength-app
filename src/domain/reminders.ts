/**
 * Workout reminders and the streak reminder, as pure decisions.
 *
 * Like the rest alert (src/domain/restAlert.ts) these are local notifications:
 * the phone schedules and delivers them itself. Nothing is sent to a server
 * and no push token or device identifier is created.
 *
 * Two kinds, each switched on separately on the phone:
 * - Training days: at the time picked, on the weekdays picked, unless that day
 *   already has a workout, activity or rest day. It names what is planned.
 * - Streak: at 8 PM on a day the streak would end, so only when a streak of
 *   2 or more days is alive and that day has nothing logged yet.
 *
 * They are planned as one-off notifications for the next two weeks rather
 * than as repeating ones, so a day already trained gets no reminder and the
 * text can name the day's plan. The plan is worked out again whenever the app
 * opens or what it's based on changes, which also moves the window along.
 */

import { addDays, currentStreak } from './stats';

/** Device storage key. Per phone, because notification permission is per phone. */
export const REMINDER_SETTING_KEY = 'workout-reminders';

/** Every reminder id starts with this, so they can be found and replaced together. */
export const REMINDER_ID_PREFIX = 'reminder:';

/** How far ahead the one-off reminders are scheduled. */
export const REMINDER_HORIZON_DAYS = 14;

/** 8 PM: late enough to have trained after work, early enough to still go. */
export const STREAK_REMINDER_MINUTES = 20 * 60;

/** A one-day "streak" isn't worth a notification. */
export const MIN_STREAK_FOR_REMINDER = 2;

/**
 * A training-day reminder this close before the streak reminder carries the
 * streak line itself rather than arriving as a second notification. One after
 * 8 PM doesn't: the warning still comes at 8, while there's time to train.
 */
export const MERGE_WINDOW_MINUTES = 120;

/** Weekdays as Date.getDay() numbers them: 0 is Sunday. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Monday first, the way the week reads in the rest of the app. */
export const WEEKDAY_ORDER: Weekday[] = [1, 2, 3, 4, 5, 6, 0];

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export interface ReminderSettings {
  /** Reminders on training days. */
  training: boolean;
  /** Which weekdays count as training days. */
  days: Weekday[];
  /** When, in minutes after midnight, local time. */
  minutes: number;
  /** The streak reminder. */
  streak: boolean;
}

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  training: false,
  days: [1, 3, 5],
  minutes: 18 * 60,
  streak: false,
};

/** Times are picked in half-hour steps. */
export const REMINDER_STEP_MINUTES = 30;

const isWeekday = (n: unknown): n is Weekday => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 6;

/** Whole minutes in a day, snapped to the half hour; anything else gives 6 PM. */
export function cleanMinutes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_REMINDER_SETTINGS.minutes;
  const snapped = Math.round(value / REMINDER_STEP_MINUTES) * REMINDER_STEP_MINUTES;
  return ((snapped % 1440) + 1440) % 1440;
}

/** Sorted Monday first, without repeats. */
export function cleanDays(days: unknown): Weekday[] {
  if (!Array.isArray(days)) return [...DEFAULT_REMINDER_SETTINGS.days];
  const picked = new Set(days.filter(isWeekday));
  return WEEKDAY_ORDER.filter((d) => picked.has(d));
}

/** What was saved on the phone, or the defaults (everything off) if it's missing or damaged. */
export function parseReminderSettings(raw: string | null): ReminderSettings {
  if (!raw) return { ...DEFAULT_REMINDER_SETTINGS, days: [...DEFAULT_REMINDER_SETTINGS.days] };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_REMINDER_SETTINGS, days: [...DEFAULT_REMINDER_SETTINGS.days] };
  }
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    training: v.training === true,
    days: cleanDays(v.days),
    minutes: cleanMinutes(v.minutes),
    streak: v.streak === true,
  };
}

export function remindersOn(settings: ReminderSettings): boolean {
  return (settings.training && settings.days.length > 0) || settings.streak;
}

/** "6:00 PM" or "18:00", as the phone shows times. */
export function reminderTimeLabel(minutes: number, hour12 = true): string {
  const h = Math.floor(minutes / 60);
  const m = String(minutes % 60).padStart(2, '0');
  if (!hour12) return `${String(h).padStart(2, '0')}:${m}`;
  const suffix = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${suffix}`;
}

export function weekdayShort(day: Weekday): string {
  return WEEKDAY_SHORT[day];
}

export function weekdayLetter(day: Weekday): string {
  return WEEKDAY_LETTER[day];
}

/** Short enough for a settings row: "3 days, 6:00 PM", "Every day, 7:30 AM + streak", "Streak", "Off". */
export function reminderSummary(
  settings: ReminderSettings,
  formatTime: (minutes: number) => string = reminderTimeLabel,
): string {
  const n = settings.days.length;
  const training = settings.training && n > 0;
  if (!training) return settings.streak ? 'Streak' : 'Off';
  const days = n === 7 ? 'Every day' : n === 1 ? WEEKDAY_SHORT[settings.days[0]] : `${n} days`;
  return `${days}, ${formatTime(settings.minutes)}${settings.streak ? ' + streak' : ''}`;
}

/** The weekday of a YYYY-MM-DD date. */
export function weekdayOf(date: string): Weekday {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() as Weekday;
}

/** The weekdays of some dates, as training days: Monday first, no repeats. */
export function weekdaysOf(dates: string[]): Weekday[] {
  return cleanDays(dates.map(weekdayOf));
}

export interface PlannedReminder {
  /** Fixed per day and kind, so planning again replaces rather than adds. */
  id: string;
  /** Local day it goes off, YYYY-MM-DD. */
  date: string;
  /** Local time it goes off, minutes after midnight. */
  minutes: number;
  title: string;
  body: string;
}

export interface ReminderInput {
  settings: ReminderSettings;
  signedIn: boolean;
  /** Today on this phone, YYYY-MM-DD. */
  today: string;
  /** Minutes since local midnight now. Reminders already past today are left out. */
  nowMinutes: number;
  /** Days with a workout or activity. */
  trainedDates: string[];
  /** Days marked as rest, which keep a streak alive and need no reminder. */
  restDates: string[];
  /** Planned sessions, to name the day's plan. */
  planned: { scheduled_for: string; title: string }[];
}

function planLine(titles: string[]): string | null {
  if (titles.length === 0) return null;
  if (titles.length === 1) return `${titles[0]} is planned for today.`;
  if (titles.length === 2) return `${titles[0]} and ${titles[1]} are planned for today.`;
  return `${titles[0]} and ${titles.length - 1} more are planned for today.`;
}

/**
 * Every reminder that should be waiting on the phone right now. An empty list
 * means none: signed out, both kinds off, or nothing due.
 */
export function reminderPlan(input: ReminderInput): PlannedReminder[] {
  const { settings, signedIn, today, nowMinutes, trainedDates, restDates, planned } = input;
  if (!signedIn || !remindersOn(settings)) return [];

  const trained = new Set(trainedDates);
  const rested = new Set(restDates);
  const logged = (d: string) => trained.has(d) || rested.has(d);

  // The streak can only end today (nothing logged yet, streak alive from
  // yesterday) or, if today is already logged, tomorrow. Further out depends
  // on tomorrow, and the plan is worked out again by then.
  const atRisk = new Map<string, number>();
  if (settings.streak) {
    const streak = currentStreak(trainedDates, today, restDates);
    if (streak >= MIN_STREAK_FOR_REMINDER) atRisk.set(logged(today) ? addDays(today, 1) : today, streak);
  }

  const out: PlannedReminder[] = [];
  for (let i = 0; i < REMINDER_HORIZON_DAYS; i += 1) {
    const date = addDays(today, i);
    if (logged(date)) continue;
    const isToday = i === 0;

    const training =
      settings.training &&
      settings.days.includes(weekdayOf(date)) &&
      !(isToday && settings.minutes <= nowMinutes);
    const streak = atRisk.get(date);
    const streakDue = streak != null && !(isToday && STREAK_REMINDER_MINUTES <= nowMinutes);
    const merge =
      training &&
      streakDue &&
      settings.minutes >= STREAK_REMINDER_MINUTES - MERGE_WINDOW_MINUTES &&
      settings.minutes <= STREAK_REMINDER_MINUTES;

    if (training) {
      const titles = planned.filter((p) => p.scheduled_for === date).map((p) => p.title);
      const lines = [planLine(titles) ?? 'Today is one of your training days.'];
      if (merge) lines.push(`A workout today keeps your ${streak}-day streak going.`);
      out.push({
        id: `${REMINDER_ID_PREFIX}training:${date}`,
        date,
        minutes: settings.minutes,
        title: 'Time to train',
        body: lines.join(' '),
      });
    }
    if (streakDue && !merge) {
      out.push({
        id: `${REMINDER_ID_PREFIX}streak:${date}`,
        date,
        minutes: STREAK_REMINDER_MINUTES,
        title: `Your ${streak}-day streak ends tonight`,
        body: 'Log a workout, or mark today as a rest day in Progress, to keep it going.',
      });
    }
  }
  return out;
}
