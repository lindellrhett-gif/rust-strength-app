/**
 * When Rust Strength asks for an App Store rating.
 *
 * Apple's own prompt (SKStoreReviewController, through expo-store-review)
 * shows at most three times a year and may decide not to show at all. These
 * rules keep us well inside that and only ask at a good moment: a new
 * personal record, a workout milestone, or a run just finished. Never on
 * first use, never twice for the same version, and never more than once in
 * 120 days.
 */

export const MIN_SESSIONS = 3;
export const MIN_DAYS_SINCE_FIRST_USE = 3;
export const MIN_DAYS_BETWEEN_ASKS = 120;
/** Workout counts that are worth marking: the 5th, 10th, 25th and so on. */
export const WORKOUT_MILESTONES: readonly number[] = [5, 10, 25, 50, 100, 200, 365, 500, 1000];

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RatingHistory {
  /** When this phone first opened the app signed in (ms), or null if never noted. */
  firstSeenAt: number | null;
  /** When we last asked (ms), or null. */
  lastAskedAt: number | null;
  /** The app version we last asked in, or null. */
  askedVersion: string | null;
}

export const NO_HISTORY: RatingHistory = { firstSeenAt: null, lastAskedAt: null, askedVersion: null };

export type RatingMoment =
  | { kind: 'workout'; records: number; totalWorkouts: number }
  | { kind: 'run'; totalSessions: number };

/** Whether a finished session is the kind of moment worth asking at. */
export function isGoodMoment(moment: RatingMoment): boolean {
  if (moment.kind === 'run') return true;
  return moment.records > 0 || WORKOUT_MILESTONES.includes(moment.totalWorkouts);
}

function sessionsIn(moment: RatingMoment): number {
  return moment.kind === 'run' ? moment.totalSessions : moment.totalWorkouts;
}

/** Whether to ask now. Pure, so the rules are tested without a phone. */
export function shouldAskForRating(input: {
  moment: RatingMoment;
  history: RatingHistory;
  now: number;
  appVersion: string;
}): boolean {
  const { moment, history, now, appVersion } = input;
  if (!isGoodMoment(moment)) return false;
  if (sessionsIn(moment) < MIN_SESSIONS) return false;
  if (history.firstSeenAt == null || now - history.firstSeenAt < MIN_DAYS_SINCE_FIRST_USE * DAY_MS) return false;
  if (history.askedVersion === appVersion) return false;
  if (history.lastAskedAt != null && now - history.lastAskedAt < MIN_DAYS_BETWEEN_ASKS * DAY_MS) return false;
  return true;
}
