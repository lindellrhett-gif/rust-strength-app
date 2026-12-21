/**
 * Reading a workout history exported from another app: Strong, Hevy, or Rust
 * Strength's own CSV export. Pure, no I/O: the screen reads the file and hands
 * the text over (src/data/workoutImport.ts sends the result).
 *
 * Each app writes one row per set. This finds which app made the file from
 * its header, groups the rows into workouts, and turns dates, durations and
 * numbers into what the app stores. Nothing is matched to exercises here
 * (src/domain/exerciseMatch.ts) or turned into rows to save
 * (src/domain/importPlan.ts).
 *
 * What each app writes, from importers that read real exports (the apps
 * don't publish a format, and both have changed it over the years), so
 * columns are found by name, in any order, ignoring case, spaces and
 * punctuation:
 *
 *   Strong 6 (2025 on): semicolon separated, every field quoted, with
 *     Workout #, Date, Workout Name, Duration (sec), Exercise Name, Set Order,
 *     Weight (kg), Reps, RPE, Distance (meters), Seconds, Notes, Workout
 *     Notes. Weights are always kilograms, to five places when the app was
 *     set to pounds (135 lb is 61.23492). Each exercise has a row whose Set
 *     Order is "Rest Timer", with the rest in Seconds ("120.0").
 *   Strong before that: Date, Workout Name, Duration, Exercise Name, Set
 *     Order, Weight, Reps, Distance, Seconds, Notes, Workout Notes, RPE,
 *     comma separated (semicolons in some regions), unused numbers written
 *     as 0. Weights are in whatever unit Strong was set to and the file
 *     doesn't say, so the person confirms it. Older versions add Weight Unit
 *     and Distance Unit columns, which are used when there. Durations look
 *     like 1h 5m, 1h 00m, 45m or 3h.
 *   Both: dates like 2026-12-15 18:02:11; Set Order a number, or W for a
 *     warm-up (D drop set and F failure count as working sets).
 *   Hevy: title, start_time, end_time, description, exercise_title,
 *     superset_id, exercise_notes, set_index (from 0), set_type (normal,
 *     warmup, dropset, failure), weight_kg or weight_lbs, reps, distance_km
 *     or distance_miles (named for the account's units), duration_seconds,
 *     rpe. Dates look like "15 Dec 2026, 18:02", or "Dec 15, 2026, 6:02 PM"
 *     on a US phone, with the month in the app's language ("15 Dez. 2026,
 *     18:02", "15 décembre 2026 à 18:02", "15 12月 2026, 18:02").
 *   Rust Strength (src/domain/workoutExport.ts): one row per set with the
 *     start and end as ISO 8601 times and everything a set stores, so a file
 *     exported here imports back unchanged.
 *
 * A date without a time zone is the phone's local time, as the apps wrote it.
 */

import { detectDelimiter, formulaUnescape, parseCsv, stripBom } from './csv';

export type ImportSource = 'strong' | 'hevy' | 'rust_strength';
export type WeightUnit = 'lb' | 'kg';

export const SOURCE_LABEL: Record<ImportSource, string> = {
  strong: 'Strong',
  hevy: 'Hevy',
  rust_strength: 'Rust Strength',
};

/** One set as the file has it, before it is matched to an exercise. */
export interface RawSet {
  exerciseName: string;
  /** In the file's unit; null when blank. Negative is assistance (Strong). */
  weight: number | null;
  reps: number | null;
  seconds: number | null;
  distance: number | null;
  rpe: number | null;
  isWarmup: boolean;
  /** Only in a Rust Strength file: when the set was logged, ISO 8601. */
  performedAt?: string | null;
  /** Only in a Rust Strength file: the set exactly as it was stored. */
  stored?: {
    isBodyweight: boolean;
    addedWeight: number | null;
    assistWeight: number | null;
  };
}

export interface RawWorkout {
  /** ISO 8601, UTC. */
  startedAt: string;
  endedAt: string;
  /**
   * The start as the file wrote it, a wall-clock time with no zone
   * ("2026-12-01T18:02:11"), for files whose times have none (Strong,
   * Hevy). The server knows the workout by this, so the same file imported
   * again after the phone changes time zone is still the same workouts.
   */
  localStart?: string | null;
  name: string | null;
  note: string | null;
  sets: RawSet[];
}

/** Why rows were left out, with how many. */
export type SkipReason =
  | 'cardio'
  | 'empty'
  | 'badDate'
  | 'future'
  | 'badNumber'
  | 'noExercise'
  | 'tooLong'
  | 'needsBodyweight'
  | 'needsTime'
  | 'needsReps'
  | 'skippedExercise';

export type SkipCounts = Partial<Record<SkipReason, number>>;

export const SKIP_LABEL: Record<SkipReason, string> = {
  cardio: 'cardio with only a distance or time',
  empty: 'no weight, reps or time',
  badDate: 'a date that couldn’t be read',
  future: 'a date in the future',
  badNumber: 'a number that couldn’t be read',
  noExercise: 'no exercise name',
  tooLong: 'more than 150 sets in one workout',
  needsBodyweight: 'assisted, and your bodyweight isn’t set',
  needsTime: 'a timed exercise with no time',
  needsReps: 'no reps',
  skippedExercise: 'an exercise you chose to skip',
};

export interface ParsedFile {
  source: ImportSource;
  /** The unit the file states, or null when the person has to say (Strong). */
  unit: WeightUnit | null;
  workouts: RawWorkout[];
  /** Rows left out, by reason. */
  skipped: SkipCounts;
}

export class ImportFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportFileError';
  }
}

/** What the server takes in one workout, and what the app allows. */
export const MAX_SETS_PER_WORKOUT = 150;
const MAX_NAME = 60;
const MAX_EXERCISE_NAME = 80;
const MAX_NOTE = 2000;
/** A workout can't be longer than this (the server's limit). */
const MAX_WORKOUT_MS = 24 * 3_600_000;

export function addSkip(counts: SkipCounts, reason: SkipReason, n = 1): void {
  counts[reason] = (counts[reason] ?? 0) + n;
}

export function totalSkipped(counts: SkipCounts): number {
  return Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);
}

// --- Columns -----------------------------------------------------------------

/** A header as a key: "Workout Name", "workout_name" and "WORKOUT NAME" are the same. */
export function headerKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

type Columns = Map<string, number>;

function columnsOf(header: readonly string[]): Columns {
  const cols: Columns = new Map();
  header.forEach((h, i) => {
    const key = headerKey(h);
    if (key && !cols.has(key)) cols.set(key, i);
  });
  return cols;
}

/** The first of `keys` the file has. */
function find(cols: Columns, ...keys: string[]): number | undefined {
  for (const k of keys) {
    const i = cols.get(k);
    if (i != null) return i;
  }
  return undefined;
}

/** A unit named in a column header: "Weight (kg)", "weight_lbs". */
function unitFromHeaderKey(key: string): WeightUnit | null {
  if (/(kg|kgs|kilograms?)$/.test(key)) return 'kg';
  if (/(lb|lbs|pounds?)$/.test(key)) return 'lb';
  return null;
}

/** The weight column, by any of its names, and the unit its name gives. */
function weightColumn(cols: Columns): { index: number; unit: WeightUnit | null } | undefined {
  for (const [key, index] of cols) {
    if (!key.startsWith('weight') || key === 'weightunit') continue;
    const rest = key.slice('weight'.length);
    if (rest === '') return { index, unit: null };
    const unit = unitFromHeaderKey(rest);
    if (unit) return { index, unit };
  }
  return undefined;
}

/**
 * A column by its name, also with a unit after it: "Distance (meters)" is
 * the distance column, "Duration (sec)" the duration. Returns what follows
 * the name ("meters", "sec"), so the caller can read the unit.
 */
function suffixedColumn(cols: Columns, names: readonly string[], not: readonly string[] = []): { index: number; rest: string } | undefined {
  for (const name of names) {
    const i = cols.get(name);
    if (i != null) return { index: i, rest: '' };
  }
  for (const [key, index] of cols) {
    const name = names.find((n) => key.startsWith(n));
    if (name && !not.includes(key)) return { index, rest: key.slice(name.length) };
  }
  return undefined;
}

/** A workout length from a Duration cell, plain numbers in the header's unit. */
function durationCell(text: string | undefined, rest: string): number | null {
  const unit = /^(m|min|mins|minute|minutes)$/.test(rest) ? 60 : /^(s|sec|secs|second|seconds)$/.test(rest) ? 1 : null;
  if (unit != null) {
    const n = parseNumber(text);
    if (n != null && !Number.isNaN(n)) return Math.round(n * unit);
  }
  return parseDuration(text);
}

export function detectSource(header: readonly string[]): ImportSource | null {
  const cols = columnsOf(header);
  if (cols.has('workoutstart') && cols.has('exercisename')) return 'rust_strength';
  if (cols.has('exercisetitle') && cols.has('starttime')) return 'hevy';
  if (cols.has('exercisename') && cols.has('date') && (cols.has('setorder') || cols.has('reps'))) return 'strong';
  return null;
}

// --- Values ------------------------------------------------------------------

/**
 * A number as an app or a spreadsheet writes it: "102.5", "102,5" (a comma
 * for the decimal point), " 1,000.5 ". Blank is null; anything else is NaN.
 *
 * `commaDecimal` false is for a comma-separated file, where a comma inside a
 * number (a quoted cell) groups thousands when it is followed by groups of
 * three digits: "1,000" is a thousand there. Files that write a comma for
 * the decimal point separate columns with semicolons instead.
 */
export function parseNumber(raw: string | undefined, commaDecimal = true): number | null {
  const s = (raw ?? '').trim().replace(/\s/g, '');
  if (s === '') return null;
  let t = s;
  if (!commaDecimal && /^[+-]?\d{1,3}(,\d{3})+$/.test(t)) {
    t = t.replace(/,/g, '');
  } else if (t.includes(',') && t.includes('.')) {
    // Whichever comes last is the decimal point.
    t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (t.includes(',')) {
    t = t.replace(',', '.');
  }
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
}

/**
 * Month names and their short forms in the languages Hevy writes dates in,
 * lower case and without the dot: English, German, French, Spanish,
 * Italian, Portuguese, Dutch, Russian and the Scandinavian short forms.
 * None means two months.
 */
const MONTH_NAMES: readonly (readonly string[])[] = [
  ['jan', 'january', 'januar', 'jän', 'jänner', 'janv', 'janvier', 'ene', 'enero', 'gen', 'gennaio', 'janeiro', 'januari', 'янв', 'январь', 'января'],
  ['feb', 'february', 'februar', 'févr', 'février', 'fev', 'fevr', 'febrero', 'febbraio', 'fevereiro', 'februari', 'фев', 'февр', 'февраль', 'февраля'],
  ['mar', 'march', 'mär', 'märz', 'mrz', 'mars', 'marzo', 'março', 'mrt', 'maart', 'мар', 'март', 'марта'],
  ['apr', 'april', 'avr', 'avril', 'abr', 'abril', 'aprile', 'апр', 'апрель', 'апреля'],
  ['may', 'mai', 'mayo', 'mag', 'maggio', 'maio', 'mei', 'maj', 'май', 'мая'],
  ['jun', 'june', 'juni', 'juin', 'junio', 'giu', 'giugno', 'junho', 'июн', 'июнь', 'июня'],
  ['jul', 'july', 'juli', 'juil', 'juillet', 'julio', 'lug', 'luglio', 'julho', 'июл', 'июль', 'июля'],
  ['aug', 'august', 'août', 'aout', 'ago', 'agosto', 'augustus', 'авг', 'август', 'августа'],
  ['sep', 'sept', 'september', 'septembre', 'septiembre', 'set', 'settembre', 'setembro', 'сен', 'сент', 'сентябрь', 'сентября'],
  ['oct', 'october', 'okt', 'oktober', 'octobre', 'octubre', 'ott', 'ottobre', 'out', 'outubro', 'окт', 'октябрь', 'октября'],
  ['nov', 'november', 'novembre', 'noviembre', 'novembro', 'ноя', 'нояб', 'ноябрь', 'ноября'],
  ['dec', 'december', 'dez', 'dezember', 'des', 'desember', 'déc', 'décembre', 'dic', 'diciembre', 'dicembre', 'dezembro', 'дек', 'декабрь', 'декабря'],
];

const MONTHS: ReadonlyMap<string, number> = new Map(MONTH_NAMES.flatMap((names, i) => names.map((n) => [n, i + 1] as const)));

/** A month from its name in any of those languages, or "12月" / "12월" (Japanese, Chinese, Korean). */
function monthNumber(name: string): number | undefined {
  const n = name.normalize('NFC').toLowerCase().replace(/\.$/, '');
  const cjk = /^(\d{1,2})\s*[月월]$/.exec(n);
  if (cjk) return +cjk[1];
  // Failing the list, a longer name by its first three letters, as English
  // and most other languages share them ("augusti", "marts", "febr").
  return MONTHS.get(n) ?? (n.length > 3 ? MONTHS.get(n.slice(0, 3)) : undefined);
}

/** Hours on a 12-hour clock, when there's an AM or PM. */
function hour24(h: number, ampm: string | undefined): number {
  if (!ampm) return h;
  const pm = ampm.toLowerCase().startsWith('p');
  return (h % 12) + (pm ? 12 : 0);
}

function localDate(y: number, mo: number, d: number, h = 0, mi = 0, s = 0): Date | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  const date = new Date(y, mo - 1, d, h, mi, s);
  // 31 February rolls over into March: not a real date.
  return date.getMonth() === mo - 1 && date.getDate() === d ? date : null;
}

/**
 * A date and time as the apps write them. With a zone (Z or +01:00) it is
 * that instant; without one it is the phone's local time. Null when it can't
 * be read. Day-first and month-first numbers (03/04/2026) are ambiguous, so
 * they aren't guessed at.
 */
export function parseDateTime(raw: string | undefined): Date | null {
  const s = (raw ?? '').trim();
  if (!s) return null;

  // ISO 8601 with a zone: an exact instant.
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const t = Date.parse(s.replace(' ', 'T').replace(/\s+/g, '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    return Number.isNaN(t) ? null : new Date(t);
  }

  // 2026-12-15 18:02(:11), 2026/12/15T18:02, or a date alone (noon, so a zone
  // never moves it to another day).
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ,]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*([ap]\.?m\.?)?)?$/i.exec(s);
  if (m) {
    if (m[4] == null) return localDate(+m[1], +m[2], +m[3], 12);
    return localDate(+m[1], +m[2], +m[3], hour24(+m[4], m[7]), +m[5], m[6] ? +m[6] : 0);
  }

  // Hevy: 15 Dec 2026, 18:02 (also 15 December 2026 18:02:11), in the
  // app's language: "15. Dez. 2026, 18:02", "15 décembre 2026 à 18:02",
  // "15 de dic. de 2026, 6:02 p. m.", "15. dec. 2026 kl. 18.02",
  // "15 12月 2026, 18:02".
  m = /^(\d{1,2})\.?\s+(?:de\s+)?(\p{L}+\.?|\d{1,2}\s*[月월])\s+(?:de\s+)?(\d{4})(?:[\s,]+(?:\p{L}{1,5}[.,]*\s+){0,2}(\d{1,2})[:.](\d{2})(?::(\d{2}))?\s*([ap]\.?\s?m\.?)?)?$/iu.exec(s);
  if (m) {
    const mo = monthNumber(m[2]);
    if (!mo) return null;
    if (m[4] == null) return localDate(+m[3], mo, +m[1], 12);
    return localDate(+m[3], mo, +m[1], hour24(+m[4], m[7]), +m[5], m[6] ? +m[6] : 0);
  }

  // Dec 15, 2026, 6:02 PM
  m = /^([a-z]+\.?)\s+(\d{1,2}),?\s+(\d{4})(?:[\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?)?$/i.exec(s);
  if (m) {
    const mo = monthNumber(m[1]);
    if (!mo) return null;
    if (m[4] == null) return localDate(+m[3], mo, +m[2], 12);
    return localDate(+m[3], mo, +m[2], hour24(+m[4], m[7]), +m[5], m[6] ? +m[6] : 0);
  }
  return null;
}

/**
 * A workout's length in seconds: "1h 5m", "45m", "1h", "90s", "01:05:00",
 * "65:00" (minutes and seconds), or a plain number of seconds. Null when
 * blank or unreadable.
 */
export function parseDuration(raw: string | undefined): number | null {
  const s = (raw ?? '').trim().toLowerCase();
  if (!s) return null;
  // Strong 6 writes plain seconds, sometimes with a decimal ("3900.0").
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  let m = /^(\d+):(\d{2}):(\d{2})$/.exec(s);
  if (m) return +m[1] * 3600 + +m[2] * 60 + +m[3];
  m = /^(\d+):(\d{2})$/.exec(s);
  if (m) return +m[1] * 60 + +m[2];
  const parts = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?|s|sec|secs|seconds?)\b/g)];
  if (parts.length === 0 || parts.map((p) => p[0]).join('').replace(/\s/g, '') !== s.replace(/\s/g, '')) return null;
  let total = 0;
  for (const [, n, unit] of parts) {
    const v = Number(n);
    total += unit.startsWith('h') ? v * 3600 : unit.startsWith('m') ? v * 60 : v;
  }
  return Math.round(total);
}

/** An RPE the app can store (5 to 10), or null. Apps write 0 or blank for none. */
function cleanRpe(n: number | null): number | null {
  if (n == null || Number.isNaN(n) || n < 5 || n > 10) return null;
  return Math.round(n * 2) / 2;
}

/**
 * The first `max` characters, counted as the server counts them (code
 * points), so an emoji is never cut in half: half of one is text the server
 * can't read, and it would refuse the whole chunk.
 */
function firstChars(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join('');
}

function clip(text: string | undefined, max: number): string | null {
  const t = (text ?? '').trim();
  return t ? firstChars(t, max).trim() : null;
}

/** An exercise name from a cell, trimmed and cut to length. */
const exerciseName = (text: string | undefined) => firstChars((text ?? '').trim(), MAX_EXERCISE_NAME).trim();

const pad2 = (n: number) => String(n).padStart(2, '0');

/** A time as the phone's clock shows it, "2026-12-01T18:02:11". */
function wallClock(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/**
 * Rows of one workout: the same start second and the same name, compared as the
 * server compares them (trimmed, cut to length, any case), so "Push" and
 * "push " aren't sent as two workouts the server then calls one.
 */
function groupKey(start: Date | null, name: string | undefined): string {
  // The start to the second, however the cell wrote it ("18:02" or "18:02:00").
  const second = start ? Math.floor(start.getTime() / 1000) : 'none';
  return `${second}\u0000${(clip(name, MAX_NAME) ?? '').toLowerCase()}`;
}

/** The earliest workout the server takes. */
const EARLIEST = Date.UTC(2000, 0, 1);

// --- Rows into workouts ----------------------------------------------------------

/** One row, read the same way whichever app made it. */
interface Row {
  /** Identifies the workout the row belongs to. */
  group: string;
  start: Date | null;
  end: Date | null;
  durationSeconds: number | null;
  workoutName: string | null;
  workoutNote: string | null;
  exerciseNote: string | null;
  set: RawSet;
  /** The row's own unit, when the file gives one per row. */
  unit: WeightUnit | null;
  /** Position in the workout, when the file gives it (Rust Strength). */
  order: number | null;
  /** A rest between sets, which Strong writes as a row of its own. */
  restTimer?: boolean;
}

const at = (row: readonly string[], i: number | undefined): string | undefined => (i == null ? undefined : row[i]);

function unitWord(raw: string | undefined): WeightUnit | null {
  const k = headerKey(raw ?? '');
  if (k === 'kg' || k === 'kgs') return 'kg';
  if (k === 'lb' || k === 'lbs') return 'lb';
  return null;
}

/**
 * Whether a Strong row is a rest between sets rather than a set. Set Order is
 * a number ("1", or "1.0" as Strong 6 writes its other numbers), or W, D or
 * F for warm-up, drop and failure sets. "Rest Timer" is a rest. Any other
 * word is one too when the row has no weight or reps, as a rest timer's has
 * only its seconds; with them it is read as a set.
 */
function isRestRow(setOrder: string | undefined, weight: number | null, reps: number | null): boolean {
  const order = (setOrder ?? '').trim();
  if (/^(\d+(\.0+)?|[wdf]\d*)?$/i.test(order)) return false;
  if (/rest|timer/i.test(order)) return true;
  return !((weight ?? 0) !== 0 || (reps ?? 0) > 0);
}

function readRows(
  source: ImportSource,
  header: readonly string[],
  body: readonly string[][],
  delimiter: string,
): { rows: Row[]; unit: WeightUnit | null } {
  const num = (raw: string | undefined) => parseNumber(raw, delimiter !== ',');
  const cols = columnsOf(header);
  const weight = weightColumn(cols);
  const reps = find(cols, 'reps', 'rep');
  const rpe = find(cols, 'rpe');

  if (source === 'hevy') {
    const c = {
      title: find(cols, 'title'),
      start: find(cols, 'starttime'),
      end: find(cols, 'endtime'),
      description: find(cols, 'description'),
      exercise: find(cols, 'exercisetitle'),
      exerciseNotes: find(cols, 'exercisenotes'),
      setType: find(cols, 'settype'),
      distance: find(cols, 'distancekm', 'distancemiles', 'distancemi', 'distance'),
      seconds: find(cols, 'durationseconds', 'duration', 'seconds'),
    };
    return {
      unit: weight?.unit ?? null,
      rows: body.map((r) => ({
        group: groupKey(parseDateTime(at(r, c.start)), at(r, c.title)),
        start: parseDateTime(at(r, c.start)),
        end: parseDateTime(at(r, c.end)),
        durationSeconds: null,
        workoutName: clip(at(r, c.title), MAX_NAME),
        workoutNote: clip(at(r, c.description), MAX_NOTE),
        exerciseNote: clip(at(r, c.exerciseNotes), 500),
        unit: null,
        order: null,
        set: {
          exerciseName: exerciseName(at(r, c.exercise)),
          weight: num(at(r, weight?.index)),
          reps: num(at(r, reps)),
          seconds: num(at(r, c.seconds)),
          distance: num(at(r, c.distance)),
          rpe: num(at(r, rpe)),
          isWarmup: /warm/i.test(at(r, c.setType) ?? ''),
        },
      })),
    };
  }

  if (source === 'strong') {
    const c = {
      date: find(cols, 'date'),
      name: find(cols, 'workoutname'),
      duration: suffixedColumn(cols, ['workoutduration', 'duration']),
      exercise: find(cols, 'exercisename'),
      setOrder: find(cols, 'setorder'),
      weightUnit: find(cols, 'weightunit'),
      distance: suffixedColumn(cols, ['distance'], ['distanceunit'])?.index,
      seconds: find(cols, 'seconds'),
      notes: find(cols, 'notes'),
      workoutNotes: find(cols, 'workoutnotes'),
    };
    return {
      unit: weight?.unit ?? null,
      rows: body.map((r) => ({
        // Not by Strong 6's Workout #: the server knows a workout by its start
        // and name alone, so two numbers with both the same are one workout.
        group: groupKey(parseDateTime(at(r, c.date)), at(r, c.name)),
        start: parseDateTime(at(r, c.date)),
        end: null,
        durationSeconds: durationCell(at(r, c.duration?.index), c.duration?.rest ?? ''),
        workoutName: clip(at(r, c.name), MAX_NAME),
        workoutNote: clip(at(r, c.workoutNotes), MAX_NOTE),
        exerciseNote: clip(at(r, c.notes), 500),
        unit: unitWord(at(r, c.weightUnit)),
        order: null,
        restTimer: isRestRow(at(r, c.setOrder), num(at(r, weight?.index)), num(at(r, reps))),
        set: {
          exerciseName: exerciseName(at(r, c.exercise)),
          weight: num(at(r, weight?.index)),
          reps: num(at(r, reps)),
          seconds: num(at(r, c.seconds)),
          distance: num(at(r, c.distance)),
          rpe: num(at(r, rpe)),
          isWarmup: /^w/i.test((at(r, c.setOrder) ?? '').trim()),
        },
      })),
    };
  }

  // Rust Strength.
  const c = {
    start: find(cols, 'workoutstart'),
    end: find(cols, 'workoutend'),
    name: find(cols, 'workoutname'),
    notes: find(cols, 'workoutnotes'),
    exercise: find(cols, 'exercisename'),
    setOrder: find(cols, 'setorder'),
    setTime: find(cols, 'settime'),
    unit: find(cols, 'unit'),
    seconds: find(cols, 'seconds'),
    warmup: find(cols, 'warmup'),
    bodyweight: find(cols, 'bodyweight'),
    added: find(cols, 'addedweight'),
    assist: find(cols, 'assistweight'),
  };
  const yes = (v: string | undefined) => /^(yes|true|1|y)$/i.test((v ?? '').trim());
  return {
    unit: null,
    rows: body.map((r) => ({
      group: groupKey(parseDateTime(at(r, c.start)), formulaUnescape(at(r, c.name))),
      start: parseDateTime(at(r, c.start)),
      end: parseDateTime(at(r, c.end)),
      durationSeconds: null,
      // Our export guards text against spreadsheet formulas (formulaEscape).
      workoutName: clip(formulaUnescape(at(r, c.name)), MAX_NAME),
      workoutNote: clip(formulaUnescape(at(r, c.notes)), MAX_NOTE),
      exerciseNote: null,
      unit: unitWord(at(r, c.unit)),
      order: num(at(r, c.setOrder)),
      set: {
        exerciseName: exerciseName(formulaUnescape(at(r, c.exercise))),
        weight: num(at(r, weight?.index)),
        reps: num(at(r, reps)),
        seconds: num(at(r, c.seconds)),
        distance: null,
        rpe: num(at(r, rpe)),
        isWarmup: yes(at(r, c.warmup)),
        performedAt: parseDateTime(at(r, c.setTime))?.toISOString() ?? null,
        stored: {
          isBodyweight: yes(at(r, c.bodyweight)),
          addedWeight: num(at(r, c.added)),
          assistWeight: num(at(r, c.assist)),
        },
      },
    })),
  };
}

const KG_PER_LB = 0.45359237;

/** A weight from one unit in another, to 0.01. */
export function convertWeight(value: number, from: WeightUnit, to: WeightUnit): number {
  if (from === to) return value;
  const v = from === 'kg' ? value / KG_PER_LB : value * KG_PER_LB;
  return Math.round(v * 100) / 100;
}

function convertSet(set: RawSet, from: WeightUnit, to: WeightUnit): RawSet {
  if (from === to) return set;
  const conv = (n: number | null) => (n == null || Number.isNaN(n) ? n : convertWeight(n, from, to));
  return {
    ...set,
    weight: conv(set.weight),
    stored: set.stored && {
      ...set.stored,
      addedWeight: conv(set.stored.addedWeight),
      assistWeight: conv(set.stored.assistWeight),
    },
  };
}

/**
 * The workouts with every weight in another unit, to 0.01. The screen uses
 * this to send weights in the profile's unit, so Strong's 61.23492 kg (135
 * lb to Strong) is saved for a pounds profile as 135, not rounded to 61.23
 * kg first and then converted to 134.99.
 */
export function workoutsInUnit(workouts: readonly RawWorkout[], from: WeightUnit, to: WeightUnit): RawWorkout[] {
  if (from === to) return [...workouts];
  return workouts.map((w) => ({ ...w, sets: w.sets.map((s) => convertSet(s, from, to)) }));
}

/** Whether a set has a number that couldn't be read. */
function hasBadNumber(set: RawSet): boolean {
  const nums = [set.weight, set.reps, set.seconds, set.distance, set.rpe, set.stored?.addedWeight, set.stored?.assistWeight];
  return nums.some((n) => n != null && Number.isNaN(n));
}

/**
 * Reads a whole file. Throws ImportFileError when it isn't a file from one of
 * the apps; rows that can't be used are counted in `skipped` instead.
 */
export function parseWorkoutFile(text: string, now: Date = new Date()): ParsedFile {
  const clean = stripBom(text);
  const delimiter = detectDelimiter(clean);
  const table = parseCsv(clean, delimiter);
  if (table.length === 0) throw new ImportFileError('This file is empty.');
  const [header, ...body] = table;
  const source = detectSource(header);
  if (!source) {
    throw new ImportFileError('This file isn’t an export from Strong, Hevy or Rust Strength. Export a CSV from the app and try again.');
  }

  const { rows, unit: headerUnit } = readRows(source, header, body, delimiter);
  const skipped: SkipCounts = {};

  // The file's unit: from a header (Hevy), else the first unit any row gives.
  const fileUnit: WeightUnit | null = headerUnit ?? rows.find((r) => r.unit)?.unit ?? null;

  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    // A rest between sets isn't a set, whatever else the row has.
    if (row.restTimer) continue;
    if (!row.set.exerciseName) {
      addSkip(skipped, 'noExercise');
      continue;
    }
    // Before 2000 is a phone with its clock reset, and the server refuses it.
    if (!row.start || row.start.getTime() < EARLIEST) {
      addSkip(skipped, 'badDate');
      continue;
    }
    if (row.start.getTime() > now.getTime()) {
      addSkip(skipped, 'future');
      continue;
    }
    if (hasBadNumber(row.set)) {
      addSkip(skipped, 'badNumber');
      continue;
    }
    const s = row.set;
    const hasLoad = (s.weight ?? 0) !== 0 || (s.reps ?? 0) > 0 || (s.seconds ?? 0) > 0;
    // Distance with no reps: a run or a row on the erg, which this app logs
    // as an activity, not a set.
    if ((s.distance ?? 0) > 0 && !((s.reps ?? 0) > 0)) {
      addSkip(skipped, 'cardio');
      continue;
    }
    if (!hasLoad) {
      addSkip(skipped, 'empty');
      continue;
    }
    const list = groups.get(row.group) ?? [];
    list.push(row);
    groups.set(row.group, list);
  }

  const workouts: RawWorkout[] = [];
  for (const list of groups.values()) {
    const first = list[0];
    const start = first.start!;
    const ordered = source === 'rust_strength' && list.every((r) => r.order != null)
      ? [...list].sort((a, b) => a.order! - b.order!)
      : list;
    let end = list.find((r) => r.end)?.end ?? null;
    if (!end) {
      const seconds = list.find((r) => r.durationSeconds != null)?.durationSeconds ?? 0;
      end = new Date(start.getTime() + seconds * 1000);
    }
    // An end before the start, or more than a day after it, is a broken
    // clock: keep the session, without the length.
    if (end.getTime() < start.getTime() || end.getTime() - start.getTime() > MAX_WORKOUT_MS) end = start;
    // Never finishing in the future, which the server refuses.
    if (end.getTime() > now.getTime()) end = now;

    const exerciseNotes: string[] = [];
    for (const r of ordered) {
      const line = r.exerciseNote ? `${r.set.exerciseName}: ${r.exerciseNote}` : null;
      if (line && !exerciseNotes.includes(line)) exerciseNotes.push(line);
    }
    const note = [list.find((r) => r.workoutNote)?.workoutNote, ...exerciseNotes].filter(Boolean).join('\n');

    let sets = ordered.map((r) => {
      const rowUnit = r.unit ?? fileUnit;
      const set = { ...r.set, rpe: cleanRpe(r.set.rpe) };
      return rowUnit && fileUnit ? convertSet(set, rowUnit, fileUnit) : set;
    });
    if (sets.length > MAX_SETS_PER_WORKOUT) {
      addSkip(skipped, 'tooLong', sets.length - MAX_SETS_PER_WORKOUT);
      sets = sets.slice(0, MAX_SETS_PER_WORKOUT);
    }

    workouts.push({
      startedAt: start.toISOString(),
      endedAt: end.toISOString(),
      // Read in the phone's zone, so written back in it: the file's own text.
      localStart: source === 'rust_strength' ? null : wallClock(start),
      name: first.workoutName,
      note: note ? firstChars(note, MAX_NOTE) : null,
      sets,
    });
  }
  workouts.sort((a, b) => a.startedAt.localeCompare(b.startedAt));

  return { source, unit: fileUnit, workouts, skipped };
}

/** Each distinct exercise name in the file, as first written, with how many sets it has. */
export function distinctExercises(workouts: readonly RawWorkout[]): { name: string; key: string; sets: number }[] {
  const byKey = new Map<string, { name: string; key: string; sets: number }>();
  for (const w of workouts) {
    for (const s of w.sets) {
      const key = exerciseKey(s.exerciseName);
      const entry = byKey.get(key);
      if (entry) entry.sets += 1;
      else byKey.set(key, { name: s.exerciseName, key, sets: 1 });
    }
  }
  return [...byKey.values()].sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name));
}

/** "Bench Press (Barbell)" and "bench press (barbell) " are one exercise. */
export function exerciseKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Rows or sets left out, a line each, most first: "3 sets: cardio with only a distance or time". */
export function describeSkipped(counts: SkipCounts): string[] {
  return (Object.entries(counts) as [SkipReason, number][])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([reason, n]) => `${n} ${n === 1 ? 'set' : 'sets'}: ${SKIP_LABEL[reason]}`);
}

/** Two counts of what was left out, added up. */
export function mergeSkipped(a: SkipCounts, b: SkipCounts): SkipCounts {
  const out: SkipCounts = { ...a };
  for (const [reason, n] of Object.entries(b) as [SkipReason, number][]) addSkip(out, reason, n);
  return out;
}
