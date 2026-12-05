// Migration 0040: the AI coach's tables, its cap and the summary it reads.
import { asUser, check, createUser, done, errorOf, freshDb, givePro } from './harness.mjs';

const db = await freshDb();
const alice = await createUser(db, 'alice@example.com');
const bob = await createUser(db, 'bob@example.com');
const free = await createUser(db, 'free@example.com');
await givePro(db, alice);
await givePro(db, bob);
await db.query(`update profiles set coach_consented_at = now(), coach_adult = true where user_id = any($1)`, [[alice, bob, free]]);

const { rows: lib } = await db.query(`select id from exercises where user_id is null and lower(name) = 'barbell bench press'`);
const bench = lib[0].id;

// Alice: two bench sessions this week and last, a run, a few days of food, weigh-ins.
const workout = async (user, daysAgo, weight, name = 'Push') => {
  const { rows } = await db.query(
    `insert into workouts (user_id, name, started_at, ended_at)
     values ($1, $3, now() - make_interval(days => $2) - interval '1 hour', now() - make_interval(days => $2)) returning id`,
    [user, daysAgo, name],
  );
  await db.query(
    `insert into sets (user_id, workout_id, exercise_id, weight, reps, rpe, e1rm, performed_at)
     values ($1, $2, $3, $4::real, 5, 8, $4::real * 1.17, now() - make_interval(days => $5)),
            ($1, $2, $3, $4::real - 10, 8, 7, ($4::real - 10) * 1.27, now() - make_interval(days => $5))`,
    [user, rows[0].id, bench, weight, daysAgo],
  );
  return rows[0].id;
};
const alicesFirst = await workout(alice, 8, 180);
const alicesLatest = await workout(alice, 1, 185);
const bobsWorkout = await workout(bob, 1, 999, 'Bob secret');
await db.query(
  `insert into activities (user_id, kind, duration_seconds, distance, distance_unit, performed_at)
   values ($1, 'run', 1800, 3.1, 'mi', now() - interval '2 days')`,
  [alice],
);
await asUser(db, alice, async () => {
  for (const d of [2, 3, 4]) {
    await db.query(
      `insert into diary_entries (user_id, day, meal, source, name, amount, unit, kcal, protein_g)
       values ($1, current_date - $2::int, 0, 'quick', 'Lunch', 1, 'serving', 2200, 150)`,
      [alice, d],
    );
  }
  await db.query(`insert into body_weights (user_id, kg, measured_on) values ($1, 82.4, current_date - 3), ($1, 82.0, current_date - 1)`, [alice]);
});

const rls = (err) => err != null && /row-level security|permission denied/.test(err);

// --- 1. Only the coach function writes messages and usage --------------------
await asUser(db, alice, async () => {
  const msg = await errorOf(() =>
    db.query(`insert into coach_messages (user_id, kind, role, content) values ($1, 'chat', 'assistant', 'Fake')`, [alice]),
  );
  check('a person cannot write coach messages themselves', rls(msg), msg);
  const use = await errorOf(() => db.query(`insert into coach_usage (user_id, kind) values ($1, 'chat')`, [alice]));
  check('nor usage rows', rls(use), use);
  const reserve = await errorOf(() => db.query(`select * from coach_reserve($1, 'chat')`, [alice]));
  check('nor reserve a call', rls(reserve), reserve);
});

// --- 2. coach_reserve: Pro, consent, the caps --------------------------------
const reserve = async (user, kind = 'chat', workout = null, week = null) =>
  (await db.query(`select * from coach_reserve($1, $2, $3, $4)`, [user, kind, workout, week])).rows[0];

check('no Pro, no coach', (await reserve(free)).status === 'not_pro');
await db.query(`update profiles set coach_consented_at = null where user_id = $1`, [bob]);
check('no consent, no coach', (await reserve(bob)).status === 'no_consent');
await db.query(`update profiles set coach_consented_at = now() where user_id = $1`, [bob]);

const first = await reserve(alice);
check('a Pro account with consent can ask', first.status === 'ok' && first.usage_id != null, first);
for (let i = 1; i < 20; i++) await reserve(alice);
check('the 21st chat message in 24 hours is refused', (await reserve(alice)).status === 'limit_day');
check('an unknown kind is refused', (await reserve(alice, 'essay')).status === 'bad_kind');
check('a note needs its workout', (await reserve(alice, 'workout_note')).status === 'bad_kind');
check('and a check-in its week', (await reserve(alice, 'weekly')).status === 'bad_kind');

const note = await reserve(alice, 'workout_note', alicesLatest);
check('a workout note still works after the chat cap', note.status === 'ok', note);
check('but only once per workout, even if the note is deleted', (await reserve(alice, 'workout_note', alicesLatest)).status === 'done_before');
check('a check-in once per week', (await reserve(alice, 'weekly', null, '2026-11-23')).status === 'ok');
check('and not twice', (await reserve(alice, 'weekly', null, '2026-11-23')).status === 'done_before');

// The caps count rolling windows, so no time zone can reset them. Messages
// from yesterday afternoon still count toward "today".
await db.query(
  `insert into coach_usage (user_id, kind, created_at)
   select $1, 'chat', now() - interval '20 hours' from generate_series(1, 20)`,
  [bob],
);
check('20 in the last 24 hours, whatever the calendar says', (await reserve(bob)).status === 'limit_day');
await db.query(`update coach_usage set created_at = now() - interval '25 hours' where user_id = $1`, [bob]);
check('they free up 24 hours later', (await reserve(bob)).status === 'ok');
await db.query(
  `insert into coach_usage (user_id, kind, created_at)
   select $1, 'chat', now() - interval '10 days' from generate_series(1, 129)`,
  [bob],
);
const bobQuota = await asUser(db, bob, async () => (await db.query(`select rpc_coach_quota() as q`)).rows[0].q);
check('the quota counts the last 30 days', bobQuota.month_used === 150 && bobQuota.month_limit === 150, bobQuota);
check('the 151st message in 30 days is refused', (await reserve(bob)).status === 'limit_month');

// Notes have a 30-day ceiling too.
await db.query(
  `insert into coach_usage (user_id, kind, created_at)
   select $1, 'workout_note', now() - interval '5 days' from generate_series(1, 60)`,
  [bob],
);
check('the 61st note in 30 days is refused', (await reserve(bob, 'workout_note', bobsWorkout)).status === 'limit_month');

await asUser(db, alice, async () => {
  const { rows } = await db.query(`select rpc_coach_quota() as q`);
  check('the quota shows the last 24 hours', rows[0].q.day_used === 20 && rows[0].q.day_limit === 20, rows[0].q);
  const { rows: seen } = await db.query(`select count(*)::int as n from coach_usage`);
  check('each person sees only their own usage', seen[0].n === 22, seen);
  await db.query(`delete from coach_usage`).catch(() => undefined);
  const truncate = await errorOf(() => db.query(`truncate coach_usage`));
  check('and cannot truncate it', rls(truncate), truncate);
  const { rows: still } = await db.query(`select count(*)::int as n from coach_usage`);
  check('or delete it to reset the cap', still[0].n === 22, still);
});

// Time zones: real names only.
const tz = async (name) => (await db.query(`select private.coach_tz($1) as tz`, [name])).rows[0].tz;
check('a real time zone is kept', (await tz('America/Chicago')) === 'America/Chicago');
check('a POSIX string is not', (await tz('X+1:15')) === 'UTC' && (await tz('FOO-167')) === 'UTC');
check('nor nothing', (await tz(null)) === 'UTC');

// --- 3. Messages: read and delete your own -----------------------------------
await db.query(
  `insert into coach_messages (user_id, kind, role, content) values ($1, 'chat', 'user', 'Hi'), ($2, 'chat', 'user', 'Bob here')`,
  [alice, bob],
);
await db.query(
  `insert into coach_messages (user_id, kind, role, content, workout_id) values ($1, 'workout_note', 'assistant', 'Nice', $2)`,
  [alice, alicesLatest],
);
const dupe = await errorOf(() =>
  db.query(
    `insert into coach_messages (user_id, kind, role, content, workout_id) values ($1, 'workout_note', 'assistant', 'Again', $2)`,
    [alice, alicesLatest],
  ),
);
check('one note per workout', dupe != null && /unique|duplicate/.test(dupe), dupe);
const noWorkout = await errorOf(() =>
  db.query(`insert into coach_messages (user_id, kind, role, content) values ($1, 'workout_note', 'assistant', 'x')`, [alice]),
);
check('a note needs its workout', noWorkout != null, noWorkout);

await asUser(db, alice, async () => {
  const { rows } = await db.query(`select content from coach_messages order by created_at`);
  check('alice sees only her messages', rows.length === 2 && rows.every((r) => r.content !== 'Bob here'), rows);
  const { rows: exported } = await db.query(`select rpc_export_my_data() as data`);
  check('her download includes the coach', exported[0].data.coach.messages.length === 2 && exported[0].data.coach.usage.length === 22, exported[0].data.coach.usage.length);
  await db.query(`delete from coach_messages`);
  const { rows: left } = await db.query(`select count(*)::int as n from coach_messages`);
  check('and she can delete her history', left[0].n === 0, left);
});
const { rows: bobsLeft } = await db.query(`select count(*)::int as n from coach_messages where user_id = $1`, [bob]);
check('without touching anyone else’s', bobsLeft[0].n === 1, bobsLeft);

// --- 4. The summary the coach reads ------------------------------------------
await asUser(db, alice, async () => {
  const { rows } = await db.query(`select rpc_coach_context('America/Chicago', $1) as c`, [alicesLatest]);
  const c = rows[0].c;
  // The top set is the one with the best estimated 1RM: 175 x 8 beats 185 x 5.
  check('it has her workouts', c.workouts.length === 2 && c.workouts[0].exercises[0].top_weight === 175, c.workouts);
  check('newest first, with the top set', c.workouts[0].exercises[0].top_reps === 8 && c.workouts[0].exercises[0].sets === 2);
  // And the heaviest set, so a heavier set with a lower estimate isn't lost (0054).
  const bench = c.workouts[0].exercises[0];
  check('with the heaviest set too', bench.heaviest_weight === 185 && bench.heaviest_reps === 5, bench);
  // Every set of the newest workouts, but not the one the note is about (focus_workout has it).
  check('every set of her other recent workout', c.recent_workouts.length === 1 && c.recent_workouts[0].sets.length === 2 && c.recent_workouts[0].total_sets === 2, c.recent_workouts);
  check('with weight, reps, RPE and the warm-up flag', c.recent_workouts[0].sets.every((s) => s.weight > 0 && s.reps > 0 && s.rpe != null && s.warmup === false), c.recent_workouts[0].sets);
  const { rows: chat } = await db.query(`select rpc_coach_context('America/Chicago') as c`);
  check('in the chat, both newest workouts, newest first', chat[0].c.recent_workouts.length === 2 && chat[0].c.recent_workouts[0].date > chat[0].c.recent_workouts[1].date, chat[0].c.recent_workouts);
  check('and nothing of bob’s there either', !JSON.stringify(chat[0].c.recent_workouts).includes('999'));
  // A note on an older workout gets only the workouts before it, never newer ones.
  const { rows: oldNote } = await db.query(`select rpc_coach_context('America/Chicago', $1) as c`, [alicesFirst]);
  check('a note on her first workout has no newer workouts as "before"', oldNote[0].c.recent_workouts.length === 0, oldNote[0].c.recent_workouts);
  const { rows: bobsNote } = await db.query(`select rpc_coach_context('America/Chicago', $1) as c`, [bobsWorkout]);
  check('and naming someone else’s workout gives no recent workouts', bobsNote[0].c.recent_workouts.length === 0, bobsNote[0].c.recent_workouts);
  check('eight weeks of weekly totals', c.weeks.length >= 8 && c.weeks.length <= 9, c.weeks.length);
  check('a weekly sets count by muscle', c.weeks.some((w) => w.sets_by_muscle.chest === 2), c.weeks);
  check('the bench trend', c.trends[0]?.name.toLowerCase() === 'barbell bench press' && c.trends[0].weekly_best_e1rm.length === 2, c.trends);
  check('her run', c.activities.length === 1 && c.activities[0].kind === 'run', c.activities);
  check('her food averages', c.nutrition?.days_logged_of_last_27 === 3 && c.nutrition.avg_protein_g === 150, c.nutrition);
  check('her weigh-ins', c.weigh_ins_kg.length === 2, c.weigh_ins_kg);
  check('and the workout the note is about', c.focus_workout?.sets.length === 2, c.focus_workout);
  check('with what she had done before it', c.focus_workout.previous_best_e1rm['Barbell Bench Press'] != null || Object.keys(c.focus_workout.previous_best_e1rm).length === 1, c.focus_workout.previous_best_e1rm);
  check('nothing of bob’s', !JSON.stringify(c).includes('Bob secret') && !JSON.stringify(c).includes('999'));

  const { rows: other } = await db.query(`select rpc_coach_context('UTC', $1) as c`, [bobsWorkout]);
  check('asking about someone else’s workout gives nothing', other[0].c.focus_workout == null, other[0].c.focus_workout);
});

// Sets in the order they were done, not by order_index: the logger uses the set
// count, so after a delete mid-workout a later set can get a lower index.
await db.query(
  `insert into sets (user_id, workout_id, exercise_id, weight, reps, e1rm, order_index, performed_at)
   values ($1, $2, $3, 100, 3, 110, 5, now() - interval '1 day' + interval '1 minute'),
          ($1, $2, $3, 101, 3, 111, 2, now() - interval '1 day' + interval '2 minutes')`,
  [alice, alicesLatest, bench],
);
await asUser(db, alice, async () => {
  const { rows } = await db.query(`select rpc_coach_context('UTC') as c`);
  const sets = rows[0].c.recent_workouts[0].sets;
  check('every set in the order it was done', sets.length === 4 && sets[2].weight === 100 && sets[3].weight === 101, sets);
  const { rows: note } = await db.query(`select rpc_coach_context('UTC', $1) as c`, [alicesLatest]);
  const fs = note[0].c.focus_workout.sets;
  check('and the same in a note', fs.length === 4 && fs[2].weight === 100 && fs[3].weight === 101, fs);
});

const { rows: freshCtx } = await asUser(db, free, () => db.query(`select rpc_coach_context('UTC') as c`));
check('a new account gets an empty summary, not an error', freshCtx[0].c.workouts.length === 0 && freshCtx[0].c.nutrition == null);

done();
