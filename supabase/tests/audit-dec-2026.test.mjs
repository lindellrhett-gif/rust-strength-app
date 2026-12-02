// Migrations 0042 to 0046: fixes from the December 2026 audit. Reporters see
// only what they wrote (Medium 1), a run taken off the feed takes no new
// reactions (Medium 3), run titles stop at 60 (Bug 7), the blocked list has
// names in it (Bug 8), and the 7-day steps board counts 7 days (Bug 14).
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { asUser, check, createUser, done, errorOf, freshDb } from './harness.mjs';

const base = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'save-run-5k.json'), 'utf8'),
);
const JSONB = new Set(['p_splits', 'p_best_efforts']);
const call = (fn, args) => {
  const names = Object.keys(args);
  return db.query(
    `select ${fn}(${names.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as v`,
    names.map((k) => (JSONB.has(k) ? JSON.stringify(args[k]) : args[k])),
  );
};

const db = await freshDb();
const alice = await createUser(db, 'alice@example.com');
const bob = await createUser(db, 'bob@example.com');
const carol = await createUser(db, 'carol@example.com');
await db.query(`update profiles set share_workouts = true`);
await db.query(
  `insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`,
  [alice, bob],
);

// --- Medium 1: what a reporter can see and set ------------------------------

const { rows: statusType } = await db.query(
  `select udt_name from information_schema.columns where table_name = 'user_reports' and column_name = 'status'`,
);
check('report status is the report_status type', statusType[0]?.udt_name === 'report_status', statusType);

await asUser(db, alice, () =>
  db.query(`insert into user_reports (reporter_id, reported_id, reason, details) values ($1, $2, 'spam', 'Ads')`, [alice, carol]),
);
const { rows: filed } = await db.query(`select id, status::text from user_reports where reporter_id = $1`, [alice]);
check('a new report starts open', filed[0]?.status === 'open', filed);
await db.query(`update user_reports set status = 'actioned', reviewer_note = 'Warned', reviewed_at = now()`);

const own = await asUser(db, alice, () =>
  db.query(`select id, reporter_id, reported_id, reason, details, created_at from user_reports`),
);
check('a reporter can read back their own report', own.rows.length === 1 && own.rows[0].details === 'Ads', own.rows);
// From 0048 a reporter can read status too (product-decisions.test.mjs).
for (const column of ['reviewer_note', 'reviewed_at']) {
  check(
    `a reporter can't read ${column}`,
    /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select ${column} from user_reports`)))),
  );
}
check(
  "a reporter can't select the whole row",
  /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select * from user_reports`)))),
);
check(
  "a reporter can't file a report already marked handled",
  /permission denied/.test(
    await errorOf(() =>
      asUser(db, alice, () =>
        db.query(
          `insert into user_reports (reporter_id, reported_id, reason, status) values ($1, $2, 'spam', 'dismissed')`,
          [alice, bob],
        ),
      ),
    ),
  ),
);
check(
  "a reporter can't backdate a report",
  /permission denied/.test(
    await errorOf(() =>
      asUser(db, alice, () =>
        db.query(
          `insert into user_reports (reporter_id, reported_id, reason, created_at) values ($1, $2, 'spam', '2020-01-01')`,
          [alice, bob],
        ),
      ),
    ),
  ),
);
check(
  "a reporter can't change their report afterwards",
  /permission denied/.test(
    await errorOf(() => asUser(db, alice, () => db.query(`update user_reports set details = 'changed'`))),
  ),
);
check(
  'reporting as someone else is still refused',
  /row-level security/.test(
    await errorOf(() =>
      asUser(db, alice, () =>
        db.query(`insert into user_reports (reporter_id, reported_id, reason) values ($1, $2, 'spam')`, [bob, carol]),
      ),
    ),
  ),
);
check(
  "a signed-in user can't read the staff queue",
  /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select * from v_open_reports`)))),
);
const { rows: queue } = await db.query(`select status::text, reviewer_note from v_open_reports`);
check('staff still see the queue with their notes', queue[0]?.reviewer_note === 'Warned', queue);

// --- Medium 3: reactions on a run taken off the feed --------------------------

const runId = randomUUID();
await asUser(db, alice, () => call('rpc_save_run', { ...base, p_id: runId }));
const react = (who, reaction = 'fire') =>
  asUser(db, who, () =>
    db.query(
      `insert into feed_reactions (subject_type, subject_id, user_id, reaction) values ('activity', $1, $2, $3)
       on conflict (subject_type, subject_id, user_id) do update set reaction = excluded.reaction`,
      [runId, who, reaction],
    ),
  );

check('a friend can react to a run on the feed', (await errorOf(() => react(bob))) === null);
await db.query(`update activities set share_to_feed = false where id = $1`, [runId]);
check(
  "a friend can't react to it once it's off the feed",
  /row-level security/.test(await errorOf(() => react(bob, 'strong'))),
);
const ownerSeen = await asUser(db, bob, () => db.query(`select feed_subject_owner('activity', $1) as o`, [runId]));
check("the hidden run's owner isn't named to the friend", ownerSeen.rows[0].o === null, ownerSeen.rows);
check('the owner can still react to their own hidden run', (await errorOf(() => react(alice))) === null);
const removed = await asUser(db, bob, () =>
  db.query(`delete from feed_reactions where subject_id = $1 and user_id = $2 returning id`, [runId, bob]),
);
check('the friend can still take back their earlier reaction', removed.rows.length === 1, removed.rows);

await db.query(`update activities set share_to_feed = true where id = $1`, [runId]);
await db.query(`update profiles set share_workouts = false where user_id = $1`, [alice]);
check(
  "a friend can't react once the owner stops sharing",
  /row-level security/.test(await errorOf(() => react(bob))),
);
await db.query(`update profiles set share_workouts = true where user_id = $1`, [alice]);
check(
  "a stranger can't react",
  /row-level security/.test(await errorOf(() => react(carol))),
);

// --- Bug 7: run titles -------------------------------------------------------

const title = (n) => 'x'.repeat(n);
check(
  'a 60-character run title saves',
  (await errorOf(() => asUser(db, alice, () => call('rpc_save_run', { ...base, p_id: randomUUID(), p_name: title(60) })))) === null,
);
const tooLong = await errorOf(() =>
  asUser(db, alice, () => call('rpc_save_run', { ...base, p_id: randomUUID(), p_name: title(61) })),
);
check('a 61-character title is refused in words, not by the constraint', /60 characters/.test(tooLong ?? ''), tooLong);
const editTooLong = await errorOf(() =>
  asUser(db, alice, () =>
    db.query(`select rpc_update_run_details($1, $2, null, null)`, [runId, title(61)]),
  ),
);
check('editing a title to 61 characters is refused in words', /60 characters/.test(editTooLong ?? ''), editTooLong);
check(
  'editing a title to 60 characters saves',
  (await errorOf(() => asUser(db, alice, () => db.query(`select rpc_update_run_details($1, $2, null, null)`, [runId, title(60)])))) === null,
);

// --- Bug 8: the blocked list -------------------------------------------------

await db.query(`update profiles set username = 'carol_c' where user_id = $1`, [carol]);
await asUser(db, alice, () => db.query(`select rpc_block_user($1)`, [carol]));
const blocked = await asUser(db, alice, () => db.query(`select * from rpc_my_blocked_users()`));
check(
  'the blocked list names who you blocked',
  blocked.rows.length === 1 && blocked.rows[0].blocked_id === carol && blocked.rows[0].username === 'carol_c',
  blocked.rows,
);
const theirs = await asUser(db, carol, () => db.query(`select * from rpc_my_blocked_users()`));
check("the blocked person doesn't see the block", theirs.rows.length === 0, theirs.rows);
check(
  "signed out, the list can't be called",
  /permission denied/.test(await errorOf(async () => {
    await db.exec(`set role anon`);
    try {
      await db.query(`select * from rpc_my_blocked_users()`);
    } finally {
      await db.exec(`reset role`);
    }
  })),
);

// --- Bug 14: the steps board -------------------------------------------------

await asUser(db, bob, () => db.query(`select rpc_set_share_steps(true)`));
const today = '2026-12-02';
for (let i = 0; i < 8; i++) {
  await db.query(`insert into daily_steps (user_id, day, steps) values ($1, $2::date - $3::int, 1000)`, [bob, today, i]);
}

const board = (days) =>
  asUser(db, alice, () =>
    db.query(
      `select steps from rpc_friend_leaderboard(now() - make_interval(days => $1), $2::date) where user_id = $3`,
      [days, today, bob],
    ),
  );
const week = await board(7);
check('the 7-day board counts 7 days of steps', Number(week.rows[0]?.steps) === 7000, week.rows);
const month = await board(30);
check('the 30-day board counts the days there are, no extra', Number(month.rows[0]?.steps) === 8000, month.rows);
// A friend a time zone ahead is already on tomorrow's date: their today counts.
await db.query(`insert into daily_steps (user_id, day, steps) values ($1, $2::date + 1, 1000)`, [bob, today]);
const ahead = await board(7);
check("a friend's today counts when they're a day ahead", Number(ahead.rows[0]?.steps) === 8000, ahead.rows);
const all = await asUser(db, alice, () =>
  db.query(`select steps from rpc_friend_leaderboard(null, $1::date) where user_id = $2`, [today, bob]),
);
check('all time still counts everything', Number(all.rows[0]?.steps) === 9000, all.rows);

done();
