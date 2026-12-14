// The starting questions (migration 0060): someone saves their own answers,
// only answers from the app's lists are kept, and nobody else can read them.
import { asUser, check, createUser, done, errorOf, freshDb } from './harness.mjs';

const db = await freshDb();
const pat = await createUser(db, 'pat@example.com');
const sam = await createUser(db, 'sam@example.com');

const fresh = await db.query(
  `select training_goal, training_why, training_experience, training_days, training_answered_at
     from profiles where user_id = $1`,
  [pat],
);
check(
  'a new profile has no answers yet',
  Object.values(fresh.rows[0] ?? { x: 1 }).every((v) => v === null),
  fresh.rows[0],
);

const save = (patch) =>
  asUser(db, pat, () =>
    db.query(
      `update profiles set training_goal = $2, training_why = $3, training_experience = $4, training_days = $5,
         training_answered_at = now()
       where user_id = $1`,
      [pat, patch.goal, patch.why, patch.experience, patch.days],
    ),
  );

const saved = await errorOf(() => save({ goal: 'muscle', why: 'confidence', experience: 'under_1', days: 3 }));
check('someone saves their own answers', saved === null, saved);
const row = (
  await db.query(`select training_goal, training_why, training_days from profiles where user_id = $1`, [pat])
).rows[0];
check(
  'and they are kept',
  row?.training_goal === 'muscle' && row?.training_why === 'confidence' && row?.training_days === 3,
  row,
);

check(
  'a goal that is not on the list is refused',
  (await errorOf(() => save({ goal: 'lose_weight', why: null, experience: null, days: null }))) !== null,
);
check(
  'a reason that is not on the list is refused',
  (await errorOf(() => save({ goal: null, why: 'my doctor said so', experience: null, days: null }))) !== null,
);
check(
  'an experience that is not on the list is refused',
  (await errorOf(() => save({ goal: null, why: null, experience: 'pro', days: null }))) !== null,
);
check(
  'more than 7 days a week is refused',
  (await errorOf(() => save({ goal: null, why: null, experience: null, days: 8 }))) !== null,
);

const allowed = await errorOf(() =>
  asUser(db, pat, () =>
    db.query(`update profiles set coach_goal_consented_at = now() where user_id = $1`, [pat]),
  ),
);
check('someone can let the coach read their answers', allowed === null, allowed);

const seen = await asUser(db, sam, () =>
  db.query(`select training_goal from profiles where user_id = $1`, [pat]),
);
check('another account cannot read them', seen.rows.length === 0, seen.rows);

const changed = await asUser(db, sam, () =>
  db.query(`update profiles set training_goal = 'sport' where user_id = $1`, [pat]),
);
check('or change them', changed.affectedRows === 0, changed.affectedRows);

// The rep range a goal suggests lands only over the starting 6 to 8, checked
// against the stored row (a save queued offline doesn't overwrite a range
// chosen meanwhile on another phone), and the stamp is never stored.
const range = async (who, low, high) => {
  await asUser(db, who, () =>
    db.query(
      `update profiles set target_rep_low = $2, target_rep_high = $3, training_rep_if_default = true
       where user_id = $1`,
      [who, low, high],
    ),
  );
  return (
    await db.query(
      `select target_rep_low, target_rep_high, training_rep_if_default from profiles where user_id = $1`,
      [who],
    )
  ).rows[0];
};
const kim = await createUser(db, 'kim@example.com');
const set = await range(kim, 8, 12);
check('a goal sets the starting range', set.target_rep_low === 8 && set.target_rep_high === 12, set);
check('and the stamp is not kept', set.training_rep_if_default === null, set);
const kept = await range(kim, 3, 6);
check('but not over a range that is no longer 6 to 8', kept.target_rep_low === 8 && kept.target_rep_high === 12, kept);
await asUser(db, kim, () =>
  db.query(`update profiles set target_rep_low = 4, target_rep_high = 5 where user_id = $1`, [kim]),
);
const own = (await db.query(`select target_rep_low, target_rep_high from profiles where user_id = $1`, [kim])).rows[0];
check('while a range set the usual way still changes', own.target_rep_low === 4 && own.target_rep_high === 5, own);

// The coach's permission to read the answers.
const goalConsent = async (who) =>
  (await db.query(`select coach_goal_consented_at from profiles where user_id = $1`, [who])).rows[0]
    .coach_goal_consented_at;
const lee = await createUser(db, 'lee@example.com');
await asUser(db, lee, () =>
  db.query(
    `update profiles set coach_consented_at = now(), coach_adult = true, coach_goal_consented_at = now()
     where user_id = $1`,
    [lee],
  ),
);
check('the 1.5 consent screen gives it with the coach', (await goalConsent(lee)) !== null);
await asUser(db, lee, () => db.query(`select rpc_coach_turn_off()`));
check('turning the coach off clears it', (await goalConsent(lee)) === null);
await asUser(db, lee, () =>
  db.query(`update profiles set coach_consented_at = now(), coach_goal_consented_at = now() where user_id = $1`, [lee]),
);
await asUser(db, lee, () =>
  db.query(`update profiles set coach_consented_at = now() + interval '1 minute' where user_id = $1`, [lee]),
);
check('turning it on from an older app, which did not list the answers, clears it', (await goalConsent(lee)) === null);
await asUser(db, lee, () =>
  db.query(`update profiles set coach_goal_consented_at = now() - interval '1 day' where user_id = $1`, [lee]),
);
await asUser(db, lee, () => db.query(`update profiles set training_goal = 'health' where user_id = $1`, [lee]));
check(
  'saving the answers later keeps it, whatever the phone clock said',
  (await goalConsent(lee)) !== null,
);

done();
