// Migration 0056: invite friends, earn free Pro.
import { asUser, check, createUser, done, errorOf, freshDb } from './harness.mjs';

const db = await freshDb();
const { rows: lib } = await db.query(`select id from exercises where user_id is null and lower(name) = 'barbell bench press'`);
const bench = lib[0].id;

const user = async (email, { daysOld = 0, username } = {}) => {
  const id = await createUser(db, email);
  await db.query(`update auth.users set created_at = now() - make_interval(days => $2) where id = $1`, [id, daysOld]);
  if (username) await db.query(`update profiles set username = $2, username_chosen = true where user_id = $1`, [id, username]);
  return id;
};
const setReferrer = (who, handle) =>
  asUser(db, who, async () => (await db.query(`select rpc_set_referrer($1) as r`, [handle])).rows[0].r);
const status = (who) => asUser(db, who, async () => (await db.query(`select rpc_my_referrals() as s`)).rows[0].s);
const befriend = (a, b) =>
  db.query(
    `insert into friendships (requester_id, addressee_id, status, responded_at) values ($1, $2, 'accepted', now())
     on conflict ((least(requester_id, addressee_id)), (greatest(requester_id, addressee_id)))
     do update set status = 'accepted', responded_at = now()`,
    [a, b],
  );
// A finished workout `hoursAgo` back with `sets` working sets.
const train = async (who, hoursAgo, sets = 3, { warmup = false, ended = true } = {}) => {
  const { rows } = await db.query(
    `insert into workouts (user_id, started_at, ended_at)
     values ($1, now() - make_interval(secs => $2::float8 * 3600), case when $3 then now() - make_interval(secs => $2::float8 * 3600) + interval '40 minutes' end)
     returning id`,
    [who, hoursAgo, ended],
  );
  for (let i = 0; i < sets; i++) {
    await db.query(
      `insert into sets (user_id, workout_id, exercise_id, weight, reps, e1rm, is_warmup) values ($1, $2, $3, 135, 5, 150, $4)`,
      [who, rows[0].id, bench, warmup],
    );
  }
};
// Three real workouts over two days: a friend who counts.
const trainEnough = async (who) => {
  await train(who, 40);
  await train(who, 20);
  await train(who, 2);
};
const run = async () => (await db.query(`select * from rpc_referral_run()`)).rows;

const rhett = await user('rhett@example.com', { daysOld: 60, username: 'rhett' });
const ann = await user('ann@example.com', { daysOld: 2, username: 'ann' });

// --- Naming who invited you ------------------------------------------------
check('an unknown username is not found', (await setReferrer(ann, 'nobody')) === 'not_found');
check('nor can you name yourself', (await setReferrer(ann, '@ann')) === 'self');
check('a new account names its inviter, @ and case ignored', (await setReferrer(ann, ' @Rhett ')) === 'ok');
check('only once', (await setReferrer(ann, 'rhett')) === 'already_set');
{
  const { rows } = await db.query(`select status, requester_id from friendships where addressee_id = $1`, [rhett]);
  check('and it sends the inviter a friend request', rows.length === 1 && rows[0].status === 'pending' && rows[0].requester_id === ann, rows);
}
const old = await user('old@example.com', { daysOld: 8 });
check('an account over 7 days old cannot name one', (await setReferrer(old, 'rhett')) === 'too_late');
const fresh = await user('fresh@example.com', { daysOld: 0, username: 'fresh' });
check('nor name an account that joined after it', (await setReferrer(ann, 'fresh')) === 'already_set');
const bea = await user('bea@example.com', { daysOld: 2 });
check('an account that joined after you is not eligible', (await setReferrer(bea, 'fresh')) === 'not_eligible');
{
  // A handle nobody chose (the generated one) can't be found, as in search.
  const hidden = await user('hidden@example.com', { daysOld: 30 });
  const { rows } = await db.query(`select username from profiles where user_id = $1`, [hidden]);
  check('a handle its owner never chose is not found', (await setReferrer(bea, rows[0].username)) === 'not_found');
}
{
  // Already connected: the answer says what is left to do.
  const inv = await user('inv@example.com', { daysOld: 30, username: 'inv' });
  const j1 = await user('j1@example.com', { daysOld: 1 });
  await db.query(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'pending')`, [inv, j1]);
  check('a request already sent to you: accept it', (await setReferrer(j1, 'inv')) === 'ok_accept');
  const j2 = await user('j2@example.com', { daysOld: 1 });
  await befriend(j2, inv);
  check('already friends: all set', (await setReferrer(j2, 'inv')) === 'ok_friends');
}
await db.query(`insert into user_blocks (blocker_id, blocked_id) values ($1, $2)`, [rhett, bea]);
check('a block either way reads as not found', (await setReferrer(bea, 'rhett')) === 'not_found');

await asUser(db, ann, async () => {
  const ins = await errorOf(() => db.query(`insert into referrals (invitee_id, referrer_id) values ($1, $2)`, [ann, fresh]));
  check('nobody writes referrals directly', ins != null, ins);
  const { rows } = await db.query(`select referrer_id from referrals`);
  check('the invited person sees only their own row', rows.length === 1 && rows[0].referrer_id === rhett, rows);
  const rw = await errorOf(() => db.query(`insert into referral_rewards (user_id, rung) values ($1, 1)`, [ann]));
  check('nor rewards', rw != null, rw);
  for (const t of ['referrals', 'referral_rewards']) {
    const tr = await errorOf(() => db.query(`truncate ${t}`));
    check(`nobody can empty ${t}`, tr != null && /permission denied/.test(tr), tr);
  }
  const runErr = await errorOf(() => db.query(`select * from rpc_referral_run()`));
  check('and only the server runs the rewards', runErr != null && /permission denied/.test(runErr), runErr);
  const cronErr = await errorOf(() => db.query(`select rpc_referral_cron_ok($1)`, ['x'.repeat(40)]));
  check('nor can anyone else test guesses at the cron secret', cronErr != null && /permission denied/.test(cronErr), cronErr);
});
await asUser(db, rhett, async () => {
  const { rows } = await db.query(`select * from referrals`);
  check('the inviter cannot read who named them', rows.length === 0, rows);
});

// --- Counting ---------------------------------------------------------------
await trainEnough(ann);
check('training alone does not count before you are friends', (await run()).length === 0);
let s = await status(rhett);
check('the inviter sees one friend waiting', s.waiting === 1 && s.counted === 0 && s.to_next === 1, s);

await befriend(ann, rhett);
let claimed = await run();
check('friends and 3 workouts over 2 days: the first month is claimed', claimed.length === 1 && claimed[0].user_id === rhett, claimed);
s = await status(rhett);
check('progress moves to the next rung at 4 friends', s.counted === 1 && s.next_at === 4 && s.to_next === 3, s);
check('the claimed month shows as pending', s.months_pending === 1, s);
await db.query(`select rpc_referral_granted($1, now() + interval '30 days')`, [claimed[0].reward_id]);
check('a run claims nothing twice', (await run()).length === 0);
s = await status(rhett);
check('granted months are counted', s.months_granted === 1 && s.months_pending === 0, s);

// Not enough training.
const cal = await user('cal@example.com', { daysOld: 2 });
await setReferrer(cal, 'rhett');
await befriend(cal, rhett);
await train(cal, 30);
await train(cal, 20);
await train(cal, 5, 2); // only 2 working sets
await train(cal, 4, 5, { warmup: true }); // warm-ups only
await train(cal, 3, 5, { ended: false }); // never finished
check('short, warm-up or unfinished workouts do not count', (await run()).length === 0);
const dee = await user('dee@example.com', { daysOld: 2 });
await setReferrer(dee, 'rhett');
await befriend(dee, rhett);
// Yesterday at 01:00, 02:00 and 03:00 UTC: the same day whenever this runs.
const yesterday = new Date();
yesterday.setUTCDate(yesterday.getUTCDate() - 1);
for (const h of [1, 2, 3]) {
  yesterday.setUTCHours(h, 0, 0, 0);
  await train(dee, (Date.now() - yesterday.getTime()) / 3600000);
}
check('three workouts on one day do not count', (await run()).length === 0);
{
  // Started on day 13, finished after day 14: too late.
  const late = await user('late@example.com', { daysOld: 15 });
  await db.query(`insert into referrals (invitee_id, referrer_id, created_at) values ($1, $2, now() - interval '14 days')`, [late, rhett]);
  await befriend(late, rhett);
  await train(late, 60);
  await train(late, 40);
  const { rows } = await db.query(
    `insert into workouts (user_id, started_at, ended_at) values ($1, now() - interval '50 hours', now() - interval '20 hours') returning id`,
    [late],
  );
  for (let i = 0; i < 3; i++) {
    await db.query(`insert into sets (user_id, workout_id, exercise_id, weight, reps, e1rm) values ($1, $2, $3, 135, 5, 150)`, [late, rows[0].id, bench]);
  }
  const { rows: q } = await db.query(`select private.referral_qualifies($1, $2) as q`, [late, rhett]);
  check('a workout finished after the 2 weeks does not count', q[0].q === false, q);
  // Nor one that "ends" in the future (a phone clock set ahead).
  await db.query(`update workouts set ended_at = now() + interval '1 day' where id = $1`, [rows[0].id]);
  await db.query(`update auth.users set created_at = now() - interval '5 days' where id = $1`, [late]);
  const { rows: q2 } = await db.query(`select private.referral_qualifies($1, $2) as q`, [late, rhett]);
  check('nor one that ends in the future', q2[0].q === false, q2);
  await db.query(`delete from referrals where invitee_id = $1`, [late]);
}
{
  // An invitation the run no longer looks at isn't "on the way".
  const before = (await status(rhett)).waiting;
  const gone = await user('gone@example.com', { daysOld: 30 });
  await db.query(`insert into referrals (invitee_id, referrer_id, created_at) values ($1, $2, now() - interval '25 days')`, [gone, rhett]);
  const st = await status(rhett);
  check('an invitation past 21 days is not counted as waiting', st.waiting === before, { before, st });
  await db.query(`delete from referrals where invitee_id = $1`, [gone]);
}

// --- The ladder, the hold and banking -----------------------------------------
// Three more friends reach rung 2 (4 counted).
for (const name of ['e1', 'e2', 'e3']) {
  const f = await user(`${name}@example.com`, { daysOld: 2 });
  await setReferrer(f, 'rhett');
  await befriend(f, rhett);
  await trainEnough(f);
}
claimed = await run();
check('4 friends reach the second month', claimed.length === 1 && claimed[0].user_id === rhett, claimed);
check(
  'a new month starts after the one still running',
  new Date(claimed[0].starts_from) > new Date(Date.now() + 29 * 24 * 3600 * 1000),
  claimed,
);
await db.query(`select rpc_referral_grant_failed($1)`, [claimed[0].reward_id]);
check('a failed grant waits before it is tried again', (await run()).length === 0);
{
  const { rows } = await db.query(`select attempts, retry_at > now() + interval '50 minutes' as later from referral_rewards where id = $1`, [claimed[0].reward_id]);
  check('an hour, the first time', rows[0].attempts === 1 && rows[0].later === true, rows);
}
await db.query(`update referral_rewards set retry_at = now() - interval '1 minute' where id = $1`, [claimed[0].reward_id]);
let retry = await run();
check('then it is claimed again', retry.length === 1 && retry[0].reward_id === claimed[0].reward_id, retry);

// A run that died before asking RevenueCat: back to due after 30 minutes.
check('a claim in flight is not claimed again', (await run()).length === 0);
await db.query(`update referral_rewards set claimed_at = now() - interval '31 minutes' where id = $1`, [retry[0].reward_id]);
check('nor listed as stale before it named an end', (await db.query(`select * from rpc_referral_stale()`)).rows.length === 0);
retry = await run();
check('after 30 minutes it is claimed again', retry.length === 1 && retry[0].reward_id === claimed[0].reward_id, retry);

// A run that died after naming the end: listed for the next run to check.
const intended = (await db.query(`select rpc_referral_intend($1, now() + interval '60 days') as ok`, [retry[0].reward_id])).rows[0].ok;
check('the end is recorded before granting', intended === true);
await db.query(`update referral_rewards set claimed_at = now() - interval '31 minutes' where id = $1`, [retry[0].reward_id]);
check('and not handed back to due', (await run()).length === 0);
const stale = (await db.query(`select * from rpc_referral_stale()`)).rows;
check('it is listed as stale with its end', stale.length === 1 && stale[0].reward_id === retry[0].reward_id && stale[0].ends_at != null, stale);
await db.query(`select rpc_referral_granted($1, $2)`, [retry[0].reward_id, stale[0].ends_at]);
check('until it is finished', (await db.query(`select * from rpc_referral_stale()`)).rows.length === 0);
{
  const ok = (await db.query(`select rpc_referral_intend($1, now()) as ok`, [retry[0].reward_id])).rows[0].ok;
  check('a claim no longer in flight cannot be re-aimed', ok === false);
}

// Five more reach rung 3 inside the same week: held for Rhett.
for (const name of ['f1', 'f2', 'f3', 'f4', 'f5']) {
  const f = await user(`${name}@example.com`, { daysOld: 2 });
  await setReferrer(f, 'rhett');
  await befriend(f, rhett);
  await trainEnough(f);
}
check('a third month inside 7 days is not granted automatically', (await run()).length === 0);
{
  const { rows } = await db.query(`select state from referral_rewards where user_id = $1 and rung = 3`, [rhett]);
  check('it is held', rows[0]?.state === 'held', rows);
}

// Someone paying through a store: banked, then granted once the plan ends.
const payer = await user('payer@example.com', { daysOld: 90, username: 'payer' });
await db.query(
  `insert into subscriptions (user_id, pro_active, store, expires_at, will_renew) values ($1, true, 'app_store', now() + interval '10 days', true)`,
  [payer],
);
const g = await user('g@example.com', { daysOld: 2 });
await setReferrer(g, 'payer');
await befriend(g, payer);
await trainEnough(g);
check('a paying subscriber’s month is not granted now', (await run()).length === 0);
s = await status(payer);
check('it is banked', s.months_banked === 1, s);
await db.query(`update subscriptions set pro_active = false, expires_at = now() - interval '1 day' where user_id = $1`, [payer]);
claimed = await run();
check('and granted once the paid plan ends', claimed.length === 1 && claimed[0].user_id === payer, claimed);

// Lifetime members don't earn months.
const life = await user('life@example.com', { daysOld: 90, username: 'life' });
await db.query(`insert into subscriptions (user_id, pro_active, store, expires_at) values ($1, true, 'app_store', null)`, [life]);
const h = await user('h@example.com', { daysOld: 2 });
await setReferrer(h, 'life');
await befriend(h, life);
await trainEnough(h);
check('a lifetime member gets no month', (await run()).length === 0);
s = await status(life);
check('and the app is told they are lifetime', s.lifetime === true, s);
check('others are not', (await status(rhett)).lifetime === false);
{
  const { rows } = await db.query(`select state from referral_rewards where user_id = $1`, [life]);
  check('it is skipped', rows.length === 1 && rows[0].state === 'skipped', rows);
}

// Big batches are claimed a few at a time.
{
  const many = [];
  for (let i = 0; i < 3; i++) {
    const inviter = await user(`batch${i}@example.com`, { daysOld: 60, username: `batch${i}` });
    const f = await user(`batchf${i}@example.com`, { daysOld: 2 });
    await setReferrer(f, `batch${i}`);
    await befriend(f, inviter);
    await trainEnough(f);
    many.push(inviter);
  }
  const first = (await db.query(`select * from rpc_referral_run(2)`)).rows;
  check('a run claims at most its limit', first.length === 2, first);
  const second = (await db.query(`select * from rpc_referral_run(2)`)).rows;
  check('and the next run the rest', second.length === 1 && !first.some((c) => c.reward_id === second[0].reward_id), second);
  for (const c of [...first, ...second]) await db.query(`select rpc_referral_granted($1, now() + interval '30 days')`, [c.reward_id]);
}

// A counted friend who deletes their account still counts.
await db.query(`delete from auth.users where email = 'e1@example.com'`);
s = await status(rhett);
check('a deleted friend who counted keeps counting', s.counted === 9, s);

// --- Download my data -------------------------------------------------------
await asUser(db, ann, async () => {
  const { rows } = await db.query(`select rpc_export_my_data() as d`);
  const d = rows[0].d;
  check('the export still has everything else', Array.isArray(d.workouts) && d.workouts.length === 3, Object.keys(d));
  check('and who you said invited you', d.referrals?.invited_by?.username === 'rhett', d.referrals);
});
await asUser(db, rhett, async () => {
  const { rows } = await db.query(`select rpc_export_my_data() as d`);
  const r = rows[0].d.referrals;
  check('the inviter’s export has counts and rewards, not names or dates', r.invited.counted === 9 && r.invited.named_you >= 9 && Object.keys(r.invited).length === 2 && r.rewards.length === 3, r);
});

done();
