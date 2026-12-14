// Migration 0061: without Pro, one workout note to try the coach. Nothing
// else, and only once.
import { check, createUser, done, freshDb, givePro } from './harness.mjs';

const db = await freshDb();
const free = await createUser(db, 'free@example.com');
const noConsent = await createUser(db, 'quiet@example.com');
const pro = await createUser(db, 'pro@example.com');
await givePro(db, pro);
await db.query(`update profiles set coach_consented_at = now(), coach_adult = true where user_id = any($1)`, [[free, pro]]);

const workout = async (user) =>
  (
    await db.query(
      `insert into workouts (user_id, name, started_at, ended_at)
       values ($1, 'Push', now() - interval '1 hour', now()) returning id`,
      [user],
    )
  ).rows[0].id;
const reserve = async (user, kind, workoutId = null, week = null) =>
  (await db.query(`select * from coach_reserve($1, $2, $3, $4)`, [user, kind, workoutId, week])).rows[0];

check('without Pro, chat still needs Pro', (await reserve(free, 'chat')).status === 'not_pro');
check('and so does the weekly check-in', (await reserve(free, 'weekly', null, '2026-12-07')).status === 'not_pro');
check('the free note still needs the coach turned on', (await reserve(noConsent, 'workout_note', await workout(noConsent))).status === 'no_consent');

const first = await workout(free);
const given = await reserve(free, 'workout_note', first);
check('without Pro, the first workout note goes ahead', given.status === 'ok' && given.usage_id != null, given);
check('a second one needs Pro', (await reserve(free, 'workout_note', await workout(free))).status === 'not_pro');
check('the same workout again is still the one note', (await reserve(free, 'workout_note', first)).status === 'not_pro');

// A call nothing was billed for gives the free note back (the function deletes its row).
await db.query(`delete from coach_usage where id = $1`, [given.usage_id]);
check('given back when the call is released', (await reserve(free, 'workout_note', await workout(free))).status === 'ok');

// One the AI may have billed keeps its row with the workout taken off: still used.
await db.query(`update coach_usage set workout_id = null where user_id = $1`, [free]);
check('kept when the call may have been billed', (await reserve(free, 'workout_note', await workout(free))).status === 'not_pro');

for (let i = 0; i < 3; i++) {
  check(`Pro notes are not limited to one (${i + 1})`, (await reserve(pro, 'workout_note', await workout(pro))).status === 'ok');
}

done();
