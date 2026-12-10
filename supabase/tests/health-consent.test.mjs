// Migration 0048: no new health data from a signed-in account without a
// consent record (High 4 of the December 2026 audit). Deleting still works,
// the consent itself can be saved, and the service role isn't affected.
import { randomUUID } from 'node:crypto';

import { asUser, check, createUser, done, errorOf, freshDb, givePro } from './harness.mjs';

const db = await freshDb();
const agreed = await createUser(db, 'agreed@example.com');
const never = await createUser(db, 'never@example.com', { consent: false });
// Pro, so the food diary and weigh-ins aren't refused for that instead (0039).
await givePro(db, agreed);
await givePro(db, never);

const { rows: profiles } = await db.query(
  `select user_id, terms_accepted_at is not null as terms, age_confirmed_at is not null as age from profiles`,
);
check(
  'the harness makes one account with a record and one without',
  profiles.find((p) => p.user_id === agreed)?.terms && !profiles.find((p) => p.user_id === never)?.terms,
  profiles,
);

const { rows: ex } = await db.query(`select id from exercises where user_id is null limit 1`);
const exercise = ex[0].id;

/** Starts a workout and logs one set, as the person. */
const logWorkout = (user) =>
  asUser(db, user, async () => {
    const workout = randomUUID();
    await db.query(`insert into workouts (id, user_id) values ($1, $2)`, [workout, user]);
    await db.query(
      `insert into sets (user_id, workout_id, exercise_id, weight, reps) values ($1, $2, $3, 100, 5)`,
      [user, workout, exercise],
    );
    return workout;
  });

// --- With a record: everything as before. -----------------------------------
const workout = await logWorkout(agreed);
check('an account that agreed can log a workout', !!workout);
check(
  'and finish it',
  (await errorOf(() =>
    asUser(db, agreed, () => db.query(`update workouts set ended_at = now() where id = $1`, [workout])),
  )) === null,
);
const weighIn = await errorOf(() =>
  asUser(db, agreed, () =>
    db.query(`insert into body_weights (user_id, measured_on, kg) values ($1, current_date, 80)`, [agreed]),
  ),
);
check('and log a weigh-in', weighIn === null, weighIn);

// --- Without a record: refused. ---------------------------------------------
const refused = await errorOf(() => logWorkout(never));
check('an account without a record can’t start a workout', /Agree to the Terms/.test(refused ?? ''), refused);
for (const [label, sql] of [
  ['a weigh-in', `insert into body_weights (user_id, measured_on, kg) values ($1, current_date, 80)`],
  ['an activity', `insert into activities (user_id, duration_seconds) values ($1, 600)`],
  ['a rest day', `insert into rest_days (user_id, rest_date) values ($1, current_date)`],
]) {
  const error = await errorOf(() => asUser(db, never, () => db.query(sql, [never])));
  check(`nor save ${label}`, /Agree to the Terms/.test(error ?? ''), error);
}

// Data saved before the record went missing can still be changed? No: an
// update is a write too. But it can always be deleted.
await db.query(`update profiles set terms_accepted_at = null where user_id = $1`, [agreed]);
const update = await errorOf(() =>
  asUser(db, agreed, () => db.query(`update workouts set name = 'Push' where id = $1`, [workout])),
);
check('an update is refused once the record is gone', /Agree to the Terms/.test(update ?? ''), update);
check(
  'but deleting still works',
  (await errorOf(() => asUser(db, agreed, () => db.query(`delete from workouts where id = $1`, [workout])))) === null,
);

// Deleting a machine sets machine_id to null on its sets: an update made by
// the delete, which mustn't be refused.
const machine = await db.query(`insert into machines (user_id, label) values ($1, 'Rack') returning id`, [never]);
const loose = randomUUID();
await db.query(`insert into workouts (id, user_id, ended_at) values ($1, $2, now())`, [loose, never]);
await db.query(
  `insert into sets (user_id, workout_id, exercise_id, machine_id, weight, reps) values ($1, $2, $3, $4, 50, 5)`,
  [never, loose, exercise, machine.rows[0].id],
);
const machineDelete = await errorOf(() =>
  asUser(db, never, () => db.query(`delete from machines where id = $1`, [machine.rows[0].id])),
);
check('deleting a machine its sets used still works', machineDelete === null, machineDelete);

// --- The consent itself, and then logging. -----------------------------------
const consent = await errorOf(() =>
  asUser(db, never, () =>
    db.query(
      `update profiles set terms_accepted_at = now(), terms_version = '1.6.0', age_confirmed_at = now() where user_id = $1`,
      [never],
    ),
  ),
);
check('the consent screen can save the record', consent === null, consent);
check('then the account can log', !!(await logWorkout(never)));

// --- The service role and the SQL editor aren't affected. --------------------
const noRecord = await createUser(db, 'staff-import@example.com', { consent: false });
check(
  'a write with no signed-in user (service role, SQL editor) still works',
  (await errorOf(() => db.query(`insert into body_weights (user_id, measured_on, kg) values ($1, current_date, 70)`, [noRecord]))) === null,
);

// --- A save RPC that runs as its owner is covered too. ----------------------
const { rows: triggers } = await db.query(
  `select event_object_table as t from information_schema.triggers where trigger_name = 'require_health_consent'`,
);
const covered = new Set(triggers.map((r) => r.t));
for (const t of ['workouts', 'sets', 'workout_exercises', 'activities', 'runs', 'daily_steps', 'body_weights', 'diary_entries', 'diary_days', 'water_logs', 'rest_days', 'nutrition_goals']) {
  check(`${t} has the check`, covered.has(t), [...covered]);
}
await db.query(`update profiles set share_steps = true where user_id = $1`, [noRecord]);
const steps = await errorOf(() =>
  asUser(db, noRecord, () =>
    // Yesterday: steps older than a week are refused for that reason first.
    db.query(`select rpc_sync_daily_steps($1::jsonb)`, [
      JSON.stringify([{ day: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), steps: 5000 }]),
    ]),
  ),
);
check('steps sent through their RPC are refused too', /Agree to the Terms/.test(steps ?? ''), steps);

done();
