// Migration 0054: a photo on a finished workout. Who can upload, read and
// delete the file, who can see the row, the automatic check that puts it on
// (photo_checks), removing it, Report photo, the cleanup list, and Download
// my data.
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
const pathFor = (userId, workoutId, suffix = 'a1b2c3d4e5f6') => `${userId}/${workoutId}_${suffix}.jpg`;
const upload = (userId, name) =>
  asUser(db, userId, () =>
    db.query(`insert into storage.objects (bucket_id, name) values ('workout-photos', $1)`, [name]),
  );
// The photo-check function runs as the service role: it starts a check,
// records Claude's verdict, and puts an approved photo on.
async function asService(fn) {
  await db.exec(`set role service_role`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
  }
}
const beginCheck = async (userId, workoutId, path) =>
  (
    await asService(() =>
      db.query(`select rpc_photo_check_begin($1, $2, $3) as id`, [userId, workoutId, path]),
    )
  ).rows[0].id;
const finishCheck = (id, verdict, category = verdict === 'approved' ? 'ok' : 'nudity_or_sexual') =>
  asService(() => db.query(`select rpc_photo_check_done($1, $2, $3, 'claude-haiku-5-5')`, [id, verdict, category]));
const setChecked = (checkId, w = 1200, h = 1600) =>
  asService(() => db.query(`select rpc_set_workout_photo($1, $2, $3) as old`, [checkId, w, h]));
/** What the photo-check function does for a photo Claude approves. */
async function setPhoto(userId, workoutId, path, w = 1200, h = 1600) {
  const id = await beginCheck(userId, workoutId, path);
  await finishCheck(id, 'approved');
  return setChecked(id, w, h);
}
const visibleFiles = async (userId) =>
  (await asUser(db, userId, () => db.query(`select name from storage.objects where bucket_id = 'workout-photos'`))).rows.map(
    (r) => r.name,
  );
const visibleRows = async (userId) =>
  (await asUser(db, userId, () => db.query(`select workout_id from workout_photos`))).rows.map((r) => r.workout_id);

// --- The bucket --------------------------------------------------------------
const { rows: bucket } = await db.query(`select * from storage.buckets where id = 'workout-photos'`);
check('the bucket is private', bucket[0]?.public === false, bucket);
check('the bucket takes JPEGs only, up to 2 MB', Number(bucket[0]?.file_size_limit) === 2097152 &&
  JSON.stringify(bucket[0]?.allowed_mime_types) === '["image/jpeg"]', bucket);

// --- Uploading -----------------------------------------------------------------
const done1 = await workout(alice);
const open = await workout(alice, { ended: false });
const bobs = await workout(bob);

check('you can upload a photo for your finished workout', (await errorOf(() => upload(alice, pathFor(alice, done1)))) === null);
check(
  "you can't upload one for a workout still going",
  (await errorOf(() => upload(alice, pathFor(alice, open)))) !== null,
);
check(
  "you can't upload into someone else's folder",
  (await errorOf(() => upload(alice, pathFor(bob, bobs)))) !== null,
);
check(
  "you can't upload in your folder for someone else's workout",
  (await errorOf(() => upload(alice, pathFor(alice, bobs)))) !== null,
);
check(
  "a name that isn't a workout photo is refused",
  (await errorOf(() => upload(alice, `${alice}/anything.png`))) !== null,
);
check(
  'a malformed workout id is refused, not an error from the cast',
  (await errorOf(() => upload(alice, `${alice}/zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz_abcdefgh.jpg`))) !== null,
);

// --- Setting it ----------------------------------------------------------------
check(
  "a file that wasn't uploaded can't be set",
  /not uploaded/.test(await errorOf(() => setPhoto(alice, done1, pathFor(alice, done1, 'nothinghere1')))),
);
check(
  "a path for another workout can't be set",
  /does not match/.test(await errorOf(() => setPhoto(alice, done1, pathFor(alice, open)))),
);
check(
  "someone else can't put a photo on your workout",
  /workout not found/.test(await errorOf(() => setPhoto(bob, done1, pathFor(alice, done1)))),
);
check(
  'a silly size is refused',
  /size out of range/.test(
    await errorOf(async () => {
      await upload(alice, pathFor(alice, done1, 'sillysize123'));
      await setPhoto(alice, done1, pathFor(alice, done1, 'sillysize123'), 0, 100);
    }),
  ),
);
const first = await setPhoto(alice, done1, pathFor(alice, done1));
check('setting the first photo replaces nothing', first.rows[0].old === null, first.rows);
check(
  "the app can't start a check, record one or put a photo on itself",
  /permission denied/.test(
    await errorOf(() => asUser(db, alice, () => db.query(`select rpc_photo_check_begin($1, $2, $3)`, [alice, done1, pathFor(alice, done1)]))),
  ) &&
    /permission denied/.test(
      await errorOf(() => asUser(db, alice, () => db.query(`select rpc_photo_check_done(1, 'approved')`))),
    ) &&
    /permission denied/.test(
      await errorOf(() => asUser(db, alice, () => db.query(`select rpc_set_workout_photo(1, 10, 10)`))),
    ),
);
check(
  "nor read the checks",
  /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select * from photo_checks`)))),
);
check(
  "the table can't be written directly",
  /permission denied/.test(
    await errorOf(() =>
      asUser(db, alice, () => db.query(`update workout_photos set width = 10 where workout_id = $1`, [done1])),
    ),
  ),
);

// --- The check -----------------------------------------------------------------
const refusedPath = pathFor(alice, done1, 'refusedphoto');
await upload(alice, refusedPath);
const refusedCheck = await beginCheck(alice, done1, refusedPath);
check(
  "a photo can't go on while its check is running",
  /not approved/.test(await errorOf(() => setChecked(refusedCheck))),
);
await finishCheck(refusedCheck, 'refused');
check('nor once Claude refused it', /not approved/.test(await errorOf(() => setChecked(refusedCheck))));
check(
  "and the workout keeps the photo it had",
  (await db.query(`select object_path from workout_photos where workout_id = $1`, [done1])).rows[0]?.object_path ===
    pathFor(alice, done1),
);
check(
  'a verdict is recorded once only',
  /check not found/.test(await errorOf(() => finishCheck(refusedCheck, 'approved'))),
);
check(
  "a check can't name someone else's workout",
  /workout not found/.test(await errorOf(() => beginCheck(bob, done1, pathFor(alice, done1)))),
);

// The daily cap, for someone with no checks yet.
const erin = await createUser(db, 'erin@example.com');
const erins = await workout(erin);
const erinPath = (i) => pathFor(erin, erins, `erinsphoto${String(i).padStart(3, '0')}`);
for (let i = 0; i < 31; i += 1) await upload(erin, erinPath(i));
for (let i = 0; i < 30; i += 1) await beginCheck(erin, erins, erinPath(i));
check(
  'checks stop at 30 in a day',
  /photo_check_limit/.test(await errorOf(() => beginCheck(erin, erins, erinPath(30)))),
);
await db.query(`update photo_checks set created_at = now() - interval '25 hours' where user_id = $1`, [erin]);
check('and start again after', (await errorOf(() => beginCheck(erin, erins, erinPath(30)))) === null);
check(
  'a file is checked once only',
  /already checked/.test(await errorOf(() => beginCheck(erin, erins, erinPath(30)))),
);
const stale = pathFor(erin, erins, 'staleupload1');
await upload(erin, stale);
await db.query(`update storage.objects set created_at = now() - interval '2 hours' where name = $1`, [stale]);
check(
  "an old upload can't be checked, so cleanup can't delete it mid-check",
  /not uploaded/.test(await errorOf(() => beginCheck(erin, erins, stale))),
);

// --- Who sees it ---------------------------------------------------------------
check('you see your photo', (await visibleRows(alice)).includes(done1));
check('a friend sees it', (await visibleRows(bob)).includes(done1));
check('a friend can read the file', (await visibleFiles(bob)).includes(pathFor(alice, done1)));
check("a stranger doesn't see it", !(await visibleRows(carol)).includes(done1));
check("a stranger can't read the file", !(await visibleFiles(carol)).includes(pathFor(alice, done1)));

await db.query(`update profiles set share_workouts = false where user_id = $1`, [alice]);
check("a friend doesn't see it while you've stopped sharing", !(await visibleFiles(bob)).includes(pathFor(alice, done1)));
check('you still see your own', (await visibleFiles(alice)).includes(pathFor(alice, done1)));
await db.query(`update profiles set share_workouts = true where user_id = $1`, [alice]);

await db.query(`insert into user_blocks (blocker_id, blocked_id) values ($1, $2)`, [alice, bob]);
check("someone you've blocked can't read it", !(await visibleFiles(bob)).includes(pathFor(alice, done1)));
await db.query(`delete from user_blocks where blocker_id = $1 and blocked_id = $2`, [alice, bob]);
// Blocking ends the friendship, so they're friends again first.
await db.query(
  `insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')
   on conflict do nothing`,
  [alice, bob],
);
check('they can again once unblocked and friends again', (await visibleFiles(bob)).includes(pathFor(alice, done1)));

// --- Changing it -----------------------------------------------------------------
const second = pathFor(alice, done1, 'secondphoto1');
await upload(alice, second);
const swap = await setPhoto(alice, done1, second);
check('changing it hands back the old file to delete', swap.rows[0].old === pathFor(alice, done1), swap.rows);
check(
  "the old file isn't readable by a friend any more",
  !(await visibleFiles(bob)).includes(pathFor(alice, done1)),
);
check(
  "a friend can't delete your file",
  (await asUser(db, bob, () => db.query(`delete from storage.objects where name = $1`, [second]))).affectedRows === 0,
);
const del = await asUser(db, alice, () => db.query(`delete from storage.objects where name = $1`, [pathFor(alice, done1)]));
check('you can delete your old file', del.affectedRows === 1, del);
check(
  "but not the file of a workout's current photo",
  (await asUser(db, alice, () => db.query(`delete from storage.objects where name = $1`, [second]))).affectedRows === 0,
);
check(
  "nor upload a new picture under a name that passed its check",
  (await errorOf(() => upload(alice, pathFor(alice, done1)))) !== null,
);

// --- Report photo ------------------------------------------------------------------
const report = (userId, workoutId, path, details) =>
  asUser(db, userId, () =>
    db.query(`select rpc_report_workout_photo($1, $2, $3)`, [workoutId, path, details ?? null]),
  );
check(
  "a stranger can't report a photo they can't see",
  /not found/.test(await errorOf(() => report(carol, done1, second))),
);
check("you can't report your own", /own photo/.test(await errorOf(() => report(alice, done1, second))));
check(
  "a file that never passed its check can't be reported",
  /not found/.test(await errorOf(() => report(dave, done1, refusedPath))),
);
check(
  "nor a file of another workout's",
  /not found/.test(await errorOf(() => report(dave, done1, pathFor(bob, bobs)))),
);
await report(bob, done1, second, '  not ok  ');
await report(bob, done1, second);
const { rows: filed } = await db.query(
  `select reporter_id, reported_id, reason::text, details, workout_id, photo_path from user_reports where photo_path is not null`,
);
check(
  'the report names the photo and its owner, once',
  filed.length === 1 &&
    filed[0].reported_id === alice &&
    filed[0].reason === 'inappropriate_photo' &&
    filed[0].details === 'not ok' &&
    filed[0].workout_id === done1 &&
    filed[0].photo_path === second,
  filed,
);
check('the reporter stops seeing it at once', !(await visibleRows(bob)).includes(done1));
check("nor can they read the file", !(await visibleFiles(bob)).includes(second));
check('other friends still see it', (await visibleRows(dave)).includes(done1));
const { rows: queue } = await db.query(`select photo_path, workout_id from v_open_reports where photo_path is not null`);
check('the staff queue shows the photo', queue[0]?.photo_path === second && queue[0]?.workout_id === done1, queue);

// While the report is open the file stays, for review.
const kept = await asUser(db, alice, () => db.query(`delete from storage.objects where name = $1`, [second]));
check("the owner can't delete a file under review", kept.affectedRows === 0, kept);
const removed = await asUser(db, alice, () => db.query(`select rpc_remove_workout_photo($1) as old`, [done1]));
check('but removing the photo takes it off the workout', removed.rows[0].old === second, removed.rows);
check('so friends no longer see it', !(await visibleRows(dave)).includes(done1));
check("nor can they read the file", !(await visibleFiles(dave)).includes(second));
await db.query(`update user_reports set status = 'dismissed' where photo_path = $1`, [second]);
const gone = await asUser(db, alice, () => db.query(`delete from storage.objects where name = $1`, [second]));
check('once the report is closed the owner can delete it', gone.affectedRows === 1, gone);

// A new photo on the same workout stays hidden from the reporter.
const third = pathFor(alice, done1, 'thirdphoto12');
await upload(alice, third);
await setPhoto(alice, done1, third);
check('a replacement photo stays hidden from the reporter', !(await visibleRows(bob)).includes(done1));
check('removing a photo that isn\'t there hands back nothing', (await asUser(db, bob, () =>
  db.query(`select rpc_remove_workout_photo($1) as old`, [bobs]))).rows[0].old === null);
check(
  "someone else can't remove your photo",
  (await asUser(db, bob, () => db.query(`select rpc_remove_workout_photo($1) as old`, [done1]))).rows[0].old === null &&
    (await visibleRows(alice)).includes(done1),
);

const { rows: exposed } = await db.query(
  `select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and proname in ('workout_photo_upload_ok', 'workout_photo_kept', 'photo_checks_per_day', 'photo_check_held', 'keep_photo_evidence')`,
);
check("the policy helpers aren't in the API's schema", exposed.length === 0, exposed);

// --- Cleanup -----------------------------------------------------------------------
const cleanupList = async () =>
  (await asService(() => db.query(`select name from rpc_photo_cleanup_batch(100)`))).rows.map((r) => r.name);
const oldOrphan = pathFor(alice, done1, 'oldorphan123');
const newOrphan = pathFor(alice, done1, 'neworphan123');
const heldOrphan = pathFor(alice, done1, 'heldorphan12');
for (const name of [oldOrphan, newOrphan, heldOrphan]) await upload(alice, name);
await db.query(
  `update storage.objects set created_at = now() - interval '2 days' where name = any($1) or name = $2`,
  [[oldOrphan, heldOrphan], third],
);
await db.query(
  `insert into user_reports (reporter_id, reported_id, reason, workout_id, photo_path)
   values ($1, $2, 'inappropriate_photo', $3, $4)`,
  [dave, alice, done1, heldOrphan],
);
const listed = await cleanupList();
check('cleanup lists a file nothing has used for a day', listed.includes(oldOrphan), listed);
check("but not a workout's photo", !listed.includes(third), listed);
check('nor a new file, which may still be on its way on', !listed.includes(newOrphan), listed);
check('nor a file under review', !listed.includes(heldOrphan), listed);
// A refusal that may show a child at risk is kept until staff have looked.
const heldPhoto = pathFor(alice, done1, 'heldbycheck1');
await upload(alice, heldPhoto);
await finishCheck(await beginCheck(alice, done1, heldPhoto), 'refused', 'minor_at_risk');
await db.query(`update storage.objects set created_at = now() - interval '2 days' where name = $1`, [heldPhoto]);
check('a held photo is in the staff list', (await db.query(`select object_path from v_photo_checks_held`)).rows.some((r) => r.object_path === heldPhoto));
check('cleanup leaves it', !(await cleanupList()).includes(heldPhoto));
check(
  "and the owner can't delete it",
  (await asUser(db, alice, () => db.query(`delete from storage.objects where name = $1`, [heldPhoto]))).affectedRows === 0,
);
await db.query(`update photo_checks set reviewed_at = now() where object_path = $1`, [heldPhoto]);
check('once staff have looked, cleanup takes it', (await cleanupList()).includes(heldPhoto));
check(
  "staff lists aren't open to the app",
  /permission denied/.test(await errorOf(() => asUser(db, alice, () => db.query(`select * from v_photo_checks_held`)))),
);
check(
  'cleanup moves past files it already failed to delete',
  !(await asService(() => db.query(`select name from rpc_photo_cleanup_batch(100, $1)`, [[oldOrphan]]))).rows.some(
    (r) => r.name === oldOrphan,
  ),
);

// An account deleted with a held photo, or a photo with an open report: the
// files are kept for staff.
const erinHeld = pathFor(erin, erins, 'erinheld1234');
const erinReported = pathFor(erin, erins, 'erinreported');
await upload(erin, erinHeld);
await finishCheck(await beginCheck(erin, erins, erinHeld), 'refused', 'declined');
await upload(erin, erinReported);
await db.query(
  `insert into user_reports (reporter_id, reported_id, reason, workout_id, photo_path)
   values ($1, $2, 'inappropriate_photo', $3, $4)`,
  [dave, erin, erins, erinReported],
);
await db.query(`delete from auth.users where id = $1`, [erin]);
const { rows: evidence } = await db.query(`select object_path, why from photo_evidence order by why`);
check(
  'deleting the account keeps them as evidence',
  evidence.length === 2 &&
    evidence.some((e) => e.object_path === erinHeld && e.why === 'held_check') &&
    evidence.some((e) => e.object_path === erinReported && e.why === 'open_report'),
  evidence,
);
await db.query(`update storage.objects set created_at = now() - interval '2 days' where name like $1`, [`${erin}/%`]);
const afterDelete = await cleanupList();
check(
  'and cleanup leaves them while the rest of the folder goes',
  !afterDelete.includes(erinHeld) && !afterDelete.includes(erinReported) && afterDelete.includes(erinPath(0)),
  afterDelete,
);
await db.query(`update photo_evidence set released_at = now() where object_path = $1`, [erinReported]);
check('until staff release them', (await cleanupList()).includes(erinReported));
check(
  "the app can't read the evidence list",
  /permission denied/.test(
    await errorOf(() => asUser(db, alice, () => db.query(`select * from photo_evidence`))),
  ),
);

check(
  "the app can't ask for the list",
  /permission denied/.test(
    await errorOf(() => asUser(db, alice, () => db.query(`select * from rpc_photo_cleanup_batch(10)`))),
  ),
);

// --- Download my data ----------------------------------------------------------------
const exported = (await asUser(db, alice, () => db.query(`select rpc_export_my_data() as v`))).rows[0].v;
check(
  'your photos are in Download my data',
  exported.workout_photos?.length === 1 && exported.workout_photos[0].object_path === third,
  exported.workout_photos,
);
check(
  'and so are their checks',
  exported.photo_checks?.some((c) => c.object_path === refusedPath && c.verdict === 'refused') &&
    exported.photo_checks.every((c) => c.user_id === undefined),
  exported.photo_checks,
);
const bobExport = (await asUser(db, bob, () => db.query(`select rpc_export_my_data() as v`))).rows[0].v;
check(
  "and so are the photos you've hidden",
  bobExport.hidden_photos?.length === 1 && bobExport.hidden_photos[0].workout_id === done1,
  bobExport.hidden_photos,
);

// --- Deleting the workout ------------------------------------------------------------
await db.query(`delete from workouts where id = $1`, [done1]);
const { rows: left } = await db.query(`select * from workout_photos where workout_id = $1`, [done1]);
check('deleting the workout takes its photo row with it', left.length === 0, left);

check('signed out, nothing can be set', (await errorOf(() => db.query(`set role anon`).then(() =>
  db.query(`select rpc_set_workout_photo(1, 1, 1)`)).finally(() => db.exec('reset role')))) !== null);

done();
