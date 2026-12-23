/**
 * Body measurements and private progress photos (migration 0065). Pure, no I/O.
 *
 * Lengths are stored in centimetres and body fat as a percentage, like
 * weight and height in nutrition/body.ts: someone whose profile is in pounds
 * sees inches, in kilograms they see centimetres.
 */

import { CM_PER_INCH, typedNumber, type WeightUnit } from './nutrition/body';
import { chartSeries, type ChartSeries, type ValuePoint } from './progress';

export type MeasurementKind =
  | 'waist'
  | 'chest'
  | 'hips'
  | 'arm_left'
  | 'arm_right'
  | 'thigh_left'
  | 'thigh_right'
  | 'calf'
  | 'neck'
  | 'shoulders'
  | 'body_fat';

export interface MeasurementInfo {
  kind: MeasurementKind;
  label: string;
  /** Plausible bounds, in cm (or % for body fat), against a slipped digit. */
  min: number;
  max: number;
}

/** In the order the screen lists them. The same kinds as the table's check (0065). */
export const MEASUREMENTS: readonly MeasurementInfo[] = [
  { kind: 'waist', label: 'Waist', min: 40, max: 250 },
  { kind: 'chest', label: 'Chest', min: 50, max: 250 },
  { kind: 'hips', label: 'Hips', min: 50, max: 250 },
  { kind: 'shoulders', label: 'Shoulders', min: 60, max: 250 },
  { kind: 'neck', label: 'Neck', min: 20, max: 80 },
  { kind: 'arm_left', label: 'Left arm', min: 15, max: 80 },
  { kind: 'arm_right', label: 'Right arm', min: 15, max: 80 },
  { kind: 'thigh_left', label: 'Left thigh', min: 25, max: 120 },
  { kind: 'thigh_right', label: 'Right thigh', min: 25, max: 120 },
  { kind: 'calf', label: 'Calves', min: 15, max: 80 },
  { kind: 'body_fat', label: 'Body fat', min: 2, max: 70 },
];

export function measurementInfo(kind: MeasurementKind): MeasurementInfo {
  return MEASUREMENTS.find((m) => m.kind === kind) ?? MEASUREMENTS[0];
}

export function isMeasurementKind(value: string): value is MeasurementKind {
  return MEASUREMENTS.some((m) => m.kind === value);
}

/** One saved measurement. */
export interface Measurement {
  /** The day, YYYY-MM-DD. */
  measuredOn: string;
  kind: MeasurementKind;
  /** Centimetres, or a percentage for body fat. */
  value: number;
}

export type LengthUnit = 'in' | 'cm';

/** Inches with pounds, centimetres with kilograms. */
export function lengthUnitFor(unit: WeightUnit): LengthUnit {
  return unit === 'lb' ? 'in' : 'cm';
}

/** The unit a kind is shown in: "in", "cm" or "%". */
export function measurementUnit(kind: MeasurementKind, unit: WeightUnit): string {
  return kind === 'body_fat' ? '%' : lengthUnitFor(unit);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** A stored value in the person's unit, to one decimal. */
export function measurementIn(kind: MeasurementKind, stored: number, unit: WeightUnit): number {
  if (kind === 'body_fat' || lengthUnitFor(unit) === 'cm') return round1(stored);
  return round1(stored / CM_PER_INCH);
}

/** "32.5 in", "82.6 cm", "18.2%". */
export function formatMeasurement(kind: MeasurementKind, stored: number, unit: WeightUnit): string {
  const shown = measurementIn(kind, stored, unit);
  return kind === 'body_fat' ? `${shown}%` : `${shown} ${lengthUnitFor(unit)}`;
}

/** "+0.5 in", "−1.2 cm", "0%": a change, signed. */
export function formatMeasurementChange(kind: MeasurementKind, storedChange: number, unit: WeightUnit): string {
  const shown = measurementIn(kind, Math.abs(storedChange), unit);
  const suffix = kind === 'body_fat' ? '%' : ` ${lengthUnitFor(unit)}`;
  if (shown === 0) return `0${suffix}`;
  return `${storedChange < 0 ? '−' : '+'}${shown}${suffix}`;
}

/**
 * A value as typed in the person's unit, ready to store (cm to two decimals,
 * so a value typed in inches reads back the same); null unless plausible.
 */
export function parseMeasurement(kind: MeasurementKind, typed: string, unit: WeightUnit): number | null {
  const value = typedNumber(typed);
  if (!Number.isFinite(value)) return null;
  const stored =
    kind === 'body_fat' || lengthUnitFor(unit) === 'cm' ? value : value * CM_PER_INCH;
  const rounded = Math.round(stored * 100) / 100;
  const info = measurementInfo(kind);
  return rounded >= info.min && rounded <= info.max ? rounded : null;
}

/** The newest value of each kind, with the one before it for the change. */
export interface LatestMeasurement {
  latest: Measurement;
  previous: Measurement | null;
}

export function latestByKind(entries: readonly Measurement[]): Map<MeasurementKind, LatestMeasurement> {
  const sorted = [...entries].sort((a, b) => b.measuredOn.localeCompare(a.measuredOn));
  const out = new Map<MeasurementKind, LatestMeasurement>();
  for (const m of sorted) {
    const seen = out.get(m.kind);
    if (!seen) out.set(m.kind, { latest: m, previous: null });
    else if (!seen.previous) seen.previous = m;
  }
  return out;
}

/** One kind over time, oldest first, in the person's unit, for ProgressChart. */
export function measurementSeries(
  entries: readonly Measurement[],
  kind: MeasurementKind,
  unit: WeightUnit,
): ChartSeries<ValuePoint> {
  const points = entries
    .filter((m) => m.kind === kind)
    .sort((a, b) => a.measuredOn.localeCompare(b.measuredOn))
    .map((m) => ({ date: m.measuredOn, value: measurementIn(kind, m.value, unit) }));
  return chartSeries(points);
}

// --- Progress photos ---------------------------------------------------------------

export type Pose = 'front' | 'side' | 'back';
export const POSES: readonly { pose: Pose; label: string }[] = [
  { pose: 'front', label: 'Front' },
  { pose: 'side', label: 'Side' },
  { pose: 'back', label: 'Back' },
];

/** The private bucket (0065): only the owner reads or deletes, and nobody overwrites. */
export const PROGRESS_PHOTO_BUCKET = 'progress-photos';

export interface ProgressPhoto {
  id: string;
  takenOn: string;
  pose: Pose;
  /** Where the file is in the bucket. Also the image cache key, since links change. */
  path: string;
  width: number;
  height: number;
  /** A signed link, or null if one couldn't be made. */
  url: string | null;
}

/** Days with at least one photo, newest first. */
export function photoDays(photos: readonly ProgressPhoto[]): string[] {
  return [...new Set(photos.map((p) => p.takenOn))].sort((a, b) => b.localeCompare(a));
}

/** Days with a photo in this pose, newest first. */
export function daysWithPose(photos: readonly ProgressPhoto[], pose: Pose): string[] {
  return photoDays(photos.filter((p) => p.pose === pose));
}

export function photoFor(photos: readonly ProgressPhoto[], day: string, pose: Pose): ProgressPhoto | null {
  return photos.find((p) => p.takenOn === day && p.pose === pose) ?? null;
}

/**
 * The two days to compare at first: the oldest and the newest with this
 * pose. Null with fewer than two such days.
 */
export function defaultComparison(photos: readonly ProgressPhoto[], pose: Pose): { before: string; after: string } | null {
  const days = daysWithPose(photos, pose);
  if (days.length < 2) return null;
  return { before: days[days.length - 1], after: days[0] };
}
