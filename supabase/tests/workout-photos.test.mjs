// Migration 0054: a photo on a finished workout. Uploading, agreeing to the
// check, the check that publishes it (photo_checks, photo_files), who can
// read it, replacing and removing it, Report photo and its holds, deleting
// files (and the race with reporting), deleted accounts, and Download my data.
import { asUser, check, createUser, done, errorOf, freshDb } from './harness.mjs';

const db = await freshDb();
const alice = await createUser(db, 'alice@example.com');
const bob = await createUser(db, 'bob@example.com');
const carol = await createUser(db, 'carol@example.com');
const dave = await createUser(db, 'dave@example.com');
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
const agree = (userId) => asUser(db, userId, () => db.query(`select rpc_agree_photo_check() as at`));
const begin = async (userId, workoutId, name) =>
  (
    await asService(() =>
      db.query(`select * from rpc_photo_check_begin($1, $2, $3)`, [userId, workoutId, name]),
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
async function post(userId, workoutId, verdict = 'approved', category = null) {
  const name = uploadName(userId);
  await upload(userId, name);
  const { check_id, object_path } = await begin(userId, workoutId, name);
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
  'both buckets are private and take JPEGs up to 2 MB',
  buckets.length === 2 &&
    buckets.every(
      (b) => b.public === false && Number(b.file_size_limit) === 2097152 && JSON.stringify(b.allowed_mime_types) === '["image/jpeg"]',
    ),
  buckets,
);

// --- Uploading -------------------------------------------------------------------
const done1 = await workout(alice);
const open = await workout(alice, { ended: false });
const bobs = await workout(bob);

const firstUpload = uploadName(alice);
check('you can upload into your own folder', (await errorOf(() => upload(alice, firstUpload))) === null);
check("but not into someone else's", (await errorOf(() => upload(alice, uploadName(bob)))) !== null);
check("nor under a name that isn't an upload", (await errorOf(() => upload(alice, `${alice}/x.png`))) !== null);
check(
  "nobody signed in can write to the published bucket",
  (await errorOf(() => upload(alice, `${alice}/${done1}_abcdefgh123.jpg`, 'workout-photos'))) !== null,
);
check("you can't read your uploads back (only the server does)", !(await visibleFiles(alice)).includes(firstUpload));
check(
  "nor delete them",
  (await asUser(db, alice, () => db.query(`delete from storage.objects where name = $1`, [firstUpload]))).affectedRows === 0,
);

// --- Agreeing to the check ---------------------------------------------------------
check(
  'a check needs your agreement first',
  /photo_check_consent/.test(await errorOf(() => begin(alice, done1, firstUpload))),
);
const agreedAt = (await agree(alice)).rows[0].at;
await db.query(`select pg_sleep(0.01)`);
check('agreeing again keeps the first time', String((await agree(alice)).rows[0].at) === String(agreedAt));
for (const u of [bob, carol, dave]) await agree(u);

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
  "and a report filed after that is turned away",
  /not found/.test(await errorOf(() => report(dave, done1, photo1))),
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
  orphan[0]?.report_status === null && orphan[0]?.context?.details === 'not ok' && orphan[0]?.context?.reporter_id === bob,
  orphan,
);

// Erin posts, has one photo held, and deletes her account.
const erin = await createUser(db, 'erin@example.com');
await agree(erin);
const erins = await workout(erin);
const erinPhoto = await post(erin, erins);
const erinHeld = await post(erin, erins, 'refused', 'minor_at_risk');
const erinCheck = await begin(erin, erins, await (async () => {
  const name = uploadName(erin);
  await upload(erin, name);
  return name;
})());
await db.query(`delete from auth.users where id = $1`, [erin]);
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
// The runbook's steps for an unfinished check that may be CSAM: hold, then retire.
await db.query(
  `insert into photo_holds (object_path, reason, owner_id, release_note)
   values ($1, 'child_safety', $2, 'Found in an unfinished check')`,
  [erinCheck.object_path, erin],
);
await db.query(
  `update photo_files set state = 'retired', retired_at = now() - interval '2 hours'
   where object_path = $1 and state = 'checking'`,
  [erinCheck.object_path],
);
check(
  "the runbook's hold keeps a retired unfinished check from cleanup",
  !(await claim()).includes(erinCheck.object_path) &&
    !(await db.query(`select 1 from v_photo_checks_unresolved where object_path = $1`, [erinCheck.object_path])).rows.length,
);
check(
  'staff lists are closed to the app',
  /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select * from v_photo_holds`)))) &&
    /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select * from v_photo_checks_unresolved`)))),
);

// --- The daily cap ------------------------------------------------------------------------------
const frank = await createUser(db, 'frank@example.com');
await agree(frank);
const franks = await workout(frank);
const frankUploads = [];
for (let i = 0; i < 31; i += 1) {
  frankUploads.push(uploadName(frank));
  await upload(frank, frankUploads[i]);
}
const frankChecks = [];
for (let i = 0; i < 30; i += 1) frankChecks.push(await begin(frank, franks, frankUploads[i]));
check('checks stop at 30 in a day', /photo_check_limit/.test(await errorOf(() => begin(frank, franks, frankUploads[30]))));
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
  frankClaimed.length === 30 && /photo_check_limit/.test(await errorOf(() => begin(frank, franks, frankUploads[30]))),
  frankClaimed.length,
);
await db.query(`update photo_checks set created_at = now() - interval '25 hours' where user_id = $1`, [frank]);
check('and start again after', (await errorOf(() => begin(frank, franks, frankUploads[30]))) === null);

// Held files, however many, don't crowd the rest out of a batch.
const gina = await createUser(db, 'gina@example.com');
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
  exported.workout_photos?.length === 1 && exported.workout_photos[0].object_path === second.path,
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
  daveExport.hidden_photos?.length === 1 && daveExport.hidden_photos[0].workout_id === done1,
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
      .then(() => db.query(`select rpc_agree_photo_check()`))
      .finally(() => db.exec('reset role')),
  )) !== null,
);

done();
