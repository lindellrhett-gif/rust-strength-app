// Migration 0062: importing workouts from Strong, Hevy and our own CSV, and
// what that imported history counts for.
import { asUser, check, createUser, done, errorOf, freshDb } from './harness.mjs';

const db = await freshDb();
const alice = await createUser(db, 'alice@example.com');
const bob = await createUser(db, 'bob@example.com');
await db.query(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [alice, bob]);
await db.query(`update profiles set share_workouts = true, unit = 'lb'`);

const exerciseId = async (name) =>
  (await db.query(`select id from exercises where user_id is null and name = $1`, [name])).rows[0].id;
const bench = await exerciseId('Barbell Bench Press');
const squat = await exerciseId('Barbell Back Squat');
const plank = await exerciseId('Plank');

const day = (n) => new Date(Date.now() - n * 86_400_000);
const iso = (d) => d.toISOString();
const later = (d, minutes) => new Date(d.getTime() + minutes * 60_000);

/** A Strong-style workout n days ago: bench in kg, then a plank. */
const strongWorkout = (n, name = 'Push day') => ({
  started_at: iso(day(n)),
  ended_at: iso(later(day(n), 60)),
  name,
  note: 'Felt good',
  sets: [
    { exercise_id: bench, weight: 20, reps: 10, rpe: null, is_warmup: true },
    { exercise_id: bench, weight: 100, reps: 5, rpe: 8, is_warmup: false },
    { exercise_id: plank, weight: 0, reps: 1, duration_seconds: 60, is_bodyweight: true, added_weight: 0 },
  ],
});

const importAs = (user, workouts, source = 'strong', unit = 'kg') =>
  asUser(db, user, async () =>
    (await db.query(`select * from rpc_import_workouts($1, $2, $3::jsonb)`, [source, unit, JSON.stringify(workouts)]))
      .rows[0],
  );

// --- Importing -------------------------------------------------------------
const history = [strongWorkout(40), strongWorkout(20), strongWorkout(3, 'Legs')];
let result = await importAs(alice, history);
check('three workouts and nine sets go in', result.added === 3 && result.duplicates === 0 && result.sets_added === 9, result);

const { rows: imported } = await db.query(
  `select * from workouts where user_id = $1 order by started_at`,
  [alice],
);
check('marked with where they came from', imported.every((w) => w.import_source === 'strong' && w.import_key?.startsWith('strong:')), imported);
check('finished, with name and note', imported.every((w) => w.ended_at && w.name && w.note === 'Felt good'));

const { rows: sets } = await db.query(
  `select * from sets where workout_id = $1 order by order_index`,
  [imported[0].id],
);
check('kg converted to the profile’s lb', Math.abs(sets[1].weight - 220.46) < 0.01, sets[1].weight);
check('sets keep their order, a second apart', sets.map((s) => s.order_index).join() === '0,1,2'
  && new Date(sets[1].performed_at) - new Date(sets[0].performed_at) === 1000, sets.map((s) => s.performed_at));
check('a warm-up has no estimated max', sets[0].e1rm === 0 && sets[0].is_warmup, sets[0]);
// 100 kg x 5 at RPE 8: Epley on 7 reps = 123.3 kg, in lb.
check('the estimated max is the app’s formula, in lb', Math.abs(sets[1].e1rm - 123.3 / 0.45359237) < 0.1, sets[1].e1rm);
check('a hold is one rep with its time', sets[2].reps === 1 && sets[2].duration_seconds === 60, sets[2]);

// --- Again: nothing twice ----------------------------------------------------
result = await importAs(alice, history);
check('the same file again adds nothing', result.added === 0 && result.duplicates === 3 && result.sets_added === 0, result);
const count = async (user) => Number((await db.query(`select count(*) from workouts where user_id = $1`, [user])).rows[0].count);
check('still three workouts', (await count(alice)) === 3);

// A session logged in the app, then exported and imported back.
const { rows: logged } = await db.query(
  `insert into workouts (user_id, name, started_at, ended_at)
   values ($1, 'Pull', now() - interval '2 days', now() - interval '2 days' + interval '1 hour') returning *`,
  [alice],
);
await db.query(
  `insert into sets (user_id, workout_id, exercise_id, weight, reps, e1rm) values ($1, $2, $3, 135, 5, 157.5)`,
  [alice, logged[0].id, squat],
);
result = await importAs(alice, [{ ...strongWorkout(2, 'Pull'), started_at: logged[0].started_at.toISOString(), ended_at: logged[0].ended_at.toISOString() }], 'rust_strength', 'lb');
check('a session already in the log is a duplicate', result.added === 0 && result.duplicates === 1, result);

// Same start second but a different name is another session, so it goes in;
// the same name in other letter case is still the same one.
const dave = await createUser(db, 'dave@example.com');
const { rows: daveLogged } = await db.query(
  `insert into workouts (user_id, name, started_at, ended_at)
   values ($1, 'Pull', date_trunc('second', now() - interval '5 days'), date_trunc('second', now() - interval '5 days') + interval '1 hour') returning *`,
  [dave],
);
const atDaves = (name) => ({
  ...strongWorkout(5, name),
  started_at: daveLogged[0].started_at.toISOString(),
  ended_at: daveLogged[0].ended_at.toISOString(),
});
result = await importAs(dave, [atDaves('Legs')]);
check('the same start with another name is added', result.added === 1 && result.duplicates === 0, result);
result = await importAs(dave, [atDaves('PULL')], 'hevy');
check('the same start and name in other case is a duplicate', result.added === 0 && result.duplicates === 1, result);

// A Strong file has no time zone, so the phone sends the start as the file
// wrote it too. Imported again after the phone moved five hours east, the
// instants all shift, but it's the same file and adds nothing.
const zoned = (hoursEast) => ({
  ...strongWorkout(9, 'Travel'),
  started_at: iso(later(day(9), -60 * hoursEast)),
  ended_at: iso(later(day(9), 60 - 60 * hoursEast)),
  local_start: '2026-12-06T18:02:11',
});
result = await importAs(dave, [zoned(0)]);
check('a zoneless workout goes in', result.added === 1, result);
result = await importAs(dave, [zoned(5)]);
check('the same file after a time-zone change adds nothing', result.added === 0 && result.duplicates === 1, result);

// --- The mark stays -------------------------------------------------------------
await asUser(db, alice, () =>
  db.query(`update workouts set import_source = null, import_key = null, name = 'Renamed' where id = $1`, [imported[0].id]),
);
const { rows: after } = await db.query(`select name, import_source from workouts where id = $1`, [imported[0].id]);
check('an imported workout can be renamed but stays imported', after[0].name === 'Renamed' && after[0].import_source === 'strong', after[0]);

// --- Checked first -----------------------------------------------------------
const refused = async (workouts, pattern, label, opts = {}) => {
  const e = await errorOf(() => importAs(opts.user ?? alice, workouts, opts.source, opts.unit));
  check(label, e != null && pattern.test(e), e);
};
const future = { ...strongWorkout(1), started_at: iso(later(new Date(), 60)), ended_at: iso(later(new Date(), 120)) };
await refused([future], /not in the future/, 'a workout in the future is refused');
await refused([{ ...strongWorkout(5), started_at: '1999-12-31T10:00:00Z', ended_at: '1999-12-31T11:00:00Z' }], /believable/, 'one before 2000 is refused');
await refused([{ ...strongWorkout(5), ended_at: iso(later(day(5), 60 * 30)) }], /believable/, 'a 30-hour workout is refused');
await refused(Array.from({ length: 51 }, (_, i) => strongWorkout(100 + i)), /at most 50/, 'more than 50 workouts a call is refused');
await refused([{ ...strongWorkout(6), sets: [] }], /1 to 150 sets/, 'a workout with no sets is refused');
await refused([{ ...strongWorkout(6), sets: [{ exercise_id: bench, weight: 5000, reps: 5 }] }], /out of range/, 'a 5000 kg set is refused');
await refused([{ ...strongWorkout(6), sets: [{ exercise_id: bench, weight: 100, reps: 0 }] }], /1 to 1000/, 'zero reps is refused');
await refused([{ ...strongWorkout(6), sets: [{ exercise_id: bench, weight: 100, reps: 2.5 }] }], /whole number/, 'half a rep is refused');
await refused([{ ...strongWorkout(6), sets: [{ exercise_id: bench, weight: 100, reps: 5, rpe: 3 }] }], /RPE/, 'an RPE under 5 is refused');
await refused([{ ...strongWorkout(6), sets: [{ exercise_id: bench, weight: '100', reps: 5 }] }], /missing/, 'a weight sent as text is refused');
await refused([{ ...strongWorkout(6), name: 'x'.repeat(61) }], /60 characters/, 'a 61-character name is refused');
const { ended_at: _end, ...noEnd } = strongWorkout(6);
await refused([noEnd], /missing its times or sets/, 'a workout without an end is refused');
const { sets: _sets, ...noSets } = strongWorkout(6);
await refused([noSets], /missing its times or sets/, 'a workout without sets is refused');
await refused([{ ...strongWorkout(6), local_start: 'yesterday' }], /local start/, 'a local start that isn’t a wall-clock time is refused');
await refused([{ ...strongWorkout(6), sets: [{ exercise_id: bench, reps: 5 }] }], /missing/, 'a set without a weight is refused');
await refused([{ ...strongWorkout(6), sets: [{ exercise_id: bench, weight: 100 }] }], /missing/, 'a set without reps is refused');
await refused([strongWorkout(6)], /Unknown import source/, 'an unknown source is refused', { source: 'fitbod' });
await refused([strongWorkout(6)], /lb or kg/, 'an unknown unit is refused', { unit: 'stone' });

const { rows: bobsOwn } = await db.query(
  `insert into exercises (user_id, name, muscle_group, is_custom) values ($1, 'Bob press', 'chest', true) returning id`,
  [bob],
);
await refused([{ ...strongWorkout(6), sets: [{ exercise_id: bobsOwn[0].id, weight: 50, reps: 5 }] }], /wasn.t found/, 'someone else’s custom exercise is refused');
check('nothing from the refused calls was written', (await count(alice)) === 4, await count(alice));

const signedOut = await errorOf(() =>
  db.query(`select * from rpc_import_workouts('strong', 'kg', $1::jsonb)`, [JSON.stringify([strongWorkout(7)])]),
);
check('signed out, nothing happens', signedOut != null, signedOut);

// --- What imported history counts for ---------------------------------------------
// Bob logs a session in the app: it posts. Then imports a year of history.
await db.query(
  `insert into workouts (user_id, name, started_at, ended_at) values ($1, 'Bob live', now() - interval '1 hour', now())`,
  [bob],
);
const bobsLive = (await db.query(`select id from workouts where user_id = $1`, [bob])).rows[0].id;
await db.query(
  `insert into sets (user_id, workout_id, exercise_id, weight, reps, e1rm) values ($1, $2, $3, 100, 5, 116.7)`,
  [bob, bobsLive, bench],
);
const bobHistory = Array.from({ length: 10 }, (_, i) => ({
  ...strongWorkout(i + 1, `Bob old ${i}`),
  sets: [{ exercise_id: bench, weight: 150, reps: 5, rpe: 9 }],
}));
result = await importAs(bob, bobHistory, 'hevy', 'lb');
check('bob imports ten workouts', result.added === 10, result);

await asUser(db, alice, async () => {
  const feed = (await db.query(`select * from rpc_friend_feed(50)`)).rows.filter((r) => r.user_id === bob);
  check('only bob’s live session is in alice’s feed', feed.length === 1 && feed[0].subject_id === bobsLive, feed.map((r) => r.name));
  check('and it isn’t a record: his imported 150 lb bench came first', feed[0].record_count === 0, feed[0]);
  const posts = (await db.query(`select * from rpc_friend_posts($1)`, [bob])).rows;
  check('his profile grid shows no imported workouts', posts.length === 1, posts.map((r) => r.name));

  const stats = (await db.query(`select * from rpc_friend_stats($1)`, [bob])).rows[0];
  check('his profile counts only the live session', Number(stats.total_workouts) === 1 && Number(stats.total_sets) === 1
    && stats.total_volume === 500 && stats.workout_dates.length === 1, stats);
  check('his streak is the live day only', stats.current_streak === 1 && stats.best_streak === 1, stats);
  check('his strength score leaves imports out', Math.abs(stats.strength_score - 116.7) < 0.01, stats.strength_score);

  const prs = (await db.query(`select * from rpc_friend_prs($1)`, [bob])).rows;
  check('his bests shown to friends leave imports out', prs.length === 1 && prs[0].best_weight === 100, prs);

  const board = (await db.query(`select * from rpc_friend_leaderboard(null)`)).rows.find((r) => r.user_id === bob);
  check('the leaderboard counts only the live session', board.total_volume === 500
    && Number(board.workout_seconds) <= 3601 && board.current_streak === 1, board);
});

await asUser(db, bob, async () => {
  const own = (await db.query(`select * from rpc_friend_feed(50)`)).rows.filter((r) => r.user_id === bob);
  check('bob’s own feed has no imported posts either', own.length === 1, own.map((r) => r.name));

  const totals = (await db.query(`select * from v_all_time_totals where user_id = $1`, [bob])).rows[0];
  check('his history totals count everything', Number(totals.total_workouts) === 11 && Number(totals.total_sets) === 11, totals);
  check('the earned totals behind XP count only the app', Number(totals.earned_workouts) === 1
    && Number(totals.earned_sets) === 1 && totals.earned_volume === 500, totals);

  const prs = (await db.query(`select * from v_exercise_prs where exercise_id = $1`, [bench])).rows[0];
  check('his bench record is the imported 150', prs.best_weight === 150, prs);
  check('the earned best behind trophies is the live 100', prs.earned_best_weight === 100, prs);

  const summary = (await db.query(`select * from rpc_workout_summary($1)`, [bobsLive])).rows[0];
  check('the workout summary measures the live session against imported history', summary.prev_best_weight === 150 && !summary.is_weight_pr, summary);

  const monday = new Date();
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const coverage = (await db.query(`select * from rpc_weekly_coverage($1::date)`, [monday.toISOString().slice(0, 10)])).rows;
  const chest = coverage.find((r) => r.muscle_group === 'chest');
  check('this week’s muscle groups count only live sets', chest == null || Number(chest.set_count) <= 1, coverage);
});

// Referrals: imported workouts never make an invited friend count.
const { rows: carolRow } = await db.query(
  `insert into auth.users (email, raw_user_meta_data, created_at)
   values ('carol@example.com', '{"terms_version":"1.6.0","age_confirmed":true}', now() - interval '10 days') returning id`,
);
const carol = carolRow[0].id;
await db.query(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [carol, alice]);
const working = { exercise_id: bench, weight: 60, reps: 8 };
await importAs(carol, [5, 6, 7].map((n) => ({ ...strongWorkout(n, `Carol ${n}`), sets: [working, working, working] })));
const { rows: q } = await db.query(`select private.referral_qualifies($1, $2) as q`, [carol, alice]);
check('imported workouts don’t count toward a referral', q[0].q === false, q[0]);

// --- Rate limits -------------------------------------------------------------
const calls = Number((await db.query(`select count(*) from workout_import_calls where user_id = $1`, [alice])).rows[0].count);
check('each successful call is logged', calls === 3, calls);
const cleared = await asUser(db, alice, async () => {
  await db.query(`delete from workout_import_calls`);
  return Number((await db.query(`select count(*) from workout_import_calls`)).rows[0].count);
}).catch((e) => e.message);
check('the log can’t be cleared from the app', cleared === calls || /permission denied/.test(String(cleared)), cleared);
await db.query(
  `insert into workout_import_calls (user_id, source, workouts_sent, workouts_added, sets_added)
   select $1, 'strong', 1, 0, 0 from generate_series(1, 200)`,
  [alice],
);
await refused([strongWorkout(8)], /Try again tomorrow/, 'after 200 calls in an hour, the next waits');
await db.query(
  `insert into workout_import_calls (user_id, source, workouts_sent, workouts_added, sets_added)
   select $1, 'strong', 50, 50, 0 from generate_series(1, 100)`,
  [bob],
);
await refused([strongWorkout(8)], /most workouts/, '5000 workouts a day at most', { user: bob, source: 'hevy', unit: 'lb' });

// The app can add rows to its own log (the RPC runs as the caller), but only
// ones that make the limits tighter.
const dodge = await asUser(db, bob, () =>
  db.query(`insert into workout_import_calls (user_id, source, workouts_sent, workouts_added, sets_added)
            values (auth.uid(), 'strong', 0, -1000000, 0)`),
).then(() => null, (e) => e.message);
check('a negative count can’t be logged to undo the daily cap', /check constraint/.test(String(dodge)), dodge);
const { rows: stamped } = await asUser(db, bob, () =>
  db.query(`insert into workout_import_calls (user_id, called_at, source, workouts_sent, workouts_added, sets_added)
            values (auth.uid(), now() - interval '3 days', 'strong', 0, 0, 0) returning called_at`),
);
check('a logged call is always dated now', Date.now() - new Date(stamped[0].called_at).getTime() < 60_000, stamped[0]);

// --- Export and deletion ---------------------------------------------------------
await asUser(db, alice, async () => {
  const { rows } = await db.query(`select rpc_export_my_data() as data`);
  const data = rows[0].data;
  check('the export lists each import call', Array.isArray(data.workout_imports) && data.workout_imports.length >= 3
    && data.workout_imports.every((c) => c.user_id === undefined), data.workout_imports?.length);
  check('and marks imported workouts', data.workouts.filter((w) => w.import_source === 'strong').length === 3);
  await db.query(`select rpc_delete_my_account()`);
});
const leftover = Number((await db.query(`select count(*) from workout_import_calls where user_id = $1`, [alice])).rows[0].count);
check('deleting the account deletes the import log', leftover === 0, leftover);

done();
