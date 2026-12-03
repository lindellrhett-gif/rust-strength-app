/**
 * Keeps a signed-in user's database requests from going out anonymously.
 *
 * The access token lasts an hour. Come back to the app after longer than that
 * and the first requests have to refresh it; if the phone's connection is not
 * back yet, the refresh fails and supabase-js quietly sends the request with
 * the public anon key instead. Row-level security then hides every row, so an
 * open workout comes back as "not found" and lists come back empty — wrong
 * answers that look like real ones.
 *
 * Refusing those requests turns the wrong answer into an error, which React
 * Query retries once the session is back. No imports from React Native, so it
 * can be tested.
 */

export class SessionUnavailableError extends Error {
  constructor() {
    super('Reconnecting to your account. Try again in a moment.');
    this.name = 'SessionUnavailableError';
  }
}

/** True for a database (PostgREST) request carrying the anon key rather than a user token. */
export function isAnonymousDataRequest(
  url: string,
  authorization: string | null,
  anonKey: string,
): boolean {
  return url.includes('/rest/v1/') && authorization === `Bearer ${anonKey}`;
}

/** A queued write made by another account than the one signed in now: never sent, never retried. */
export class OtherAccountError extends Error {
  constructor() {
    super('This was saved by another account on this phone, so it wasn’t sent.');
    this.name = 'OtherAccountError';
  }
}

/**
 * Another workout is still open for this account, on another phone or from a
 * session that never finished. One open workout per person is a database rule,
 * so this one can't be saved while it's still in progress. One that's finished
 * is saved as finished instead; see src/data/mutationDefaults.ts.
 */
export class OpenWorkoutConflictError extends Error {
  constructor() {
    super('You have another workout open, so this one couldn’t be saved.');
    this.name = 'OpenWorkoutConflictError';
  }
}

/**
 * How many times to retry after a failure; a missing session gets longer to come
 * back. Long enough to outlast the minute supabase-js waits after a failed refresh
 * before it tries again: fall short and a queued write, replayed the moment the
 * signal returns, runs out of retries and is lost.
 */
export const SESSION_RETRIES = 8;
export const DEFAULT_RETRIES = 2;

/**
 * The class alone isn't enough: postgrest-js catches a rejected fetch and hands
 * back a plain object, with the error's name at the start of its message.
 */
function isSessionUnavailable(error: unknown): boolean {
  if (error instanceof SessionUnavailableError) return true;
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === 'string' && message.startsWith('SessionUnavailableError:');
}

export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof OtherAccountError) return false;
  const limit = isSessionUnavailable(error) ? SESSION_RETRIES : DEFAULT_RETRIES;
  return failureCount < limit;
}

/** 1s, 2s, 4s… capped at 15s: 75 seconds in all for a session to recover. */
export function retryDelay(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 15_000);
}

export function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}
