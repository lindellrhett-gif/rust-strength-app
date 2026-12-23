// Migration 0065: body measurements and private progress photos. Only the
// owner reads or writes either; adding a photo needs the 18+ answer, Pro and
// consent; files sit in the owner's folder of a private bucket; replacing
// and deleting; files nothing points at go to cleanup; account deletion and
// Download my data.
import { asAnon, asUser, check, createUser, done, errorOf, freshDb, givePro } from './harness.mjs';

const db = await freshDb();
const alice = await createUser(db, 'alice@example.com');
const bob = await createUser(db, 'bob@example.com');
const free = await createUser(db, 'free@example.com');
await givePro(db, alice);
await givePro(db, bob);
await db.query(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [alice, bob]);
await db.query(`update profiles set share_workouts = true`);

async function asService(fn) {
  await db.exec(`set role service_role`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
  }
}

// --- Measurements -----------------------------------------------------------
const measure = (user, kind, value, day = '2026-12-01') =>
  asUser(db, user, () =>
    db.query(
      `insert into body_measurements (user_id, measured_on, kind, value) values ($1, $2, $3, $4)
       on conflict (user_id, measured_on, kind) do update set value = excluded.value`,
      [user, day, kind, value],
    ),
  );

check('a free account can log a measurement', (await errorOf(() => measure(free, 'waist', 84.5))) === null);
await measure(alice, 'waist', 80);
await measure(alice, 'waist', 79.5);
await measure(alice, 'body_fat', 18.2);
const { rows: aliceRows } = await asUser(db, alice, () =>
  db.query(`select kind, value::float as value from body_measurements order by kind`),
);
check(
  'one value a day for each kind, the second replacing the first',
  aliceRows.length === 2 && aliceRows.find((r) => r.kind === 'waist')?.value === 79.5,
  aliceRows,
);
const { rows: bobSees } = await asUser(db, bob, () => db.query(`select * from body_measurements`));
check('a friend sees none of them', bobSees.length === 0, bobSees);
const forged = await errorOf(() =>
  asUser(db, bob, () =>
    db.query(`insert into body_measurements (user_id, measured_on, kind, value) values ($1, '2026-12-02', 'waist', 90)`, [alice]),
  ),
);
check('nobody can write someone else’s', forged != null, forged);
for (const [kind, value] of [
  ['waist', 5],
  ['body_fat', 90],
  ['ankle', 20],
]) {
  const e = await errorOf(() => measure(alice, kind, value, '2026-12-03'));
  check(`nonsense is refused (${kind} ${value})`, e != null, e);
}
const noConsent = await createUser(db, 'noconsent@example.com', { consent: false });
const refused = await errorOf(() => measure(noConsent, 'waist', 80));
check('no measurements without the consent record (0048)', /Agree to the Terms/.test(refused ?? ''), refused);
const anonRead = await asAnon(db, () => errorOf(() => db.query(`select * from body_measurements`)));
check('signed-out callers can’t read the table', anonRead != null, anonRead);

// --- Photos: the bucket -----------------------------------------------------
const { rows: buckets } = await db.query(`select * from storage.buckets where id = 'progress-photos'`);
check(
  'the bucket is private and takes JPEGs up to 2 MB',
  buckets.length === 1 &&
    buckets[0].public === false &&
    Number(buckets[0].file_size_limit) === 2097152 &&
    JSON.stringify(buckets[0].allowed_mime_types) === '["image/jpeg"]',
  buckets,
);

let n = 0;
const nameFor = (user) => `${user}/progress${String((n += 1)).padStart(6, '0')}.jpg`;
const upload = (user, name) =>
  asUser(db, user, () => db.query(`insert into storage.objects (bucket_id, name) values ('progress-photos', $1)`, [name]));
const save = async (user, name, day = '2026-12-01', pose = 'front') =>
  (
    await asUser(db, user, () =>
      db.query(`select rpc_save_progress_photo($1, $2, $3, 1200, 1600) as replaced`, [day, pose, name]),
    )
  ).rows[0].replaced;
const files = async (user) =>
  (
    await asUser(db, user, () => db.query(`select name from storage.objects where bucket_id = 'progress-photos' order by name`))
  ).rows.map((r) => r.name);

const first = nameFor(alice);
const beforeAdult = await errorOf(() => upload(alice, first));
check('no upload before saying you’re 18 or older', beforeAdult != null, beforeAdult);
const minor = await errorOf(() => asUser(db, alice, () => db.query(`select rpc_confirm_photo_adult(false)`)));
check('saying you’re under 18 records nothing', /photo_adult_required/.test(minor ?? ''), minor);
const { rows: adult } = await asUser(db, alice, () => db.query(`select rpc_confirm_photo_adult(true) as at`));
check('saying you’re 18 or older is recorded', adult[0].at != null, adult);
await asUser(db, bob, () => db.query(`select rpc_confirm_photo_adult(true)`));
await asUser(db, free, () => db.query(`select rpc_confirm_photo_adult(true)`));
const { rows: consentCols } = await db.query(
  `select photo_check_agreed_at from profiles where user_id = $1`,
  [alice],
);
check('without agreeing to the workout photo check', consentCols[0].photo_check_agreed_at === null, consentCols);
const forgedAge = await asUser(db, noConsent, () =>
  db.query(`update profiles set photo_adult_at = now() where user_id = $1`, [noConsent]),
);
const { rows: stillNull } = await db.query(`select photo_adult_at from profiles where user_id = $1`, [noConsent]);
check('the app can’t set the 18+ answer by a profile update', forgedAge && stillNull[0].photo_adult_at === null, stillNull);

check('an adult with Pro can upload to their own folder', (await errorOf(() => upload(alice, first))) === null);
const { rows: probe } = await asUser(db, bob, () =>
  db.query(`select private.progress_photo_upload_allowed($1) as ok, private.progress_photo_upload_allowed($2) as mine`, [alice, bob]),
);
check('the upload check only answers about the person asking', probe[0].ok === false && probe[0].mine === true, probe);
const freeUpload = await errorOf(() => upload(free, nameFor(free)));
check('a free account can’t upload (Pro, on the server)', freeUpload != null, freeUpload);
const elsewhere = await errorOf(() => upload(alice, nameFor(bob)));
check('nobody can upload into someone else’s folder', elsewhere != null, elsewhere);
const badName = await errorOf(() => upload(alice, `${alice}/../x.jpg`));
check('nor under another name', badName != null, badName);

// --- Photos: saving, seeing ---------------------------------------------------
check('saving the first photo replaces nothing', (await save(alice, first)) === null);
const notThere = await errorOf(() => save(alice, `${alice}/neveruploaded1.jpg`, '2026-12-02'));
check('a file that isn’t uploaded can’t be saved', /progress_photo_not_uploaded/.test(notThere ?? ''), notThere);
const bobFile = nameFor(bob);
await upload(bob, bobFile);
const stolen = await errorOf(() => save(alice, bobFile, '2026-12-02'));
check('nor someone else’s file', /progress_photo_not_uploaded/.test(stolen ?? ''), stolen);

check('the owner sees the file', (await files(alice)).includes(first));
check('a friend sees none of the owner’s files', !(await files(bob)).includes(first), await files(bob));
const { rows: bobRows } = await asUser(db, bob, () => db.query(`select * from progress_photos`));
check('nor their rows', bobRows.length === 0, bobRows);
const direct = await errorOf(() =>
  asUser(db, alice, () =>
    db.query(
      `insert into progress_photos (user_id, taken_on, pose, object_path, width, height) values ($1, '2026-12-05', 'side', $2, 1, 1)`,
      [alice, first],
    ),
  ),
);
check('rows are written only through the save function', direct != null, direct);
const { rows: feed } = await asUser(db, bob, () => db.query(`select * from rpc_friend_feed()`));
check('nothing about them is on the feed', !JSON.stringify(feed).includes(first), feed.length);

const second = nameFor(alice);
await upload(alice, second);
check('a second photo on the same day and pose replaces the first', (await save(alice, second)) === first);
const { rows: one } = await asUser(db, alice, () => db.query(`select object_path from progress_photos`));
check('one row is left, pointing at the new file', one.length === 1 && one[0].object_path === second, one);

// --- Photos: deleting, cleanup ------------------------------------------------
const batch = async () =>
  (await asService(() => db.query(`select name from rpc_progress_photo_cleanup_batch(100, '{}')`))).rows.map((r) => r.name);
check('a fresh replaced file waits a day for cleanup', !(await batch()).includes(first));
await db.query(`update storage.objects set created_at = now() - interval '2 days' where name = $1`, [first]);
check('then it’s listed', (await batch()).includes(first));
await db.query(`update storage.objects set created_at = now() - interval '2 days' where name = $1`, [second]);
check('a file still on a row never is', !(await batch()).includes(second));

const bobDelete = await asUser(db, bob, () => db.query(`delete from storage.objects where name = $1`, [second]));
check('nobody else can delete the file', bobDelete.rowCount === 0, bobDelete.rowCount);
const { rows: gone } = await asUser(db, alice, () => db.query(`delete from progress_photos returning object_path`));
check('the owner deletes the row and learns its file', gone[0]?.object_path === second, gone);
const own = await asUser(db, alice, () => db.query(`delete from storage.objects where name = $1`, [first]));
check('and can delete their own file', own.rowCount === 1, own.rowCount);
const cleanupAnon = await errorOf(() => asUser(db, alice, () => db.query(`select * from rpc_progress_photo_cleanup_batch()`)));
check('only the server can list files for cleanup', /permission denied/.test(cleanupAnon ?? ''), cleanupAnon);

// --- Export and account deletion ------------------------------------------------
const third = nameFor(alice);
await upload(alice, third);
await save(alice, third, '2026-12-10', 'back');
const { rows: exp } = await asUser(db, alice, () => db.query(`select rpc_export_my_data() as data`));
const data = exp[0].data;
check(
  'Download my data has the measurements',
  data.body_measurements?.length === 2 && data.body_measurements.every((m) => m.user_id === undefined),
  data.body_measurements,
);
check(
  'and the photos',
  data.progress_photos?.length === 1 && data.progress_photos[0].pose === 'back' && data.progress_photos[0].object_path === third,
  data.progress_photos,
);
check('and still everything before (workouts, referrals, imports)', Array.isArray(data.workouts) && 'referrals' in data && 'workout_imports' in data, Object.keys(data));

await asUser(db, alice, () => db.query(`select rpc_delete_my_account()`));
const { rows: left } = await db.query(
  `select (select count(*)::int from body_measurements where user_id = $1) m, (select count(*)::int from progress_photos where user_id = $1) p`,
  [alice],
);
check('deleting the account deletes the measurements and photo rows', left[0].m === 0 && left[0].p === 0, left);
check('and its files go on the next cleanup, however new', (await batch()).includes(third));
check('bob’s file waits its day', !(await batch()).includes(bobFile));

done();
