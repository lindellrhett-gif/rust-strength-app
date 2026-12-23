import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { Alert } from 'react-native';

import { mk, ms, qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { newId } from '@/lib/ids';
import { toLocalDateString } from '@/lib/dates';
import type { Exercise, Json, Profile, Workout } from '@/lib/database.types';
import { programById, type Program } from '@/domain/programs/library';
import {
  nextSessionPlan,
  planHeading,
  programExerciseIds,
  rowFromState,
  START_HISTORY_DAYS,
  stateFromRow,
  stateInUnit,
  type ProgramRow,
  type ProgramState,
} from '@/domain/programs/plan';
import { advanceProgram, type LiftResult, type ProgramLoggedSet } from '@/domain/programs/progression';
import type { LoggedSet, ProgramTarget } from '@/domain/recommender';
import type { PlannedSlot } from '@/domain/templates';
import { useAuth } from '@/providers/AuthProvider';

import { useExercises } from './exercises';
import {
  insertWorkoutSlotRows,
  saveProgramRow,
  stopProgramRow,
  type ProgramRowInsert,
  type WorkoutSlotInsert,
} from './mutationDefaults';
import { useProfile } from './profile';
import type { SetWithRefs } from './sets';
import { useStartWorkout } from './workouts';

/**
 * The program followed (migration 0064, src/domain/programs).
 *
 * Every change is worked out on the phone and saved as the whole row, from
 * the offline queue: starting a program, starting its next session,
 * finishing one (which moves the weights on), pausing and stopping all work
 * with no signal, and land in order once it's back. The cached state is
 * changed at once, so Today and the set screen follow it straight away.
 */

/**
 * A program write the server refused, after its retries (a dropped
 * connection waits instead). The program goes back to what the server has.
 */
function notSaved(title: string, e: unknown) {
  // Supabase's errors are plain objects with a message, not Errors.
  const err = (e && typeof e === 'object' ? e : {}) as { code?: string; message?: unknown };
  const message = typeof err.message === 'string' && err.message ? err.message : 'Please try again.';
  Alert.alert(
    title,
    isMissingTable(err) ? 'Programs aren’t available on the server yet. Please try again after the next update.' : message,
  );
}

/** PostgREST and Postgres for "no such table": the server doesn't have 0064 yet. */
function isMissingTable(error: { code?: string }): boolean {
  return error.code === 'PGRST205' || error.code === '42P01';
}

/**
 * The newest program write still waiting to be sent, as the state it
 * leaves: undefined when there is none. A read never shows an older state
 * than one already saved on this phone.
 */
function queuedProgram(client: QueryClient): ProgramState | null | undefined {
  const writes = client
    .getMutationCache()
    .getAll()
    .filter(
      (m) =>
        m.state.status === 'pending' &&
        (m.options.mutationKey?.[1] === mk.saveProgram[1] || m.options.mutationKey?.[1] === mk.stopProgram[1]),
    )
    .sort((a, b) => a.mutationId - b.mutationId);
  const newest = writes[writes.length - 1];
  if (!newest) return undefined;
  if (newest.options.mutationKey?.[1] === mk.stopProgram[1]) return null;
  return stateFromRow(newest.state.variables as ProgramRow);
}

/** The program followed, in the profile's unit, or null for none. */
export function useProgram() {
  const { userId } = useAuth();
  const client = useQueryClient();
  const profile = useProfile();
  const query = useQuery({
    queryKey: qk.program,
    enabled: !!userId,
    queryFn: async (): Promise<ProgramState | null> => {
      const queued = queuedProgram(client);
      if (queued !== undefined) return queued;
      const { data, error } = await supabase.from('user_programs').select('*').eq('user_id', userId!).maybeSingle();
      if (error) {
        if (isMissingTable(error)) return null;
        throw error;
      }
      return stateFromRow(data as ProgramRow | null);
    },
  });
  const unit = profile.data?.unit;
  const state = useMemo(
    () => (query.data && unit ? stateInUnit(query.data, unit) : (query.data ?? null)),
    [query.data, unit],
  );
  const program = state ? programById(state.programId) : null;
  return {
    state: program ? state : null,
    program,
    isLoading: query.isLoading,
    refetch: query.refetch,
  };
}

/** Saves a whole new state: cached at once, sent when it can be. */
export function useSaveProgram() {
  const { userId } = useAuth();
  const client = useQueryClient();
  // Its onSettled is the registered one (mutationDefaults.ts), which reads the
  // row back: a save the server refused shows as it really is, and says so.
  const mutation = useMutation({
    mutationKey: mk.saveProgram,
    mutationFn: saveProgramRow,
    scope: ms.program,
    onError: (e) => notSaved('Couldn’t save your program', e),
  });
  const { mutate } = mutation;
  return useCallback(
    (state: ProgramState) => {
      if (!userId) return;
      // A read already on its way would land over this with the older row.
      void client.cancelQueries({ queryKey: qk.program });
      client.setQueryData<ProgramState | null>(qk.program, state);
      const row = rowFromState(userId, state);
      mutate({ ...row, targets: row.targets as unknown as Json } satisfies ProgramRowInsert);
    },
    [userId, client, mutate],
  );
}

/** Stops following the program. Logged workouts aren't touched. */
export function useStopProgram() {
  const { userId } = useAuth();
  const client = useQueryClient();
  const mutation = useMutation({
    mutationKey: mk.stopProgram,
    mutationFn: stopProgramRow,
    scope: ms.program,
    onError: (e) => notSaved('Couldn’t stop your program', e),
  });
  const { mutate } = mutation;
  return useCallback(() => {
    if (!userId) return;
    void client.cancelQueries({ queryKey: qk.program });
    client.setQueryData<ProgramState | null>(qk.program, null);
    mutate({ userId });
  }, [userId, client, mutate]);
}

/** Each of the program's exercises' ids in the catalog, by key. */
export function useProgramExerciseIds(program: Program | null): Record<string, string> | null {
  const exercises = useExercises();
  return useMemo(
    () => (program && exercises.data ? programExerciseIds(program, exercises.data) : null),
    [program, exercises.data],
  );
}

/**
 * Starts the program's next session: a workout (the open one, if there is
 * one) with the session's exercises, sets, reps and weights on it. Works
 * with no signal, like Start workout: the workout, its exercises and the
 * program's note of it are queued in that order. Returns the workout's id,
 * or null when the exercises can't be matched to the catalog yet.
 */
export function useStartProgramSession() {
  const { userId } = useAuth();
  const client = useQueryClient();
  const startWorkout = useStartWorkout();
  const save = useSaveProgram();
  const slots = useMutation({ mutationKey: mk.addSlots, mutationFn: insertWorkoutSlotRows, scope: ms.workout });
  const { mutate } = slots;
  const { start } = startWorkout;

  const startSession = useCallback(
    (input: { state: ProgramState; program: Program; exerciseIds: Record<string, string> }): string | null => {
      if (!userId) return null;
      const plan = nextSessionPlan(input.program, input.state);
      const items = plan.items.filter((item) => input.exerciseIds[item.key]);
      if (items.length === 0) return null;
      const workout: Workout = start(`${input.program.name}: ${plan.session.name}`);
      const existing = client.getQueryData<PlannedSlot[]>(qk.workoutExercises(workout.id)) ?? [];
      const taken = new Set(existing.map((s) => s.exerciseId));
      const fresh = items.filter((item) => !taken.has(input.exerciseIds[item.key]));
      const rows: WorkoutSlotInsert[] = fresh.map((item, i) => ({
        id: newId(),
        user_id: userId,
        workout_id: workout.id,
        exercise_id: input.exerciseIds[item.key],
        order_index: existing.length + i,
        target_sets: item.sets,
        target_rep_low: item.repLow,
        target_rep_high: item.repHigh,
        suggested_weight: item.weight,
      }));
      client.setQueryData<PlannedSlot[]>(qk.workoutExercises(workout.id), [
        ...existing,
        ...rows.map((r, i) => ({
          id: r.id!,
          exerciseId: r.exercise_id,
          exerciseName: fresh[i].name,
          orderIndex: r.order_index!,
          targetSets: r.target_sets!,
          targetRepLow: r.target_rep_low!,
          targetRepHigh: r.target_rep_high!,
          suggestedWeight: r.suggested_weight ?? null,
        })),
      ]);
      if (rows.length > 0) mutate(rows);
      save({ ...input.state, currentWorkoutId: workout.id });
      return workout.id;
    },
    [userId, client, start, mutate, save],
  );

  return { startSession, isPending: startWorkout.isPending };
}

/** The program as it was before a workout moved it on: what the review re-judges from. */
const programBefore = (workoutId: string) => ['program-before', workoutId] as const;

/**
 * Called as a workout is finished: if it was the program's session, works
 * out next time's weights from the sets logged in it (as this phone has
 * them, signal or not) and moves the program on. The session counts for the
 * day it was started.
 *
 * Called again from the review with the sets it corrected, it works the
 * session out again from where the program stood before it, so a mistyped
 * set doesn't move a weight. Returns how each lift went, or null when the
 * workout wasn't a program session or had none of its lifts in it (then the
 * program stays on that session).
 */
export function useAdvanceProgramOnFinish() {
  const client = useQueryClient();
  const save = useSaveProgram();
  return useCallback(
    (workoutId: string, corrections: Record<string, { weight: number; reps: number }> = {}): LiftResult[] | null => {
      const current = client.getQueryData<ProgramState | null>(qk.program);
      const before = client.getQueryData<ProgramState>(programBefore(workoutId));
      // Counted already, and nothing done since: count it again, corrected.
      const recount =
        !!current && !!before && current.lastWorkoutId === workoutId && current.completed === before.completed + 1;
      const raw = recount ? before : current;
      if (!raw || (!recount && raw.currentWorkoutId !== workoutId)) return null;
      if (recount && Object.keys(corrections).length === 0) return null;
      const unit = client.getQueryData<Profile>(qk.profile)?.unit ?? raw.unit;
      const state = stateInUnit(raw, unit);
      const program = programById(state.programId);
      if (!program) return null;
      // The catalog, or failing that the session's own exercises as it was started.
      const catalog =
        client.getQueryData<Exercise[]>(qk.exercises) ??
        (client.getQueryData<PlannedSlot[]>(qk.workoutExercises(workoutId)) ?? []).map((s) => ({
          id: s.exerciseId,
          name: s.exerciseName,
          user_id: null,
        }));
      const ids = programExerciseIds(program, catalog);
      const sets = [...(client.getQueryData<SetWithRefs[]>(qk.setsForWorkout(workoutId)) ?? [])].sort(
        (a, b) => a.order_index - b.order_index,
      );
      const setsByKey: Record<string, ProgramLoggedSet[]> = {};
      for (const [key, exerciseId] of Object.entries(ids)) {
        setsByKey[key] = sets
          .filter((s) => s.exercise_id === exerciseId)
          .map((s) => ({ ...s, ...corrections[s.id] }))
          .map((s) => ({ weight: s.weight, reps: s.reps, rpe: s.rpe, isWarmup: s.is_warmup }));
      }
      const startedAt = client.getQueryData<Workout | null>(qk.workout(workoutId))?.started_at;
      const day = toLocalDateString(startedAt ?? new Date());
      const next = advanceProgram({ state, workoutId, setsByKey, today: day, program });
      if (next) client.setQueryData(programBefore(workoutId), state);
      // Nothing of the session logged: it stays the next one. (A recount
      // keeps the session: corrections can't remove every set.)
      // A recount keeps what has happened since: the program's status, and a
      // next session already under way (it stays the program's session).
      if (next)
        save(
          recount
            ? { ...next.state, status: current!.status, currentWorkoutId: current!.currentWorkoutId }
            : next.state,
        );
      else if (!recount) save({ ...state, currentWorkoutId: null });
      return next?.results ?? null;
    },
    [client, save],
  );
}

/**
 * The program's weight for one exercise of a workout, when that workout is
 * the program's session and the exercise is in it. For the set screen.
 */
export function useProgramTarget(
  workoutId: string | undefined,
  exerciseId: string | null,
): (ProgramTarget & { restSeconds: number }) | null {
  const { state, program } = useProgram();
  const ids = useProgramExerciseIds(program);
  return useMemo(() => {
    if (!state || !program || !ids || !workoutId || !exerciseId || state.currentWorkoutId !== workoutId) return null;
    const plan = nextSessionPlan(program, state);
    const item = plan.items.find((i) => ids[i.key] === exerciseId);
    if (!item) return null;
    return {
      weight: item.weight,
      sets: item.sets,
      repLow: item.repLow,
      repHigh: item.repHigh,
      programName: program.name,
      heading: planHeading(plan),
      reason: item.target.reason,
      change: item.target.change,
      trainingMax: item.trainingMax,
      pct: item.pct,
      restSeconds: item.restSeconds,
    };
  }, [state, program, ids, workoutId, exerciseId]);
}

/**
 * Recent working sets of a program's lifts, by key, for its starting
 * weights. Six months at most, as startingWeights reads.
 */
export function useProgramHistory(program: Program | null) {
  const { userId } = useAuth();
  const ids = useProgramExerciseIds(program);
  return useQuery({
    queryKey: qk.programHistory(program?.id ?? 'none'),
    enabled: !!userId && !!program && !!ids,
    queryFn: async (): Promise<Record<string, LoggedSet[]>> => {
      const byExercise = Object.entries(ids!);
      const exerciseIds = [...new Set(byExercise.map(([, id]) => id))];
      if (exerciseIds.length === 0) return {};
      const since = new Date(Date.now() - START_HISTORY_DAYS * 86_400_000).toISOString();
      const { data, error } = await supabase
        .from('sets')
        .select('exercise_id, weight, reps, rpe, is_warmup, machine_id, performed_at')
        .in('exercise_id', exerciseIds)
        .eq('is_warmup', false)
        .gte('performed_at', since)
        .order('performed_at', { ascending: false })
        .limit(1000);
      if (error) throw error;
      const out: Record<string, LoggedSet[]> = {};
      for (const [key, id] of byExercise) {
        out[key] = (data ?? [])
          .filter((s) => s.exercise_id === id)
          .map((s) => ({
            weight: s.weight,
            reps: s.reps,
            rpe: s.rpe,
            isWarmup: s.is_warmup,
            machineId: s.machine_id,
            performedAt: s.performed_at,
          }));
      }
      return out;
    },
  });
}
