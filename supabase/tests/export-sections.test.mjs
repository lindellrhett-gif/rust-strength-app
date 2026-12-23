// "Download my data" is built in layers: from 0056 on, each migration that
// adds a section keeps the export it found under private.export_before_*
// and wraps it. This checks that one export holds every section, with the
// migrations applied in order, and also with 0064 applied after 0065 and
// 0066 and each layer pasted in again afterwards (the live project gets its
// migrations by hand, and these were built side by side), so no file drops
// a section another one added.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { SEED, SEED_AFTER, asUser, createUser, freshDb, migrationFiles, stubDb } from './harness.mjs';

const SECTIONS = [
  // Older sections, a few of each era.
  'account',
  'profile',
  'workouts',
  'sets',
  'templates',
  'planned',
  'activities',
  'runs',
  'workout_photos',
  'nutrition',
  // 0056 and on.
  'referrals',
  'workout_imports',
  'program',
  'body_measurements',
  'progress_photos',
  'leagues',
];

async function exportOf(db) {
  const user = await createUser(db, `u${Math.random().toString(36).slice(2)}@example.com`);
  return asUser(db, user, async () => (await db.query(`select rpc_export_my_data() as d`)).rows[0].d);
}

function missing(data) {
  const gone = SECTIONS.filter((k) => !(k in data));
  if (!(data.nutrition && 'calorie_checkins' in data.nutrition)) gone.push('nutrition.calorie_checkins');
  if (!(data.nutrition && 'diary_entries' in data.nutrition)) gone.push('nutrition.diary_entries');
  return gone;
}

test('one export holds every section, migrations in order', async () => {
  const db = await freshDb();
  assert.deepEqual(missing(await exportOf(db)), []);
});

test('and with 0064 after 0065 and 0066, then each layer run again', async () => {
  const LATE = [62, 64, 65, 66, 67];
  const db = await stubDb();
  const files = migrationFiles();
  const run = async (m) => {
    await db.exec(readFileSync(m.path, 'utf8'));
    await db.exec(`set search_path = "$user", public, extensions`);
  };
  for (const m of files) {
    if (m.number === 64) continue;
    await run(m);
    if (m.number === SEED_AFTER) await db.exec(readFileSync(SEED, 'utf8'));
    if (m.number === 66) await run(files.find((f) => f.number === 64));
  }
  assert.deepEqual(missing(await exportOf(db)), [], 'applied out of order');

  for (const n of LATE) await run(files.find((f) => f.number === n));
  assert.deepEqual(missing(await exportOf(db)), [], 'each layer run again');
  // Each layer wrapped once: running a file again added no new layer.
  const { rows } = await db.query(
    `select count(*)::int as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'private' and p.proname like 'export_before_%'`,
  );
  assert.equal(rows[0].n, 6, 'referrals, imports, program, body, checkins and leagues');
});
