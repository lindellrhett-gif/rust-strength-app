import type { MutationFunction, MutationFunctionContext, QueryClient } from '@tanstack/react-query';

import type { SaveRunInput } from '@/domain/running/save';
import { currentCacheOwner, mk, ms, qk } from '@/lib/queryClient';
import { runStore } from '@/lib/runStore';
import { OpenWorkoutConflictError, OtherAccountError, SessionUnavailableError } from '@/lib/sessionGuard';
import { supabase } from '@/lib/supabase';
import type { BodyMeasurementKind, Database, DiaryEntryInsert } from '@/lib/database.types';

export { OpenWorkoutConflictError };

export type SetInsert = Database['public']['Tables']['sets']['Insert'];
export type WorkoutInsert = Database['public']['Tables']['workouts']['Insert'];
/** Only the columns a user may change — never user_id or created_at. */
export type ProfileUpdate = Database['public']['Tables']['profiles']['Update'];

/**
 * Wraps a write so it is only ever sent for the account that made it. Each
 * write is stamped with its account when it's made (src/lib/queryClient.ts);
 * one that is still queued, or retrying, when somebody else signs in is
 * refused here instead of landing on their account. Profile changes and run
 * saves find "me" from the session, so the database alone can't catch this.
 */
export function forThisAccount<V, R>(
  send: (variables: V, context: MutationFunctionContext) => Promise<R>,
): MutationFunction<R, V> {
  return (variables, context) => {
    const owner = context?.meta?.owner;
    if (typeof owner === 'string' && owner !== currentCacheOwner()) return Promise.reject(new OtherAccountError());
    return send(variables, context);
  };
}

/** Postgres unique_violation. */
const DUPLICATE_KEY = '23505';

/**
 * The writes in the logging loop, as plain functions with no hooks in them.
 *
 * A write started with no signal is paused and stored on disk, and what gets
 * stored is the *variables* — not the function. When the app restarts and
 * replays the queue, React Query needs a registered default to know how to
 * finish the job. That is what these are for, and it is why every one of them
 * takes a complete row: a resumed write has no component, no session hook and
 * no context to look anything up in.
 *
 * Each is safe to run twice. Ids are generated on the phone, so a replay that
 * overlaps something already delivered hits the primary key and is treated as
 * the success it is, rather than writing a second copy of the set.
 */

/** PostgREST: the request named a column the server doesn't have. */
const NO_COLUMN = 'PGRST204';

/**
 * Sends a row with a stamp the server may not have yet (migration 0053's
 * unit stamps): if it doesn't, the row goes again without it, as before.
 */
async function withoutStampIfUnknown<R extends object>(
  row: R,
  stamp: keyof R & string,
  send: (r: R) => PromiseLike<{ error: { code?: string; message?: string } | null }>,
) {
  const first = await send(row);
  if (first.error?.code === NO_COLUMN && first.error.message?.includes(stamp) && row[stamp] !== undefined) {
    const { [stamp]: _dropped, ...rest } = row;
    return send(rest as R);
  }
  return first;
}

async function sendInsertSetRow(row: SetInsert): Promise<void> {
  const { error } = await withoutStampIfUnknown(row, 'entered_unit', (r) => supabase.from('sets').insert(r));
  if (error && error.code !== DUPLICATE_KEY) throw error;
}

export type SetUpdate = Database['public']['Tables']['sets']['Update'];

/** Which set; the exercise only tells the screen what to refresh afterwards. */
export interface SetChange {
  id: string;
  exerciseId?: string;
  /** The set's workout, so a refetch waits only for that workout's writes. */
  workoutId?: string;
}

/**
 * A set corrected mid-workout. Queued behind the set's own insert (same
 * scope), so a set fixed before it reached the server is fixed once it does.
 * Sending the same patch twice leaves the same row.
 */
async function sendUpdateSetRow({ id, patch }: SetChange & { patch: SetUpdate }): Promise<void> {
  const { error } = await withoutStampIfUnknown(patch, 'entered_unit', (r) =>
    supabase.from('sets').update(r).eq('id', id),
  );
  if (error) throw error;
}

/** Deleting a set that is already gone is a success. Queued like the insert. */
async function sendDeleteSetRow({ id }: SetChange): Promise<void> {
  const { error } = await supabase.from('sets').delete().eq('id', id);
  if (error) throw error;
}

/** A finish that reached the server before its workout did, or after it was deleted. */
export class WorkoutNotOnServerError extends Error {
  constructor() {
    super('This workout hasn’t reached the server yet.');
    this.name = 'WorkoutNotOnServerError';
  }
}

/** True once the workout with this id is on the server. RLS keeps it to the caller's own. */
async function workoutIsSaved(id: string): Promise<boolean> {
  const { data, error } = await supabase.from('workouts').select('id').eq('id', id).maybeSingle();
  if (error) throw error;
  return !!data;
}

/** The end time of a Finish queued on this phone for the workout, if there is one. */
function queuedFinish(client: QueryClient | undefined, id: string): string | null {
  const finish = client
    ?.getMutationCache()
    .findAll({ mutationKey: mk.endWorkout, status: 'pending' })
    .find((m) => (m.state.variables as EndWorkoutInput | undefined)?.id === id);
  return (finish?.state.variables as EndWorkoutInput | undefined)?.endedAt ?? null;
}

/**
 * A duplicate key is only a replay of this same start if this workout is now on
 * the server. It can instead be the one-open-workout rule: another workout is
 * open for this person, so this one was never saved, and its sets would have
 * nothing to attach to.
 *
 * The usual way in is a whole session logged with no signal while another was
 * left open elsewhere. Then the Finish is already queued here, and the workout
 * is saved as the finished session it is, with its own end time, which the rule
 * allows. A workout still in progress can't be, and is refused rather than
 * reported as saved. The refusal is retried for about a day (CONFLICT_RETRIES
 * in src/lib/sessionGuard.ts), and its sets wait behind it in the workout
 * queue, so nothing is lost: each try looks again for a Finish queued here,
 * and the other workout may have been finished or deleted meanwhile. The
 * queue is kept on the phone throughout (src/lib/queryClient.ts), and
 * useStartWorkout tells the person once.
 */
async function sendInsertWorkoutRow(row: WorkoutInsert, context?: MutationFunctionContext): Promise<void> {
  const { error } = await supabase.from('workouts').insert(row);
  if (!error) return;
  if (error.code !== DUPLICATE_KEY) throw error;
  if (await workoutIsSaved(row.id!)) return;

  // A finished row can't break the one-open rule, so this is something else.
  if (row.ended_at) throw error;
  const endedAt = queuedFinish(context?.client, row.id!);
  if (!endedAt) throw new OpenWorkoutConflictError();
  const { error: finishedError } = await supabase.from('workouts').insert({ ...row, ended_at: endedAt });
  if (!finishedError) return;
  if (finishedError.code !== DUPLICATE_KEY) throw finishedError;
  if (await workoutIsSaved(row.id!)) return;
  throw new OpenWorkoutConflictError();
}

export interface EndWorkoutInput {
  id: string;
  /** Stamped when the user tapped Finish, not when the write finally lands. */
  endedAt: string;
}

/**
 * An update that matches no row isn't an error to the database, so a Finish
 * that arrives before its workout would report success and leave the workout
 * open. The workout writes share a queue (ms.workout), so the start lands
 * first; if the workout still isn't there (deleted meanwhile), this fails
 * rather than being counted as done.
 */
async function sendEndWorkoutRow({ id, endedAt }: EndWorkoutInput): Promise<void> {
  const { data, error } = await supabase
    .from('workouts')
    .update({ ended_at: endedAt })
    .eq('id', id)
    .select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new WorkoutNotOnServerError();
}

/**
 * Saves a finished run: the activity, its route and its best efforts, in one
 * call. The id was chosen on the phone when the run started, so a replay of a
 * save that already landed returns the same run instead of a second copy.
 *
 * The recording stays on the phone until this succeeds, then is cleared. If
 * the app dies with the save still queued, the recording is still there to
 * save again on the next launch.
 */
async function sendSaveRunRow(input: SaveRunInput): Promise<string> {
  const { data, error } = await supabase.rpc('rpc_save_run', input);
  if (error) throw error;
  await runStore.clear(input.p_id);
  return data;
}

/**
 * A change to your own profile. Finds the signed-in person itself, so a change
 * made with no signal can still be finished after a restart; a change of account
 * throws away anything queued, so it can't land on someone else.
 */
async function sendUpdateProfileRow(patch: ProfileUpdate): Promise<void> {
  const { data, error: sessionError } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) {
    // A token that couldn't be refreshed on a weak signal isn't the same as being
    // signed out, and gets the longer retries while it comes back.
    if (sessionError) throw new SessionUnavailableError();
    throw new Error('Sign in again to save this.');
  }
  const { error } = await withoutStampIfUnknown(patch, 'body_weight_entered_unit', (p) =>
    supabase.from('profiles').update(p).eq('user_id', userId),
  );
  if (error) throw error;
}

// --- Nutrition (0027) -----------------------------------------------------
// The diary is logged the same way as sets: ids made on the phone, writes
// never awaited, and each function safe to run twice.

export type DiaryEntryUpdate = Database['public']['Tables']['diary_entries']['Update'];
export type WaterInsert = Database['public']['Tables']['water_logs']['Insert'];

async function sendInsertDiaryEntryRow(row: DiaryEntryInsert): Promise<void> {
  const { error } = await supabase.from('diary_entries').insert(row);
  if (error && error.code !== DUPLICATE_KEY) throw error;
}

async function sendUpdateDiaryEntryRow({ id, patch }: { id: string; patch: DiaryEntryUpdate }): Promise<void> {
  const { error } = await supabase.from('diary_entries').update(patch).eq('id', id);
  if (error) throw error;
}

/** Deleting what is already gone (or never arrived) is a success. */
async function sendDeleteDiaryEntryRow({ id }: { id: string }): Promise<void> {
  const { error } = await supabase.from('diary_entries').delete().eq('id', id);
  if (error) throw error;
}

async function sendInsertWaterRow(row: WaterInsert): Promise<void> {
  const { error } = await supabase.from('water_logs').insert(row);
  if (error && error.code !== DUPLICATE_KEY) throw error;
}

async function sendDeleteWaterRow({ id }: { id: string }): Promise<void> {
  const { error } = await supabase.from('water_logs').delete().eq('id', id);
  if (error) throw error;
}

export interface WeighInInput {
  user_id: string;
  measured_on: string;
  kg: number;
}

/** One weigh-in a day: a second one that day replaces the first. */
async function sendSaveWeighInRow(row: WeighInInput): Promise<void> {
  const { error } = await supabase.from('body_weights').upsert(row, { onConflict: 'user_id,measured_on' });
  if (error) throw error;
}

async function sendDeleteWeighInRow({ userId, measuredOn }: { userId: string; measuredOn: string }): Promise<void> {
  const { error } = await supabase
    .from('body_weights')
    .delete()
    .eq('user_id', userId)
    .eq('measured_on', measuredOn);
  if (error) throw error;
}

export interface MeasurementInput {
  user_id: string;
  measured_on: string;
  kind: BodyMeasurementKind;
  value: number;
}

/**
 * A day's measurements, in one write: one value of each kind a day, a
 * second one that day replacing the first.
 */
async function sendSaveMeasurementRows(rows: MeasurementInput[]): Promise<void> {
  if (rows.length === 0) return;
  const { error } = await supabase.from('body_measurements').upsert(rows, { onConflict: 'user_id,measured_on,kind' });
  if (error) throw error;
}

async function sendDeleteMeasurementRow({
  userId,
  measuredOn,
  kind,
}: {
  userId: string;
  measuredOn: string;
  kind: BodyMeasurementKind;
}): Promise<void> {
  const { error } = await supabase
    .from('body_measurements')
    .delete()
    .eq('user_id', userId)
    .eq('measured_on', measuredOn)
    .eq('kind', kind);
  if (error) throw error;
}

export interface DiaryDayInput {
  user_id: string;
  day: string;
  note: string | null;
  completed_at: string | null;
}

async function sendSaveDiaryDayRow(row: DiaryDayInput): Promise<void> {
  const { error } = await supabase.from('diary_days').upsert(row, { onConflict: 'user_id,day' });
  if (error) throw error;
}

// --- Programs (0064) --------------------------------------------------------

export type WorkoutSlotInsert = Database['public']['Tables']['workout_exercises']['Insert'];

/**
 * A program session's exercises on the workout it starts. Queued behind the
 * workout's own start (ms.workout), as a slot needs its workout on the
 * server. A replay adds nothing: a slot already there for that exercise is
 * left as it is.
 */
async function sendInsertWorkoutSlotRows(rows: WorkoutSlotInsert[]): Promise<void> {
  if (rows.length === 0) return;
  const { error } = await supabase
    .from('workout_exercises')
    .upsert(rows, { onConflict: 'workout_id,exercise_id', ignoreDuplicates: true });
  if (error) throw error;
}

export type ProgramRowInsert = Database['public']['Tables']['user_programs']['Insert'];

/**
 * The program followed, as one whole row worked out on the phone: starting
 * one, moving on after a session, pausing. Sending it again writes the same
 * row. Writes go one at a time, oldest first (ms.program), so the newest
 * state is the one left.
 */
async function sendSaveProgramRow(row: ProgramRowInsert): Promise<void> {
  const { error } = await supabase.from('user_programs').upsert(row, { onConflict: 'user_id' });
  if (error) throw error;
}

/** Stopping the program. Already gone is a success. */
async function sendStopProgramRow({ userId }: { userId: string }): Promise<void> {
  const { error } = await supabase.from('user_programs').delete().eq('user_id', userId);
  if (error) throw error;
}

// What the hooks and the restored queue call: each write, refused if it was
// made by another account than the one signed in now.
export const insertSetRow = forThisAccount(sendInsertSetRow);
export const insertWorkoutRow = forThisAccount(sendInsertWorkoutRow);
export const updateSetRow = forThisAccount(sendUpdateSetRow);
export const deleteSetRow = forThisAccount(sendDeleteSetRow);
export const endWorkoutRow = forThisAccount(sendEndWorkoutRow);
export const saveRunRow = forThisAccount(sendSaveRunRow);
export const updateProfileRow = forThisAccount(sendUpdateProfileRow);
export const insertDiaryEntryRow = forThisAccount(sendInsertDiaryEntryRow);
export const updateDiaryEntryRow = forThisAccount(sendUpdateDiaryEntryRow);
export const deleteDiaryEntryRow = forThisAccount(sendDeleteDiaryEntryRow);
export const insertWaterRow = forThisAccount(sendInsertWaterRow);
export const deleteWaterRow = forThisAccount(sendDeleteWaterRow);
export const saveWeighInRow = forThisAccount(sendSaveWeighInRow);
export const deleteWeighInRow = forThisAccount(sendDeleteWeighInRow);
export const saveDiaryDayRow = forThisAccount(sendSaveDiaryDayRow);
export const insertWorkoutSlotRows = forThisAccount(sendInsertWorkoutSlotRows);
export const saveProgramRow = forThisAccount(sendSaveProgramRow);
export const stopProgramRow = forThisAccount(sendStopProgramRow);
export const saveMeasurementRows = forThisAccount(sendSaveMeasurementRows);
export const deleteMeasurementRow = forThisAccount(sendDeleteMeasurementRow);

/**
 * Must run before the persisted cache is restored, or a queue replayed at
 * startup finds no function to call and the writes are dropped.
 */
export function registerMutationDefaults(client: QueryClient): void {
  client.setMutationDefaults(mk.addSet, { mutationFn: insertSetRow, scope: ms.workout });
  client.setMutationDefaults(mk.startWorkout, { mutationFn: insertWorkoutRow, scope: ms.workout });
  client.setMutationDefaults(mk.endWorkout, { mutationFn: endWorkoutRow, scope: ms.workout });
  client.setMutationDefaults(mk.updateSet, { mutationFn: updateSetRow, scope: ms.workout });
  client.setMutationDefaults(mk.deleteSet, { mutationFn: deleteSetRow, scope: ms.workout });
  client.setMutationDefaults(mk.saveRun, { mutationFn: saveRunRow });
  client.setMutationDefaults(mk.logFood, { mutationFn: insertDiaryEntryRow, scope: ms.diary });
  client.setMutationDefaults(mk.updateEntry, { mutationFn: updateDiaryEntryRow, scope: ms.diary });
  client.setMutationDefaults(mk.deleteEntry, { mutationFn: deleteDiaryEntryRow, scope: ms.diary });
  client.setMutationDefaults(mk.addWater, { mutationFn: insertWaterRow, scope: ms.diary });
  client.setMutationDefaults(mk.deleteWater, { mutationFn: deleteWaterRow, scope: ms.diary });
  client.setMutationDefaults(mk.saveWeighIn, { mutationFn: saveWeighInRow, scope: ms.diary });
  client.setMutationDefaults(mk.deleteWeighIn, { mutationFn: deleteWeighInRow, scope: ms.diary });
  client.setMutationDefaults(mk.saveDiaryDay, { mutationFn: saveDiaryDayRow, scope: ms.diary });
  client.setMutationDefaults(mk.addSlots, {
    mutationFn: insertWorkoutSlotRows,
    scope: ms.workout,
    onSettled: (_d, _e, rows) => {
      const workoutId = (rows as WorkoutSlotInsert[] | undefined)?.[0]?.workout_id;
      if (workoutId) void client.invalidateQueries({ queryKey: qk.workoutExercises(workoutId) });
    },
  });
  // Refreshed only once the last queued program write is in, so a read can't
  // bring an older state back over a newer one still waiting to be sent. On
  // the next turn: during onSettled the write still counts as pending, and the
  // read would take a refused write for one still queued (src/data/programs.ts).
  const programSettled = () =>
    setTimeout(() => {
      if (client.isMutating({ mutationKey: mk.saveProgram }) + client.isMutating({ mutationKey: mk.stopProgram }) === 0) {
        void client.invalidateQueries({ queryKey: qk.program });
      }
    }, 0);
  client.setMutationDefaults(mk.saveProgram, { mutationFn: saveProgramRow, scope: ms.program, onSettled: programSettled });
  client.setMutationDefaults(mk.stopProgram, { mutationFn: stopProgramRow, scope: ms.program, onSettled: programSettled });
  client.setMutationDefaults(mk.saveMeasurement, { mutationFn: saveMeasurementRows, scope: ms.body });
  client.setMutationDefaults(mk.deleteMeasurement, { mutationFn: deleteMeasurementRow, scope: ms.body });
  client.setMutationDefaults(mk.updateProfile, {
    mutationFn: updateProfileRow,
    scope: ms.profile,
    // A replayed save has no screen behind it to refresh the profile afterwards.
    onSettled: () => client.invalidateQueries({ queryKey: qk.profile }),
  });
}
