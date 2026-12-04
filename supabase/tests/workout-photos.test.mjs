// Migration 0054: a photo on a finished workout. Who can upload, read and
// delete the file, who can see the row, setting and removing it, Report
// photo, and Download my data.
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
const setPhoto = (userId, workoutId, path, w = 1200, h = 1600) =>
  asUser(db, userId, () =>
    db.query(`select rpc_set_workout_photo($1, $2, $3, $4) as old`, [workoutId, path, w, h]),
  );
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
  /size out of range/.test(await errorOf(() => setPhoto(alice, done1, pathFor(alice, done1), 0, 100))),
);
const first = await setPhoto(alice, done1, pathFor(alice, done1));
check('setting the first photo replaces nothing', first.rows[0].old === null, first.rows);
check(
  "the table can't be written directly",
  /permission denied/.test(
    await errorOf(() =>
      asUser(db, alice, () => db.query(`update workout_photos set width = 10 where workout_id = $1`, [done1])),
    ),
  ),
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

// --- Report photo ------------------------------------------------------------------
const report = (userId, workoutId, details) =>
  asUser(db, userId, () => db.query(`select rpc_report_workout_photo($1, $2)`, [workoutId, details ?? null]));
check("a stranger can't report a photo they can't see", /not found/.test(await errorOf(() => report(carol, done1))));
check("you can't report your own", /own photo/.test(await errorOf(() => report(alice, done1))));
await report(bob, done1, '  not ok  ');
await report(bob, done1);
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
   where n.nspname = 'public' and proname in ('workout_photo_upload_ok', 'workout_photo_under_review')`,
);
check("the policy helpers aren't in the API's schema", exposed.length === 0, exposed);

// --- Download my data ----------------------------------------------------------------
const exported = (await asUser(db, alice, () => db.query(`select rpc_export_my_data() as v`))).rows[0].v;
check(
  'your photos are in Download my data',
  exported.workout_photos?.length === 1 && exported.workout_photos[0].object_path === third,
  exported.workout_photos,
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
  db.query(`select rpc_set_workout_photo($1, $2, 1, 1)`, [bobs, 'x'])).finally(() => db.exec('reset role')))) !== null);

done();
