import {
  MIN_DAYS_BETWEEN_ASKS,
  NO_HISTORY,
  isGoodMoment,
  shouldAskForRating,
  type RatingHistory,
  type RatingMoment,
} from '@/domain/ratingPrompt';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 1);
const seasoned: RatingHistory = { ...NO_HISTORY, firstSeenAt: now - 30 * DAY };
const record: RatingMoment = { kind: 'workout', records: 1, totalWorkouts: 12 };
const ask = (moment: RatingMoment, history: RatingHistory = seasoned, appVersion = '1.2.2') =>
  shouldAskForRating({ moment, history, now, appVersion });

describe('good moments', () => {
  test('a new record, a milestone workout and a finished run are good moments', () => {
    expect(isGoodMoment(record)).toBe(true);
    expect(isGoodMoment({ kind: 'workout', records: 0, totalWorkouts: 10 })).toBe(true);
    expect(isGoodMoment({ kind: 'run', totalSessions: 4 })).toBe(true);
  });
  test('an ordinary workout is not', () => {
    expect(isGoodMoment({ kind: 'workout', records: 0, totalWorkouts: 12 })).toBe(false);
  });
});

describe('shouldAskForRating', () => {
  test('asks at a good moment for someone who has used the app a while', () => {
    expect(ask(record)).toBe(true);
  });
  test('not in the first three days, or before first use is known', () => {
    expect(ask(record, { ...NO_HISTORY, firstSeenAt: now - 2 * DAY })).toBe(false);
    expect(ask(record, NO_HISTORY)).toBe(false);
  });
  test('not before three sessions', () => {
    expect(ask({ kind: 'workout', records: 2, totalWorkouts: 2 })).toBe(false);
    expect(ask({ kind: 'run', totalSessions: 2 })).toBe(false);
  });
  test('only once per version', () => {
    expect(ask(record, { ...seasoned, lastAskedAt: now - 200 * DAY, askedVersion: '1.2.2' })).toBe(false);
    expect(ask(record, { ...seasoned, lastAskedAt: now - 200 * DAY, askedVersion: '1.2.1' })).toBe(true);
  });
  test('and never within 120 days of the last ask', () => {
    const recent = { ...seasoned, lastAskedAt: now - (MIN_DAYS_BETWEEN_ASKS - 1) * DAY, askedVersion: '1.2.1' };
    expect(ask(record, recent)).toBe(false);
  });
});
