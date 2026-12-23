import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { Alert } from 'react-native';

import { mk, ms, qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { toLocalDateString } from '@/lib/dates';
import { newId } from '@/lib/ids';
import type { MuscleGroup, Profile, SetRow } from '@/lib/database.types';
import { e1rmFromSet, type LoggedSet } from '@/domain/recommender';
import type { SessionSet } from '@/domain/lastSession';
import type { MachineSet } from '@/domain/machines';
import type { ProgressSet } from '@/domain/progress';
import { RECENT_EXERCISE_COUNT, recentExerciseIds } from '@/domain/recentExercises';
import { deleteSetRow, insertSetRow, updateSetRow, type SetUpdate } from './mutationDefaults';
import { useAuth } from '@/providers/AuthProvider';

export interface SetWithRefs extends SetRow {
  exercise: { name: string; muscle_group: MuscleGroup } | null;
  machine: { label: string; increment: number } | null;
}

/** The exercise picker's Recent list (useRecentExerciseIds). */
const RECENT_EXERCISES_KEY = ['sets', 'recent-exercises'] as const;

const SELECT_WITH_REFS =
  '*, exercise:exercises(name, muscle_group), machine:machines(label, increment)';

export function useSetsForWorkout(workoutId: string | undefined) {
  return useQuery({
    queryKey: qk.setsForWorkout(workoutId ?? 'none'),
    enabled: !!workoutId,
    queryFn: async (): Promise<SetWithRefs[]> => {
      const { data, error } = await supabase
        .from('sets')
        .select(SELECT_WITH_REFS)
        .eq('workout_id', workoutId!)
        .order('order_index');
      if (error) throw error;
      return (data ?? []) as unknown as SetWithRefs[];
    },
  });
}

/**
 * Every working set of one exercise, oldest first — feeds the progress chart.
 *
 * Separate from `useExerciseHistory`, which is capped at the last 20 sets
 * because that is all the recommender looks at. A chart wants the whole story,
 * so this asks for far more and drops warmups, which would drag the line down
 * without meaning anything.
 */
export function useExerciseProgress(exerciseId: string | undefined) {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.exerciseProgress(exerciseId ?? 'none'),
    enabled: !!exerciseId && !!userId,
    queryFn: async (): Promise<ProgressSet[]> => {
      const { data, error } = await supabase
        .from('sets')
        .select('weight, reps, e1rm, performed_at')
        .eq('exercise_id', exerciseId!)
        .eq('is_warmup', false)
        // Newest first under the cap, then flipped: an imported history can
        // run past the limit, and the chart should keep the recent end.
        .order('performed_at', { ascending: false })
        .limit(2000);
      if (error) throw error;
      return (data ?? []).reverse().map((s) => ({
        // Grouped by the user's own calendar day, so a late-night session
        // counts as the day they trained rather than the UTC day after.
        date: toLocalDateString(s.performed_at),
        weight: s.weight,
        reps: s.reps,
        e1rm: s.e1rm,
      }));
    },
  });
}

/** A set from an exercise's history: what the recommenders and "last time" read. */
export type HistorySet = LoggedSet & SessionSet;

/** Recent sets for one exercise (any workout) — feeds the recommender. */
export function useExerciseHistory(exerciseId: string | undefined) {
  return useQuery({
    queryKey: qk.exerciseHistory(exerciseId ?? 'none'),
    enabled: !!exerciseId,
    queryFn: async (): Promise<HistorySet[]> => {
      const { data, error } = await supabase
        .from('sets')
        .select(
          'workout_id, weight, reps, rpe, is_warmup, is_bodyweight, machine_id, performed_at, assist_weight, added_weight, duration_seconds',
        )
        .eq('exercise_id', exerciseId!)
        .order('performed_at', { ascending: false })
        // Enough to span several machines; the recommender itself reads only
        // the last few sets on the machine in use.
        .limit(200);
      if (error) throw error;
      return (data ?? []).map((s) => ({
        workoutId: s.workout_id,
        weight: s.weight,
        reps: s.reps,
        rpe: s.rpe,
        isWarmup: s.is_warmup,
        isBodyweight: s.is_bodyweight,
        machineId: s.machine_id,
        performedAt: s.performed_at,
        assistWeight: s.assist_weight,
        addedWeight: s.added_weight,
        durationSeconds: s.duration_seconds,
      }));
    },
  });
}

/**
 * Working sets on any machine, across every exercise: what the app learns
 * machine-to-machine conversions from. Assisted sets and holds are left out;
 * their weight is not a reading off the stack.
 */
export function useMachineSetHistory() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.machineHistory,
    enabled: !!userId,
    queryFn: async (): Promise<MachineSet[]> => {
      const { data, error } = await supabase
        .from('sets')
        .select('exercise_id, workout_id, machine_id, weight, reps, rpe, performed_at')
        .not('machine_id', 'is', null)
        .eq('is_warmup', false)
        .is('assist_weight', null)
        .is('duration_seconds', null)
        .order('performed_at', { ascending: false })
        .limit(1500);
      if (error) throw error;
      return (data ?? [])
        .filter((s) => s.machine_id != null)
        .map((s) => ({
          exerciseId: s.exercise_id,
          workoutId: s.workout_id,
          machineId: s.machine_id!,
          weight: s.weight,
          reps: s.reps,
          rpe: s.rpe,
          performedAt: s.performed_at,
        }));
    },
  });
}

export interface AddSetInput {
  workoutId: string;
  exerciseId: string;
  machineId: string | null;
  weight: number;
  reps: number;
  rpe: number | null;
  isWarmup: boolean;
  isBodyweight: boolean;
  /** Assisted exercises: the assistance entered. `weight` is bodyweight minus this. */
  assistWeight?: number | null;
  /** Bodyweight exercises: weight added on top. `weight` is bodyweight plus this. */
  addedWeight?: number | null;
  /** Timed exercises: the hold, in seconds. Such a set is stored as one rep. */
  durationSeconds?: number | null;
  targetRepLow: number;
  targetRepHigh: number;
  orderIndex: number;
}

/**
 * Log a set.
 *
 * Returns `add`, which is deliberately synchronous. Waiting on the network here
 * would mean that in a gym with no signal the Save button spins forever: an
 * offline write is *paused*, not failed, so the promise never settles. Instead
 * the set is written straight into the cache, the screen moves on, and the row
 * reaches the server whenever there is a connection — later in the session, or
 * after the app has been killed and reopened.
 */
export function useAddSet() {
  const { userId } = useAuth();
  const client = useQueryClient();

  const mutation = useMutation({
    mutationKey: mk.addSet,
    mutationFn: insertSetRow,
    scope: ms.workout,
    onSettled: (_data, _error, row) => {
      refreshWorkoutSets(client, row.workout_id);
      client.invalidateQueries({ queryKey: RECENT_EXERCISES_KEY });
      client.invalidateQueries({ queryKey: qk.exerciseHistory(row.exercise_id) });
      client.invalidateQueries({ queryKey: qk.exerciseProgress(row.exercise_id) });
      client.invalidateQueries({ queryKey: qk.machineHistory });
      client.invalidateQueries({ queryKey: qk.totals });
      client.invalidateQueries({ queryKey: qk.prs });
      client.invalidateQueries({ queryKey: qk.strengthSets });
      client.invalidateQueries({ queryKey: ['stats', 'coverage'] });
      // A set added to a past workout changes its month's recap.
      client.invalidateQueries({ queryKey: ['stats', 'month'] });
    },
  });

  const add = useCallback(
    (input: AddSetInput): SetRow => {
      const e1rm = input.isWarmup
        ? 0
        : Math.round(
            e1rmFromSet({ weight: input.weight, reps: input.reps, rpe: input.rpe }) * 10,
          ) / 10;

      const now = new Date().toISOString();
      // The unit the weights were entered in, if the profile is loaded: a set
      // queued here and sent after the unit was switched on another phone is
      // converted on the server instead of being read in the new unit.
      const enteredUnit = client.getQueryData<Profile>(qk.profile)?.unit ?? null;
      const row: SetRow = {
        // Generated here so the set can be queued behind a workout that has not
        // reached the server yet, and so a replay cannot duplicate it.
        id: newId(),
        user_id: userId!,
        workout_id: input.workoutId,
        exercise_id: input.exerciseId,
        machine_id: input.machineId,
        weight: input.weight,
        reps: input.reps,
        rpe: input.rpe,
        is_warmup: input.isWarmup,
        is_bodyweight: input.isBodyweight,
        assist_weight: input.assistWeight ?? null,
        added_weight: input.addedWeight ?? null,
        duration_seconds: input.durationSeconds ?? null,
        target_rep_low: input.targetRepLow,
        target_rep_high: input.targetRepHigh,
        e1rm,
        order_index: input.orderIndex,
        performed_at: now,
        created_at: now,
        entered_unit: enteredUnit,
      };

      // Show it immediately, with the exercise and machine names the workout
      // screen renders, looked up from caches the picker already filled.
      const exercise =
        client
          .getQueryData<{ id: string; name: string; muscle_group: MuscleGroup }[]>(qk.exercises)
          ?.find((e) => e.id === input.exerciseId) ?? null;
      const machine =
        client
          .getQueryData<{ id: string; label: string; increment: number }[]>(qk.machines)
          ?.find((m) => m.id === input.machineId) ?? null;

      // Straight to the top of the exercise picker's Recent list, signal or not.
      client.setQueryData<string[]>(RECENT_EXERCISES_KEY, (ids) =>
        ids ? [input.exerciseId, ...ids.filter((id) => id !== input.exerciseId)].slice(0, RECENT_EXERCISE_COUNT) : ids,
      );

      client.setQueryData<SetWithRefs[]>(qk.setsForWorkout(input.workoutId), (current) => [
        ...(current ?? []),
        {
          ...row,
          exercise: exercise ? { name: exercise.name, muscle_group: exercise.muscle_group } : null,
          machine: machine ? { label: machine.label, increment: machine.increment } : null,
        },
      ]);

      mutation.mutate(row);
      return row;
    },
    [userId, client, mutation],
  );

  return { add, isPending: mutation.isPending, error: mutation.error };
}

/**
 * A fix or delete the server refused (a dropped connection waits and tries
 * again instead). The set goes back to how it was on the next refetch.
 */
function notSaved(title: string, e: unknown) {
  Alert.alert(title, e instanceof Error && e.message ? e.message : 'Please try again.');
}

/** The set writes that change a workout's list of sets. */
const SET_WRITES = [mk.addSet, mk.updateSet, mk.deleteSet];

/**
 * Refetch a workout's sets once the last queued set write has landed. Called
 * from a write's onSettled, where that write still counts as running. An
 * earlier refetch would bring back a set deleted on the phone, or a set's old
 * numbers, until the delete or the fix behind it reaches the server.
 */
function refreshWorkoutSets(client: QueryClient, workoutId: string) {
  const running = SET_WRITES.reduce(
    (n, key) =>
      n +
      client.isMutating({
        mutationKey: key,
        // Only this workout's writes hold its refetch back. One from before
        // writes named their workout counts too, to be safe.
        predicate: (m) => {
          const v = m.state.variables as { workout_id?: string; workoutId?: string } | undefined;
          const id = v?.workout_id ?? v?.workoutId;
          return id == null || id === workoutId;
        },
      }),
    0,
  );
  if (running <= 1) client.invalidateQueries({ queryKey: qk.setsForWorkout(workoutId) });
}

/** What changes after a set is fixed or deleted. */
function refreshAfterSetChange(client: QueryClient, workoutId: string, exerciseId?: string) {
  refreshWorkoutSets(client, workoutId);
  client.invalidateQueries({ queryKey: RECENT_EXERCISES_KEY });
  if (exerciseId) {
    client.invalidateQueries({ queryKey: qk.exerciseHistory(exerciseId) });
    client.invalidateQueries({ queryKey: qk.exerciseProgress(exerciseId) });
  } else {
    client.invalidateQueries({ queryKey: ['sets', 'exercise'] });
    client.invalidateQueries({ queryKey: ['sets', 'progress'] });
  }
  client.invalidateQueries({ queryKey: qk.machineHistory });
  client.invalidateQueries({ queryKey: qk.totals });
  client.invalidateQueries({ queryKey: qk.prs });
  // A typo fixed or deleted comes back into, or out of, the score.
  client.invalidateQueries({ queryKey: qk.strengthSets });
  client.invalidateQueries({ queryKey: ['stats', 'coverage'] });
  client.invalidateQueries({ queryKey: ['stats', 'month'] });
}

/**
 * Delete a set from the workout screen. Gone from the screen at once and
 * queued like the insert (ms.workout), so it works with no signal, and a set
 * deleted before it reached the server is deleted after it does.
 */
export function useDeleteSet(workoutId: string) {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationKey: mk.deleteSet,
    mutationFn: deleteSetRow,
    scope: ms.workout,
    onError: (e) => notSaved('Couldn’t delete that set', e),
    onSettled: (_data, _error, vars) => refreshAfterSetChange(client, workoutId, vars.exerciseId),
  });
  const remove = useCallback(
    (set: { id: string; exercise_id: string }) => {
      // A refetch already on its way would put the set back.
      void client.cancelQueries({ queryKey: qk.setsForWorkout(workoutId) });
      client.setQueryData<SetWithRefs[]>(qk.setsForWorkout(workoutId), (current) =>
        current?.filter((s) => s.id !== set.id),
      );
      mutation.mutate({ id: set.id, exerciseId: set.exercise_id, workoutId });
    },
    [client, mutation, workoutId],
  );
  return { remove };
}

/**
 * Fix a set's numbers from the workout screen, mid-session. Shown at once and
 * queued behind the set's insert, so it works with no signal.
 * `entered_unit` stamps the weights with the unit they were typed in, as the
 * insert does (migration 0053).
 */
export function useUpdateSet(workoutId: string) {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationKey: mk.updateSet,
    mutationFn: updateSetRow,
    scope: ms.workout,
    onError: (e) => notSaved('Couldn’t save that change', e),
    onSettled: (_data, _error, vars) => refreshAfterSetChange(client, workoutId, vars.exerciseId),
  });
  const update = useCallback(
    (set: { id: string; exercise_id: string }, patch: SetUpdate) => {
      void client.cancelQueries({ queryKey: qk.setsForWorkout(workoutId) });
      const enteredUnit = client.getQueryData<Profile>(qk.profile)?.unit ?? null;
      const { entered_unit: _ignored, ...shown } = patch;
      client.setQueryData<SetWithRefs[]>(qk.setsForWorkout(workoutId), (current) =>
        current?.map((s) => (s.id === set.id ? { ...s, ...shown } : s)),
      );
      mutation.mutate({
        id: set.id,
        exerciseId: set.exercise_id,
        workoutId,
        patch: { ...patch, entered_unit: enteredUnit },
      });
    },
    [client, mutation, workoutId],
  );
  return { update };
}

/**
 * The exercises logged most recently, newest first, for the top of the
 * exercise picker (src/domain/recentExercises.ts). Warmups count: a movement
 * done only as a warmup is still one this person does.
 */
export function useRecentExerciseIds() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: RECENT_EXERCISES_KEY,
    enabled: !!userId,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase
        .from('sets')
        .select('exercise_id')
        .order('performed_at', { ascending: false })
        .limit(300);
      if (error) throw error;
      return recentExerciseIds(data ?? []);
    },
  });
}

/**
 * Recent working sets across ALL exercises, bucketed by exercise id.
 * The workout generator needs history for many movements at once; fetching
 * per-exercise would mean dozens of round trips.
 */
export function useRecentHistoryByExercise(limit = 400) {
  const { userId } = useAuth();
  return useQuery({
    queryKey: ['sets', 'recent-by-exercise', limit],
    enabled: !!userId,
    queryFn: async (): Promise<Record<string, LoggedSet[]>> => {
      const { data, error } = await supabase
        .from('sets')
        .select('exercise_id, weight, reps, rpe, is_warmup, machine_id, performed_at')
        .eq('is_warmup', false)
        .order('performed_at', { ascending: false })
        .limit(limit);
      if (error) throw error;

      const out: Record<string, LoggedSet[]> = {};
      for (const s of data ?? []) {
        const list = out[s.exercise_id] ?? (out[s.exercise_id] = []);
        list.push({
          weight: s.weight,
          reps: s.reps,
          rpe: s.rpe,
          isWarmup: s.is_warmup,
          machineId: s.machine_id,
          performedAt: s.performed_at,
        });
      }
      return out;
    },
  });
}
