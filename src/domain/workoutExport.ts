/**
 * Every set the person has logged, as a CSV file: one row per set, in the
 * order they were done. Pure: src/data/workoutImport.ts fetches the rows and
 * writes the file.
 *
 * The file is made to import back here without losing anything
 * (src/domain/workoutImport.ts reads it as a Rust Strength file): times are
 * ISO 8601 with their zone, and each set keeps what the app stores (the load
 * moved, the weight added or the assistance, the hold time and whether it
 * was a warm-up), not only what a spreadsheet would show. Duration is there
 * for people reading it; the start and end are what count.
 */

import { formulaEscape, toCsv } from './csv';
import type { WeightUnit } from './workoutImport';

export const EXPORT_HEADER = [
  'Workout Start',
  'Workout End',
  'Workout Name',
  'Duration',
  'Exercise Name',
  'Set Order',
  'Set Time',
  'Weight',
  'Unit',
  'Reps',
  'RPE',
  'Warm-up',
  'Seconds',
  'Bodyweight',
  'Added Weight',
  'Assist Weight',
  'Workout Notes',
] as const;

export interface ExportWorkout {
  id: string;
  started_at: string;
  ended_at: string | null;
  name: string | null;
  note: string | null;
}

export interface ExportSet {
  workout_id: string;
  exercise_name: string;
  order_index: number;
  performed_at: string;
  weight: number;
  reps: number;
  rpe: number | null;
  is_warmup: boolean;
  is_bodyweight: boolean;
  added_weight: number | null;
  assist_weight: number | null;
  duration_seconds: number | null;
}

/** A length as H:MM:SS. */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Numbers as they are, without a trailing ".0". */
const num = (n: number | null | undefined): string => (n == null ? '' : String(n));

/** The rows of the file, header first, oldest workout first. */
export function exportRows(workouts: readonly ExportWorkout[], sets: readonly ExportSet[], unit: WeightUnit): string[][] {
  const byWorkout = new Map<string, ExportSet[]>();
  for (const s of sets) {
    const list = byWorkout.get(s.workout_id) ?? [];
    list.push(s);
    byWorkout.set(s.workout_id, list);
  }
  const ordered = [...workouts].sort((a, b) => a.started_at.localeCompare(b.started_at));
  const rows: string[][] = [[...EXPORT_HEADER]];
  for (const w of ordered) {
    const list = (byWorkout.get(w.id) ?? []).sort(
      (a, b) => a.order_index - b.order_index || a.performed_at.localeCompare(b.performed_at),
    );
    const seconds = w.ended_at ? (Date.parse(w.ended_at) - Date.parse(w.started_at)) / 1000 : null;
    list.forEach((s, i) => {
      rows.push([
        new Date(w.started_at).toISOString(),
        w.ended_at ? new Date(w.ended_at).toISOString() : '',
        formulaEscape(w.name ?? ''),
        seconds == null ? '' : formatClock(seconds),
        formulaEscape(s.exercise_name),
        String(i + 1),
        new Date(s.performed_at).toISOString(),
        num(s.weight),
        unit,
        num(s.reps),
        num(s.rpe),
        s.is_warmup ? 'yes' : 'no',
        num(s.duration_seconds),
        s.is_bodyweight ? 'yes' : 'no',
        num(s.added_weight),
        num(s.assist_weight),
        formulaEscape(w.note ?? ''),
      ]);
    });
  }
  return rows;
}

export function exportCsv(workouts: readonly ExportWorkout[], sets: readonly ExportSet[], unit: WeightUnit): string {
  return toCsv(exportRows(workouts, sets, unit));
}

/** "rust-strength-workouts-2026-12-15.csv" */
export function exportFileName(today: string): string {
  return `rust-strength-workouts-${today}.csv`;
}
