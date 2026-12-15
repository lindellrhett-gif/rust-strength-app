import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { allPages } from './workouts';
import { useTrainedDates } from './stats';
import {
  buildMonthlyRecap,
  compareMonths,
  monthBounds,
  monthsWithData,
  recapPromptHiddenKey,
  shiftMonth,
  type MonthChange,
  type MonthKey,
  type MonthlyRecap,
  type PriorBest,
  type RecapActivity,
  type RecapSet,
  type RecapWorkout,
} from '@/domain/monthlyRecap';
import { runDistanceM } from '@/domain/running/history';
import type { MuscleGroup } from '@/domain/stats';
import { localMidnight, toLocalDateString, todayLocal } from '@/lib/dates';
import { qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';

/** Workout ids per sets request, so the URL stays short. */
const IDS_PER_REQUEST = 100;

interface SetRowWithExercise {
  workout_id: string;
  exercise_id: string;
  weight: number;
  reps: number;
  e1rm: number;
  is_warmup: boolean;
  duration_seconds: number | null;
  is_bodyweight: boolean;
  assist_weight: number | null;
  added_weight: number | null;
  exercise: { name: string; muscle_group: MuscleGroup; load_type: string | null } | null;
}

interface MonthTraining {
  workouts: RecapWorkout[];
  sets: RecapSet[];
  /** Null when the server can't say (no migration 0063 yet): no records are claimed. */
  priorBests: PriorBest[] | null;
}

function isMissingColumn(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === '42703' || !!error.message?.includes('import_source'));
}

function isMissingFunction(error: { code?: string } | null): boolean {
  return !!error && (error.code === 'PGRST202' || error.code === '42883');
}

/** The month's finished workouts logged in the app, their sets, and each lift's bests from before. */
async function fetchMonthTraining(month: MonthKey): Promise<MonthTraining> {
  const { from, to } = monthBounds(month, localMidnight);

  // Imported workouts are left out here and again in the domain (migration
  // 0062). A server without 0062 has no import_source column and no imports.
  const workoutsQuery = (skipImported: boolean) => {
    let q = supabase
      .from('workouts')
      .select(skipImported ? 'id, started_at, ended_at, import_source' : 'id, started_at, ended_at')
      .gte('started_at', from.toISOString())
      .lt('started_at', to.toISOString())
      .not('ended_at', 'is', null);
    if (skipImported) q = q.is('import_source', null);
    return q.order('started_at').order('id');
  };
  let { data, error } = await workoutsQuery(true);
  if (isMissingColumn(error)) ({ data, error } = await workoutsQuery(false));
  if (error) throw error;
  const rows = (data ?? []) as unknown as {
    id: string;
    started_at: string;
    ended_at: string | null;
    import_source?: string | null;
  }[];
  const workouts: RecapWorkout[] = rows.map((w) => ({
    id: w.id,
    startedAt: w.started_at,
    endedAt: w.ended_at,
    importSource: w.import_source ?? null,
  }));

  const ids = workouts.map((w) => w.id);
  const setRows: SetRowWithExercise[] = [];
  for (let i = 0; i < ids.length; i += IDS_PER_REQUEST) {
    const chunk = ids.slice(i, i + IDS_PER_REQUEST);
    const page = await allPages<SetRowWithExercise>((start, end) =>
      supabase
        .from('sets')
        .select(
          'workout_id, exercise_id, weight, reps, e1rm, is_warmup, duration_seconds, is_bodyweight, ' +
            'assist_weight, added_weight, exercise:exercises(name, muscle_group, load_type)',
        )
        .in('workout_id', chunk)
        .order('id')
        .range(start, end) as unknown as PromiseLike<{ data: SetRowWithExercise[] | null; error: unknown }>,
    );
    setRows.push(...page);
  }
  const sets: RecapSet[] = setRows.map((s) => ({
    workoutId: s.workout_id,
    exerciseId: s.exercise_id,
    exerciseName: s.exercise?.name ?? 'Exercise',
    muscleGroup: s.exercise?.muscle_group ?? null,
    weight: s.weight,
    reps: s.reps,
    e1rm: s.e1rm,
    isWarmup: s.is_warmup,
    durationSeconds: s.duration_seconds,
    // As the server decides it for friends (private.reveals_bodyweight, 0037).
    revealsBodyweight:
      s.is_bodyweight ||
      s.assist_weight != null ||
      s.added_weight != null ||
      s.exercise?.load_type === 'bodyweight' ||
      s.exercise?.load_type === 'assisted',
  }));

  const exerciseIds = [...new Set(sets.filter((s) => !s.isWarmup).map((s) => s.exerciseId))];
  let priorBests: PriorBest[] | null = [];
  if (exerciseIds.length > 0) {
    const bests = await supabase.rpc('rpc_bests_before', {
      p_before: from.toISOString(),
      p_exercise_ids: exerciseIds,
      // An imported session dated inside the month counts against it too.
      p_imported_before: to.toISOString(),
    });
    if (isMissingFunction(bests.error)) priorBests = null;
    else if (bests.error) throw bests.error;
    else {
      priorBests = (bests.data ?? []).map((b) => ({
        exerciseId: b.exercise_id,
        bestWeight: b.best_weight == null ? null : Number(b.best_weight),
        bestE1rm: b.best_e1rm == null ? null : Number(b.best_e1rm),
      }));
    }
  }

  return { workouts, sets, priorBests };
}

async function fetchMonthActivities(month: MonthKey): Promise<RecapActivity[]> {
  const { from, to } = monthBounds(month, localMidnight);
  const { data, error } = await supabase
    .from('activities')
    .select('kind, performed_at, duration_seconds, distance, distance_unit, runs(distance_m)')
    .gte('performed_at', from.toISOString())
    .lt('performed_at', to.toISOString())
    .order('performed_at');
  if (error) throw error;
  type Row = {
    kind: string;
    performed_at: string;
    duration_seconds: number | null;
    distance: number | null;
    distance_unit: string | null;
    runs: { distance_m: number } | { distance_m: number }[] | null;
  };
  return ((data ?? []) as unknown as Row[]).map((a) => {
    // One detail row per run; older PostgREST versions return it as a list.
    const runs = Array.isArray(a.runs) ? (a.runs[0] ?? null) : a.runs;
    return {
      kind: a.kind,
      performedAt: a.performed_at,
      durationSeconds: a.duration_seconds,
      distanceM: a.kind === 'run' ? runDistanceM({ distance: a.distance, distance_unit: a.distance_unit, runs }) : null,
    };
  });
}

function useMonthTraining(month: MonthKey | null) {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.monthTraining(month ?? 'none'),
    enabled: !!userId && !!month,
    queryFn: () => fetchMonthTraining(month!),
  });
}

function useMonthActivities(month: MonthKey | null) {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.monthActivities(month ?? 'none'),
    enabled: !!userId && !!month,
    queryFn: () => fetchMonthActivities(month!),
  });
}

function recapOf(
  month: MonthKey,
  training: MonthTraining | undefined,
  activities: RecapActivity[] | undefined,
): MonthlyRecap | null {
  if (!training || !activities) return null;
  return buildMonthlyRecap({ month, ...training, activities, dateOf: toLocalDateString });
}

export interface MonthlyRecapResult {
  recap: MonthlyRecap | null;
  /** Against the month before; nothing to compare if that month couldn't be read. */
  change: MonthChange;
  /** Until both months have answered, so a card is never made without its change line. */
  isLoading: boolean;
  error: Error | null;
  refetch: () => Promise<unknown>;
}

/** A month's recap, in the phone's time zone, with the change from the month before. */
export function useMonthlyRecap(month: MonthKey): MonthlyRecapResult {
  const before = shiftMonth(month, -1);
  const training = useMonthTraining(month);
  const activities = useMonthActivities(month);
  const prevTraining = useMonthTraining(before);
  const prevActivities = useMonthActivities(before);

  const recap = useMemo(() => recapOf(month, training.data, activities.data), [month, training.data, activities.data]);
  const previous = useMemo(
    () => recapOf(before, prevTraining.data, prevActivities.data),
    [before, prevTraining.data, prevActivities.data],
  );
  // A month still going isn't compared with a whole one: three days into
  // December would read as a collapse.
  const inProgress = month >= todayLocal().slice(0, 7);
  const change = useMemo(
    () => (recap && !inProgress ? compareMonths(recap, previous) : { workouts: null, volume: null }),
    [recap, previous, inProgress],
  );

  const { refetch: r1 } = training;
  const { refetch: r2 } = activities;
  const { refetch: r3 } = prevTraining;
  const { refetch: r4 } = prevActivities;
  const refetch = useCallback(() => Promise.allSettled([r1(), r2(), r3(), r4()]), [r1, r2, r3, r4]);

  return {
    recap,
    change,
    isLoading: training.isLoading || activities.isLoading || prevTraining.isLoading || prevActivities.isLoading,
    error: (training.error ?? activities.error) as Error | null,
    refetch,
  };
}

/**
 * The months with anything trained in them, newest first, up to this one:
 * workouts logged in the app and activities, as the streak counts them.
 */
export function useRecapMonths(): { months: MonthKey[] | undefined; isLoading: boolean } {
  const dates = useTrainedDates();
  const latest = todayLocal().slice(0, 7);
  const months = useMemo(() => (dates.data ? monthsWithData(dates.data, latest) : undefined), [dates.data, latest]);
  return { months, isLoading: dates.isLoading };
}

/**
 * Whether this account hid Today's recap card for `month` on this phone;
 * null until storage answers (as GettingStartedCard's).
 */
export function useRecapPromptHidden(userId: string | null, month: MonthKey | null): [boolean | null, () => void] {
  const key = userId && month ? recapPromptHiddenKey(userId, month) : null;
  // Tagged with the key it was read for, so another account's or month's answer is never used.
  const [state, setState] = useState<{ key: string; hidden: boolean } | null>(null);
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    AsyncStorage.getItem(key)
      .then((v) => {
        if (!cancelled) setState({ key, hidden: v === 'true' });
      })
      .catch(() => {
        if (!cancelled) setState({ key, hidden: false });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);
  const hide = useCallback(() => {
    if (!key) return;
    setState({ key, hidden: true });
    AsyncStorage.setItem(key, 'true').catch(() => {});
  }, [key]);
  return [state && state.key === key ? state.hidden : null, hide];
}
