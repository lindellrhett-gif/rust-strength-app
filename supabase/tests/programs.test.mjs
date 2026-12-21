// Migration 0064: the program each account follows (user_programs).
import { asAnon, asUser, check, createUser, done, errorOf, freshDb } from './harness.mjs';

const db = await freshDb();
const alice = await createUser(db, 'alice@example.com');
const bob = await createUser(db, 'bob@example.com');
const noConsent = await createUser(db, 'carol@example.com', { consent: false });

const row = (user, extra = {}) => ({
  user_id: user,
  program_id: 'full-body-5x5',
  status: 'active',
  training_days: [1, 3, 5],
  started_on: '2026-12-21',
  completed: 0,
  unit: 'lb',
  targets: { squat: { weight: 95, failures: 0, reason: 'startDefault', change: 0 } },
  ...extra,
});

/** An upsert like the app's (PostgREST's on conflict do update). */
const save = (user, r) =>
  asUser(db, user, () =>
    db.query(
      `insert into user_programs (user_id, program_id, status, training_days, started_on, completed,
                                  last_session_on, current_workout_id, last_workout_id, unit, targets, created_at, updated_at)
       values ($1, $2, $3, $4::smallint[], $5, $6, $7, $8, $9, $10, $11::jsonb, coalesce($12::timestamptz, now()), coalesce($13::timestamptz, now()))
       on conflict (user_id) do update set
         program_id = excluded.program_id, status = excluded.status, training_days = excluded.training_days,
         started_on = excluded.started_on, completed = excluded.completed, last_session_on = excluded.last_session_on,
         current_workout_id = excluded.current_workout_id, last_workout_id = excluded.last_workout_id,
         unit = excluded.unit, targets = excluded.targets, created_at = excluded.created_at, updated_at = excluded.updated_at`,
      [
        r.user_id,
        r.program_id,
        r.status,
        r.training_days,
        r.started_on,
        r.completed,
        r.last_session_on ?? null,
        r.current_workout_id ?? null,
        r.last_workout_id ?? null,
        r.unit,
        JSON.stringify(r.targets),
        r.created_at ?? null,
        r.updated_at ?? null,
      ],
    ),
  );
const read = async (user) =>
  asUser(db, user, async () => (await db.query(`select * from user_programs`)).rows);

// --- Your own row -------------------------------------------------------------
check('start a program', (await errorOf(() => save(alice, row(alice)))) === null);
let rows = await read(alice);
check('one row, yours', rows.length === 1 && rows[0].program_id === 'full-body-5x5', rows);
check('the targets come back as sent', rows[0]?.targets?.squat?.weight === 95, rows[0]?.targets);
const created = rows[0].created_at;

check(
  'advance it: the same row, replaced',
  (await errorOf(() => save(alice, row(alice, { completed: 1, last_session_on: '2026-12-21', created_at: '2020-01-01T00:00:00Z' })))) === null,
);
rows = await read(alice);
check('still one row, moved on', rows.length === 1 && rows[0].completed === 1, rows);
check('created_at is kept from the first save', rows[0].created_at.getTime() === created.getTime(), rows[0].created_at);
check(
  'updated_at is the server’s',
  (await errorOf(() => save(alice, row(alice, { updated_at: '2001-01-01T00:00:00Z' })))) === null &&
    (await read(alice))[0].updated_at.getFullYear() > 2001,
);
check('sending the same write twice is fine', (await errorOf(() => save(alice, row(alice)))) === null && (await read(alice)).length === 1);

// --- Other people's ------------------------------------------------------------
await save(bob, row(bob, { program_id: 'upper-lower-4', training_days: [1, 2, 4, 5] }));
check('Bob sees only his', (await read(bob)).length === 1 && (await read(bob))[0].program_id === 'upper-lower-4');
check('Alice sees only hers', (await read(alice)).every((r) => r.user_id === alice));
check('can’t save one for someone else', (await errorOf(() => save(alice, row(bob)))) !== null);
await asUser(db, alice, () => db.query(`update user_programs set completed = 99 where user_id = $1`, [bob]));
check('can’t change someone else’s', (await read(bob))[0].completed === 0);
await asUser(db, alice, () => db.query(`delete from user_programs where user_id = $1`, [bob]));
check('can’t delete someone else’s', (await read(bob)).length === 1);
check(
  'signed out sees nothing',
  (await asAnon(db, async () => errorOf(() => db.query(`select * from user_programs`)))) !== null,
);

// --- What a row can hold ----------------------------------------------------------
const refused = async (label, extra) =>
  check(label, (await errorOf(() => save(alice, row(alice, extra)))) !== null);
await refused('a program id that isn’t one', { program_id: 'Not A Program!' });
await refused('a status that isn’t one', { status: 'finished' });
await refused('no training days', { training_days: [] });
await refused('a weekday past Saturday', { training_days: [1, 7] });
await refused('a negative position', { completed: -1 });
await refused('targets that aren’t an object', { targets: [1, 2] });
await refused('targets far too big', { targets: { x: 'y'.repeat(20000) } });
check(
  'paused is fine',
  (await errorOf(() => save(alice, row(alice, { status: 'paused' })))) === null && (await read(alice))[0].status === 'paused',
);
check(
  'without the consent record, refused (0048)',
  /Agree to the Terms/.test((await errorOf(() => save(noConsent, row(noConsent)))) ?? ''),
);

// --- Stopping -------------------------------------------------------------------
await save(bob, row(bob));
await asUser(db, bob, () => db.query(`delete from user_programs where user_id = $1`, [bob]));
check('stopping deletes your row', (await read(bob)).length === 0);

// --- Download my data and deleting the account -------------------------------------
await save(alice, row(alice, { completed: 4 }));
const exported = await asUser(db, alice, async () => (await db.query(`select rpc_export_my_data() as data`)).rows[0].data);
check('the export has the program', exported.program?.program_id === 'full-body-5x5' && exported.program?.completed === 4, exported.program);
check('without the user id', exported.program && !('user_id' in exported.program));
check('the export still has the rest', Array.isArray(exported.workout_imports) && exported.referrals != null);
const bobExport = await asUser(db, bob, async () => (await db.query(`select rpc_export_my_data() as data`)).rows[0].data);
check('no program, null', bobExport.program === null, bobExport.program);

await asUser(db, alice, () => db.query(`select rpc_delete_my_account()`));
check(
  'deleting the account deletes the program',
  (await db.query(`select count(*)::int n from user_programs where user_id = $1`, [alice])).rows[0].n === 0,
);

done();
