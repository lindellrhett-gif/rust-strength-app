import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { toLocalDateString } from '@/lib/dates';
import type { MuscleGroup } from '@/lib/database.types';
import { useAuth } from '@/providers/AuthProvider';

export interface AllTimeTotals {
  volume: number;
  totalReps: number;
  totalSets: number;
  totalWorkouts: number;
  /** Total time spent training, across all finished workouts. */
  totalSeconds: number;
  /**
   * The same, without imported workouts: what XP, level and trophies count
   * (migration 0062). Equal to the totals on a server without it.
   */
  earned: Omit<AllTimeTotals, 'earned'>;
}

export function useAllTimeTotals() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.totals,
    enabled: !!userId,
    queryFn: async (): Promise<AllTimeTotals> => {
      const { data, error } = await supabase
        .from('v_all_time_totals')
        .select('*')
        .eq('user_id', userId!)
        .maybeSingle();
      if (error) throw error;
      const all = {
        volume: data?.volume ?? 0,
        totalReps: data?.total_reps ?? 0,
        totalSets: data?.total_sets ?? 0,
        totalWorkouts: data?.total_workouts ?? 0,
        totalSeconds: data?.total_seconds ?? 0,
      };
      return {
        ...all,
        earned: {
          volume: data?.earned_volume ?? all.volume,
          totalReps: data?.earned_reps ?? all.totalReps,
          totalSets: data?.earned_sets ?? all.totalSets,
          totalWorkouts: data?.earned_workouts ?? all.totalWorkouts,
          totalSeconds: data?.earned_seconds ?? all.totalSeconds,
        },
      };
    },
  });
}

export interface ExercisePR {
  exerciseId: string;
  exerciseName: string;
  muscleGroup: MuscleGroup;
  bestE1rm: number;
  bestWeight: number;
  bestReps: number;
  /**
   * Bests from workouts logged in the app, leaving imports out: what XP and
   * trophies count (migration 0062). Null for an exercise done only in
   * imported workouts; the plain bests on a server without 0062.
   */
  earned: { bestE1rm: number; bestWeight: number; bestReps: number } | null;
}

export function useExercisePRs() {
  return useQuery({
    queryKey: qk.prs,
    queryFn: async (): Promise<ExercisePR[]> => {
      const { data, error } = await supabase
        .from('v_exercise_prs')
        .select('*')
        .order('best_e1rm', { ascending: false });
      if (error) throw error;
      return (data ?? [])
        .filter((r) => r.exercise_id != null)
        .map((r) => ({
          exerciseId: r.exercise_id!,
          exerciseName: r.exercise_name ?? 'Exercise',
          muscleGroup: (r.muscle_group ?? 'core') as MuscleGroup,
          bestE1rm: r.best_e1rm ?? 0,
          bestWeight: r.best_weight ?? 0,
          bestReps: r.best_reps ?? 0,
          earned:
            r.earned_best_e1rm === undefined
              ? { bestE1rm: r.best_e1rm ?? 0, bestWeight: r.best_weight ?? 0, bestReps: r.best_reps ?? 0 }
              : r.earned_best_e1rm == null && r.earned_best_weight == null
                ? null
                : {
                    bestE1rm: r.earned_best_e1rm ?? 0,
                    bestWeight: r.earned_best_weight ?? 0,
                    bestReps: r.earned_best_reps ?? 0,
                  },
        }));
    },
  });
}

/**
 * Local calendar dates on which a workout was completed — feeds streak math.
 * Imported workouts don't count (migration 0062): a streak is kept in the
 * app. All columns are asked for, so this still works on a server that has
 * no import_source yet.
 */
export function useWorkoutDates() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.workoutDates,
    enabled: !!userId,
    queryFn: async (): Promise<string[]> => {
      // Imported workouts are history, not training done in the app, so the
      // streak leaves them out (as the server's streak_stats does). Filtered
      // on the server so years of imports can't crowd recent days out of
      // the response, newest first for the same reason.
      const query = (skipImported: boolean) => {
        let q = supabase.from('workouts').select('started_at').not('ended_at', 'is', null);
        if (skipImported) q = q.is('import_source', null);
        return q.order('started_at', { ascending: false });
      };
      let { data, error } = await query(true);
      // A server without migration 0062 has no import_source column, and so
      // no imported workouts either.
      if (error && (error.code === '42703' || error.message?.includes('import_source'))) {
        ({ data, error } = await query(false));
      }
      if (error) throw error;
      return (data ?? []).map((w) => toLocalDateString(w.started_at));
    },
  });
}

/** Local dates with any activity logged: runs, sports, walks. */
export function useActivityDates() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.activityDates,
    enabled: !!userId,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase.from('activities').select('performed_at').eq('user_id', userId!);
      if (error) throw error;
      return (data ?? []).map((a) => toLocalDateString(a.performed_at));
    },
  });
}

/**
 * Every day you trained: a finished workout or any activity, runs included.
 * The streak, best streak, consistency and the streak trophy all count from
 * this. (Before running was added only workouts counted; the server's
 * streak_stats changes to match in migration 0020, applied at release.)
 */
export function useTrainedDates() {
  const workouts = useWorkoutDates();
  const activities = useActivityDates();
  const data = useMemo(
    () => (workouts.data && activities.data ? [...workouts.data, ...activities.data] : undefined),
    [workouts.data, activities.data],
  );
  return {
    data,
    isLoading: workouts.isLoading || activities.isLoading,
    isRefetching: workouts.isRefetching || activities.isRefetching,
    refetch: () => Promise.allSettled([workouts.refetch(), activities.refetch()]),
  };
}

export function useWeeklyCoverage(weekStartDate: string) {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.weeklyCoverage(weekStartDate),
    enabled: !!userId,
    queryFn: async (): Promise<Partial<Record<MuscleGroup, number>>> => {
      const { data, error } = await supabase.rpc('rpc_weekly_coverage', {
        week_start: weekStartDate,
      });
      if (error) throw error;
      const out: Partial<Record<MuscleGroup, number>> = {};
      for (const row of data ?? []) out[row.muscle_group] = Number(row.set_count);
      return out;
    },
  });
}


/**
 * The bests that earn XP and trophies: imported workouts left out, and an
 * exercise done only in them dropped. A record cached by an older build has
 * no `earned` at all and counts as it is, as it did then.
 */
export function earnedPRs(prs: ExercisePR[] | undefined): ExercisePR[] | undefined {
  return prs?.flatMap((pr) => {
    const earned = pr.earned as ExercisePR['earned'] | undefined;
    if (earned === undefined) return [pr];
    if (earned === null) return [];
    return [{ ...pr, bestE1rm: earned.bestE1rm, bestWeight: earned.bestWeight, bestReps: earned.bestReps }];
  });
}

/** Best weight per exercise, keyed by lowercased name — feeds lift trophies. */
export function bestWeightMap(prs: ExercisePR[] | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const pr of prs ?? []) {
    const key = pr.exerciseName.toLowerCase();
    out[key] = Math.max(out[key] ?? 0, pr.bestWeight);
  }
  return out;
}

/** Best reps in one set per exercise — feeds calisthenics trophies. */
export function bestRepsMap(prs: ExercisePR[] | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const pr of prs ?? []) {
    const key = pr.exerciseName.toLowerCase();
    out[key] = Math.max(out[key] ?? 0, pr.bestReps);
  }
  return out;
}

/**
 * Best estimated 1RM per exercise — the input to the XP "personal records"
 * source. Keyed by name and reduced with max, because two exercise rows can
 * share a name (one from the shared library, one the user made).
 */
export function bestE1rmMap(prs: ExercisePR[] | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const pr of prs ?? []) {
    const key = pr.exerciseName.toLowerCase();
    out[key] = Math.max(out[key] ?? 0, pr.bestE1rm);
  }
  return out;
}
