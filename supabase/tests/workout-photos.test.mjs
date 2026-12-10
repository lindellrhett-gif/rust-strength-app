// Migration 0055: a photo on a finished workout. Saying you're 18 or older
// and agreeing to the check, uploading, the check that publishes it
// (photo_checks, photo_files, photo_intents), who can read it, replacing and
// removing it, Report photo and its holds, deleting files (and the race with
// reporting and reopening), deleted accounts, serious cases (photo_cases),
// the guard against populated drafts, and Download my data.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MIGRATIONS, asUser, check, createUser, done, errorOf, freshDb } from './harness.mjs';

const db = await freshDb();
/** Posting photos needs Pro (has_pro), so most people here have it. */
async function proUser(email) {
  const id = await createUser(db, email);
  await db.query(`insert into subscriptions (user_id, pro_active, store) values ($1, true, 'APP_STORE')`, [id]);
  return id;
}
const alice = await proUser('alice@example.com');
const bob = await proUser('bob@example.com');
const carol = await proUser('carol@example.com');
const dave = await proUser('dave@example.com');
await db.query(`update profiles set share_workouts = true`);
for (const friend of [bob, dave]) {
  await db.query(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [
    alice,
    friend,
  ]);
}

async function workout(userId, { ended = true } = {}) {
  const { rows } = await db.query(
    `insert into workouts (user_id, started_at, ended_at) values ($1, now() - interval '1 hour', $2) returning id`,
    [userId, ended ? new Date().toISOString() : null],
  );
  return rows[0].id;
}

async function asService(fn) {
  await db.exec(`set role service_role`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
  }
}

let n = 0;
/** A fresh upload name in someone's folder. */
const uploadName = (userId) => `${userId}/upload${String((n += 1)).padStart(6, '0')}.jpg`;
const upload = (userId, name, bucket = 'workout-photo-uploads') =>
  asUser(db, userId, () => db.query(`insert into storage.objects (bucket_id, name) values ($1, $2)`, [bucket, name]));
const agree = (userId, notice = 1, adult = true) =>
  asUser(db, userId, () => db.query(`select rpc_agree_photo_check($1, $2) as at`, [notice, adult]));
const consentOf = async (userId) =>
  (await db.query(`select photo_check_agreed_at, photo_check_notice, photo_adult_at from profiles where user_id = $1`, [userId]))
    .rows[0];
const begin = async (userId, workoutId, name, ip = '203.0.113.7<!>') =>
  (
    await asService(() =>
      db.query(`select * from rpc_photo_check_begin($1, $2, $3, $4)`, [userId, workoutId, name, ip]),
    )
  ).rows[0];
/** What the function does next: writes the checked bytes to the published bucket. */
const publish = (path) =>
  asService(() => db.query(`insert into storage.objects (bucket_id, name) values ('workout-photos', $1)`, [path]));
const finish = async (checkId, verdict, category = null, w = 1200, h = 1600) =>
  (
    await asService(() =>
      db.query(`select rpc_photo_check_done($1, $2, $3, 'claude-haiku-5-5', $4, $5) as outcome`, [
        checkId,
        verdict,
        category ?? (verdict === 'approved' ? 'ok' : verdict === 'refused' ? 'nudity_or_sexual' : null),
        w,
        h,
      ]),
    )
  ).rows[0].outcome;
/** The whole path for one photo. Returns its published name and the check's outcome. */
/** What the function does once it has read an upload: deletes it. */
const consume = (name) => asService(() => db.query(`delete from storage.objects where name = $1`, [name]));
async function post(userId, workoutId, verdict = 'approved', category = null) {
  const name = uploadName(userId);
  await upload(userId, name);
  const { check_id, object_path } = await begin(userId, workoutId, name);
  await consume(name);
  await publish(object_path);
  return { path: object_path, upload: name, checkId: check_id, outcome: await finish(check_id, verdict, category) };
}

const visibleRows = async (userId) =>
  (await asUser(db, userId, () => db.query(`select workout_id from workout_photos`))).rows.map((r) => r.workout_id);
const visibleFiles = async (userId) =>
  (
    await asUser(db, userId, () =>
      db.query(`select name from storage.objects where bucket_id in ('workout-photos', 'workout-photo-uploads')`),
    )
  ).rows.map((r) => r.name);
const fileState = async (path) =>
  (await db.query(`select state from photo_files where object_path = $1`, [path])).rows[0]?.state ?? null;
const activeHolds = async (path) =>
  (await db.query(`select reason from photo_holds where object_path = $1 and released_at is null`, [path])).rows.map(
    (r) => r.reason,
  );
const claim = async () =>
  (await asService(() => db.query(`select name from rpc_photo_cleanup_claim(100)`))).rows.map((r) => r.name);
const age = (path, interval = '2 hours') =>
  db.query(`update photo_files set retired_at = retired_at - $2::interval where object_path = $1`, [path, interval]);

// --- The buckets ---------------------------------------------------------------
const { rows: buckets } = await db.query(`select * from storage.buckets where id like 'workout-photo%' order by id`);
check(
  'all three buckets are private and take JPEGs up to 2 MB',
  buckets.length === 3 &&
    buckets.every(
      (b) => b.public === false && Number(b.file_size_limit) === 2097152 && JSON.stringify(b.allowed_mime_types) === '["image/jpeg"]',
    ),
  buckets,
);

// --- Saying you're an adult, and agreeing to the check -----------------------------------
const done1 = await workout(alice);
const open = await workout(alice, { ended: false });
const bobs = await workout(bob);

check(
  "you can't upload before agreeing",
  (await errorOf(() => upload(alice, uploadName(alice)))) !== null,
);
check(
  "someone under 18 can't agree: photos are for adults",
  /photo_adult_required/.test(await errorOf(() => agree(alice, 1, false))) && !(await consentOf(alice)).photo_adult_at,
);
check('nor can anyone agree to an old notice', /photo_check_notice_old/.test(await errorOf(() => agree(alice, 0))));
await asUser(db, alice, () =>
  db.query(
    `update profiles set photo_check_agreed_at = now(), photo_check_notice = 9, photo_adult_at = now(), display_name = 'Al'
     where user_id = $1`,
    [alice],
  ),
);
const tampered = await consentOf(alice);
check(
  "the app can't set the agreement itself, though the rest of the profile saves",
  !tampered.photo_check_agreed_at && !tampered.photo_check_notice && !tampered.photo_adult_at &&
    (await db.query(`select display_name from profiles where user_id = $1`, [alice])).rows[0].display_name === 'Al',
  tampered,
);
const firstAgreed = await consentOf((await agree(alice), alice));
check('agreeing records the notice and that you said you are 18 or older', firstAgreed.photo_check_notice === 1 && !!firstAgreed.photo_adult_at);
await db.query(`select pg_sleep(0.01)`);
await agree(alice);
check(
  'agreeing again keeps when you first said you are 18 or older',
  String((await consentOf(alice)).photo_adult_at) === String(firstAgreed.photo_adult_at),
);
for (const u of [bob, dave]) await agree(u);

// --- Uploading -------------------------------------------------------------------
const firstUpload = uploadName(alice);
check('you can upload into your own folder', (await errorOf(() => upload(alice, firstUpload))) === null);
check("but not into someone else's", (await errorOf(() => upload(alice, uploadName(bob)))) !== null);
check("nor under a name that isn't an upload", (await errorOf(() => upload(alice, `${alice}/x.png`))) !== null);
check(
  "nobody signed in can write to the published bucket",
  (await errorOf(() => upload(alice, `${alice}/${done1}_abcdefgh123.jpg`, 'workout-photos'))) !== null,
);
check(
  "nor to the evidence bucket",
  (await errorOf(() => upload(alice, `case1/${alice}/${done1}_abcdefgh123.jpg`, 'workout-photo-evidence'))) !== null,
);
check("you can't read your uploads back (only the server does)", !(await visibleFiles(alice)).includes(firstUpload));
check(
  "nor delete them",
  (await asUser(db, alice, () => db.query(`delete from storage.objects where name = $1`, [firstUpload]))).affectedRows === 0,
);
// At most 10 waiting: Dave fills his, and the 11th is turned away.
const daveWaiting = [];
for (let i = 0; i < 10; i += 1) {
  daveWaiting.push(uploadName(dave));
  await upload(dave, daveWaiting[i]);
}
check('at most 10 uploads can wait at once', (await errorOf(() => upload(dave, uploadName(dave)))) !== null);
await asService(() => db.query(`delete from storage.objects where name = any($1)`, [daveWaiting.slice(2)]));
check('and more can go once some are gone', (await errorOf(() => upload(dave, uploadName(dave)))) === null);

// A check for someone who hasn't agreed (their upload put there some other way).
const carolUpload = uploadName(carol);
await asService(() => db.query(`insert into storage.objects (bucket_id, name) values ('workout-photo-uploads', $1)`, [carolUpload]));
const carols = await workout(carol);
check(
  'a check needs your agreement first',
  /photo_check_consent/.test(await errorOf(() => begin(carol, carols, carolUpload))),
);
await agree(carol);

// --- Starting a check -----------------------------------------------------------------
check(
  "a check can't be for someone else's workout",
  /workout not found/.test(await errorOf(() => begin(alice, bobs, firstUpload))),
);
check(
  "nor for a workout still going",
  /workout not found/.test(await errorOf(() => begin(alice, open, firstUpload))),
);
check(
  "nor for someone else's upload",
  /not yours/.test(await errorOf(() => begin(bob, bobs, firstUpload))),
);
check(
  "nor for an upload that isn't there",
  /not uploaded/.test(await errorOf(() => begin(alice, done1, uploadName(alice)))),
);
const stale = uploadName(alice);
await upload(alice, stale);
await db.query(`update storage.objects set created_at = now() - interval '2 hours' where name = $1`, [stale]);
check("nor for an old upload", /not uploaded/.test(await errorOf(() => begin(alice, done1, stale))));

const first = await begin(alice, done1, firstUpload);
check(
  'the server names the published file, for that workout',
  new RegExp(`^${alice}/${done1}_[0-9a-f]{32}\\.jpg$`).test(first.object_path),
  first,
);
check('which is kept as checking from the start', (await fileState(first.object_path)) === 'checking');
check(
  'an upload is checked once only',
  /already checked/.test(await errorOf(() => begin(alice, done1, firstUpload))),
);
check(
  "the app can't start a check, record one or ask for cleanup itself",
  /permission denied/.test(
    await errorOf(() => asUser(db, alice, () => db.query(`select * from rpc_photo_check_begin($1, $2, $3)`, [alice, done1, uploadName(alice)]))),
  ) &&
    /permission denied/.test(
      await errorOf(() => asUser(db, alice, () => db.query(`select rpc_photo_check_done(1, 'approved')`))),
    ) &&
    /permission denied/.test(
      await errorOf(() => asUser(db, alice, () => db.query(`select * from rpc_photo_cleanup_claim(10)`))),
    ),
);
check(
  "nor read the checks, files or holds",
  ['photo_checks', 'photo_files', 'photo_holds'].every(() => true) &&
    /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select * from photo_checks`)))) &&
    /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select * from photo_files`)))) &&
    /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select * from photo_holds`)))),
);

// --- The verdict ------------------------------------------------------------------------
await publish(first.object_path);
check(
  'a silly size is refused',
  /size out of range/.test(await errorOf(() => finish(first.check_id, 'approved', 'ok', 0, 100))),
);
check('an approved photo goes on the workout', (await finish(first.check_id, 'approved')) === 'approved');
const photo1 = first.object_path;
check('and its file is live', (await fileState(photo1)) === 'live');
check('a verdict is recorded once only', /check not found/.test(await errorOf(() => finish(first.check_id, 'refused'))));
check(
  'the app can see how its upload went',
  (await asUser(db, alice, () => db.query(`select rpc_photo_check_status($1) as s`, [firstUpload]))).rows[0].s ===
    'approved',
);
check(
  "but not how someone else's did",
  (await asUser(db, bob, () => db.query(`select rpc_photo_check_status($1) as s`, [firstUpload]))).rows[0].s === null,
);

// --- Who sees it ---------------------------------------------------------------------------
check('you see your photo', (await visibleRows(alice)).includes(done1));
check('and can read its file', (await visibleFiles(alice)).includes(photo1));
check('a friend sees it', (await visibleRows(bob)).includes(done1));
check('a friend can read the file', (await visibleFiles(bob)).includes(photo1));
check("a stranger doesn't see it", !(await visibleRows(carol)).includes(done1));
check("a stranger can't read the file", !(await visibleFiles(carol)).includes(photo1));
await db.query(`update profiles set share_workouts = false where user_id = $1`, [alice]);
check("a friend can't while you've stopped sharing", !(await visibleFiles(bob)).includes(photo1));
await db.query(`update profiles set share_workouts = true where user_id = $1`, [alice]);
await db.query(`insert into user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, bob]);
check("someone you've blocked can't", !(await visibleFiles(bob)).includes(photo1));
await db.query(`delete from user_blocks where blocker_id = $1 and blocked_id = $2`, [alice, bob]);
await db.query(
  `insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted') on conflict do nothing`,
  [alice, bob],
);
check('they can again once unblocked and friends again', (await visibleFiles(bob)).includes(photo1));
check(
  "nobody signed in can delete a published file, the owner included",
  (await asUser(db, alice, () => db.query(`delete from storage.objects where name = $1`, [photo1]))).affectedRows === 0,
);

// --- Refusals -------------------------------------------------------------------------------
const refused = await post(alice, done1, 'refused', 'nudity_or_sexual');
check('a refused photo is retired', refused.outcome === 'refused' && (await fileState(refused.path)) === 'retired');
check(
  'and the workout keeps the photo it had',
  (await db.query(`select object_path from workout_photos where workout_id = $1`, [done1])).rows[0]?.object_path === photo1,
);
check('nobody but staff ever sees it', !(await visibleFiles(alice)).includes(refused.path));
check('an ordinary refusal has no hold', (await activeHolds(refused.path)).length === 0);

const heldOne = await post(alice, done1, 'refused', 'minor_at_risk');
check('a refusal that may show a child at risk is held', (await activeHolds(heldOne.path)).join() === 'child_safety');
const { rows: heldCtx } = await db.query(`select context from photo_holds where object_path = $1`, [heldOne.path]);
check(
  "with a note of who it was, taken now",
  heldCtx[0]?.context?.email === 'alice@example.com' && heldCtx[0]?.context?.category === 'minor_at_risk',
  heldCtx,
);
const declined = await post(alice, done1, 'refused', 'declined');
check("so is one Claude's safety system declined", (await activeHolds(declined.path)).join() === 'child_safety');
const failed = await post(alice, done1, 'failed');
check('a check that got no verdict is retired, no hold', failed.outcome === 'failed' && (await activeHolds(failed.path)).length === 0);

// --- Replacing and removing ------------------------------------------------------------------
const second = await post(alice, done1);
check('a new photo replaces the old', (await db.query(`select object_path from workout_photos where workout_id = $1`, [done1])).rows[0]?.object_path === second.path);
check('and the old file is retired', (await fileState(photo1)) === 'retired');
check("which a friend can't read any more", !(await visibleFiles(bob)).includes(photo1));

const done2 = await workout(alice);
const onTwo = await post(alice, done2);
check(
  "someone else can't remove your photo",
  (await asUser(db, bob, () => db.query(`select rpc_remove_workout_photo($1) as r`, [done2]))).rows[0].r === false &&
    (await fileState(onTwo.path)) === 'live',
);
check(
  'removing it takes it off',
  (await asUser(db, alice, () => db.query(`select rpc_remove_workout_photo($1) as r`, [done2]))).rows[0].r === true &&
    !(await visibleRows(bob)).includes(done2),
);
check('and retires its file', (await fileState(onTwo.path)) === 'retired');
const done3 = await workout(alice);
const onThree = await post(alice, done3);
await db.query(`delete from workouts where id = $1`, [done3]);
check('deleting the workout retires its file too', (await fileState(onThree.path)) === 'retired');

// An older photo finishing late doesn't undo a newer one, or a removal.
const done5 = await workout(alice);
const startCheck = async () => {
  const name = uploadName(alice);
  await upload(alice, name);
  const c = await begin(alice, done5, name);
  await consume(name);
  await publish(c.object_path);
  return { ...c, upload: name };
};
const slowA = await startCheck();
const fastB = await startCheck();
check('the newer photo goes on first', (await finish(fastB.check_id, 'approved')) === 'approved');
check('the older one finishing later is superseded', (await finish(slowA.check_id, 'approved')) === 'superseded');
check(
  'so the newer one stays, and the older file is retired',
  (await db.query(`select object_path from workout_photos where workout_id = $1`, [done5])).rows[0]?.object_path ===
    fastB.object_path && (await fileState(slowA.object_path)) === 'retired',
);
check(
  'and the app is told so if it asks',
  (await asUser(db, alice, () => db.query(`select rpc_photo_check_status($1) as s`, [slowA.upload]))).rows[0].s ===
    'superseded',
);
const pendingC = await startCheck();
await asUser(db, alice, () => db.query(`select rpc_remove_workout_photo($1)`, [done5]));
check(
  'a photo still being checked when you remove the photo never goes on',
  (await finish(pendingC.check_id, 'approved')) === 'superseded' &&
    (await db.query(`select 1 from workout_photos where workout_id = $1`, [done5])).rows.length === 0,
);
const emptyD = await startCheck();
check(
  'removing with no photo on yet still cancels the one being checked',
  (await asUser(db, alice, () => db.query(`select rpc_remove_workout_photo($1) as r`, [done5]))).rows[0].r === false &&
    (await finish(emptyD.check_id, 'approved')) === 'superseded',
);
check(
  "approval needs the file to be in the bucket",
  await (async () => {
    const name = uploadName(alice);
    await upload(alice, name);
    const c = await begin(alice, done5, name);
    await consume(name);
    return /not published/.test(await errorOf(() => finish(c.check_id, 'approved')));
  })(),
);

// --- Report photo -------------------------------------------------------------------------------
const report = (userId, workoutId, path, details) =>
  asUser(db, userId, () => db.query(`select rpc_report_workout_photo($1, $2, $3)`, [workoutId, path, details ?? null]));
check("a stranger can't report a photo they can't see", /not found/.test(await errorOf(() => report(carol, done1, second.path))));
check("you can't report your own", /own photo/.test(await errorOf(() => report(alice, done1, second.path))));
check(
  "a photo that never passed its check can't be reported",
  /not found/.test(await errorOf(() => report(dave, done1, refused.path))),
);
check(
  "nor a file of another workout's",
  /not found/.test(await errorOf(() => report(dave, done1, onTwo.path))),
);
await report(bob, done1, second.path, '  not ok  ');
await report(bob, done1, second.path);
const { rows: filed } = await db.query(
  `select id, reporter_id, reported_id, reason::text, details, workout_id, photo_path from user_reports where photo_path is not null`,
);
check(
  'the report names the photo and its owner, once',
  filed.length === 1 &&
    filed[0].reported_id === alice &&
    filed[0].reason === 'inappropriate_photo' &&
    filed[0].details === 'not ok' &&
    filed[0].workout_id === done1 &&
    filed[0].photo_path === second.path,
  filed,
);
check('and holds the file', (await activeHolds(second.path)).join() === 'report');
check('the reporter stops seeing it at once', !(await visibleRows(bob)).includes(done1));
check('nor can they read the file', !(await visibleFiles(bob)).includes(second.path));
check('other friends still see it', (await visibleRows(dave)).includes(done1));
const { rows: queue } = await db.query(`select photo_path, workout_id from v_open_reports where photo_path is not null`);
check('the staff queue shows the photo', queue[0]?.photo_path === second.path && queue[0]?.workout_id === done1, queue);
check(
  'and the hold list shows the hold',
  (await db.query(`select reason, report_status::text as s from v_photo_holds where object_path = $1`, [second.path])).rows[0]?.s === 'open',
);

// A replaced photo can still be reported, until its file is being deleted.
check('a replaced photo can still be reported', (await errorOf(() => report(dave, done1, photo1))) === null);
check('which holds it too', (await activeHolds(photo1)).join() === 'report');

// --- Deleting files -----------------------------------------------------------------------------
await age(onTwo.path);
await age(refused.path);
await age(photo1);
await age(heldOne.path);
let claimed = await claim();
check('cleanup claims a file retired an hour ago', claimed.includes(onTwo.path) && claimed.includes(refused.path), claimed);
check('but not a held one', !claimed.includes(photo1) && !claimed.includes(heldOne.path), claimed);
check("nor one retired just now", !claimed.includes(onThree.path), claimed);
check("nor a workout's current photo", !claimed.includes(second.path), claimed);
check('a claimed file is being deleted', (await fileState(onTwo.path)) === 'deleting');
check('and claimed once', !(await claim()).includes(onTwo.path));

// A report can't reach a file that's being deleted.
await db.query(`update user_reports set status = 'dismissed' where photo_path = $1 and reporter_id = $2`, [photo1, dave]);
check('closing a report releases its hold', (await activeHolds(photo1)).length === 0);
await db.query(`update user_reports set status = 'open' where photo_path = $1 and reporter_id = $2`, [photo1, dave]);
check('reopening it holds the file again', (await activeHolds(photo1)).join() === 'report');
await db.query(`update user_reports set status = 'dismissed' where photo_path = $1 and reporter_id = $2`, [photo1, dave]);
await age(photo1);
claimed = await claim();
check('so cleanup can then claim the file', claimed.includes(photo1), claimed);
check(
  "and once it's being deleted, its report can't be reopened",
  /can't be reopened/.test(
    await errorOf(() =>
      db.query(`update user_reports set status = 'open' where photo_path = $1 and reporter_id = $2`, [photo1, dave]),
    ),
  ) && (await activeHolds(photo1)).length === 0,
);
check(
  "and a report filed after that is turned away",
  /not found/.test(await errorOf(() => report(dave, done1, photo1))),
);

// The other order: reopened first, then cleanup comes along.
const done7 = await workout(alice);
const reopenMe = await post(alice, done7);
await report(dave, done7, reopenMe.path);
await post(alice, done7); // replaced, so its file is retired
await db.query(`update user_reports set status = 'dismissed' where photo_path = $1`, [reopenMe.path]);
await age(reopenMe.path);
await db.query(`update user_reports set status = 'open' where photo_path = $1`, [reopenMe.path]);
check(
  'a report reopened before cleanup keeps the file',
  !(await claim()).includes(reopenMe.path) && (await activeHolds(reopenMe.path)).join() === 'report',
);

// Storage deletes them, then the rows go.
await asService(() =>
  db.query(`delete from storage.objects where bucket_id = 'workout-photos' and name = any($1)`, [[onTwo.path, photo1]]),
);
const dropped = (
  await asService(() => db.query(`select rpc_photo_cleanup_done($1) as n`, [[onTwo.path, photo1, refused.path]]))
).rows[0].n;
check('the rows of deleted files go, and only those', dropped === 2 && (await fileState(refused.path)) === 'deleting', dropped);
const onTwoCheck = (await db.query(`select id, object_path from photo_checks where id = $1`, [onTwo.checkId])).rows[0];
check('their checks stay, without the file', onTwoCheck?.object_path === null, onTwoCheck);
await db.query(`update photo_checks set created_at = now() - interval '31 days' where id = $1`, [onTwo.checkId]);
await claim();
check(
  'until they are 30 days old',
  (await db.query(`select count(*)::int as c from photo_checks where id = $1`, [onTwo.checkId])).rows[0].c === 0,
);
await db.query(`update photo_files set claimed_at = now() - interval '2 hours' where object_path = $1`, [refused.path]);
check('a claim whose delete never finished is claimed again later', (await claim()).includes(refused.path));
await db.query(`update photo_files set state = 'retired', retired_at = now() - interval '2 hours' where object_path = $1`, [
  failed.path,
]);
await asService(() => db.query(`delete from storage.objects where name = $1`, [failed.path]));
await claim();
check("a row whose file is already gone is just dropped", (await fileState(failed.path)) === null);

// --- Accounts deleted --------------------------------------------------------------------------
// Bob reported Alice's current photo. He deletes his account: the report
// goes with it, the hold doesn't.
await db.query(`delete from auth.users where id = $1`, [bob]);
check('a reporter deleting their account deletes the report', (await db.query(`select 1 from user_reports where photo_path = $1`, [second.path])).rows.length === 0);
check('but the hold stays', (await activeHolds(second.path)).join() === 'report');
const { rows: orphan } = await db.query(`select report_status, context from v_photo_holds where object_path = $1`, [second.path]);
check(
  'with what the report said',
  orphan[0]?.report_status === null &&
    orphan[0]?.context?.details === 'not ok' &&
    orphan[0]?.context?.reporter?.user_id === bob &&
    orphan[0]?.context?.reporter?.email === 'bob@example.com',
  orphan,
);

// Erin posts, has one photo held, and deletes her account.
const erin = await proUser('erin@example.com');
await agree(erin);
const erins = await workout(erin);
const erinPhoto = await post(erin, erins);
const erinHeld = await post(erin, erins, 'refused', 'minor_at_risk');
const erinCheck = await begin(erin, erins, await (async () => {
  const name = uploadName(erin);
  await upload(erin, name);
  return name;
})());
const erinLate = await begin(erin, erins, await (async () => {
  const name = uploadName(erin);
  await upload(erin, name);
  return name;
})());
await db.query(`delete from auth.users where id = $1`, [erin]);
// Claude's answer arrives after she's gone, and it's a held refusal.
await finish(erinLate.check_id, 'refused', 'minor_at_risk');
const { rows: lateHold } = await db.query(`select context from photo_holds where object_path = $1`, [erinLate.object_path]);
check(
  'a refusal held after the account went still says whose it was, and when it was uploaded',
  lateHold[0]?.context?.email === 'erin@example.com' &&
    lateHold[0]?.context?.user_id === erin &&
    !!lateHold[0]?.context?.upload_created_at,
  lateHold,
);
check(
  'an ordinary outcome keeps no note of who',
  (await db.query(`select owner_context from photo_checks where id = $1`, [erinPhoto.checkId])).rows[0].owner_context === null,
);
check("her photo's file is retired", (await fileState(erinPhoto.path)) === 'retired');
check('her held photo stays held', (await activeHolds(erinHeld.path)).join() === 'child_safety');
check(
  'and keeps its check, without her id',
  (await db.query(`select user_id, verdict from photo_checks where object_path = $1`, [erinHeld.path])).rows[0]?.verdict === 'refused',
);
check('a check still running stays checking, for staff', (await fileState(erinCheck.object_path)) === 'checking');
await age(erinPhoto.path);
await age(erinHeld.path);
claimed = await claim();
check('cleanup takes her other files but not the held one', claimed.includes(erinPhoto.path) && !claimed.includes(erinHeld.path), claimed);
await db.query(`update photo_files set created_at = now() - interval '2 hours' where object_path = $1`, [erinCheck.object_path]);
check(
  'the unfinished check is listed for staff',
  (await db.query(`select object_path from v_photo_checks_unresolved`)).rows.some((r) => r.object_path === erinCheck.object_path),
);
check(
  'with who it was from, noted when it started',
  (await db.query(`select owner_context from v_photo_checks_unresolved where object_path = $1`, [erinCheck.object_path])).rows[0]
    ?.owner_context?.email === 'erin@example.com',
);
// Staff close it in one step.
await db.query(`select private.staff_close_unfinished_check($1, 'looked: a squat rack')`, [erinCheck.object_path]);
check(
  'staff closing it retires the file and closes the check',
  (await fileState(erinCheck.object_path)) === 'retired' &&
    (await db.query(`select outcome from photo_checks where id = $1`, [erinCheck.check_id])).rows[0].outcome === 'closed' &&
    !(await db.query(`select 1 from v_photo_checks_unresolved where object_path = $1`, [erinCheck.object_path])).rows.length,
);
check(
  'so its check can no longer finish',
  /check not found/.test(await errorOf(() => finish(erinCheck.check_id, 'approved'))),
);
check(
  'staff lists and steps are closed to the app',
  /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select * from v_photo_holds`)))) &&
    /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select * from v_photo_checks_unresolved`)))) &&
    /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select * from v_photo_cases`)))) &&
    /permission denied/.test(
      await errorOf(() => asUser(db, alice, () => db.query(`select * from rpc_photo_case_open($1)`, [second.path]))),
    ) &&
    /permission denied/.test(
      await errorOf(() => asUser(db, alice, () => db.query(`select private.staff_close_unfinished_check('x')`))),
    ),
);

// --- A serious case ------------------------------------------------------------------------------
const done6 = await workout(alice);
// Another of alice's photos, still on its workout.
const done6b = await workout(alice);
const other = await post(alice, done6b);
const serious = await post(alice, done6);
check(
  'the file notes the address the upload came from',
  (await db.query(`select upload_ip as ip from photo_files where object_path = $1`, [serious.path])).rows[0].ip ===
    '203.0.113.7',
);
await report(dave, done6, serious.path, 'this is not ok');
check(
  'and a report hold keeps it',
  (await db.query(`select context->>'upload_ip' as ip from photo_holds where object_path = $1 and reason = 'report'`, [
    serious.path,
  ])).rows[0]?.ip === '203.0.113.7',
);
const opened = (await asService(() => db.query(`select * from rpc_photo_case_open($1, 'reported, escalated')`, [serious.path])))
  .rows[0];
check('escalating opens a case', !!opened?.case_id && opened.evidence_path === `case${opened.case_id}/${serious.path}`, opened);
check(
  'and takes the photo off the feed at once',
  (await db.query(`select 1 from workout_photos where workout_id = $1`, [done6])).rows.length === 0 &&
    !(await visibleFiles(alice)).includes(serious.path),
);
const { rows: caseRows } = await db.query(`select context from photo_cases where id = $1`, [opened.case_id]);
check(
  'noting the owner, the check and the report with its reporter',
  caseRows[0]?.context?.owner?.email === 'alice@example.com' &&
    caseRows[0]?.context?.checks?.length === 1 &&
    caseRows[0]?.context?.reports?.[0]?.reporter?.email === 'dave@example.com',
  caseRows[0]?.context,
);
check(
  "escalating also keeps the owner's other photos, without taking them off",
  (await activeHolds(other.path)).includes('case') &&
    (await fileState(other.path)) === 'live' &&
    caseRows[0]?.context?.owner_other_files?.includes(other.path) &&
    caseRows[0]?.context?.file?.upload_ip === '203.0.113.7',
  caseRows[0]?.context,
);
check(
  'asking again before the copy is made picks up the same case',
  (await asService(() => db.query(`select * from rpc_photo_case_open($1)`, [serious.path]))).rows[0].case_id === opened.case_id,
);
check(
  "it can't be secured before the evidence copy is there",
  /evidence copy not found/.test(
    await errorOf(() => asService(() => db.query(`select rpc_photo_case_secured($1)`, [opened.case_id]))),
  ),
);
// A friend with the card still open reports it while the copy is made.
const hana = await proUser('hana@example.com');
await db.query(`update profiles set share_workouts = true where user_id = $1`, [hana]);
await db.query(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [alice, hana]);
await report(hana, done6, serious.path, 'reported during the copy');
await asService(() =>
  db.query(`insert into storage.objects (bucket_id, name) values ('workout-photo-evidence', $1)`, [opened.evidence_path]),
);
const original = (await asService(() => db.query(`select rpc_photo_case_secured($1) as p`, [opened.case_id]))).rows[0].p;
check(
  'securing it releases the holds and claims the original for deletion',
  original === serious.path && (await activeHolds(serious.path)).length === 0 && (await fileState(serious.path)) === 'deleting',
);
await asService(() => db.query(`delete from storage.objects where bucket_id = 'workout-photos' and name = $1`, [serious.path]));
await asService(() => db.query(`select rpc_photo_cleanup_done($1)`, [[serious.path]]));
check('the original then goes', (await fileState(serious.path)) === null);
check(
  'its released holds stay, with what they noted, for the 180 days (0059)',
  (await db.query(
    `select count(*)::int as c from photo_holds where object_path = $1 and released_at is not null and context ? 'reporter'`,
    [serious.path],
  )).rows[0].c >= 1,
);
const securedContext = (await db.query(`select context from photo_cases where id = $1`, [opened.case_id])).rows[0].context;
check(
  'the case keeps a report filed while the copy was made, with its reporter',
  securedContext.reports_when_secured?.some(
    (r) => r.details === 'reported during the copy' && r.reporter?.email === 'hana@example.com',
  ) && securedContext.holds_when_secured?.some((h) => h.context?.reporter?.email === 'hana@example.com'),
  securedContext,
);
await db.query(`update user_reports set status = 'actioned' where photo_path = $1`, [serious.path]);
check(
  'closing the report leaves the case open',
  (await db.query(`select released_at from photo_cases where id = $1`, [opened.case_id])).rows[0].released_at === null,
);
await db.query(
  `update photo_cases set cybertip_report = 'TEST-1', reported_at = now(), preserve_until = current_date + 365 where id = $1`,
  [opened.case_id],
);
check(
  "a case can't be released before its preservation date",
  /must be kept until/.test(
    await errorOf(() =>
      db.query(`update photo_cases set released_at = now(), release_authorized_by = 'Rhett' where id = $1`, [opened.case_id]),
    ),
  ),
);
const earlyRelease = await errorOf(() =>
  db.exec(`begin;
    update photo_cases set destruction_requested_by = 'Test PD, ref 1', released_at = now(), release_authorized_by = 'Rhett'
    where id = ${Number(opened.case_id)};
    rollback;`),
);
await db.exec('rollback').catch(() => {});
check('but law enforcement asking for it to be destroyed allows it early', earlyRelease === null, earlyRelease);
check(
  'though not with a blank request',
  /must be kept until/.test(
    await errorOf(() =>
      db.query(
        `update photo_cases set destruction_requested_by = '  ', released_at = now(), release_authorized_by = 'Rhett' where id = $1`,
        [opened.case_id],
      ),
    ),
  ),
);
await db.query(`update photo_cases set preserve_until = current_date - 1 where id = $1`, [opened.case_id]);
check(
  'nor without saying who authorised it',
  (await errorOf(() => db.query(`update photo_cases set released_at = now() where id = $1`, [opened.case_id]))) !== null,
);
// A second case on one of the photos the first is keeping (0059).
const second2 = (await asService(() => db.query(`select * from rpc_photo_case_open($1, 'second case')`, [other.path]))).rows[0];
await asService(() =>
  db.query(`insert into storage.objects (bucket_id, name) values ('workout-photo-evidence', $1)`, [second2.evidence_path]),
);
const secondOriginal = (await asService(() => db.query(`select rpc_photo_case_secured($1) as p`, [second2.case_id]))).rows[0].p;
const firstContext = (await db.query(`select context from photo_cases where id = $1`, [opened.case_id])).rows[0].context;
check(
  'securing a second case still deletes the original, and the first case notes its copy',
  secondOriginal === other.path &&
    (await activeHolds(other.path)).length === 0 &&
    firstContext.photos_escalated?.some(
      (e) => e.object_path === other.path && Number(e.case_id) === Number(second2.case_id) && e.evidence_path === second2.evidence_path,
    ),
  firstContext.photos_escalated,
);
check(
  "the second case can't be released while the first relies on its copy",
  /keeps a photo for open case/.test(
    await errorOf(() =>
      db.query(`update photo_cases set released_at = now(), release_authorized_by = 'Rhett' where id = $1`, [second2.case_id]),
    ),
  ),
);
await db.query(`update photo_cases set released_at = now(), release_authorized_by = 'Rhett' where id = $1`, [opened.case_id]);
check("releasing the case releases its holds on the owner's other photos", !(await activeHolds(other.path)).includes('case'));
await db.query(`update photo_cases set released_at = now(), release_authorized_by = 'Rhett' where id = $1`, [second2.case_id]);
check(
  'once the first is released, so can the second be',
  (await db.query(`select released_at from photo_cases where id = $1`, [second2.case_id])).rows[0].released_at !== null,
);
const toDelete = (await asService(() => db.query(`select name from rpc_photo_case_cleanup_batch(10)`))).rows.map((r) => r.name);
check('once released, cleanup is given its evidence copy', toDelete.includes(opened.evidence_path), toDelete);
await asService(() => db.query(`delete from storage.objects where bucket_id = 'workout-photo-evidence' and name = $1`, [opened.evidence_path]));
await asService(() => db.query(`select rpc_photo_case_cleanup_done($1)`, [[opened.evidence_path]]));
const closedCase = (await db.query(`select * from photo_cases where id = $1`, [opened.case_id])).rows[0];
const leftover = JSON.stringify(closedCase);
check(
  'and then the case keeps only its number, dates, report number and who released it',
  JSON.stringify(closedCase.context) === '{}' &&
    !!closedCase.evidence_deleted_at &&
    closedCase.cybertip_report === 'TEST-1' &&
    closedCase.release_authorized_by === 'Rhett' &&
    closedCase.owner_id === null &&
    closedCase.workout_id === null &&
    closedCase.opened_note === null &&
    closedCase.release_note === null &&
    !leftover.includes(alice) &&
    !leftover.includes(done6),
  closedCase,
);
check(
  "a released case can't be reopened",
  /can't be reopened/.test(
    await errorOf(() => db.query(`update photo_cases set released_at = null where id = $1`, [opened.case_id])),
  ),
);

// --- Pro ---------------------------------------------------------------------------------------
// Posting photos is part of Pro; seeing them isn't, and a posted photo stays if Pro ends.
const free = await createUser(db, 'free@example.com');
await db.query(`update profiles set share_workouts = true where user_id = $1`, [free]);
await agree(free);
const freeWorkout = await workout(free);
check(
  "without Pro you can't upload a photo",
  /row-level security/.test(await errorOf(() => upload(free, uploadName(free)))),
);
{
  // Even with a file somehow there, the check won't start.
  const name = uploadName(free);
  await asService(() => db.query(`insert into storage.objects (bucket_id, name) values ('workout-photo-uploads', $1)`, [name]));
  check("or start a check", /photo_pro_required/.test(await errorOf(() => begin(free, freeWorkout, name))));
}
const lapsingWorkout = await workout(alice);
const lapsing = await post(alice, lapsingWorkout);
await db.query(`update subscriptions set pro_active = false where user_id = $1`, [alice]);
check(
  'a photo posted with Pro stays up when Pro ends',
  lapsing.outcome === 'approved' && (await fileState(lapsing.path)) === 'live' && (await visibleFiles(dave)).includes(lapsing.path),
);
check("but a new one can't be added", /row-level security/.test(await errorOf(() => upload(alice, uploadName(alice)))));
await db.query(`update subscriptions set pro_active = true where user_id = $1`, [alice]);

// --- The daily cap ------------------------------------------------------------------------------
const frank = await proUser('frank@example.com');
await agree(frank);
const franks = await workout(frank);
const frankChecks = [];
for (let i = 0; i < 30; i += 1) {
  const name = uploadName(frank);
  await upload(frank, name);
  frankChecks.push(await begin(frank, franks, name));
  await consume(name);
}
const frankLast = uploadName(frank);
await upload(frank, frankLast);
check('checks stop at 30 in a day', /photo_check_limit/.test(await errorOf(() => begin(frank, franks, frankLast))));
// Refused, retired an hour ago and cleaned up: still counted.
for (const c of frankChecks) {
  await publish(c.object_path);
  await finish(c.check_id, 'refused');
  await age(c.object_path);
}
const frankClaimed = await claim();
await asService(() => db.query(`delete from storage.objects where bucket_id = 'workout-photos' and name = any($1)`, [frankClaimed]));
await asService(() => db.query(`select rpc_photo_cleanup_done($1)`, [frankClaimed]));
check(
  'even once cleanup has deleted their files',
  frankClaimed.length === 30 && /photo_check_limit/.test(await errorOf(() => begin(frank, franks, frankLast))),
  frankClaimed.length,
);
await db.query(`update photo_checks set created_at = now() - interval '25 hours' where user_id = $1`, [frank]);
check('and start again after', (await errorOf(() => begin(frank, franks, frankLast))) === null);

// Held files, however many, don't crowd the rest out of a batch.
const gina = await proUser('gina@example.com');
await agree(gina);
const ginas = await workout(gina);
const ginaHeld = await post(gina, ginas, 'refused', 'minor_at_risk');
const ginaFree = await post(gina, ginas, 'refused');
await age(ginaHeld.path, '5 hours');
await age(ginaFree.path, '2 hours');
check(
  'a held file never takes a place in a cleanup batch',
  (await asService(() => db.query(`select name from rpc_photo_cleanup_claim(1)`))).rows.map((r) => r.name).join() === ginaFree.path,
);

// Files already gone from Storage, however many, don't stop a batch.
const ginaReal = await post(gina, ginas, 'refused');
await age(ginaReal.path, '2 hours');
const ghosts = [];
for (let i = 0; i < 3; i += 1) {
  const g = await post(gina, ginas, 'refused');
  await asService(() => db.query(`delete from storage.objects where name = $1`, [g.path]));
  await age(g.path, '9 hours');
  ghosts.push(g.path);
}
check(
  'rows of files already gone are dropped, and the batch still has a real file',
  (await asService(() => db.query(`select name from rpc_photo_cleanup_claim(1)`))).rows.map((r) => r.name).join() ===
    ginaReal.path && (await Promise.all(ghosts.map(fileState))).every((st) => st === null),
);

// A released hold, and what it noted, goes after 180 days.
await db.query(`update photo_holds set released_at = now() - interval '181 days' where object_path = $1`, [ginaHeld.path]);
await claim();
check(
  'a hold released 180 days ago is deleted',
  (await db.query(`select count(*)::int as c from photo_holds where object_path = $1`, [ginaHeld.path])).rows[0].c === 0,
);

// An approval for a workout deleted meanwhile reads as gone, not approved.
const ginaGone = await workout(gina);
const goneName = uploadName(gina);
await upload(gina, goneName);
const goneCheck = await begin(gina, ginaGone, goneName);
await publish(goneCheck.object_path);
await db.query(`delete from workouts where id = $1`, [ginaGone]);
check('an approval whose workout went is gone', (await finish(goneCheck.check_id, 'approved')) === 'gone');
check(
  'and the app is told so if it asks',
  (await asUser(db, gina, () => db.query(`select rpc_photo_check_status($1) as s`, [goneName]))).rows[0].s === 'gone',
);

// --- Upload leftovers ----------------------------------------------------------------------------
const oldUpload = uploadName(dave);
const newUpload = uploadName(dave);
await upload(dave, oldUpload);
await upload(dave, newUpload);
await db.query(`update storage.objects set created_at = now() - interval '2 days' where name = $1`, [oldUpload]);
const leftovers = (await asService(() => db.query(`select name from rpc_photo_upload_cleanup_batch(100)`))).rows.map((r) => r.name);
check('upload leftovers a day old are listed', leftovers.includes(oldUpload) && !leftovers.includes(newUpload), leftovers);
check(
  'except ones this run already failed to delete',
  !(await asService(() => db.query(`select name from rpc_photo_upload_cleanup_batch(100, $1)`, [[oldUpload]]))).rows.some(
    (r) => r.name === oldUpload,
  ),
);

// --- Download my data ----------------------------------------------------------------------------
const exported = (await asUser(db, alice, () => db.query(`select rpc_export_my_data() as v`))).rows[0].v;
check(
  'your photos are in Download my data',
  exported.workout_photos?.some((p) => p.object_path === second.path),
  exported.workout_photos,
);
check(
  'and so are their checks, and when you agreed',
  exported.photo_checks?.some((c) => c.object_path === refused.path && c.verdict === 'refused') &&
    exported.photo_checks.every((c) => c.user_id === undefined) &&
    !!exported.profile?.photo_check_agreed_at,
);
const daveExport = (await asUser(db, dave, () => db.query(`select rpc_export_my_data() as v`))).rows[0].v;
check(
  "and the photos you've hidden",
  daveExport.hidden_photos?.length === 3 && daveExport.hidden_photos.some((h) => h.workout_id === done1),
  daveExport.hidden_photos,
);

// --- Odds and ends -------------------------------------------------------------------------------
const { rows: exposed } = await db.query(
  `select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and proname in ('photo_checks_per_day', 'retire_photo_file', 'release_report_hold')`,
);
check("the trigger and policy helpers aren't in the API's schema", exposed.length === 0, exposed);
check(
  'signed out, nothing can be done',
  (await errorOf(() =>
    db
      .query(`set role anon`)
      .then(() => db.query(`select rpc_agree_photo_check(1, true)`))
      .finally(() => db.exec('reset role')),
  )) !== null,
);

// --- Over a draft that left data -----------------------------------------------------------------
const sql0055 = readFileSync(join(MIGRATIONS, '0055_workout_photos.sql'), 'utf8');
const draftDb = await freshDb({ upTo: 54 });
await draftDb.exec(`create table photo_evidence (object_path text); insert into photo_evidence values ('x')`);
check(
  'the migration refuses to run over a draft that left evidence behind',
  /0055 stopped: photo_evidence has rows/.test(await errorOf(() => draftDb.exec(sql0055))),
);
const draftDb2 = await freshDb({ upTo: 54 });
await draftDb2.exec(`
  insert into storage.buckets (id, name) values ('workout-photos', 'workout-photos');
  insert into storage.objects (bucket_id, name) values ('workout-photos', 'someone/old.jpg');
`);
check(
  'or files in the bucket nothing tracks',
  /files from a draft/.test(await errorOf(() => draftDb2.exec(sql0055))),
);

done();
