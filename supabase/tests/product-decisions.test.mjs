// Migrations 0048 to 0051: Rhett's answers to the December 2026 audit's
// questions (December 2, 2026). Reporters see their report's status and
// nothing else staff add (0048). The feed counts a lift as one record if its
// weight or its e1RM went up, as the workout summary does (0049). Streaks
// count a session on the athlete's local day (0050). Changing units converts
// everything logged in the old one (0051).
import { randomUUID } from 'node:crypto';

import { asUser, check, createUser, done, errorOf, freshDb } from './harness.mjs';

const db = await freshDb();
const alice = await createUser(db, 'alice@example.com');
const bob = await createUser(db, 'bob@example.com');
const carol = await createUser(db, 'carol@example.com');
await db.query(`update profiles set share_workouts = true`);
await db.query(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [alice, bob]);

// --- 0048: a reporter sees the status, not the note --------------------------
await asUser(db, alice, () =>
  db.query(`insert into user_reports (reporter_id, reported_id, reason) values ($1, $2, 'spam')`, [alice, carol]),
);
await db.query(`update user_reports set status = 'actioned', reviewer_note = 'Warned them', reviewed_at = now()`);
const seen = await asUser(db, alice, () => db.query(`select status::text from user_reports`));
check('a reporter can read their report’s status', seen.rows[0]?.status === 'actioned', seen.rows);
for (const column of ['reviewer_note', 'reviewed_at']) {
  check(
    `but still not ${column}`,
    /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select ${column} from user_reports`)))),
  );
}
check(
  'and can’t set the status',
  /permission denied/.test(
    await errorOf(() => asUser(db, alice, () => db.query(`update user_reports set status = 'dismissed'`))),
  ),
);
const others = await asUser(db, bob, () => db.query(`select status from user_reports`));
check('nobody else sees the report', others.rows.length === 0, others.rows);

// --- 0049: records on the feed -----------------------------------------------
const { rows: ex } = await db.query(`select id from exercises where user_id is null order by name limit 2`);
const [squat, bench] = ex.map((r) => r.id);
/** A finished workout of alice's, with sets as [exercise, weight, reps, e1rm]. */
async function workout(day, sets) {
  const id = randomUUID();
  await db.query(`insert into workouts (id, user_id, started_at, ended_at) values ($1, $2, $3, $4)`, [
    id,
    alice,
    `${day}T15:00:00Z`,
    `${day}T16:00:00Z`,
  ]);
  for (const [i, [exercise, weight, reps, e1rm]] of sets.entries()) {
    await db.query(
      `insert into sets (user_id, workout_id, exercise_id, weight, reps, e1rm, order_index, performed_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [alice, id, exercise, weight, reps, e1rm, i, `${day}T15:${10 + i}:00Z`],
    );
  }
  return id;
}
const records = async (id) => {
  const { rows } = await asUser(db, bob, () => db.query(`select subject_id, record_count from rpc_friend_feed(30, null)`));
  return rows.find((r) => r.subject_id === id)?.record_count;
};

// A high-rep best first: 100 x 10 (e1RM 133).
const first = await workout('2026-11-02', [[squat, 100, 10, 133.3]]);
check('a first-ever lift is a record', (await records(first)) === 1);
// Then a heavier single: 120 x 1 (e1RM 124). Weight up, e1RM not.
const heavier = await workout('2026-11-09', [[squat, 120, 1, 124]]);
check('a heavier lift counts even when the e1RM didn’t go up', (await records(heavier)) === 1);
// Both up: counted once.
const both = await workout('2026-11-16', [[squat, 125, 8, 158]]);
check('weight and e1RM both up is one record, not two', (await records(both)) === 1);
// Neither up on squat, a new lift on bench.
const mixed = await workout('2026-11-23', [
  [squat, 110, 5, 128],
  [bench, 60, 5, 70],
]);
check('only the lifts that improved count', (await records(mixed)) === 1);
const flat = await workout('2026-11-30', [[squat, 110, 5, 128], [bench, 60, 5, 70]]);
check('a session matching old bests has no records', (await records(flat)) === 0);

// The summary screen agrees, lift by lift.
const summary = await asUser(db, alice, () =>
  db.query(`select is_weight_pr, is_e1rm_pr from rpc_workout_summary($1)`, [heavier]),
);
check('the summary calls the heavier single a weight record', summary.rows[0]?.is_weight_pr === true, summary.rows);

// --- 0050: a streak counts on the athlete's local day -------------------------
/** The instant that is `hhmm` on `ymd` in `zone`. */
function zoned(zone, ymd, hhmm) {
  const guess = new Date(`${ymd}T${hhmm}:00Z`);
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const part = (t) => f.formatToParts(guess).find((x) => x.type === t).value;
  const shown = new Date(`${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}:00Z`);
  return new Date(guess.getTime() - (shown.getTime() - guess.getTime())).toISOString();
}
const todayIn = (zone) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
const daysBefore = (ymd, n) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const dave = await createUser(db, 'dave@example.com');
const streakOn = async (today) => (await db.query(`select * from streak_stats($1, $2::date)`, [dave, today])).rows[0];
const workoutAt = (start) =>
  db.query(`insert into workouts (user_id, started_at, ended_at) values ($1, $2, $3::timestamptz + interval '1 hour')`, [
    dave,
    start,
    start,
  ]);

// Without a saved zone, as before: UTC days, to the caller's today. 11 p.m.
// in Chicago on December 1 is 05:00 UTC on December 2.
await workoutAt('2026-12-02T05:00:00Z');
let s = await streakOn('2026-12-01');
check('without a saved zone the day is UTC, as before', s.current_streak === 0, s);
await db.query(`delete from workouts where user_id = $1`, [dave]);

// With the zone saved: yesterday at 11 p.m. in Chicago, which is today in UTC.
const chicago = todayIn('America/Chicago');
await workoutAt(zoned('America/Chicago', daysBefore(chicago, 1), '23:00'));
await asUser(db, dave, () => db.query(`update profiles set time_zone = 'America/Chicago' where user_id = $1`, [dave]));
s = await streakOn('2000-01-01');
check('with the zone saved, a late workout counts on its local day, to the athlete’s today', s.current_streak === 1, s);
s = (await db.query(`select * from streak_stats($1, $2::date)`, [dave, daysBefore(chicago, 5)])).rows[0];
check('whatever today the viewer passes', s.current_streak === 1, s);

// East of UTC: yesterday at 00:30 in Auckland is the day before in UTC.
await db.query(`delete from workouts where user_id = $1`, [dave]);
const auckland = todayIn('Pacific/Auckland');
await workoutAt(zoned('Pacific/Auckland', daysBefore(auckland, 1), '00:30'));
await db.query(`update profiles set time_zone = null where user_id = $1`, [dave]);
s = await streakOn(auckland);
check('in UTC days the Auckland workout looks two days old', s.current_streak === 0, s);
await db.query(`update profiles set time_zone = 'Pacific/Auckland' where user_id = $1`, [dave]);
s = await streakOn(auckland);
check('on Auckland days it was yesterday, so the streak is alive', s.current_streak === 1, s);

await db.query(`update profiles set time_zone = 'Not/AZone' where user_id = $1`, [dave]);
const { rows: unknown } = await db.query(`select time_zone from profiles where user_id = $1`, [dave]);
check('a zone the database doesn’t know is saved as none', unknown[0].time_zone === null, unknown);
await db.query(`update profiles set time_zone = $2 where user_id = $1`, [dave, 'x'.repeat(200)]);
const { rows: long } = await db.query(`select time_zone from profiles where user_id = $1`, [dave]);
check('nor is a very long one', long[0].time_zone === null, long);

// Weekly coverage counts sets on your own local days.
await db.query(`update profiles set time_zone = 'America/Chicago' where user_id = $1`, [alice]);
// Sunday November 29, 9 p.m. Chicago = Monday November 30, 03:00 UTC. Last week, not this one.
const sunday = randomUUID();
await db.query(`insert into workouts (id, user_id, started_at, ended_at) values ($1, $2, $3, $4)`, [
  sunday,
  alice,
  '2026-11-30T03:00:00Z',
  '2026-11-30T04:00:00Z',
]);
await db.query(
  `insert into sets (user_id, workout_id, exercise_id, weight, reps, e1rm, performed_at) values ($1, $2, $3, 50, 5, 58, $4)`,
  [alice, sunday, bench, '2026-11-30T03:10:00Z'],
);
const thisWeek = await asUser(db, alice, () => db.query(`select * from rpc_weekly_coverage('2026-11-30'::date)`));
const lastWeek = await asUser(db, alice, () => db.query(`select * from rpc_weekly_coverage('2026-11-23'::date)`));
const n = (rows) => rows.reduce((t, r) => t + Number(r.set_count), 0);
// This week already has the two sets from November 30's afternoon workout.
check('a Sunday-night set isn’t counted in the next week', n(thisWeek.rows) === 2, thisWeek.rows);
check('it counts in its own week', n(lastWeek.rows) === 3, lastWeek.rows);

// --- 0051: changing units converts what was logged ---------------------------
const frank = await createUser(db, 'frank@example.com');
await db.query(`update profiles set unit = 'lb', body_weight = 180 where user_id = $1`, [frank]);
const fw = randomUUID();
await db.query(`insert into workouts (id, user_id) values ($1, $2)`, [fw, frank]);
await db.query(
  `insert into sets (user_id, workout_id, exercise_id, weight, reps, e1rm, assist_weight, added_weight)
   values ($1, $2, $3, 225, 5, 253.1, null, 45)`,
  [frank, fw, squat],
);
await db.query(
  `insert into workout_exercises (user_id, workout_id, exercise_id, suggested_weight) values ($1, $2, $3, 230)`,
  [frank, fw, squat],
);
await db.query(`insert into machines (user_id, label, increment) values ($1, 'Leg press', 10)`, [frank]);
// Someone else's numbers mustn't move.
const gw = randomUUID();
await db.query(`insert into workouts (id, user_id) values ($1, $2)`, [gw, carol]);
await db.query(`insert into sets (user_id, workout_id, exercise_id, weight, reps, e1rm) values ($1, $2, $3, 225, 5, 253.1)`, [
  carol,
  gw,
  squat,
]);

const change = (unit) => asUser(db, frank, () => db.query(`select rpc_change_unit($1)`, [unit]));
await change('kg');
const after = async () => ({
  profile: (await db.query(`select unit::text, body_weight from profiles where user_id = $1`, [frank])).rows[0],
  set: (await db.query(`select weight, e1rm, assist_weight, added_weight from sets where user_id = $1`, [frank])).rows[0],
  slot: (await db.query(`select suggested_weight from workout_exercises where user_id = $1`, [frank])).rows[0],
  machine: (await db.query(`select increment from machines where user_id = $1`, [frank])).rows[0],
});
let a = await after();
check('the unit is kg', a.profile.unit === 'kg', a.profile);
check('a 225 lb set is now 102.06 kg', a.set.weight === 102.06, a.set);
check('its e1RM and added weight convert too', a.set.e1rm === 114.8 && a.set.added_weight === 20.41 && a.set.assist_weight === null, a.set);
check('bodyweight converts', a.profile.body_weight === 81.65, a.profile);
check('a suggested weight converts', a.slot.suggested_weight === 104.33, a.slot);
check('a machine increment converts', Math.abs(a.machine.increment - 4.54) < 0.001, a.machine);
const carolSet = (await db.query(`select weight from sets where user_id = $1`, [carol])).rows[0];
check('nobody else’s sets change', carolSet.weight === 225, carolSet);

await change('kg');
a = await after();
check('choosing the same unit again changes nothing', a.set.weight === 102.06, a.set);

await change('lb');
a = await after();
check(
  'switching back doesn’t drift',
  a.profile.unit === 'lb' &&
    a.set.weight === 225 &&
    a.set.added_weight === 45 &&
    a.profile.body_weight === 180 &&
    a.slot.suggested_weight === 230 &&
    a.machine.increment === 10,
  a,
);

// Every plate step comes back exactly after a switch there and back.
const steps = [];
for (let lb = 2.5; lb <= 600; lb += 2.5) steps.push(lb);
const kgSteps = [];
for (let kg = 1.25; kg <= 300; kg += 1.25) kgSteps.push(kg);
const { rows: trip } = await db.query(
  `select x, private.unit_convert(private.unit_convert(x, 0.45359237), 1 / 0.45359237) as lb_back
     from unnest($1::float8[]) x`,
  [steps],
);
const lbDrift = trip.filter((r) => r.lb_back !== r.x);
check('every 2.5 lb step up to 600 survives lb to kg and back', lbDrift.length === 0, lbDrift.slice(0, 5));
const { rows: tripKg } = await db.query(
  `select x, private.unit_convert(private.unit_convert(x, 1 / 0.45359237), 0.45359237) as back from unnest($1::float8[]) x`,
  [kgSteps],
);
const kgDrift = tripKg.filter((r) => r.back !== r.x);
check('every 1.25 kg step up to 300 survives kg to lb and back', kgDrift.length === 0, kgDrift.slice(0, 5));

check(
  'anything but lb or kg is refused',
  /Choose lb or kg/.test((await errorOf(() => change('stone'))) ?? ''),
);
const { rows: grants } = await db.query(
  `select has_function_privilege('anon', 'rpc_change_unit(text)', 'execute') as anon`,
);
check('signed-out callers can’t call it', grants[0].anon === false, grants);

done();
