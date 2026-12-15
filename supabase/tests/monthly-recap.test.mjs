// Migration 0063: where each lift stood before a month began, for the
// monthly recap's records.
import { asAnon, asUser, check, createUser, done, errorOf, freshDb } from './harness.mjs';

const db = await freshDb();
const alice = await createUser(db, 'alice@example.com');
const bob = await createUser(db, 'bob@example.com');
await db.query(`update profiles set unit = 'lb'`);

const exerciseId = async (name) =>
  (await db.query(`select id from exercises where user_id is null and name = $1`, [name])).rows[0].id;
const bench = await exerciseId('Barbell Bench Press');
const squat = await exerciseId('Barbell Back Squat');
const row = await exerciseId('Bent-Over Barbell Row');

/** A finished workout and its sets: [exercise, weight, reps, e1rm, warmup?]. */
async function logWorkout(user, startedAt, sets, { imported = false, open = false } = {}) {
  const { rows } = await db.query(
    `insert into workouts (user_id, started_at, ended_at, import_source, import_key)
     values ($1, $2::timestamptz, case when $3::boolean then null else $2::timestamptz + interval '1 hour' end,
             case when $4::boolean then 'strong' end, case when $4::boolean then md5($2::text) end)
     returning id`,
    [user, startedAt, open, imported],
  );
  for (const [i, [exercise, weight, reps, e1rm, warmup = false]] of sets.entries()) {
    await db.query(
      `insert into sets (user_id, workout_id, exercise_id, weight, reps, e1rm, is_warmup, order_index, performed_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz + make_interval(mins => $8 * 40))`,
      [user, rows[0].id, exercise, weight, reps, e1rm, warmup, i, startedAt],
    );
  }
  return rows[0].id;
}

// October: bench 185 (e1rm 215), a 315 warm-up that isn't a best.
await logWorkout(alice, '2026-10-05T17:00:00Z', [
  [bench, 315, 1, 0, true],
  [bench, 185, 5, 215.8],
]);
// Imported, years ago: a heavier bench than anything logged. History counts.
await logWorkout(alice, '2024-03-01T17:00:00Z', [[bench, 205, 1, 205]], { imported: true });
// Started late on October 31, a set after midnight: still before November.
// (Sets are 40 minutes apart: the second is at 12:10 am on November 1.)
await logWorkout(alice, '2026-10-31T23:30:00Z', [[squat, 225, 5, 262.5], [squat, 235, 3, 258.5]]);
// November itself: not before November.
await logWorkout(alice, '2026-11-10T17:00:00Z', [[bench, 195, 5, 227.5], [squat, 245, 5, 285.8]]);
// Imported, dated inside November: harder to beat in November, not before it.
await logWorkout(alice, '2026-11-25T17:00:00Z', [[row, 225, 5, 262.5]], { imported: true });
// Bob's heavier bench is his own.
await logWorkout(bob, '2026-09-01T17:00:00Z', [[bench, 300, 5, 350]]);

const bestsBefore = (user, before, ids) =>
  asUser(db, user, async () =>
    (await db.query(`select * from rpc_bests_before($1, $2::uuid[]) order by best_weight`, [before, ids])).rows,
  );

let rows = await bestsBefore(alice, '2026-11-01T00:00:00Z', [bench, squat, row]);
const byId = Object.fromEntries(rows.map((r) => [r.exercise_id, r]));
check('one row per exercise done before', rows.length === 2, rows);
check('bench: the heaviest weight, imported history included', byId[bench]?.best_weight === 205, byId[bench]);
check('bench: the best estimated max, from another set', byId[bench]?.best_e1rm === 215.8, byId[bench]);
check('a warm-up is never a best', byId[bench]?.best_weight !== 315);
check('a workout started before the month counts, sets after midnight too', byId[squat]?.best_weight === 235 && byId[squat]?.best_e1rm === 262.5, byId[squat]);
check('an exercise never done before has no row', byId[row] === undefined);

const withImports = (user, before, ids, importedBefore) =>
  asUser(db, user, async () =>
    (await db.query(`select * from rpc_bests_before($1, $2::uuid[], $3)`, [before, ids, importedBefore])).rows,
  );
rows = await withImports(alice, '2026-11-01T00:00:00Z', [bench, squat, row], '2026-12-01T00:00:00Z');
check(
  'an import dated inside the month counts when asked, a logged workout there doesn’t',
  rows.length === 3 && rows.find((r) => r.exercise_id === row)?.best_weight === 225
    && rows.find((r) => r.exercise_id === squat)?.best_weight === 235,
  rows,
);
rows = await withImports(alice, '2026-11-01T00:00:00Z', [row], '2026-11-20T00:00:00Z');
check('an import after the cut-off doesn’t', rows.length === 0, rows);

rows = await bestsBefore(alice, '2026-12-01T00:00:00Z', [bench, squat]);
check('a later month counts the month before it', rows.find((r) => r.exercise_id === squat)?.best_weight === 245, rows);

rows = await bestsBefore(alice, '2026-11-01T00:00:00Z', [squat]);
check('only the exercises asked for', rows.length === 1 && rows[0].exercise_id === squat, rows);

rows = await bestsBefore(bob, '2026-11-01T00:00:00Z', [bench, squat]);
check('only your own sets', rows.length === 1 && rows[0].best_weight === 300, rows);

check('empty list, no rows', (await bestsBefore(alice, '2026-11-01T00:00:00Z', [])).length === 0);

const tooMany = Array.from({ length: 501 }, () => bench);
check('at most 500 exercises', /at most 500/.test(await errorOf(() => bestsBefore(alice, '2026-11-01T00:00:00Z', tooMany)) ?? ''));
check(
  'a time is needed',
  /Send a time/.test((await errorOf(() => bestsBefore(alice, null, [bench]))) ?? ''),
);
check(
  'signed out, refused',
  (await errorOf(() => asAnon(db, () => db.query(`select * from rpc_bests_before(now(), array[]::uuid[])`)))) != null,
);

done();
