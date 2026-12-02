import type { MutationFunction, QueryClient } from '@tanstack/react-query';

import type { SaveRunInput } from '@/domain/running/save';
import { currentCacheOwner, mk, ms, qk } from '@/lib/queryClient';
import { runStore } from '@/lib/runStore';
import { OtherAccountError, SessionUnavailableError } from '@/lib/sessionGuard';
import { supabase } from '@/lib/supabase';
import type { Database, DiaryEntryInsert } from '@/lib/database.types';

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
export function forThisAccount<V, R>(send: (variables: V) => Promise<R>): MutationFunction<R, V> {
  return (variables, context) => {
    const owner = context?.meta?.owner;
    if (typeof owner === 'string' && owner !== currentCacheOwner()) return Promise.reject(new OtherAccountError());
    return send(variables);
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

async function sendInsertSetRow(row: SetInsert): Promise<void> {
  const { error } = await supabase.from('sets').insert(row);
  if (error && error.code !== DUPLICATE_KEY) throw error;
}

async function sendInsertWorkoutRow(row: WorkoutInsert): Promise<void> {
  const { error } = await supabase.from('workouts').insert(row);
  if (error && error.code !== DUPLICATE_KEY) throw error;
}

export interface EndWorkoutInput {
  id: string;
  /** Stamped when the user tapped Finish, not when the write finally lands. */
  endedAt: string;
}

async function sendEndWorkoutRow({ id, endedAt }: EndWorkoutInput): Promise<void> {
  const { error } = await supabase
    .from('workouts')
    .update({ ended_at: endedAt })
    .eq('id', id);
  if (error) throw error;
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
  const { error } = await supabase.from('profiles').update(patch).eq('user_id', userId);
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

// What the hooks and the restored queue call: each write, refused if it was
// made by another account than the one signed in now.
export const insertSetRow = forThisAccount(sendInsertSetRow);
export const insertWorkoutRow = forThisAccount(sendInsertWorkoutRow);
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

/**
 * Must run before the persisted cache is restored, or a queue replayed at
 * startup finds no function to call and the writes are dropped.
 */
export function registerMutationDefaults(client: QueryClient): void {
  client.setMutationDefaults(mk.addSet, { mutationFn: insertSetRow });
  client.setMutationDefaults(mk.startWorkout, { mutationFn: insertWorkoutRow });
  client.setMutationDefaults(mk.endWorkout, { mutationFn: endWorkoutRow });
  client.setMutationDefaults(mk.saveRun, { mutationFn: saveRunRow });
  client.setMutationDefaults(mk.logFood, { mutationFn: insertDiaryEntryRow, scope: ms.diary });
  client.setMutationDefaults(mk.updateEntry, { mutationFn: updateDiaryEntryRow, scope: ms.diary });
  client.setMutationDefaults(mk.deleteEntry, { mutationFn: deleteDiaryEntryRow, scope: ms.diary });
  client.setMutationDefaults(mk.addWater, { mutationFn: insertWaterRow, scope: ms.diary });
  client.setMutationDefaults(mk.deleteWater, { mutationFn: deleteWaterRow, scope: ms.diary });
  client.setMutationDefaults(mk.saveWeighIn, { mutationFn: saveWeighInRow, scope: ms.diary });
  client.setMutationDefaults(mk.deleteWeighIn, { mutationFn: deleteWeighInRow, scope: ms.diary });
  client.setMutationDefaults(mk.saveDiaryDay, { mutationFn: saveDiaryDayRow, scope: ms.diary });
  client.setMutationDefaults(mk.updateProfile, {
    mutationFn: updateProfileRow,
    scope: ms.profile,
    // A replayed save has no screen behind it to refresh the profile afterwards.
    onSettled: () => client.invalidateQueries({ queryKey: qk.profile }),
  });
}
