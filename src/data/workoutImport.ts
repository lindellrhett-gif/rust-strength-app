/**
 * Importing workouts from a CSV file, and exporting them to one.
 *
 * Import: the file is read on the phone (src/domain/workoutImport.ts), the
 * person checks the exercise matches, and the workouts go to the server in
 * chunks through rpc_import_workouts (migration 0062), one call at a time.
 * Each chunk is one transaction, and a workout already there is skipped, so
 * a chunk that failed (or that did land, but whose answer was lost) is safe
 * to send again: the screen resumes from the first chunk not confirmed.
 *
 * It needs a connection while it runs, and isn't queued like a set: a file
 * of years of history is no write to hold on the phone for later.
 *
 * Export: every set, written to a CSV in the app's cache folder and handed to
 * the share sheet (Files, Mail, AirDrop, Drive).
 */
import { useMutation, type QueryClient } from '@tanstack/react-query';

import type { ImportWorkoutPayload } from '@/domain/importPlan';
import type { ImportSource, WeightUnit } from '@/domain/workoutImport';
import { exportCsv, exportFileName, type ExportSet, type ExportWorkout } from '@/domain/workoutExport';
import { todayLocal } from '@/lib/dates';
import { qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import type { Json } from '@/lib/database.types';
import { useAuth } from '@/providers/AuthProvider';

import { useProfile } from './profile';

const UPDATE_APP = 'This version of the app can’t do this yet. Update the app to get it.';

/** The file types the picker offers. Android names CSV files several ways. */
export const CSV_TYPES = [
  'text/csv',
  'text/comma-separated-values',
  'application/csv',
  'application/vnd.ms-excel',
  'text/plain',
  'application/octet-stream',
  'public.comma-separated-values-text',
];

/** Bigger than any real export (ten years of Strong is a few megabytes). */
const MAX_FILE_BYTES = 30 * 1024 * 1024;

export interface PickedFile {
  name: string;
  text: string;
}

/** Lets the person pick a file and reads it. Null when they cancel. */
export async function pickCsvFile(): Promise<PickedFile | null> {
  const DocumentPicker = await import('expo-document-picker').catch(() => {
    throw new Error(UPDATE_APP);
  });
  const result = await DocumentPicker.getDocumentAsync({
    type: CSV_TYPES,
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  if (asset.size != null && asset.size > MAX_FILE_BYTES) {
    throw new Error('That file is too big to be a workout export.');
  }
  const { File } = await import('expo-file-system').catch(() => {
    throw new Error(UPDATE_APP);
  });
  const file = new File(asset.uri);
  const text = await file.text();
  // The copy in the cache is no longer needed.
  try {
    file.delete();
  } catch {
    // The system clears the cache anyway.
  }
  return { name: asset.name, text };
}

export interface ChunkResult {
  added: number;
  duplicates: number;
  setsAdded: number;
}

/** Sends one chunk. Safe to send again: what's already there is skipped. */
export async function sendImportChunk(
  source: ImportSource,
  unit: WeightUnit,
  workouts: readonly ImportWorkoutPayload[],
): Promise<ChunkResult> {
  const { data, error } = await supabase.rpc('rpc_import_workouts', {
    p_source: source,
    p_unit: unit,
    p_workouts: workouts as unknown as Json,
  });
  // An Error, so the screen can show the server's own words ("A workout's
  // date isn't believable…"); a dropped connection reads as one.
  if (error) throw new Error(error.message || 'The import didn’t go through.');
  const row = data?.[0];
  return {
    added: Number(row?.added) || 0,
    duplicates: Number(row?.duplicates) || 0,
    setsAdded: Number(row?.sets_added) || 0,
  };
}

/** Everything that reads logged training, refreshed once an import has finished. */
export function refreshAfterImport(client: QueryClient): void {
  // History, charts, records, totals and the next-weight suggestions; the
  // feed too, since a post's record count is measured against history.
  for (const key of [['workouts'], ['sets'], ['stats'], ['workout-summary'], qk.feed]) {
    void client.invalidateQueries({ queryKey: key });
  }
}

/** PostgREST hands back at most this many rows a request. */
const PAGE = 1000;

async function allPages<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1);
    if (error) throw new Error((error as { message?: string }).message || 'Couldn’t load your workouts.');
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

/** Every workout and set, as a CSV in the cache folder. Returns the file's URI. */
export async function writeWorkoutsCsv(userId: string, unit: WeightUnit): Promise<string> {
  const workouts = await allPages<ExportWorkout>((from, to) =>
    supabase
      .from('workouts')
      .select('id, started_at, ended_at, name, note')
      .eq('user_id', userId)
      .order('started_at')
      .order('id')
      .range(from, to),
  );
  type SetFetched = Omit<ExportSet, 'exercise_name'> & { exercise: { name: string } | null };
  const sets = await allPages<SetFetched>(
    (from, to) =>
      supabase
        .from('sets')
        .select(
          'workout_id, order_index, performed_at, weight, reps, rpe, is_warmup, is_bodyweight, added_weight, assist_weight, duration_seconds, exercise:exercises(name)',
        )
        .eq('user_id', userId)
        .order('performed_at')
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: SetFetched[] | null; error: unknown }>,
  );
  if (sets.length === 0) throw new Error('There are no sets to export yet.');

  const csv = exportCsv(
    workouts,
    sets.map(({ exercise, ...s }) => ({ ...s, exercise_name: exercise?.name ?? 'Exercise' })),
    unit,
  );

  const { File, Paths } = await import('expo-file-system').catch(() => {
    throw new Error(UPDATE_APP);
  });
  const file = new File(Paths.cache, exportFileName(todayLocal()));
  file.create({ overwrite: true });
  file.write(csv);
  return file.uri;
}

/** Opens the share sheet with the file. Resolves when it closes. */
export async function shareCsv(uri: string): Promise<void> {
  const Sharing = await import('expo-sharing').catch(() => {
    throw new Error(UPDATE_APP);
  });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this device.');
  await Sharing.shareAsync(uri, {
    mimeType: 'text/csv',
    UTI: 'public.comma-separated-values-text',
    dialogTitle: 'Export workouts',
  });
}

/**
 * Export workouts (CSV), from Profile: writes the file and opens the share
 * sheet. Weights are in the unit the profile uses.
 */
export function useExportWorkoutsCsv() {
  const { userId } = useAuth();
  // The weights are stored in the profile's unit, so the file can't be
  // labelled until the profile is in; guessing would mislabel every weight.
  const unit = useProfile().data?.unit;
  return useMutation({
    mutationFn: async () => {
      if (!userId) throw new Error('Sign in again, then try again.');
      if (!unit) throw new Error('Your profile is still loading. Try again in a moment.');
      const uri = await writeWorkoutsCsv(userId, unit);
      await shareCsv(uri);
    },
  });
}
