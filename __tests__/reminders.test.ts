import {
  DEFAULT_REMINDER_SETTINGS,
  REMINDER_HORIZON_DAYS,
  cleanDays,
  cleanMinutes,
  parseReminderSettings,
  reminderPlan,
  reminderSummary,
  reminderTimeLabel,
  weekdayOf,
  weekdaysOf,
  type ReminderInput,
  type ReminderSettings,
} from '../src/domain/reminders';
import {
  gettingStartedSteps,
  showGettingStarted,
  stepsDone,
} from '../src/domain/gettingStarted';

// 2026-12-14 is a Monday.
const MONDAY = '2026-12-14';

function settings(change: Partial<ReminderSettings> = {}): ReminderSettings {
  return { ...DEFAULT_REMINDER_SETTINGS, ...change };
}

function input(change: Partial<ReminderInput> = {}): ReminderInput {
  return {
    settings: settings({ training: true, days: [1, 3, 5], minutes: 18 * 60 }),
    signedIn: true,
    today: MONDAY,
    nowMinutes: 9 * 60,
    trainedDates: [],
    restDates: [],
    planned: [],
    ...change,
  };
}

describe('reminder settings', () => {
  it('reads what was saved, and falls back to everything off', () => {
    expect(parseReminderSettings(null)).toEqual(DEFAULT_REMINDER_SETTINGS);
    expect(parseReminderSettings('not json')).toEqual(DEFAULT_REMINDER_SETTINGS);
    expect(parseReminderSettings('{"training":true,"days":[5,1,1,9],"minutes":445,"streak":true}')).toEqual({
      training: true,
      days: [1, 5],
      minutes: 450,
      streak: true,
    });
    expect(parseReminderSettings('{"training":"yes"}').training).toBe(false);
  });

  it('keeps times within the day, in half hours', () => {
    expect(cleanMinutes(-30)).toBe(23 * 60 + 30);
    expect(cleanMinutes(24 * 60)).toBe(0);
    expect(cleanMinutes(Number.NaN)).toBe(18 * 60);
    expect(cleanDays([0, 6, 1])).toEqual([1, 6, 0]);
  });

  it('labels times and settings', () => {
    expect(reminderTimeLabel(0)).toBe('12:00 AM');
    expect(reminderTimeLabel(18 * 60 + 30)).toBe('6:30 PM');
    expect(reminderTimeLabel(7 * 60, false)).toBe('07:00');
    expect(reminderSummary(settings())).toBe('Off');
    expect(reminderSummary(settings({ streak: true }))).toBe('Streak');
    expect(reminderSummary(settings({ training: true, days: [1, 3, 5], streak: true }))).toBe(
      '3 days, 6:00 PM + streak',
    );
    expect(reminderSummary(settings({ training: true, days: [0, 1, 2, 3, 4, 5, 6] }))).toBe('Every day, 6:00 PM');
    expect(reminderSummary(settings({ training: true, days: [] }))).toBe('Off');
  });

  it('finds the weekday of a date', () => {
    expect(weekdayOf(MONDAY)).toBe(1);
    expect(weekdayOf('2026-12-20')).toBe(0);
    expect(weekdaysOf(['2026-12-20', MONDAY, '2026-12-16', MONDAY])).toEqual([1, 3, 0]);
  });
});

describe('the reminder plan', () => {
  it('plans nothing when signed out or switched off', () => {
    expect(reminderPlan(input({ signedIn: false }))).toEqual([]);
    expect(reminderPlan(input({ settings: settings() }))).toEqual([]);
  });

  it('reminds on the picked weekdays for two weeks', () => {
    const plan = reminderPlan(input());
    expect(plan.map((r) => r.date)).toEqual([
      '2026-12-14',
      '2026-12-16',
      '2026-12-18',
      '2026-12-21',
      '2026-12-23',
      '2026-12-25',
    ]);
    expect(plan.every((r) => r.minutes === 18 * 60 && r.title === 'Time to train')).toBe(true);
    expect(new Set(plan.map((r) => r.id)).size).toBe(plan.length);
    expect(plan.at(-1)!.date < '2026-12-28').toBe(true);
    expect(REMINDER_HORIZON_DAYS).toBe(14);
  });

  it('skips today once it has passed, or once today is logged', () => {
    expect(reminderPlan(input({ nowMinutes: 18 * 60 }))[0].date).toBe('2026-12-16');
    expect(reminderPlan(input({ trainedDates: [MONDAY] }))[0].date).toBe('2026-12-16');
    expect(reminderPlan(input({ restDates: ['2026-12-16'] })).map((r) => r.date)).not.toContain('2026-12-16');
  });

  it('names what is planned for the day', () => {
    const plan = reminderPlan(input({ planned: [{ scheduled_for: MONDAY, title: 'Push 1' }] }));
    expect(plan[0].body).toBe('Push 1 is planned for today.');
    expect(plan[1].body).toBe('Today is one of your training days.');
    const two = reminderPlan(
      input({
        planned: [
          { scheduled_for: MONDAY, title: 'Push 1' },
          { scheduled_for: MONDAY, title: 'Run' },
        ],
      }),
    );
    expect(two[0].body).toBe('Push 1 and Run are planned for today.');
  });

  it('warns at 8 PM on the day a streak would end', () => {
    // Trained Saturday and Sunday, nothing today: a 2-day streak ends tonight.
    const plan = reminderPlan(
      input({ settings: settings({ streak: true }), trainedDates: ['2026-12-12', '2026-12-13'] }),
    );
    expect(plan).toEqual([
      {
        id: 'reminder:streak:2026-12-14',
        date: MONDAY,
        minutes: 20 * 60,
        title: 'Your 2-day streak ends tonight',
        body: 'Log a workout, or mark today as a rest day in Progress, to keep it going.',
      },
    ]);
  });

  it('warns about tomorrow once today is logged, and not for a 1-day streak', () => {
    const tomorrow = reminderPlan(
      input({ settings: settings({ streak: true }), trainedDates: ['2026-12-13', MONDAY] }),
    );
    expect(tomorrow.map((r) => r.date)).toEqual(['2026-12-15']);
    expect(tomorrow[0].title).toBe('Your 2-day streak ends tonight');

    expect(reminderPlan(input({ settings: settings({ streak: true }), trainedDates: ['2026-12-13'] }))).toEqual([]);
    // A rest day keeps the streak alive but doesn't add to it.
    const rested = reminderPlan(
      input({ settings: settings({ streak: true }), trainedDates: ['2026-12-12', '2026-12-13'], restDates: [MONDAY] }),
    );
    expect(rested.map((r) => [r.date, r.title])).toEqual([['2026-12-15', 'Your 2-day streak ends tonight']]);
  });

  it('leaves out the streak warning after 8 PM', () => {
    const plan = reminderPlan(
      input({
        settings: settings({ streak: true }),
        trainedDates: ['2026-12-12', '2026-12-13'],
        nowMinutes: 20 * 60,
      }),
    );
    expect(plan).toEqual([]);
  });

  it('folds the streak into an evening reminder, and keeps both for a morning one', () => {
    const trainedDates = ['2026-12-12', '2026-12-13'];
    const evening = reminderPlan(
      input({ settings: settings({ training: true, days: [1], minutes: 19 * 60, streak: true }), trainedDates }),
    );
    expect(evening.filter((r) => r.date === MONDAY)).toHaveLength(1);
    expect(evening[0].body).toBe('Today is one of your training days. A workout today keeps your 2-day streak going.');

    const morning = reminderPlan(
      input({
        settings: settings({ training: true, days: [1], minutes: 7 * 60, streak: true }),
        trainedDates,
        nowMinutes: 6 * 60,
      }),
    );
    expect(morning.filter((r) => r.date === MONDAY).map((r) => r.minutes)).toEqual([7 * 60, 20 * 60]);
  });

  it('keeps the 8 PM warning when the reminder is later than that', () => {
    const plan = reminderPlan(
      input({
        settings: settings({ training: true, days: [1], minutes: 22 * 60, streak: true }),
        trainedDates: ['2026-12-12', '2026-12-13'],
      }),
    );
    expect(plan.filter((r) => r.date === MONDAY).map((r) => r.minutes)).toEqual([22 * 60, 20 * 60]);
    expect(plan[0].body).toBe('Today is one of your training days.');
  });

  it('still warns about the streak when the evening reminder has passed', () => {
    const plan = reminderPlan(
      input({
        settings: settings({ training: true, days: [1], minutes: 19 * 60, streak: true }),
        trainedDates: ['2026-12-12', '2026-12-13'],
        nowMinutes: 19 * 60 + 15,
      }),
    );
    expect(plan.filter((r) => r.date === MONDAY).map((r) => r.id)).toEqual(['reminder:streak:2026-12-14']);
  });
});

describe('getting started on Today', () => {
  const base = { goalAvailable: true, goalSet: true, trained: false, reminders: false, friend: false };

  it('starts with the account, and the goal if answered, already done', () => {
    const steps = gettingStartedSteps(base);
    expect(steps.map((s) => s.id)).toEqual(['account', 'goal', 'workout', 'reminders', 'friend']);
    expect(stepsDone(steps)).toBe(2);
    expect(stepsDone(gettingStartedSteps({ ...base, goalSet: false }))).toBe(1);
    expect(gettingStartedSteps({ ...base, goalAvailable: false }).map((s) => s.id)).not.toContain('goal');
  });

  it('shows on a new account until done or hidden', () => {
    const now = new Date('2026-12-14T12:00:00Z');
    const steps = gettingStartedSteps(base);
    expect(showGettingStarted({ createdAt: '2026-12-10T00:00:00Z', now, hidden: false, steps })).toBe(true);
    expect(showGettingStarted({ createdAt: '2026-11-20T00:00:00Z', now, hidden: false, steps })).toBe(false);
    expect(showGettingStarted({ createdAt: '2026-12-10T00:00:00Z', now, hidden: true, steps })).toBe(false);
    expect(showGettingStarted({ createdAt: null, now, hidden: false, steps })).toBe(false);
    const all = gettingStartedSteps({ ...base, trained: true, reminders: true, friend: true });
    expect(showGettingStarted({ createdAt: '2026-12-10T00:00:00Z', now, hidden: false, steps: all })).toBe(false);
  });
});
