/**
 * Plate maths for a barbell: which plates go on each side for a total, and
 * the nearest totals that can be loaded when it can't. Pure, no I/O; the
 * setup is kept on the phone by src/lib/plateSetup.ts.
 */

export type PlateUnit = 'lb' | 'kg';

export interface Plate {
  weight: number;
  /** Plates of this size you have, both sides together. Omitted: as many as needed. */
  count?: number;
}

export interface PlateSetup {
  bar: number;
  /** Plate sizes the user has. */
  plates: number[];
}

/** Sizes offered in the setup, largest first. The defaults are switched on. */
export const PLATE_SIZES: Record<PlateUnit, readonly number[]> = {
  lb: [45, 35, 25, 10, 5, 2.5, 1.25],
  kg: [25, 20, 15, 10, 5, 2.5, 1.25, 0.5],
};

export const DEFAULT_PLATE_SETUP: Record<PlateUnit, PlateSetup> = {
  lb: { bar: 45, plates: [45, 35, 25, 10, 5, 2.5] },
  kg: { bar: 20, plates: [25, 20, 15, 10, 5, 2.5, 1.25] },
};

/** A total and the plates on each side for it, largest first. */
export interface Loading {
  total: number;
  perSide: number[];
}

export interface PlateResult {
  /** The target loaded exactly, or null when it can't be. */
  exact: Loading | null;
  /** When not exact: the nearest loadable totals below and above (null where there is none). */
  lower: Loading | null;
  higher: Loading | null;
}

/** Hundredths: every plate in use (1.25, 0.5, 2.5) is a whole number of these. */
const SCALE = 100;
/** Past this many steps per side the search gives up (5,000 lb a side in 0.01s, plenty). */
const MAX_STEPS = 500_000;

/**
 * Plates per side for `target` on a bar weighing `bar`, using only `plates`.
 *
 * Plates go on in pairs, one each side, so a size with an odd count has one
 * spare. Each side is loaded largest plate first, as it's done in a gym: the
 * fewest, heaviest plates that make the weight.
 */
export function loadPlates(target: number, bar: number, plates: readonly Plate[]): PlateResult {
  const none: PlateResult = { exact: null, lower: null, higher: null };
  if (!Number.isFinite(target) || !Number.isFinite(bar) || bar < 0) return none;

  const types = mergeTypes(plates);
  const barUnits = Math.round(bar * SCALE);
  const sideTarget = (Math.round(target * SCALE) - barUnits) / 2;

  if (sideTarget < 0) {
    // Lighter than the bar: the empty bar is the nearest above.
    return { exact: null, lower: null, higher: { total: round2(bar), perSide: [] } };
  }

  const g = types.reduce((acc, t) => gcd(acc, t.units), 0);
  const largest = types.length > 0 ? types[0].units : 0;
  // Search far enough to find the nearest total above, when the plates allow one.
  const limitUnits = Math.ceil(sideTarget) + largest;
  const steps = g > 0 ? Math.floor(limitUnits / g) : 0;
  if (steps > MAX_STEPS) return none;

  const sizes = types.map((t) => t.units / Math.max(g, 1));
  const pairs = types.map((t) => t.pairs);
  const reach = suffixReach(sizes, pairs, steps);

  const loading = (sideSteps: number): Loading => ({
    total: round2((barUnits + 2 * sideSteps * g) / SCALE),
    perSide: build(sideSteps, sizes, pairs, reach).flatMap((count, i) =>
      Array<number>(count).fill(types[i].units / SCALE),
    ),
  });

  const all = reach[0];
  const exactSteps = g > 0 ? sideTarget / g : sideTarget;
  if (Number.isInteger(exactSteps) && exactSteps <= steps && all[exactSteps]) {
    return { exact: loading(exactSteps), lower: null, higher: null };
  }

  let lower: Loading | null = null;
  for (let s = Math.min(steps, Math.floor(exactSteps)); s >= 0; s -= 1) {
    if (all[s]) {
      lower = loading(s);
      break;
    }
  }
  let higher: Loading | null = null;
  for (let s = Math.max(0, Math.ceil(exactSteps)); s <= steps; s += 1) {
    if (all[s]) {
      higher = loading(s);
      break;
    }
  }
  return { exact: null, lower, higher };
}

/**
 * The loadable total nearest `target`: exact if it can be, else the closer of
 * the two either side (the lighter one on a tie). Null when nothing loads.
 */
export function nearestLoadable(target: number, bar: number, plates: readonly Plate[]): Loading | null {
  const r = loadPlates(target, bar, plates);
  if (r.exact) return r.exact;
  if (r.lower && r.higher) {
    return target - r.lower.total <= r.higher.total - target ? r.lower : r.higher;
  }
  return r.lower ?? r.higher;
}

/** Whether `total` goes on the bar exactly with this setup. */
export function isLoadable(total: number, setup: PlateSetup): boolean {
  return loadPlates(total, setup.bar, platesOf(setup)).exact != null;
}

/** The setup's plates, as many as needed of each. */
export function platesOf(setup: PlateSetup): Plate[] {
  return setup.plates.map((weight) => ({ weight }));
}

/** One side's plates as a line: "45 · 45 · 10 · 2.5". */
export function formatPerSide(perSide: readonly number[]): string {
  return perSide.map(formatPlate).join(' · ');
}

/** A plate or bar weight, to the hundredth: 1.25 stays 1.25. */
export function formatPlate(n: number): string {
  return Number(n.toFixed(2)).toString();
}

// --- Saved setup ---------------------------------------------------------------------

export function plateSetupKey(unit: PlateUnit): string {
  return `plate-setup-${unit}`;
}

/** The stored setup, or the unit's defaults for anything missing or broken. */
export function parsePlateSetup(raw: string | null, unit: PlateUnit): PlateSetup {
  const fallback = DEFAULT_PLATE_SETUP[unit];
  if (raw == null) return { ...fallback, plates: [...fallback.plates] };
  try {
    const v = JSON.parse(raw) as { bar?: unknown; plates?: unknown };
    const bar = typeof v.bar === 'number' && Number.isFinite(v.bar) && v.bar >= 0 && v.bar <= 1000 ? v.bar : fallback.bar;
    const offered = PLATE_SIZES[unit];
    const plates = Array.isArray(v.plates)
      ? offered.filter((size) => (v.plates as unknown[]).includes(size))
      : [...fallback.plates];
    return { bar, plates };
  } catch {
    return { ...fallback, plates: [...fallback.plates] };
  }
}

export function serializePlateSetup(setup: PlateSetup): string {
  return JSON.stringify({ bar: setup.bar, plates: setup.plates });
}

// --- Internals -----------------------------------------------------------------------

interface PlateType {
  units: number;
  /** Pairs available; Infinity when unlimited. */
  pairs: number;
}

/** Sizes merged (two entries for 25 add up), largest first, unusable ones dropped. */
function mergeTypes(plates: readonly Plate[]): PlateType[] {
  const byUnits = new Map<number, number>();
  for (const p of plates) {
    if (!Number.isFinite(p.weight) || p.weight <= 0) continue;
    const units = Math.round(p.weight * SCALE);
    if (units <= 0) continue;
    const pairs = p.count == null || !Number.isFinite(p.count) ? Infinity : Math.floor(Math.max(0, p.count) / 2);
    byUnits.set(units, (byUnits.get(units) ?? 0) + pairs);
  }
  return [...byUnits.entries()]
    .filter(([, pairs]) => pairs > 0)
    .map(([units, pairs]) => ({ units, pairs }))
    .sort((a, b) => b.units - a.units);
}

/**
 * reach[i][s]: `s` steps per side can be made from the plates from index i on
 * (the smaller ones). reach[n] is only the empty side.
 */
function suffixReach(sizes: number[], pairs: number[], steps: number): Uint8Array[] {
  const n = sizes.length;
  const reach: Uint8Array[] = new Array<Uint8Array>(n + 1);
  reach[n] = new Uint8Array(steps + 1);
  reach[n][0] = 1;
  for (let i = n - 1; i >= 0; i -= 1) {
    const prev = reach[i + 1];
    const next = new Uint8Array(steps + 1);
    // Fewest of this size needed to reach each total, so a limited count is
    // respected in one pass (the usual bounded-knapsack reachability).
    const used = new Float64Array(steps + 1);
    const size = sizes[i];
    for (let s = 0; s <= steps; s += 1) {
      if (prev[s]) {
        next[s] = 1;
      } else if (s >= size && next[s - size] && used[s - size] < pairs[i]) {
        next[s] = 1;
        used[s] = used[s - size] + 1;
      }
    }
    reach[i] = next;
  }
  return reach;
}

/** How many of each size make `target` steps, taking as many of the largest as still works. */
function build(target: number, sizes: number[], pairs: number[], reach: Uint8Array[]): number[] {
  const counts: number[] = [];
  let left = target;
  for (let i = 0; i < sizes.length; i += 1) {
    let k = Math.min(pairs[i], Math.floor(left / sizes[i]));
    while (k > 0 && !reach[i + 1][left - k * sizes[i]]) k -= 1;
    counts.push(k);
    left -= k * sizes[i];
  }
  return counts;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) [x, y] = [y, x % y];
  return x;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
