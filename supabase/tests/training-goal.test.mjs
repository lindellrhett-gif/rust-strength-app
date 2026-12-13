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

done();
