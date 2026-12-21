// Migration 0066: adaptive calorie goals. The settings take a goal mode and
// a check-in day; check-ins are yours alone, need Pro and a consent record
// to save, go out with "Download my data" and go with the account.
import { asAnon, asUser, check, createUser, done, errorOf, freshDb, givePro } from './harness.mjs';

const db = await freshDb();
const alice = await createUser(db, 'alice@example.com');
const bob = await createUser(db, 'bob@example.com');
const carol = await createUser(db, 'carol@example.com'); // no Pro
const dave = await createUser(db, 'dave@example.com', { consent: false });
await givePro(db, alice);
await givePro(db, bob);
await givePro(db, dave);

const checkin = (extra = {}) => ({
  checkin_on: '2026-12-21',
  decision: 'accepted',
  status: 'suggestion',
  previous_kcal: 2400,
  suggested_kcal: 2230,
  expenditure_kcal: 2780,
  avg_intake_kcal: 2450,
  trend_kg_per_week: -0.3,
  logged_days: 28,
  weigh_ins: 29,
  rate_kg_per_week: -0.5,
  confidence: 1,
  notes: ['blended'],
  explanation: 'You averaged 2,450 kcal and your trend weight fell 0.3 kg a week, so you’re burning about 2,780.',
  ...extra,
});
const insert = (row) => {
  const cols = Object.keys(row);
  return db.query(
    `insert into calorie_checkins (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning *`,
    cols.map((c) => row[c]),
  );
};

// --- Settings ------------------------------------------------------------------
await asUser(db, alice, async () => {
  await db.query(`insert into nutrition_settings (user_id) values ($1)`, [alice]);
  const { rows } = await db.query(`select goal_mode, checkin_weekday from nutrition_settings`);
  check('settings start fixed, checking in on Monday', rows[0].goal_mode === 'fixed' && rows[0].checkin_weekday === 1, rows[0]);
  await db.query(`update nutrition_settings set goal_mode = 'adaptive', checkin_weekday = 0`);
  const after = (await db.query(`select goal_mode, checkin_weekday from nutrition_settings`)).rows[0];
  check('adaptive on Sundays saves', after.goal_mode === 'adaptive' && after.checkin_weekday === 0, after);
  check('another mode is refused', (await errorOf(() => db.query(`update nutrition_settings set goal_mode = 'auto'`))) != null);
  check('a weekday past Saturday is refused', (await errorOf(() => db.query(`update nutrition_settings set checkin_weekday = 7`))) != null);
});

// --- Check-ins -----------------------------------------------------------------
await asUser(db, alice, async () => {
  await insert({ user_id: alice, ...checkin() });
  await insert({ user_id: alice, ...checkin({ checkin_on: '2026-12-14', decision: 'kept', status: 'not_enough_data', suggested_kcal: null, expenditure_kcal: null }) });
  check('alice saves her check-ins', (await db.query(`select count(*)::int n from calorie_checkins`)).rows[0].n === 2);

  const again = await errorOf(() => insert({ user_id: alice, ...checkin() }));
  check('one a day', again != null && /unique|duplicate/.test(again), again);
  await db.query(
    `insert into calorie_checkins (user_id, checkin_on, decision, status, suggested_kcal)
     values ($1, '2026-12-21', 'kept', 'suggestion', 2230)
     on conflict (user_id, checkin_on) do update set decision = excluded.decision`,
    [alice],
  );
  const decided = (await db.query(`select decision from calorie_checkins where checkin_on = '2026-12-21'`)).rows[0];
  check('answering again the same day replaces it', decided.decision === 'kept', decided);

  check(
    'an acceptance needs a suggestion',
    (await errorOf(() => insert({ user_id: alice, ...checkin({ checkin_on: '2026-12-07', status: 'not_enough_data', suggested_kcal: null }) }))) != null,
  );
  check(
    'a suggestion below 800 kcal is refused',
    (await errorOf(() => insert({ user_id: alice, ...checkin({ checkin_on: '2026-12-07', suggested_kcal: 500 }) }))) != null,
  );
  check(
    'a rate past 1 kg a week is refused',
    (await errorOf(() => insert({ user_id: alice, ...checkin({ checkin_on: '2026-12-07', rate_kg_per_week: -1.5 }) }))) != null,
  );
  check(
    'a confidence past 1 is refused',
    (await errorOf(() => insert({ user_id: alice, ...checkin({ checkin_on: '2026-12-07', confidence: 2 }) }))) != null,
  );
  check(
    'a long explanation is refused',
    (await errorOf(() => insert({ user_id: alice, ...checkin({ checkin_on: '2026-12-07', explanation: 'x'.repeat(2001) }) }))) != null,
  );
  const someoneElse = await errorOf(() => insert({ user_id: bob, ...checkin({ checkin_on: '2026-12-07' }) }));
  check('nobody saves one for someone else', someoneElse != null && /row-level security/.test(someoneElse), someoneElse);
});

await asUser(db, bob, async () => {
  check('bob sees none of alice’s', (await db.query(`select count(*)::int n from calorie_checkins`)).rows[0].n === 0);
  await db.query(`update calorie_checkins set decision = 'accepted'`);
  await db.query(`delete from calorie_checkins`);
});
check('or changes or deletes them', (await db.query(`select count(*)::int n from calorie_checkins where user_id = $1`, [alice])).rows[0].n === 2);

await asUser(db, carol, async () => {
  const noPro = await errorOf(() => insert({ user_id: carol, ...checkin() }));
  check('saving one needs Pro', noPro != null && /row-level security/.test(noPro), noPro);
});
await asUser(db, dave, async () => {
  const noConsent = await errorOf(() => insert({ user_id: dave, ...checkin() }));
  check('and a consent record', noConsent != null && /Agree to the Terms/.test(noConsent), noConsent);
});
check(
  'signed out, nothing to read',
  (await errorOf(() => asAnon(db, () => db.query(`select * from calorie_checkins`)))) != null,
);

// --- Download my data ----------------------------------------------------------
await asUser(db, alice, async () => {
  const data = (await db.query(`select rpc_export_my_data() as d`)).rows[0].d;
  const list = data.nutrition?.calorie_checkins;
  check('the export has her check-ins, oldest first', list?.length === 2 && list[0].checkin_on === '2026-12-14', list);
  check('with what was shown', list?.[1]?.explanation?.startsWith('You averaged') && list[1].suggested_kcal === 2230, list?.[1]);
  check('without the account id', list?.[1] && !('user_id' in list[1]));
  check('and her settings with the new columns', data.nutrition?.settings?.goal_mode === 'adaptive');
  check('everything from before is still there', Array.isArray(data.nutrition?.goals) && data.account != null
    && 'referrals' in data && Array.isArray(data.workout_imports), Object.keys(data));
});
await asUser(db, bob, async () => {
  const data = (await db.query(`select rpc_export_my_data() as d`)).rows[0].d;
  check('bob’s export has none of hers', Array.isArray(data.nutrition?.calorie_checkins) && data.nutrition.calorie_checkins.length === 0);
});
check(
  'the export before this one isn’t callable on its own',
  (await errorOf(() => asUser(db, alice, () => db.query(`select private.export_before_checkins()`)))) != null,
);

// --- Deleting the account ------------------------------------------------------
await asUser(db, alice, () => db.query(`select rpc_delete_my_account()`));
check(
  'deleting her account removes her check-ins',
  (await db.query(`select count(*)::int n from calorie_checkins`)).rows[0].n === 0,
);

done();
