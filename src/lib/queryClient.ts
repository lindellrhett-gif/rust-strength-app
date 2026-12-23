import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient, defaultShouldDehydrateQuery, type QueryKey } from '@tanstack/react-query';
import type {
  PersistQueryClientOptions,
  PersistedClient,
  Persister,
} from '@tanstack/react-query-persist-client';
import Constants from 'expo-constants';

import { retryDelay, shouldRetry } from './sessionGuard';

/** How long a cached answer is still worth showing while offline. */
export const CACHE_MAX_AGE = 1000 * 60 * 60 * 24 * 7;

const launchedAt = Date.now();

/** True for an answer from before the app was last opened, given its dataUpdatedAt: it came off the phone, however old, and not from the server. */
export function isFromLastTime(updatedAt: number): boolean {
  return updatedAt < launchedAt;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Must outlive the persisted copy, or restored entries are collected
      // before they can be shown.
      gcTime: CACHE_MAX_AGE,
      // Twice, or for over a minute while an expired session is refreshed.
      retry: shouldRetry,
      retryDelay,
      refetchOnWindowFocus: false,
      // Fire once even with no connection, then stop retrying and keep serving
      // what is cached, rather than spinning against a dead network.
      networkMode: 'offlineFirst',
    },
    mutations: {
      // The default. A write started with no connection is *paused* rather than
      // failed, and resumes when the network returns — which is the whole point
      // of the offline queue.
      networkMode: 'online',
      retry: shouldRetry,
      retryDelay,
    },
  },
});

/**
 * Whose data the cache and the queued writes are. Set from the session as soon
 * as it is known (the copy on the phone is restored only after that) and on
 * every change of account, by AuthProvider. Undefined until the first session
 * has resolved; null while nobody is signed in.
 */
let cacheOwner: string | null | undefined;

export function setCacheOwner(userId: string | null): void {
  cacheOwner = userId;
}

export function currentCacheOwner(): string | null | undefined {
  return cacheOwner;
}

let launchOwnerKnown: (userId: string | null) => void = () => undefined;
/** The account signed in when the app opened: what the copy on the phone is checked against. */
const launchOwner = new Promise<string | null>((resolve) => {
  launchOwnerKnown = resolve;
});

/** Called once, with the first session the app resolves (null for signed out). */
export function resolveLaunchOwner(userId: string | null): void {
  cacheOwner ??= userId;
  launchOwnerKnown(userId);
}

/**
 * Every write is stamped with the account it was made by, when it's made. A
 * write is never sent under another account (see forThisAccount in
 * src/data/mutationDefaults.ts), even one retrying when someone else signs in.
 */
queryClient.getMutationCache().subscribe((event) => {
  if (event.type !== 'added') return;
  const mutation = event.mutation;
  if (typeof mutation.options.meta?.owner === 'string' || typeof cacheOwner !== 'string') return;
  mutation.setOptions({ ...mutation.options, meta: { ...mutation.options.meta, owner: cacheOwner } });
});

/** The copy on the phone, with the account it belongs to. Older copies have no owner. */
type OwnedClient = PersistedClient & { owner?: string };

/**
 * The cache, written to the phone.
 *
 * Two jobs: the app opens and shows your training with no signal, and writes
 * queued in a dead spot survive the app being killed in your pocket.
 *
 * This puts training data on disk, so it MUST be cleared when the signed-in
 * account changes — see `AuthProvider`. It is also stamped with the account,
 * and only given back to that account: a copy left behind by an interrupted
 * sign-out, or by a session that ended while the app was closed, is deleted
 * instead of being shown to whoever opens the app next.
 */
const disk = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: 'rust-strength-cache',
  // Batches writes; the cache changes on every keystroke in a search box.
  throttleTime: 2000,
});

/**
 * The app version that saved the cached answers on the phone. An answer saved by
 * an older version can be missing a field this version's screens expect, so it
 * isn't shown. Taken from the version so nobody has to remember to change it when
 * a query's shape changes. Builds of the same version aren't told apart.
 */
const CACHE_VERSION = Constants.expoConfig?.version ?? 'unknown';

/**
 * React Query's own `buster` and `maxAge` delete the whole stored copy, queued
 * writes included, and a set logged on the old version must still reach the
 * server. So an older or out-of-date copy is dealt with here first: the cached
 * answers go and the writes stay, which leaves those two checks nothing to act on.
 */
export const persister: Persister = {
  ...disk,
  // Stamped when the snapshot is taken, not when the throttled write lands, so
  // a snapshot of one account's data can't be written under the next one's.
  persistClient: (client) => {
    if (typeof cacheOwner !== 'string') return;
    return disk.persistClient({ ...client, owner: cacheOwner } as OwnedClient);
  },
  restoreClient: async () => {
    // Waits for the session, so nothing is shown before we know whose it is.
    const [stored, owner] = (await Promise.all([disk.restoreClient(), launchOwner])) as [
      OwnedClient | undefined,
      string | null,
    ];
    if (!stored) return stored;
    // Signed out, or someone else's copy: none of it is theirs to see or send.
    if (!owner || (stored.owner !== undefined && stored.owner !== owner)) {
      await disk.removeClient();
      return undefined;
    }
    const resumable = { ...stored, clientState: pauseInFlightWrites(stored.clientState) } as OwnedClient;
    // A copy from before owners were stamped is always from an older version,
    // so its answers go anyway; its queued writes are kept for the signed-in
    // account, and each is still refused by the server if it isn't theirs.
    const current =
      stored.owner === owner &&
      stored.buster === CACHE_VERSION &&
      Date.now() - stored.timestamp <= CACHE_MAX_AGE;
    if (current) return resumable;
    return {
      buster: CACHE_VERSION,
      timestamp: Date.now(),
      owner,
      clientState: { ...resumable.clientState, queries: [] },
    } as OwnedClient;
  },
};

/** The writes that must survive going offline: those with a registered default (mk). */
export function isDurableWrite(mutationKey: readonly unknown[] | undefined): boolean {
  return (
    !!mutationKey &&
    mutationKey[0] === 'mutation' &&
    Object.values(mk).some((key) => key[1] === mutationKey[1] && key.length === mutationKey.length)
  );
}

/**
 * A durable write that was on its way when the snapshot was taken is stored
 * as waiting, so it's sent again on the next launch. React Query only
 * resumes writes marked paused, and one that had started sending isn't. Each
 * of them is safe to send twice (see src/data/mutationDefaults.ts), so a write
 * that did land before the app closed is only sent again, never doubled.
 */
export function pauseInFlightWrites(state: PersistedClient['clientState']): PersistedClient['clientState'] {
  return {
    ...state,
    mutations: state.mutations.map((m) =>
      m.state.status === 'pending' && !m.state.isPaused && isDurableWrite(m.mutationKey)
        ? { ...m, state: { ...m.state, isPaused: true } }
        : m,
    ),
  };
}

/** What was typed into a search box: many entries, and no use the next time. */
function isTypedSearch(key: QueryKey): boolean {
  return key[0] === 'user-search' || (key[0] === 'foods' && key[1] === 'search');
}

/**
 * What's only for looking at once: the few hundred exercises a league can
 * draft from, and a league you've been invited to but haven't joined.
 */
function isLeaguePoolOrPreview(key: QueryKey): boolean {
  return key[0] === 'league-preview' || (key[0] === 'leagues' && key[2] === 'pool');
}

/** For PersistQueryClientProvider in the root layout. */
export const persistOptions: Omit<PersistQueryClientOptions, 'queryClient'> = {
  persister,
  maxAge: CACHE_MAX_AGE,
  buster: CACHE_VERSION,
  dehydrateOptions: {
    // Writes waiting on a connection, and durable writes still on their way:
    // a Finish sent on a weak signal isn't done until the server says so, and
    // the app can close before then (the December 2026 outside review). A
    // write that already landed, or one that failed outright, is not stored.
    shouldDehydrateMutation: (mutation) =>
      mutation.state.isPaused || (mutation.state.status === 'pending' && isDurableWrite(mutation.options.mutationKey)),
    // Each launch restarts a restored entry's garbage-collection clock, so an
    // answer nothing has asked for in weeks would otherwise be kept forever, and
    // the whole cache is written out again on every change.
    shouldDehydrateQuery: (query) =>
      defaultShouldDehydrateQuery(query) &&
      Date.now() - query.state.dataUpdatedAt <= CACHE_MAX_AGE &&
      !isTypedSearch(query.queryKey) &&
      !isLeaguePoolOrPreview(query.queryKey) &&
      // Private progress photos: their links open the pictures for an hour,
      // so they stay in memory only.
      !(query.queryKey[0] === 'body' && query.queryKey[1] === 'photos') &&
      // The store's trial quote: a stale copy could promise a free month the
      // store no longer offers this person, so it is always asked afresh.
      !(query.queryKey[0] === 'subscription' && query.queryKey[1] === 'trial-offer'),
  },
};

/**
 * Picks the restored queue back up, once the cache is back.
 *
 * Don't wait on this: the provider holds every query back until its onSuccess has
 * settled, and sending the writes can take over a minute on a poor connection.
 *
 * A restored write has lost the hook that would refresh what it changed, and
 * reads race it, both at launch and when the signal returns. A read can overtake
 * the write, and a set looks gone until something refetches, which invites logging
 * it twice. Hence the refresh once they have all landed, however long that takes.
 */
export function resumeRestoredWrites(client: QueryClient): void {
  const cache = client.getMutationCache();
  const anyQueued = cache.getAll().some((mutation) => mutation.state.isPaused);
  void client.resumePausedMutations();
  if (!anyQueued) return;
  const unsubscribe = cache.subscribe(() => {
    if (client.isMutating() > 0) return;
    unsubscribe();
    void client.invalidateQueries();
  });
}

/**
 * Mutation keys for the writes that must survive going offline.
 *
 * A paused write is stored without its function, so on restart React Query
 * needs a registered default to know how to finish it. The logging loop gets
 * this treatment, since it is the part someone does mid-session with no signal,
 * and so do profile settings, which show as changed the moment they're tapped.
 */
export const mk = {
  addSet: ['mutation', 'add-set'] as const,
  startWorkout: ['mutation', 'start-workout'] as const,
  endWorkout: ['mutation', 'end-workout'] as const,
  /** A set fixed or deleted mid-workout, from the workout screen. */
  updateSet: ['mutation', 'update-set'] as const,
  deleteSet: ['mutation', 'delete-set'] as const,
  /** A finished run, often saved right where the signal dropped. */
  saveRun: ['mutation', 'save-run'] as const,
  // The food diary: logged at the table or the counter, signal or not.
  logFood: ['mutation', 'log-food'] as const,
  updateEntry: ['mutation', 'update-entry'] as const,
  deleteEntry: ['mutation', 'delete-entry'] as const,
  addWater: ['mutation', 'add-water'] as const,
  deleteWater: ['mutation', 'delete-water'] as const,
  saveWeighIn: ['mutation', 'save-weigh-in'] as const,
  deleteWeighIn: ['mutation', 'delete-weigh-in'] as const,
  saveDiaryDay: ['mutation', 'save-diary-day'] as const,
  // Body measurements (0065), often taken at home or the gym with no signal.
  saveMeasurement: ['mutation', 'save-measurement'] as const,
  deleteMeasurement: ['mutation', 'delete-measurement'] as const,
  updateProfile: ['mutation', 'update-profile'] as const,
  /** A program session's exercises, written onto the workout it starts (behind the workout's start). */
  addSlots: ['mutation', 'add-slots'] as const,
  /** The program followed (migration 0064): started, moved on, paused, or stopped. */
  saveProgram: ['mutation', 'save-program'] as const,
  stopProgram: ['mutation', 'stop-program'] as const,
};

/**
 * Writes that must land in the order they were made. React Query replays a
 * paused queue all at once, so without a scope "log a food, then delete it"
 * done offline could bring the food back, or an older edit land over a newer
 * one. Writes sharing a scope run one at a time, oldest first. Each goes on
 * the hook and on its registered default, so a write replayed after a restart
 * keeps its place too.
 */
export const ms = {
  /**
   * Start, sets and finish. A finish or a set that overtakes its workout's
   * start finds nothing to update or attach to.
   */
  workout: { id: 'workout' },
  diary: { id: 'diary' },
  body: { id: 'body' },
  profile: { id: 'profile' },
  program: { id: 'program' },
} as const;

/** Central place for query keys so invalidation stays consistent. */
export const qk = {
  profile: ['profile'] as const,
  /** The daily step goal, kept on the phone (src/data/stepGoal.ts). */
  stepGoal: ['stepGoal'] as const,
  exercises: ['exercises'] as const,
  gyms: ['gyms'] as const,
  machines: ['machines'] as const,
  workouts: ['workouts'] as const,
  openWorkout: ['workouts', 'open'] as const,
  workout: (id: string) => ['workouts', id] as const,
  setsForWorkout: (id: string) => ['sets', 'workout', id] as const,
  exerciseHistory: (id: string) => ['sets', 'exercise', id] as const,
  exerciseProgress: (id: string) => ['sets', 'progress', id] as const,
  machineHistory: ['sets', 'machines'] as const,
  totals: ['stats', 'totals'] as const,
  prs: ['stats', 'prs'] as const,
  /** The main lifts' heaviest sets, for the Strength Score (src/data/strengthScore.ts). Under 'stats', so a finished, imported or edited workout refreshes it. */
  strengthSets: ['stats', 'strength-sets'] as const,
  workoutDates: ['stats', 'workout-dates'] as const,
  weeklyCoverage: (weekStart: string) => ['stats', 'coverage', weekStart] as const,
  /** A month's workouts, sets and earlier bests, for its recap. Under 'stats', so a finished or edited workout, or a set changed, refreshes it. */
  monthTraining: (month: string) => ['stats', 'month', month] as const,
  /** A month's activities, for its recap. Under 'activities', so logging one refreshes it. */
  monthActivities: (month: string) => ['activities', 'month', month] as const,
  planned: ['planned'] as const,
  /** The program followed (src/data/programs.ts). */
  program: ['program'] as const,
  /** Recent working sets of a program's lifts, for its starting weights. */
  programHistory: (programId: string) => ['sets', 'program', programId] as const,
  friendships: ['friendships'] as const,
  referrals: ['referrals'] as const,
  userSearch: ['user-search'] as const,
  friendStats: (userId: string) => ['friend-stats', userId] as const,
  friendPRs: (userId: string) => ['friend-prs', userId] as const,
  leaderboard: (period: string) => ['leaderboard', period] as const,
  templates: ['templates'] as const,
  template: (id: string) => ['templates', id] as const,
  workoutExercises: (workoutId: string) => ['workout-exercises', workoutId] as const,
  activities: ['activities'] as const,
  activityTotals: ['activities', 'totals'] as const,
  activityDates: ['activities', 'dates'] as const,
  restDays: ['rest-days'] as const,
  blockedUsers: ['blocked-users'] as const,
  workoutSummary: (workoutId: string) => ['workout-summary', workoutId] as const,
  feed: ['feed'] as const,
  /** Migration 0055: the photo on one of your workouts. */
  workoutPhoto: (workoutId: string) => ['workout-photo', workoutId] as const,
  badges: (userId: string) => ['badges', userId] as const,
  runs: ['runs'] as const,
  run: (id: string) => ['runs', id] as const,
  runHistory: ['runs', '__history'] as const,
  privacyZones: ['privacy-zones'] as const,
  savedRoutes: ['saved-routes'] as const,
  savedRoute: (id: string) => ['saved-routes', id] as const,
  runPreferences: ['run-preferences'] as const,
  // Under 'activities', so logging or deleting one refreshes it too.
  trophyTotals: ['activities', 'trophy-totals'] as const,
  proStatus: ['subscription', 'status'] as const,
  trialOffer: ['subscription', 'trial-offer'] as const,
  // Nutrition. Everything a diary write touches sits under 'diary', so one
  // invalidation refreshes the day, the history and the reports.
  diaryEntries: (day: string) => ['diary', 'entries', day] as const,
  diaryRange: (from: string, to: string) => ['diary', 'range', from, to] as const,
  foodHistory: ['diary', 'history'] as const,
  diaryDay: (day: string) => ['diary', 'day', day] as const,
  water: (day: string) => ['diary', 'water', day] as const,
  weighIns: ['weigh-ins'] as const,
  /** Migration 0065: your body measurements. */
  measurements: ['body', 'measurements'] as const,
  /** Migration 0065: your private progress photos, with links. Never written to the phone's cache. */
  progressPhotos: ['body', 'photos'] as const,
  // The AI coach (migration 0040). Everything under 'coach', so turning it
  // off or deleting the history clears it all at once.
  coachChat: ['coach', 'chat'] as const,
  coachQuota: ['coach', 'quota'] as const,
  coachNote: (workoutId: string) => ['coach', 'note', workoutId] as const,
  /** Whether the one free workout note is still there, without Pro (migration 0061). */
  coachFreeNote: ['coach', 'free-note'] as const,
  coachWeekly: (weekStart: string) => ['coach', 'weekly', weekStart] as const,
  /** The saved copy of a note or check-in, for its Report link. */
  coachSaved: (kind: 'workout_note' | 'weekly', key: string) => ['coach', 'saved', kind, key] as const,
  coachSavedAll: ['coach', 'saved'] as const,
  nutritionSettings: ['nutrition', 'settings'] as const,
  nutritionGoals: ['nutrition', 'goals'] as const,
  /** The adaptive goal's weekly check-ins (migration 0066). */
  calorieCheckins: ['nutrition', 'checkins'] as const,
  /** Days marked complete in a range, for the adaptive estimate. Under 'diary', so diary writes refresh it. */
  completedDays: (from: string, to: string) => ['diary', 'completed', from, to] as const,
  foodSearch: (query: string) => ['foods', 'search', query] as const,
  food: (id: string) => ['foods', id] as const,
  /** An Open Food Facts product, by its barcode. */
  offFood: (barcode: string) => ['foods', 'off', barcode] as const,
  /** Your foods first, then Open Food Facts, for a scanned code. */
  barcodeFood: (barcode: string) => ['foods', 'barcode', barcode] as const,
  myFoods: ['foods', 'mine'] as const,
  recipe: (id: string) => ['foods', 'recipe', id] as const,
  savedMeals: ['saved-meals'] as const,
  // Leagues (migration 0067). Everything about one league sits under its id, so
  // one invalidation refreshes its table, weeks, lineup and draft.
  leagues: ['leagues'] as const,
  league: (id: string) => ['leagues', id] as const,
  leagueWeek: (id: string, week: number) => ['leagues', id, 'week', week] as const,
  leagueLineup: (id: string, week: number) => ['leagues', id, 'lineup', week] as const,
  leagueDraft: (id: string) => ['leagues', id, 'draft'] as const,
  leaguePool: (id: string) => ['leagues', id, 'pool'] as const,
  leaguePreview: (idOrCode: string) => ['league-preview', idOrCode] as const,
};

/**
 * After a friendship starts or ends, everything that depends on who your friends
 * are. A friend's own stats aren't refetched, since nobody may be looking at
 * them, but they won't be served as fresh again.
 */
export function invalidateFriendData(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: qk.friendships });
  void client.invalidateQueries({ queryKey: qk.feed });
  void client.invalidateQueries({ queryKey: ['leaderboard'] });
  void client.invalidateQueries({ queryKey: ['friend-stats'], refetchType: 'none' });
  void client.invalidateQueries({ queryKey: ['friend-prs'], refetchType: 'none' });
}
