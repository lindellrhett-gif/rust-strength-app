/**
 * The exercise picker leads with what this person actually does, instead of
 * making them scroll an A to Z list of every exercise for each set.
 */

/** How many recent exercises sit above the full list. */
export const RECENT_EXERCISE_COUNT = 8;

/** Unique exercise ids from sets listed newest first, most recent first. */
export function recentExerciseIds(
  sets: readonly { exercise_id: string }[],
  max = RECENT_EXERCISE_COUNT,
): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const s of sets) {
    if (seen.has(s.exercise_id)) continue;
    seen.add(s.exercise_id);
    ids.push(s.exercise_id);
    if (ids.length >= max) break;
  }
  return ids;
}

/**
 * The options split in two: those named in `ids` (in that order, skipping any
 * that no longer exist) and everything else, in its own order.
 */
export function pinFirst<T extends { id: string }>(
  options: readonly T[],
  ids: readonly string[],
): { pinned: T[]; rest: T[] } {
  const byId = new Map(options.map((o) => [o.id, o]));
  const pinned = ids.map((id) => byId.get(id)).filter((o): o is T => o != null);
  const taken = new Set(pinned.map((o) => o.id));
  return { pinned, rest: options.filter((o) => !taken.has(o.id)) };
}
