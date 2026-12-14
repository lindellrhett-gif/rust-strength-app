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

// A call that may have been billed but came back with nothing keeps its row
// with the workout taken off and no cost: the note is still there to have.
await db.query(`update coach_usage set workout_id = null where user_id = $1`, [free]);
const again = await reserve(free, 'workout_note', await workout(free));
check('still there when the call failed without an answer', again.status === 'ok', again);

// Billed, but the answer failed (an empty reply, a failed safety retry): the
// cost is kept and the workout taken off. The free note is still there.
await db.query(`update coach_usage set cost_usd = 0.01, workout_id = null where id = $1`, [again.usage_id]);
const billed = await reserve(free, 'workout_note', await workout(free));
check('still there when a billed call failed', billed.status === 'ok', billed);

// A delivered note is stamped; deleting its workout later doesn't free another.
await db.query(`update coach_usage set cost_usd = 0.01, delivered_at = now() where id = $1`, [billed.usage_id]);
await db.query(`delete from workouts where id = (select workout_id from coach_usage where id = $1)`, [billed.usage_id]);
check(
  'the workout comes off the row when it is deleted',
  (await db.query(`select workout_id from coach_usage where id = $1`, [billed.usage_id])).rows[0].workout_id === null,
);
check('used once a note was delivered, even if its workout is deleted', (await reserve(free, 'workout_note', await workout(free))).status === 'not_pro');

// A call that never finished (the function stopped after reserving) holds
// the free note for 10 minutes, not forever.
const stuck = await createUser(db, 'stuck@example.com');
await db.query(`update profiles set coach_consented_at = now(), coach_adult = true where user_id = $1`, [stuck]);
const held = await reserve(stuck, 'workout_note', await workout(stuck));
check('a reservation in progress holds the free note', (await reserve(stuck, 'workout_note', await workout(stuck))).status === 'not_pro');
await db.query(`update coach_usage set created_at = now() - interval '11 minutes' where id = $1`, [held.usage_id]);
check('an abandoned one lets it go', (await reserve(stuck, 'workout_note', await workout(stuck))).status === 'ok');

for (let i = 0; i < 3; i++) {
  check(`Pro notes are not limited to one (${i + 1})`, (await reserve(pro, 'workout_note', await workout(pro))).status === 'ok');
}

done();
