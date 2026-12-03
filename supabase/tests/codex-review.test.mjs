// Migration 0053: fixes from the outside review of 1.3.0 (December 2026).
// Turning the coach off and saving its answers share one lock and a consent
// check; a spending ceiling; weights stamped with the unit they were entered in.
import { randomUUID } from 'node:crypto';

import { asUser, check, createUser, done, errorOf, freshDb, givePro } from './harness.mjs';

const db = await freshDb();
const alice = await createUser(db, 'alice@example.com');
await givePro(db, alice);
await db.query(`update profiles set coach_consented_at = now(), coach_adult = true where user_id = $1`, [alice]);

const consentOf = async (user) =>
  (await db.query(`select coach_consented_at from profiles where user_id = $1`, [user])).rows[0].coach_consented_at;
const messages = async (user, kind = null) =>
  Number(
    (
      await db.query(`select count(*) from coach_messages where user_id = $1 and ($2::text is null or kind = $2)`, [
        user,
        kind,
      ])
    ).rows[0].count,
  );
const save = async (user, consentedAt, usageId, rows) =>
  (
    await db.query(`select coach_save_messages($1, $2, $3, $4::jsonb) as outcome`, [
      user,
      consentedAt,
      usageId,
      JSON.stringify(rows),
    ])
  ).rows[0].outcome;
// A call's usage row, as coach_reserve makes it: its created_at is when the
// question was asked, by the database's clock.
const ask = async (user, kind = 'chat') =>
  (await db.query(`insert into coach_usage (user_id, kind) values ($1, $2) returning id`, [user, kind])).rows[0].id;
const chatPair = (q = 'How is my bench?', a = 'Up 10 lb in a month.') => [
  { kind: 'chat', role: 'user', content: q },
  { kind: 'chat', role: 'assistant', content: a },
];

// --- 1. Saving an answer ------------------------------------------------------
let consented = await consentOf(alice);
let asked = await ask(alice);
check('an answer is saved while the coach is on', (await save(alice, consented, asked, chatPair())) === 'saved');
check('both sides of the chat are kept', (await messages(alice, 'chat')) === 2);

// --- 2. Turned off while an answer is on its way -----------------------------
// The call read consent and the question was asked; then the person turns
// the coach off; then the answer arrives. The review reproduced the answer
// being saved after the delete. Now it isn't.
consented = await consentOf(alice);
asked = await ask(alice);
await asUser(db, alice, () => db.query(`select rpc_coach_turn_off()`));
check('turning off takes consent back', (await consentOf(alice)) === null);
check('and deletes every coach message', (await messages(alice)) === 0);
check('an answer arriving afterwards is refused', (await save(alice, consented, asked, chatPair())) === 'no_consent');
check('and nothing is left behind', (await messages(alice)) === 0);

// Off and on again before the answer lands: the old answer still stays out.
const before = consented;
await new Promise((r) => setTimeout(r, 5));
await db.query(`update profiles set coach_consented_at = now() where user_id = $1`, [alice]);
check(
  'an answer from before turning off and on again is refused',
  (await save(alice, before, asked, chatPair())) === 'no_consent',
);
check('still nothing saved', (await messages(alice)) === 0);
consented = await consentOf(alice);
check('a new call under the new consent saves', (await save(alice, consented, await ask(alice), chatPair())) === 'saved');
const dated = await ask(alice);
await save(alice, consented, dated, chatPair('Dated?', 'Yes.'));
const { rows: times } = await db.query(
  `select (select created_at from coach_messages where user_id = $1 and content = 'Dated?') as q,
          (select created_at from coach_usage where id = $2) as u`,
  [alice, dated],
);
check('the question is dated by the database, when it was asked', +times[0].q === +times[0].u, times);
check(
  'with no usage row to date it, a chat answer isn’t saved',
  (await save(alice, consented, randomUUID(), chatPair())) === 'cleared',
);

// --- 3. Deleting the chat while an answer is on its way ---------------------
asked = await ask(alice);
await new Promise((r) => setTimeout(r, 5));
await asUser(db, alice, () => db.query(`select rpc_coach_delete_chat()`));
check('deleting the chat removes it', (await messages(alice, 'chat')) === 0);
check('consent stays on', (await consentOf(alice)) !== null);
check('an answer to a question asked before the delete isn’t saved', (await save(alice, consented, asked, chatPair())) === 'cleared');
check('so the deleted chat stays empty', (await messages(alice, 'chat')) === 0);
await new Promise((r) => setTimeout(r, 5));
check('a question asked after the delete is saved', (await save(alice, consented, await ask(alice), chatPair())) === 'saved');

// --- 4. Notes: one per workout, and the chat delete doesn't touch them --------
const { rows: w } = await db.query(
  `insert into workouts (user_id, started_at, ended_at) values ($1, now() - interval '1 hour', now()) returning id`,
  [alice],
);
const note = [{ kind: 'workout_note', role: 'assistant', content: 'Strong session.', workout_id: w[0].id }];
check('a note is saved', (await save(alice, consented, asked, note)) === 'saved');
check('a second copy of the same note is a duplicate', (await save(alice, consented, asked, note)) === 'duplicate');
check('only one note is kept', (await messages(alice, 'workout_note')) === 1);

// --- 5. Who can call what ----------------------------------------------------
await asUser(db, alice, async () => {
  const err = await errorOf(() => db.query(`select coach_save_messages($1, now(), gen_random_uuid(), '[]'::jsonb)`, [alice]));
  check('a person can’t save coach messages themselves', err != null && /permission denied/.test(err), err);
});
const { rows: grants } = await db.query(
  `select has_function_privilege('anon', 'rpc_coach_turn_off()', 'execute') as off,
          has_function_privilege('anon', 'rpc_coach_delete_chat()', 'execute') as del,
          has_function_privilege('authenticated', 'coach_save_messages(uuid, timestamptz, uuid, jsonb)', 'execute') as save`,
);
check('signed-out callers can’t turn anyone’s coach off or delete a chat', !grants[0].off && !grants[0].del, grants);
check('only the service role saves', !grants[0].save, grants);
const bob = await createUser(db, 'bob@example.com');
await db.query(`update profiles set coach_consented_at = now() where user_id = $1`, [bob]);
await save(bob, await consentOf(bob), await ask(bob), chatPair('Bob asks', 'Bob answer'));
await asUser(db, alice, () => db.query(`select rpc_coach_turn_off()`));
check('turning off touches only your own coach', (await messages(bob)) === 2 && (await consentOf(bob)) !== null);

// --- 6. The spending ceiling -------------------------------------------------
const carol = await createUser(db, 'carol@example.com');
await givePro(db, carol);
await db.query(`update profiles set coach_consented_at = now(), coach_adult = true where user_id = $1`, [carol]);
const reserve = async (user, kind = 'chat') =>
  (await db.query(`select * from coach_reserve($1, $2, null, $3)`, [user, kind, kind === 'weekly' ? '2026-11-23' : null])).rows[0]
    .status;
// $9.90 spent over the last month, outside the 24-hour window.
await db.query(
  `insert into coach_usage (user_id, kind, created_at, cost_usd)
   select $1, 'chat', now() - interval '2 days', 0.099 from generate_series(1, 100)`,
  [carol],
);
check('under $10 in 30 days, it still answers', (await reserve(carol)) === 'ok');
// That call is under way (no cost yet): it counts as $0.25, so $10.15.
check('at $10 it stops, whatever the kind', (await reserve(carol)) === 'limit_month' && (await reserve(carol, 'weekly')) === 'limit_month');
await db.query(`update coach_usage set created_at = now() - interval '31 days' where user_id = $1`, [carol]);
check('spending more than 30 days ago doesn’t count', (await reserve(carol)) === 'ok');
const dave = await createUser(db, 'dave@example.com');
await givePro(db, dave);
await db.query(`update profiles set coach_consented_at = now() where user_id = $1`, [dave]);
await db.query(
  `insert into coach_usage (user_id, kind, created_at, cost_usd)
   select $1, 'chat', now() - interval '3 days', null from generate_series(1, 40)`,
  [dave],
);
check('40 calls of unknown cost reach the ceiling', (await reserve(dave)) === 'limit_month');

// --- 7. Weights stamped with the unit they were entered in -------------------
const erin = await createUser(db, 'erin@example.com');
await db.query(`update profiles set unit = 'lb', body_weight = 180 where user_id = $1`, [erin]);
const { rows: lib } = await db.query(`select id from exercises where user_id is null and lower(name) = 'barbell back squat'`);
const squat = lib[0].id;
const ew = randomUUID();
await db.query(`insert into workouts (id, user_id) values ($1, $2)`, [ew, erin]);
const addSet = (weight, e1rm, unit, extra = {}) =>
  asUser(db, erin, async () => {
    const id = randomUUID();
    await db.query(
      `insert into sets (id, user_id, workout_id, exercise_id, weight, reps, e1rm, added_weight, entered_unit)
       values ($1, $2, $3, $4, $5, 5, $6, $7, $8)`,
      [id, erin, ew, squat, weight, e1rm, extra.added ?? null, unit],
    );
    return id;
  });
const setRow = async (id) =>
  (await db.query(`select weight, e1rm, added_weight, entered_unit::text from sets where id = $1`, [id])).rows[0];

const synced = await addSet(180, 210, 'lb');
check('a set in the profile’s unit is saved as it is', (await setRow(synced)).weight === 180);
check('the stamp isn’t stored', (await setRow(synced)).entered_unit === null);

// The other phone switches the account to kg; this one then sends its queued 180 lb set.
await asUser(db, erin, () => db.query(`select rpc_change_unit('kg')`));
check('the set already synced was converted', (await setRow(synced)).weight === 81.65, await setRow(synced));
const late = await addSet(180, 210, 'lb', { added: 45 });
const lateRow = await setRow(late);
check('a 180 lb set queued before the switch is saved as 81.65 kg, not 180 kg', lateRow.weight === 81.65, lateRow);
check('its e1RM and added weight convert too', lateRow.e1rm === 95.25 && lateRow.added_weight === 20.41, lateRow);
const kgSet = await addSet(100, 116, 'kg');
check('a set entered in kg stays as it is', (await setRow(kgSet)).weight === 100);
const oldApp = await addSet(100, 116, null);
check('an older app that sends no unit is saved as before', (await setRow(oldApp)).weight === 100);

// An edit made in lb: only what it changes is converted.
await asUser(db, erin, () => db.query(`update sets set weight = 225, entered_unit = 'lb' where id = $1`, [kgSet]));
const edited = await setRow(kgSet);
check('an edited weight in lb is converted', edited.weight === 102.06, edited);
check('the e1RM it didn’t change stays as it was', edited.e1rm === 116, edited);

// Body weight typed on a phone still in lb.
await asUser(db, erin, () =>
  db.query(`update profiles set body_weight = 200, body_weight_entered_unit = 'lb' where user_id = $1`, [erin]),
);
const { rows: prof } = await db.query(
  `select body_weight, body_weight_entered_unit::text as stamp from profiles where user_id = $1`,
  [erin],
);
check('a body weight typed in lb is saved in kg', Math.abs(prof[0].body_weight - 90.72) < 0.01, prof[0]);
check('and its stamp isn’t stored', prof[0].stamp === null, prof[0]);
await asUser(db, erin, () =>
  db.query(`update profiles set time_zone = 'UTC', body_weight_entered_unit = 'lb' where user_id = $1`, [erin]),
);
const { rows: prof2 } = await db.query(`select body_weight from profiles where user_id = $1`, [erin]);
check('a profile change that leaves body weight alone doesn’t convert it', Math.abs(prof2[0].body_weight - 90.72) < 0.01, prof2[0]);

done();
