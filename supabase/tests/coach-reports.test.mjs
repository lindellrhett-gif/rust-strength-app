// Migration 0041: "Report this answer" on the AI coach's messages.
import { asUser, check, createUser, done, errorOf, freshDb } from './harness.mjs';

const db = await freshDb();
const alice = await createUser(db, 'alice@example.com');
const bob = await createUser(db, 'bob@example.com');

// Written as the coach function does, with the service role.
const message = async (user, role, content) =>
  (
    await db.query(`insert into coach_messages (user_id, kind, role, content) values ($1, 'chat', $2, $3) returning id`, [
      user,
      role,
      content,
    ])
  ).rows[0].id;
const question = await message(alice, 'user', 'How much should I bench?');
const answer = await message(alice, 'assistant', 'Try 185 x 5.');
const bobsAnswer = await message(bob, 'assistant', 'Bob’s answer.');

const report = (id, reason) => db.query(`select rpc_coach_report($1, $2)`, [id, reason]);
const row = async (id) => (await db.query(`select reported_at, report_reason from coach_messages where id = $1`, [id])).rows[0];

await asUser(db, alice, async () => {
  await report(answer, 'unsafe');
});
const reported = await row(answer);
check('someone can report the coach’s answer to them', reported.reported_at != null && reported.report_reason === 'unsafe', reported);

await asUser(db, alice, async () => {
  const theirs = await errorOf(() => report(bobsAnswer, 'wrong'));
  check('but not someone else’s', theirs != null && /isn’t there/.test(theirs), theirs);
  const own = await errorOf(() => report(question, 'other'));
  check('nor their own question', own != null && /isn’t there/.test(own), own);
  const bad = await errorOf(() => report(answer, 'spam'));
  check('a reason must be one of the three', bad != null && /reason/.test(bad), bad);
  const edit = await errorOf(() => db.query(`update coach_messages set content = 'Changed' where id = $1`, [answer]));
  check('and messages still can’t be edited directly', edit != null && /permission denied/.test(edit), edit);
});
check('Bob’s answer was left alone', (await row(bobsAnswer)).reported_at == null);

const anon = await errorOf(() => report(answer, 'wrong'));
check('signed out, nothing can be reported', anon != null, anon);

await asUser(db, alice, async () => {
  const { rows } = await db.query(`select rpc_export_my_data() as data`);
  const exported = rows[0].data.coach.messages.find((m) => m.id === answer);
  check('the report is in Download my data', exported?.report_reason === 'unsafe', exported);
});

done();
