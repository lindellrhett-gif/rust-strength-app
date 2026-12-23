// Leagues (migration 0067): whole seasons played against a clock the test
// moves, plus who can see and do what.
//
// The app's side of the same rules is checked against real answers from here:
// `node supabase/tests/leagues.test.mjs --record` writes them to
// __tests__/fixtures/leagues.json for leaguesContract.test.ts. Record again
// after changing what a function returns.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';

import { asAnon, asUser, createUser, errorOf, freshDb } from './harness.mjs';

const db = await freshDb();
// The one clock leagues read (private.league_now), in the test's hands.
await db.exec(`
  create or replace function private.league_now() returns timestamptz language sql stable set search_path = pg_catalog
  as $$ select coalesce(nullif(current_setting('test.now', true), '')::timestamptz, now()) $$;
`);
const at = (iso) => db.query(`select set_config('test.now', $1, false)`, [iso]);

const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const rows = async (sql, params) => (await db.query(sql, params)).rows;

let n = 0;
/** A signed-up person with a name and, unless told otherwise, UTC days. */
async function person(name, { tz = null, unit = 'lb', steps = false } = {}) {
  n += 1;
  const id = await createUser(db, `${name}${n}@example.com`);
  await db.query(`update profiles set username = $2, username_chosen = true, time_zone = $3, unit = $4, share_steps = $5 where user_id = $1`, [
    id,
    `${name}_${n}`,
    tz,
    unit,
    steps,
  ]);
  return id;
}

const call = (user, fn, args = {}) =>
  asUser(db, user, async () => {
    const names = Object.keys(args);
    const sql = `select ${fn}(${names.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
    return (await db.query(sql, Object.values(args))).rows[0].r;
  });
const refused = (user, fn, args) => errorOf(() => call(user, fn, args));

const NEW = { p_name: 'Iron Friends', p_team_name: 'Rack City', p_season_weeks: 4, p_draft_rounds: 3, p_pick_seconds: 0 };
const YES = { p_consent: true, p_consent_version: '1' };

async function league(owner, others, options = {}) {
  const id = await call(owner, 'rpc_create_league', { ...NEW, ...YES, ...options });
  const { join_code: code } = await call(owner, 'rpc_league', { p_league_id: id });
  for (const [i, u] of others.entries()) {
    assert.equal(
      await call(u, 'rpc_join_league', { p_league_id: null, p_code: code, p_team_name: `Team ${i + 2}`, ...YES }),
      id,
    );
    // The test's clock stands still, and people join one after another.
    await db.query(`update league_members set joined_at = joined_at + make_interval(secs => $1) where league_id = $2 and user_id = $3`, [i + 1, id, u]);
  }
  return id;
}

const view = (user, id) => call(user, 'rpc_league', { p_league_id: id });
const week = (user, id, w) => call(user, 'rpc_league_week', { p_league_id: id, p_week: w });
const lineup = (user, id, w) => call(user, 'rpc_league_lineup', { p_league_id: id, p_week: w });
const draft = (user, id) => call(user, 'rpc_league_draft', { p_league_id: id });
const teamOf = (v, user) => v.members.find((m) => m.user_id === user);

const library = Object.fromEntries((await rows(`select name, id from exercises where user_id is null`)).map((r) => [r.name, r.id]));

/** A finished workout at a time, with sets as [exercise, weight, reps, extras]. */
async function workout(user, started, sets, { source = null, open = false } = {}) {
  const { id } = await one(
    `insert into workouts (user_id, started_at, ended_at, import_source, import_key)
     values ($1, $2::timestamptz, case when $3 then null else $2::timestamptz + interval '1 hour' end, $4, case when $4::text is null then null else gen_random_uuid()::text end)
     returning id`,
    [user, started, open, source],
  );
  let i = 0;
  for (const [name, weight, reps, extra = {}] of sets) {
    i += 1;
    await db.query(
      `insert into sets (user_id, workout_id, exercise_id, weight, reps, is_warmup, target_rep_low, target_rep_high, e1rm, order_index,
                         performed_at, is_bodyweight, assist_weight, added_weight, duration_seconds)
       values ($1, $2, $3, $4, $5, $6, 6, 8, $7, $8, $9::timestamptz, $10, $11, $12, $13)`,
      [user, id, library[name] ?? name, weight, reps, extra.warmup ?? false, extra.e1rm ?? weight * (1 + reps / 30), i, started,
       extra.bodyweight ?? false, extra.assist ?? null, extra.added ?? null, extra.seconds ?? null],
    );
  }
  return id;
}
const activity = (user, when, kind, minutes, km = null) =>
  db.query(
    `insert into activities (user_id, kind, performed_at, duration_seconds, distance, distance_unit)
     values ($1, $2, $3, $4, $5, case when $5::float8 is null then null else 'km' end)`,
    [user, kind, when, minutes * 60, km],
  );
const rest = (user, day) => db.query(`insert into rest_days (user_id, rest_date) values ($1, $2)`, [user, day]);
const befriend = (a, b) =>
  db.query(`insert into friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [a, b]);
const block = (a, b) => db.query(`insert into user_blocks (blocker_id, blocked_id) values ($1, $2)`, [a, b]);
const bench3 = (w = 100) => [1, 2, 3].map(() => ['Barbell Bench Press', w, 5]);

// Wednesday January 6, 2027. Week 1 of a season drafted now is January 11.
const NOW = '2027-01-06T15:00:00Z';

test('the tables are closed, and nobody signed out can call anything', async () => {
  const ann = await person('ann');
  const id = await league(ann, []);
  const tables = (await rows(`select tablename from pg_tables where schemaname = 'public' and tablename ~ '^leagues?(_|$)'`)).map((r) => r.tablename);
  assert.equal(tables.length, 10);
  for (const t of tables) {
    for (const sql of [`select * from ${t}`, `delete from ${t}`, `insert into ${t} default values`]) {
      assert.match(await asUser(db, ann, () => errorOf(() => db.query(sql))), /permission denied/, `${sql} as a member`);
      assert.match(await asAnon(db, () => errorOf(() => db.query(sql))), /permission denied/, `${sql} signed out`);
    }
  }
  const open = await rows(`
    select p.oid::regprocedure::text as f from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
     where p.proname like '%league%'
       and (has_function_privilege('anon', p.oid, 'execute')
            or (ns.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute')))`);
  assert.deepEqual(open, []);
  const rpcs = await rows(`
    select p.proname, p.prosecdef, p.proconfig from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
     where ns.nspname = 'public' and p.proname like 'rpc%league%'`);
  assert.equal(rpcs.length, 28);
  for (const r of rpcs) {
    assert.ok(r.prosecdef, r.proname);
    assert.match((r.proconfig ?? []).join(), /search_path=/, r.proname);
  }
  // Outside the league, every function that takes one refuses.
  const eve = await person('eve');
  const mine = (await view(ann, id)).my_member_id;
  for (const [fn, args] of [
    ['rpc_league', {}],
    ['rpc_league_week', { p_week: 1 }],
    ['rpc_league_lineup', { p_week: 1 }],
    ['rpc_league_draft', {}],
    ['rpc_league_pool', {}],
    ['rpc_update_league', { p_name: 'Mine now' }],
    ['rpc_invite_to_league', { p_user_id: eve }],
    ['rpc_cancel_league_invite', { p_user_id: eve }],
    ['rpc_remove_league_member', { p_member_id: mine }],
    ['rpc_rename_league_team', { p_team_name: 'Mine now' }],
    ['rpc_leave_league', {}],
    ['rpc_delete_league', {}],
    ['rpc_league_run_it_back', YES],
    ['rpc_start_league_draft', {}],
    ['rpc_league_pick', { p_item: 'act:run' }],
    ['rpc_league_set_queue', { p_items: ['act:run'] }],
    ['rpc_league_set_autopilot', { p_on: true }],
    ['rpc_league_pause_draft', { p_paused: true }],
    ['rpc_league_force_pick', { p_member_id: mine, p_pick: 1 }],
    ['rpc_save_league_lineup', { p_week: 1, p_goals: '[]', p_starters: [] }],
    ['rpc_league_swap', { p_drop: 'act:run', p_add: 'act:walk' }],
    ['rpc_league_week_off', { p_on: true }],
    ['rpc_league_cheer', { p_to_member: mine, p_phrase: 'respect' }],
  ]) {
    assert.match((await refused(eve, fn, { p_league_id: id, ...args })) ?? 'allowed', /not in this league/, fn);
  }
});

test('making and joining a league: consent, names, codes, limits', async () => {
  await at(NOW);
  const [ann, bob, cat] = [await person('ann'), await person('bob'), await person('cat')];
  assert.match(await refused(ann, 'rpc_create_league', { ...NEW, p_consent: false, p_consent_version: '1' }), /Agree/);
  assert.match(await refused(ann, 'rpc_create_league', { ...NEW, ...YES, p_season_weeks: 5 }), /from the list/);
  for (const name of ['', 'x', 'a'.repeat(31), '\u200b\u200b\u200b', '\u3164\u3164\u3164', '!!!']) {
    assert.match(await refused(ann, 'rpc_create_league', { ...NEW, ...YES, p_name: name }), /names are 2 to 30|at least one letter/, name);
  }
  for (const name of ['Rust Strength HQ', 'RustStrength', 'League Admin', 'Official App League', 'KKK Gym', 'H1tler fans', 'F A G G O T', 'cuntface', 'c u n t', 'f\u00e0ggot',
    'Admins', 'Moderators', 'Rust Staff', 'official_support', 'nazi_gym', 'Rust - Strength', 'Rust\u00adStrength', 'Rust Str\u200dength', 'nig\ufe0fger', 'nig\u{e0100}ger', '\u0410dmin', 'Support', 'Paedos']) {
    assert.match((await refused(ann, 'rpc_create_league', { ...NEW, ...YES, p_name: name })) ?? 'allowed', /mistaken for|Pick another|everyone/i, name);
  }
  for (const name of ['Scunthorpe Lifters', 'Grape Apes', 'Unofficial', 'Raccoons', 'Équipe 1', 'Montañas', '  Two   Spaces ', 'Toujours en retard', 'Team Kike',
    'Pedo Libre', 'Ski Heil', 'Petri Heil', 'Maine Coons', 'Support Crew', 'Lift Support', 'Official Slackers', 'Trust Strength', 'Spic and Span',
    'Chink in the Armor', 'Dani G Gang', 'Железо', 'Team \u{1f468}\u200d\u{1f469}\u200d\u{1f467} \u2764\ufe0f']) {
    const id = await call(ann, 'rpc_create_league', { ...NEW, ...YES, p_name: name });
    assert.equal((await view(ann, id)).name, name.trim().replace(/\s+/g, ' '));
    await call(ann, 'rpc_delete_league', { p_league_id: id });
  }

  const id = await call(ann, 'rpc_create_league', { ...NEW, ...YES });
  let v = await view(ann, id);
  assert.equal(v.status, 'forming');
  assert.match(v.join_code, /^[A-HJKMNP-Z2-9]{8}$/);
  assert.equal(v.is_commissioner, true);
  assert.equal(v.current_week, null);

  // A code, in any case and with spaces round it.
  const look = await call(bob, 'rpc_league_preview', { p_league_id: null, p_code: ` ${v.join_code.toLowerCase()} ` });
  assert.equal(look.name, 'Iron Friends');
  assert.equal(look.already_in, false);
  assert.equal(look.commissioner_id, ann, 'so a bad name can be reported before joining');
  assert.ok(look.teams.every((t) => !('user_id' in t)), 'nobody else\'s account id');
  assert.match(
    await refused(bob, 'rpc_join_league', { p_league_id: null, p_code: v.join_code, p_team_name: 'Bob FC', p_consent: false, p_consent_version: '1' }),
    /Agree/,
  );
  // Without an invite, the league's id alone opens nothing.
  assert.equal(await call(cat, 'rpc_league_preview', { p_league_id: id, p_code: null }), null);
  assert.equal(await call(cat, 'rpc_join_league', { p_league_id: id, p_code: null, p_team_name: 'Cat', ...YES }), null);

  await call(bob, 'rpc_join_league', { p_league_id: null, p_code: v.join_code, p_team_name: 'Bob FC', ...YES });
  // Joining twice is the same as once.
  assert.equal(await call(bob, 'rpc_join_league', { p_league_id: null, p_code: v.join_code, p_team_name: 'Again', ...YES }), id);
  v = await view(ann, id);
  assert.deepEqual([teamOf(v, ann).team_name, teamOf(v, bob).team_name, v.members.length], ['Rack City', 'Bob FC', 2]);

  // Invites: only to friends, and only the inviter and whoever runs it see them.
  assert.match(await refused(bob, 'rpc_invite_to_league', { p_league_id: id, p_user_id: cat }), /invite your friends/);
  await befriend(bob, cat);
  await call(bob, 'rpc_invite_to_league', { p_league_id: id, p_user_id: cat });
  assert.equal((await view(ann, id)).invites[0].mine, false);
  const inbox = await call(cat, 'rpc_my_leagues');
  assert.equal(inbox.invites.length, 1);
  assert.equal(inbox.invites[0].members, 2);
  await call(cat, 'rpc_decline_league_invite', { p_league_id: id });
  assert.equal((await call(cat, 'rpc_my_leagues')).invites.length, 0);
  await call(bob, 'rpc_invite_to_league', { p_league_id: id, p_user_id: cat });
  await call(ann, 'rpc_cancel_league_invite', { p_league_id: id, p_user_id: cat });
  assert.equal((await call(cat, 'rpc_my_leagues')).invites.length, 0);
  await call(bob, 'rpc_invite_to_league', { p_league_id: id, p_user_id: cat });
  assert.equal(await call(cat, 'rpc_join_league', { p_league_id: id, p_code: null, p_team_name: 'Cat Nap', ...YES }), id);

  // Only whoever runs it changes it.
  assert.match(await refused(bob, 'rpc_update_league', { p_league_id: id, p_name: 'Bobs' }), /Only whoever runs/);
  assert.match(await refused(bob, 'rpc_start_league_draft', { p_league_id: id }), /Only whoever runs/);
  assert.match(await refused(bob, 'rpc_delete_league', { p_league_id: id }), /Only whoever runs/);
  await call(ann, 'rpc_update_league', { p_league_id: id, p_season_weeks: 8, p_pick_seconds: 60 });
  v = await view(bob, id);
  assert.equal(v.season_weeks, 8);
  assert.equal(v.pick_seconds, 60);
  assert.equal(v.name, 'Iron Friends');
  await call(ann, 'rpc_remove_league_member', { p_league_id: id, p_member_id: teamOf(v, cat).member_id });
  assert.match(await refused(cat, 'rpc_league', { p_league_id: id }), /not in this league/);
  // Not back with the code they had, nor in on an invite they sent.
  const newCode = (await view(ann, id)).join_code;
  assert.notEqual(newCode, v.join_code);
  assert.equal(await call(cat, 'rpc_join_league', { p_league_id: null, p_code: v.join_code, p_team_name: 'Cat', ...YES }), null);
  const fay = await person('fay');
  await befriend(bob, fay);
  await call(bob, 'rpc_invite_to_league', { p_league_id: id, p_user_id: fay });
  await call(ann, 'rpc_remove_league_member', { p_league_id: id, p_member_id: teamOf(v, bob).member_id });
  assert.equal((await call(fay, 'rpc_my_leagues')).invites.length, 0);

  // Five open leagues at most.
  for (let i = 0; i < 4; i += 1) await call(ann, 'rpc_create_league', { ...NEW, ...YES });
  assert.match(await refused(ann, 'rpc_create_league', { ...NEW, ...YES }), /5 leagues at a time/);

  // Ten wrong codes an hour.
  const eve = await person('eve');
  for (let i = 0; i < 10; i += 1) {
    assert.equal(await call(eve, 'rpc_league_preview', { p_league_id: null, p_code: `WRONG${i}` }), null);
  }
  assert.match(await refused(eve, 'rpc_league_preview', { p_league_id: null, p_code: newCode }), /Try again in an hour/);
});

test('twelve teams fill a league', async () => {
  await at(NOW);
  const people = [];
  for (let i = 0; i < 13; i += 1) people.push(await person('p'));
  const [boss, ...others] = people;
  const id = await league(boss, others.slice(0, 11));
  const code = (await view(boss, id)).join_code;
  assert.equal((await call(others[11], 'rpc_league_preview', { p_league_id: null, p_code: code })).full, true);
  assert.match(await refused(others[11], 'rpc_join_league', { p_league_id: null, p_code: code, p_team_name: 'Late', ...YES }), /full/);
  await call(boss, 'rpc_start_league_draft', { p_league_id: id });
  const v = await view(boss, id);
  assert.equal(v.status, 'active');
  const all = v.members.flatMap((m) => m.roster.map((r) => r.item));
  assert.equal(all.length, 36);
  assert.equal(new Set(all).size, 36, 'one team per exercise');
});

test('blocks keep people out of each other\'s leagues, and hide names in one they share', async () => {
  await at(NOW);
  const [ann, bob, cat, dan] = [await person('ann'), await person('bob'), await person('cat'), await person('dan')];
  await block(cat, ann);
  const id = await league(ann, [bob]);
  const code = (await view(ann, id)).join_code;
  assert.equal(await call(cat, 'rpc_league_preview', { p_league_id: null, p_code: code }), null);
  assert.equal(await call(cat, 'rpc_join_league', { p_league_id: null, p_code: code, p_team_name: 'Cat', ...YES }), null);
  await befriend(bob, cat);
  await call(bob, 'rpc_invite_to_league', { p_league_id: id, p_user_id: cat });
  assert.equal((await call(cat, 'rpc_my_leagues')).invites.length, 0, 'an invite they could never use');
  assert.equal((await view(bob, id)).invites.length, 1);
  assert.equal((await view(ann, id)).invites.length, 0, 'whoever runs it isn\'t shown someone who blocked them');

  await call(dan, 'rpc_join_league', { p_league_id: null, p_code: code, p_team_name: 'Dan Can', ...YES });
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  await at('2027-01-12T10:00:00Z');
  let v = await view(bob, id);
  await call(bob, 'rpc_league_cheer', { p_league_id: id, p_to_member: teamOf(v, dan).member_id, p_phrase: 'bring_it' });
  await block(bob, dan);
  for (const [who, other] of [[bob, dan], [dan, bob]]) {
    v = await view(who, id);
    assert.equal(teamOf(v, other), undefined);
    assert.equal(v.members.filter((m) => m.team_name === 'Hidden team' && m.username === null).length, 1);
    assert.equal(v.cheers.length, 0);
    const text = JSON.stringify([v, await draft(who, id), await call(who, 'rpc_my_leagues')]);
    const { username } = await one(`select username from profiles where user_id = $1`, [other]);
    assert.ok(!text.includes(username) && !text.includes(other), 'their name and id are nowhere in it');
    const hidden = v.members.find((m) => m.team_name === 'Hidden team');
    assert.match(await refused(who, 'rpc_league_cheer', { p_league_id: id, p_to_member: hidden.member_id, p_phrase: 'respect' }), /can't send/);
  }
  assert.equal((await view(ann, id)).cheers.length, 1, 'others still see it');
});

test('a snake draft with a queue, the night pause, missed picks and autopilot', async () => {
  await at(NOW);
  const [ann, bob, cat] = [
    await person('ann', { tz: 'America/Chicago' }),
    await person('bob', { tz: 'America/Chicago' }),
    await person('cat', { tz: 'America/Chicago' }),
  ];
  for (const day of ['2026-12-20', '2026-12-22', '2026-12-24']) await workout(bob, `${day}T18:00:00Z`, [['Hip Thrust', 200, 8]]);
  await workout(bob, '2026-12-26T18:00:00Z', [['Leg Press', 200, 8]]);
  const id = await league(ann, [bob, cat], { p_pick_seconds: 28800 });
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  // A known order.
  for (const [i, u] of [ann, bob, cat].entries()) {
    await db.query(`update league_members set draft_position = $1 + 10 where league_id = $2 and user_id = $3`, [i + 1, id, u]);
  }
  await db.query(`update league_members set draft_position = draft_position - 10 where league_id = $1`, [id]);

  let d = await draft(ann, id);
  assert.equal(d.status, 'drafting');
  assert.equal(d.total_picks, 9);
  assert.equal(d.on_clock, d.my_member_id);
  // 9 AM in Chicago, so 5 PM the same day.
  assert.equal(new Date(d.deadline).toISOString(), '2027-01-06T23:00:00.000Z');
  assert.equal((await view(ann, id)).join_code, null);

  assert.match(await refused(bob, 'rpc_league_pick', { p_league_id: id, p_item: 'act:run' }), /isn't your pick/);
  const own = await one(`insert into exercises (user_id, name, muscle_group, is_custom) values ($1, 'My Secret Lift', 'chest', true) returning id`, [ann]);
  for (const bad of ['act:other', 'act:nope', 'ex:123', `ex:${own.id}`, 'ex:00000000-0000-0000-0000-000000000000', '', "x'; drop table leagues; --"]) {
    assert.match(await refused(ann, 'rpc_league_pick', { p_league_id: id, p_item: bad }), /can't be drafted/, bad);
  }
  const ex = (name) => `ex:${library[name]}`;
  d = await call(ann, 'rpc_league_pick', { p_league_id: id, p_item: ex('Conventional Deadlift') });
  assert.deepEqual(d.picks.map((p) => [p.pick, p.name, p.auto]), [[1, 'Conventional Deadlift', false]]);
  assert.match(await refused(bob, 'rpc_league_pick', { p_league_id: id, p_item: ex('Conventional Deadlift') }), /already has that one/);

  // Bob misses his clock: 8 PM + 8 hours of waking time is 1 PM the next day.
  await db.query(`update leagues set pick_deadline = private.league_pick_deadline('2027-01-07T02:00:00Z', 28800, 'America/Chicago') where id = $1`, [id]);
  d = await draft(bob, id);
  assert.equal(new Date(d.deadline).toISOString(), '2027-01-07T18:00:00.000Z');
  await at('2027-01-07T17:59:00Z');
  assert.equal((await draft(cat, id)).picks.length, 1);
  await at('2027-01-07T18:00:00Z');
  d = await draft(cat, id);
  assert.equal(d.picks[1].name, 'Hip Thrust', 'what he trains most');
  assert.equal(d.picks[1].auto, true);
  assert.equal(d.on_clock, d.my_member_id);

  // Cat picks twice in a row at the turn of the snake.
  d = await call(cat, 'rpc_league_pick', { p_league_id: id, p_item: 'act:yoga' });
  assert.equal(d.on_clock, d.my_member_id);
  // Bob queues one that will be gone and one that won't.
  d = await call(bob, 'rpc_league_set_queue', { p_league_id: id, p_items: ['act:yoga', 'act:nope', ex('Plank'), ex('Plank'), ex('Leg Press')] });
  assert.deepEqual(d.queue.map((q) => q.name), ['Plank', 'Leg Press']);
  assert.deepEqual((await draft(cat, id)).queue, [], 'a queue is private');
  await call(cat, 'rpc_league_pick', { p_league_id: id, p_item: 'act:run' });

  // Bob misses again: autopilot, from his queue.
  await at('2027-01-09T18:00:00Z');
  d = await draft(bob, id);
  assert.equal(d.picks[4].name, 'Plank');
  assert.equal(d.teams.find((t) => t.is_me).autopilot, true);
  assert.equal((await draft(ann, id)).teams.some((t) => t.autopilot), false, 'autopilot is his to know');

  // Pausing stops the clock, and resuming gives a whole one.
  assert.match(await refused(bob, 'rpc_league_pause_draft', { p_league_id: id, p_paused: true }), /Only whoever runs/);
  d = await call(ann, 'rpc_league_pause_draft', { p_league_id: id, p_paused: true });
  assert.equal(d.deadline, null);
  await at('2027-01-10T18:00:00Z');
  assert.match(await refused(ann, 'rpc_league_pick', { p_league_id: id, p_item: ex('Lat Pulldown') }), /paused/);
  d = await call(ann, 'rpc_league_pause_draft', { p_league_id: id, p_paused: false });
  assert.equal(new Date(d.deadline).toISOString(), '2027-01-11T02:00:00.000Z');
  // Ann has 6 and 7; Bob's pick 8 is made at once by autopilot; Cat ends it.
  await call(ann, 'rpc_league_pick', { p_league_id: id, p_item: ex('Lat Pulldown') });
  d = await call(ann, 'rpc_league_pick', { p_league_id: id, p_item: ex('Leg Extension') });
  assert.equal(d.picks[7].name, 'Leg Press');
  const catTeam = d.teams.find((t) => t.position === 3).member_id;
  assert.equal(d.on_clock, catTeam);
  assert.match(await refused(ann, 'rpc_league_force_pick', { p_league_id: id, p_member_id: d.my_member_id, p_pick: 9 }), /already picked/);
  assert.match(await refused(ann, 'rpc_league_force_pick', { p_league_id: id, p_member_id: catTeam, p_pick: 8 }), /already picked/, 'only the turn that was on screen');
  d = await call(ann, 'rpc_league_force_pick', { p_league_id: id, p_member_id: catTeam, p_pick: d.current_pick });
  assert.equal(d.status, 'active');
  assert.equal(d.current_pick, null);
  assert.equal(d.picks.length, 9);
  // Sunday noon in Chicago: week 1 is tomorrow.
  const v = await view(ann, id);
  assert.equal(v.start_date, '2027-01-11');
  assert.equal(v.current_week, 0);
  assert.equal(v.playoff_weeks, 1);
});

test('a pick that comes in after the clock ran out is a missed pick, even if nobody has looked', async () => {
  await at(NOW);
  const [ann, bob] = [await person('ann'), await person('bob')];
  const id = await league(ann, [bob], { p_pick_seconds: 60 });
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  let d = await draft(ann, id);
  const first = d.on_clock === d.my_member_id ? ann : bob;
  await at('2027-01-06T15:01:01Z');
  assert.match(await refused(first, 'rpc_league_pick', { p_league_id: id, p_item: 'act:yoga' }), /isn't your pick.*made for you/);
  // Nor does pausing save the turn.
  d = await call(ann, 'rpc_league_pause_draft', { p_league_id: id, p_paused: true });
  assert.equal(d.paused, true);
  assert.equal(d.picks.length, 1);
  assert.equal(d.picks[0].auto, true);
  assert.notEqual(d.picks[0].item, 'act:yoga');
  assert.equal((await one(`select missed_picks as n from league_members where league_id = $1 and user_id = $2`, [id, first])).n, 1);
});

test('a paused draft carries on by itself after three days, and the clock survives a leaver', async () => {
  await at(NOW);
  const [ann, bob, cat] = [await person('ann'), await person('bob'), await person('cat')];
  const id = await league(ann, [bob, cat], { p_pick_seconds: 60 });
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  await call(ann, 'rpc_league_pause_draft', { p_league_id: id, p_paused: true });
  await at('2027-01-09T14:59:00Z');
  assert.equal((await draft(bob, id)).paused, true);
  await at('2027-01-09T15:01:00Z');
  let d = await draft(bob, id);
  assert.equal(d.paused, false);
  // Whoever is on the clock leaves: the next one is up, not a missed minute.
  const clock = d.on_clock;
  const { user_id: gone } = await one(`select user_id from league_members where id = $1`, [clock]);
  await call(gone, 'rpc_leave_league', { p_league_id: id });
  const stay = [ann, bob, cat].find((u) => u !== gone);
  d = await draft(stay, id);
  assert.notEqual(d.on_clock, clock);
  assert.equal(d.teams.find((t) => t.member_id === clock).team_name, 'Former member');
  assert.equal(new Date(d.deadline).toISOString(), '2027-01-09T15:02:00.000Z');
  // The two left finish it: nobody waits on the empty chair.
  for (let i = 0; i < 20 && d.status === 'drafting'; i += 1) {
    const { user_id: up } = await one(`select user_id from league_members where id = $1`, [d.on_clock]);
    d = await call(up, 'rpc_league_set_autopilot', { p_league_id: id, p_on: true });
  }
  assert.equal(d.status, 'active');
  assert.equal(d.picks.length, 6);
  const v = await view(stay, id);
  assert.ok(v.schedule.every((m) => m.home !== clock && m.away !== clock));
});

test('usuals, targets and levels', async () => {
  const opt = (kind, usual) => one(`select lo::float8, hi::float8, steady::float8, push::float8, stretch::float8 from private.league_option($1, $2)`, [kind, usual]);
  assert.deepEqual(await opt('workouts', 1), { lo: 1, hi: 2, steady: 1, push: null, stretch: 2 });
  assert.deepEqual(await opt('workouts', 3), { lo: 3, hi: 4, steady: 3, push: null, stretch: 4 });
  assert.deepEqual(await opt('workouts', 5), { lo: 5, hi: 6, steady: 5, push: 6, stretch: null });
  assert.deepEqual(await opt('workouts', 7), { lo: 6, hi: 6, steady: 6, push: null, stretch: null });
  assert.deepEqual(await opt('distance', 5000), { lo: 4500, hi: 6500, steady: 5000, push: 5500, stretch: 6300 });
  assert.deepEqual(await opt('steps', 35000), { lo: 32000, hi: 52000, steady: 35000, push: 39000, stretch: 44000 });
  assert.deepEqual(await opt('rest', 1), { lo: 1, hi: 2, steady: 1, push: null, stretch: null });
  // Every ready-made target is inside the limits and scores as what it says.
  const bad = await rows(`
    select k.kind, u from private.league_goal_kinds() k, generate_series(1, 400) i,
           lateral (select round(k.least_usual * (1 + i / 25.0)) as u) uu,
           lateral private.league_option(k.kind, u) o
     where o.lo > o.hi or o.steady not between o.lo and o.hi
        or private.league_level(k.kind, o.steady, u) <> 'steady'
        or (o.push is not null and (o.push not between o.lo and o.hi or private.league_level(k.kind, o.push, u) <> 'push'))
        or (o.stretch is not null and (o.stretch not between o.lo and o.hi or private.league_level(k.kind, o.stretch, u) <> 'stretch'))`);
  assert.deepEqual(bad, []);

  await at(NOW);
  const ann = await person('ann', { tz: 'Pacific/Auckland' });
  const usual = async (start = null) =>
    Object.fromEntries((await rows(`select kind, usual::float8 as u from private.league_usual($1, '2027-01-04', $2)`, [ann, start])).map((r) => [r.kind, r.u]));
  assert.deepEqual(await usual(), { workouts: 2, sets: 20, cardio: 60, distance: 5000, steps: 35000, muscles: 4, rest: 1 });
  // Two of the six weeks, four days and then two; an 11 PM session counts on its own day in Auckland.
  for (const t of ['2026-12-20T23:30:00Z', '2026-12-22T01:00:00Z', '2026-12-23T01:00:00Z', '2026-12-24T01:00:00Z', '2026-12-29T01:00:00Z', '2026-12-30T01:00:00Z']) {
    await workout(ann, t, [...bench3(), ...bench3()]);
  }
  let u = await usual();
  assert.equal(u.workouts, 3, 'the empty weeks are left out');
  assert.equal(u.sets, 18);
  assert.equal(u.cardio, 60, 'never done, so the starting number');
  // Coasting doesn't lower it below 90% of the season's start.
  u = await usual(JSON.stringify({ workouts: 5, sets: 50 }));
  assert.equal(u.workouts, 5);
  assert.equal(u.sets, 45);
});

test('points: goals, starters, records, and what never counts', async () => {
  await at(NOW);
  const [ann, bob] = [await person('ann', { tz: 'America/Chicago' }), await person('bob', { unit: 'kg' })];
  // History: bench 100 x 5, pull-ups at bodyweight, a 60 s plank.
  await workout(ann, '2026-12-01T18:00:00Z', [
    ['Barbell Bench Press', 100, 5],
    ['Pull-Up', 180, 8, { bodyweight: true }],
    ['Plank', 0, 1, { seconds: 60 }],
  ]);
  const id = await league(ann, [bob]);
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  const me = (await view(ann, id)).my_member_id;
  const roster = async (...items) => {
    await db.query(`delete from league_picks where league_id = $1`, [id]);
    for (const [i, item] of items.entries()) {
      await db.query(`insert into league_picks (league_id, member_id, item, pick_number) values ($1, $2, $3, $4)`, [id, me, item, i + 1]);
    }
  };
  const ex = (name) => `ex:${library[name]}`;
  await roster(ex('Barbell Bench Press'), ex('Pull-Up'), 'act:run', ex('Plank'));

  // Before week 1 you can set its lineup, and only its.
  let li = await lineup(ann, id, 1);
  assert.equal(li.locked, false);
  assert.equal(li.source, 'auto');
  assert.equal(li.goals.length, 4);
  assert.ok(li.goals.every((g) => g.level === 'steady'));
  assert.equal(new Date(li.locks_at).toISOString(), '2027-01-12T06:00:00.000Z', 'the end of Monday in Chicago');
  assert.match(await refused(ann, 'rpc_league_lineup', { p_league_id: id, p_week: 2 }), /once the week before it starts/);
  assert.match(await refused(ann, 'rpc_league_lineup', { p_league_id: id, p_week: 6 }), /isn't part of this season/);
  const steps = li.options.find((o) => o.kind === 'steps');
  assert.equal(steps.available, false);

  const goals = [
    { kind: 'workouts', target: 2 }, // usual 1 (one workout in one week), so a stretch
    { kind: 'sets', target: 18 },
    { kind: 'cardio', target: 60 },
    { kind: 'rest', target: 1 },
  ];
  const save = (g, s, w = 1) => ({ p_league_id: id, p_week: w, p_goals: JSON.stringify(g), p_starters: s });
  assert.match(await refused(ann, 'rpc_save_league_lineup', save(goals.slice(1), [])), /Pick 4 goals/);
  assert.match(await refused(ann, 'rpc_save_league_lineup', save([goals[0], goals[0], goals[1], goals[2]], [])), /4 different/);
  assert.match(await refused(ann, 'rpc_save_league_lineup', save([...goals.slice(0, 3), { kind: 'steps', target: 35000 }], [])), /daily steps/);
  assert.match(await refused(ann, 'rpc_save_league_lineup', save([...goals.slice(0, 3), { kind: 'weight', target: 1 }], [])), /isn't a goal/);
  assert.match(await refused(ann, 'rpc_save_league_lineup', save([...goals.slice(0, 3), { kind: 'rest', target: 3 }], [])), /outside its limits/);
  assert.match(await refused(ann, 'rpc_save_league_lineup', save([...goals.slice(0, 3), { kind: 'rest', target: 1.5 }], [])), /outside its limits/);
  assert.match(await refused(ann, 'rpc_save_league_lineup', save([...goals.slice(0, 3), { kind: 'rest', target: '1' }], [])), /a target/);
  assert.match(await refused(ann, 'rpc_save_league_lineup', save(goals, ['act:walk'])), /isn't on your team/);
  assert.match(await refused(ann, 'rpc_save_league_lineup', save(goals, ['act:run', 'act:run'])), /different starters/);
  li = await call(ann, 'rpc_save_league_lineup', save(goals, [ex('Barbell Bench Press'), ex('Pull-Up'), 'act:run']));
  assert.equal(li.source, 'set');
  assert.deepEqual(li.goals.map((g) => g.level), ['stretch', 'stretch', 'steady', 'steady']);

  const mine = async () => (await week(ann, id, 1)).teams.find((t) => t.member_id === me);
  // Sunday night in Chicago is already Monday in UTC, and doesn't count.
  await workout(ann, '2027-01-11T05:30:00Z', bench3());
  await at('2027-01-11T06:30:00Z');
  assert.equal((await mine()).points, 0);

  // Monday: bench 105 (a record), pull-ups two pounds heavier in body only (not one).
  await workout(ann, '2027-01-11T18:00:00Z', [
    ['Barbell Bench Press', 45, 10, { warmup: true }],
    ['Barbell Bench Press', 105, 5],
    ['Barbell Bench Press', 105, 5],
    ['Pull-Up', 182, 8, { bodyweight: true }],
  ]);
  let t = await mine();
  assert.deepEqual(t.goals.map((g) => [g.kind, g.actual, g.percent, g.met, g.points]), [
    ['workouts', 1, 50, false, 7.5],
    ['sets', 3, 16, false, 2.5],
    ['cardio', 0, 0, false, 0],
    ['rest', 0, 0, false, 0],
  ]);
  assert.deepEqual(t.starters.map((s) => [s.name, s.actual, s.bonus, s.points]), [
    ['Barbell Bench Press', 2, true, 8],
    ['Pull-Up', 1, false, 2],
    ['Run', 0, false, 0],
  ]);
  assert.equal(t.points, 20);

  await at('2027-01-15T06:30:00Z');
  // An open workout, an imported one and a warm-up don't score.
  await workout(ann, '2027-01-12T18:00:00Z', bench3(300), { open: true });
  await workout(ann, '2027-01-12T18:00:00Z', bench3(300), { source: 'strong' });
  t = await mine();
  assert.equal(t.points, 20 - 4, 'and the imported one takes the record back: history can only make one harder');
  await db.query(`delete from workouts where user_id = $1 and import_source is not null`, [ann]);

  await workout(ann, '2027-01-13T18:00:00Z', [['Pull-Up', 180, 9, { bodyweight: true }], ...Array.from({ length: 20 }, () => ['Lat Pulldown', 100, 10])]);
  await activity(ann, '2027-01-12T12:00:00Z', 'run', 45, 8);
  await activity(ann, '2027-01-14T12:00:00Z', 'run', 9);
  await activity(ann, '2027-01-14T13:00:00Z', 'walk', 30);
  await rest(ann, '2027-01-15');
  t = await mine();
  assert.deepEqual(t.goals.map((g) => [g.kind, g.percent, g.met, g.points]), [
    ['workouts', 100, true, 26],
    ['sets', 100, true, 26],
    ['cardio', 100, true, 20],
    ['rest', 100, true, 20],
  ]);
  assert.deepEqual(t.starters.map((s) => [s.name, s.bonus, s.points]), [
    ['Barbell Bench Press', true, 8],
    ['Pull-Up', true, 8],
    ['Run', false, 6],
  ]);
  assert.equal(t.points, 114);
  // Nothing past the goal, and a rest day with a run on it isn't one.
  await workout(ann, '2027-01-14T18:00:00Z', Array.from({ length: 60 }, () => ['Lat Pulldown', 100, 10]));
  assert.equal((await mine()).points, 114);
  await activity(ann, '2027-01-15T14:00:00Z', 'run', 12);
  t = await mine();
  assert.equal(t.goals[3].points, 0);
  assert.equal(t.starters[2].points, 10, 'a second day of ten minutes or more');

  // Bob sees how far along, never how much.
  const seen = (await week(bob, id, 1)).teams.find((x) => x.member_id === me);
  assert.equal(seen.points, t.points);
  for (const g of seen.goals) assert.deepEqual(Object.keys(g).sort(), ['kind', 'level', 'max_points', 'met', 'percent', 'points']);
  for (const s of seen.starters) assert.deepEqual(Object.keys(s).sort(), ['bonus', 'item', 'name', 'points']);

  // Monday is over: locked, whatever the app sends.
  assert.equal((await lineup(ann, id, 1)).locked, true);
  assert.match(await refused(ann, 'rpc_save_league_lineup', save(goals, [])), /locked/);
  // Next week's can be set now, and its usual leaves this unfinished week out.
  li = await lineup(ann, id, 2);
  assert.equal(li.source, 'carried');
  assert.deepEqual(li.goals.map((g) => g.kind), ['workouts', 'sets', 'cardio', 'rest']);
  assert.equal(li.options.find((o) => o.kind === 'workouts').usual, 1);

  // Swaps: not a locked starter, one a week, nobody else's.
  assert.match(await refused(ann, 'rpc_league_swap', { p_league_id: id, p_drop: 'act:run', p_add: 'act:walk' }), /starter in this week/);
  assert.match(await refused(ann, 'rpc_league_swap', { p_league_id: id, p_drop: 'act:golf', p_add: 'act:walk' }), /don't have that/);
  assert.equal((await view(ann, id)).swap_available, true);
  await call(ann, 'rpc_league_swap', { p_league_id: id, p_drop: ex('Plank'), p_add: 'act:walk' });
  assert.equal((await view(ann, id)).swap_available, false);
  assert.match(await refused(ann, 'rpc_league_swap', { p_league_id: id, p_drop: 'act:walk', p_add: ex('Plank') }), /this week's swap/);
  assert.match(await refused(bob, 'rpc_league_swap', { p_league_id: id, p_drop: 'act:walk', p_add: ex('Plank') }), /don't have that/);

  // The next Monday, the swap follows into a lineup that can still change.
  await at('2027-01-18T12:00:00Z');
  await call(ann, 'rpc_save_league_lineup', save(
    [{ kind: 'workouts', target: 2 }, { kind: 'sets', target: (await lineup(ann, id, 2)).options.find((o) => o.kind === 'sets').steady },
     { kind: 'cardio', target: (await lineup(ann, id, 2)).options.find((o) => o.kind === 'cardio').steady }, { kind: 'rest', target: 1 }],
    ['act:run', 'act:walk'], 2));
  await call(ann, 'rpc_league_swap', { p_league_id: id, p_drop: 'act:run', p_add: 'act:swim' });
  assert.deepEqual((await lineup(ann, id, 2)).starters, ['act:swim', 'act:walk']);
});

test('holds, assisted sets and pounds against kilos make records the right way', async () => {
  await at('2027-02-10T12:00:00Z');
  const ann = await person('ann', { unit: 'kg' });
  const record = async (name) => (await one(`select private.league_beat_record($1, $2, '2027-02-08Z', '2027-02-15Z') as r`, [ann, library[name]])).r;
  await workout(ann, '2027-01-05T12:00:00Z', [['Plank', 0, 1, { seconds: 60 }]]);
  await workout(ann, '2027-02-09T12:00:00Z', [['Plank', 0, 1, { seconds: 60 }]]);
  assert.equal(await record('Plank'), false, 'matching it isn\'t beating it');
  await workout(ann, '2027-02-09T13:00:00Z', [['Plank', 0, 1, { seconds: 61 }]]);
  assert.equal(await record('Plank'), true);
  assert.equal(await record('Conventional Deadlift'), false, 'never done');
  await workout(ann, '2027-02-09T13:00:00Z', [['Conventional Deadlift', 200, 5]]);
  assert.equal(await record('Conventional Deadlift'), false, 'a first time isn\'t a record');
  const { name: assisted } = await one(`select name from exercises where user_id is null and load_type = 'assisted' order by name limit 1`);
  await workout(ann, '2027-01-05T12:00:00Z', [[assisted, 60, 8, { bodyweight: true, assist: 20 }]]);
  await workout(ann, '2027-02-09T12:00:00Z', [[assisted, 55, 8, { bodyweight: true, assist: 25 }]]);
  assert.equal(await record(assisted), false, 'more help');
  await workout(ann, '2027-02-10T10:00:00Z', [[assisted, 65, 8, { bodyweight: true, assist: 15 }]]);
  assert.equal(await record(assisted), true, 'less help');
});

/**
 * Everyone logs some sets on Tuesday of a week, so points differ on purpose. Of a
 * lift the automatic draft doesn't hand out, so nobody has it as a starter.
 */
async function trainWeek(start, w, people, setsOf) {
  const day = new Date(Date.parse(`${start}T18:00:00Z`) + ((w - 1) * 7 + 1) * 86_400_000).toISOString();
  for (const p of people) {
    const count = setsOf(p, w);
    if (count > 0) await workout(p, day, Array.from({ length: count }, () => ['Front Squat', 50, 10]));
  }
}
/** The same four goals for everyone, out of reach, so points follow the sets logged. */
async function sameGoals(viewer, id, w) {
  await view(viewer, id);
  const goals = [['workouts', 2], ['sets', 40], ['muscles', 4], ['rest', 1]].map(([kind, target]) => ({ kind, target, usual: target, level: 'steady' }));
  const { rowCount, affectedRows } = await db.query(
    `update league_lineups set goals = $1, starters = '{}' where week = $2 and member_id in (select id from league_members where league_id = $3)`,
    [JSON.stringify(goals), w, id]);
  assert.ok((rowCount ?? affectedRows) > 0, 'lineups are there on Monday');
}
const day = (start, w, d, time) => `${new Date(Date.parse(`${start}T00:00:00Z`) + ((w - 1) * 7 + d) * 86_400_000).toISOString().slice(0, 10)}T${time}Z`;

for (const teams of [2, 3, 4, 5, 8]) {
  test(`a whole season with ${teams} teams`, async () => {
    await at(NOW);
    const people = [];
    for (let i = 0; i < teams; i += 1) people.push(await person('s'));
    const id = await league(people[0], people.slice(1));
    await call(people[0], 'rpc_start_league_draft', { p_league_id: id });
    let v = await view(people[0], id);
    const start = v.start_date;
    const idOf = Object.fromEntries(people.map((p) => [p, v.members.find((m) => m.user_id === p).member_id]));
    const playoffs = teams >= 4 ? 2 : 1;
    assert.equal(v.total_weeks, 4 + playoffs);
    // Everyone plays once a week, and nobody themselves.
    for (let w = 1; w <= 4; w += 1) {
      const games = v.schedule.filter((m) => m.week === w);
      const playing = games.flatMap((m) => [m.home, m.away]).filter(Boolean);
      assert.equal(new Set(playing).size, teams);
      assert.equal(playing.length, teams);
      assert.equal(games.filter((m) => m.away === null).length, teams % 2);
    }
    if (teams % 2 === 0 && teams <= 5) {
      const pairs = v.schedule.map((m) => [m.home, m.away].sort().join());
      assert.equal(new Set(pairs).size, (teams * (teams - 1)) / 2, 'everyone meets everyone');
    }

    // The same people win every week: the first trains most.
    const setsOf = (p) => 16 - people.indexOf(p) * 2;
    for (let w = 1; w <= 4; w += 1) {
      await at(day(start, w, 0, '09:00:00'));
      v = await view(people[0], id);
      assert.equal(v.current_week, w);
      await sameGoals(people[0], id, w);
      await trainWeek(start, w, people, setsOf);
      // Not final on Monday, or a minute before Tuesday noon.
      await at(day(start, w + 1, 1, '11:59:00'));
      assert.ok((await view(people[0], id)).schedule.filter((m) => m.week === w).every((m) => !m.final && m.home_points === null));
      await at(day(start, w + 1, 1, '12:00:00'));
      const live = await week(people[0], id, w);
      assert.equal(live.final, true);
      v = await view(people[0], id);
      for (const m of v.schedule.filter((x) => x.week === w)) {
        assert.equal(m.final, true);
        const pts = (mid) => live.teams.find((t) => t.member_id === mid).points;
        assert.equal(m.home_points, pts(m.home));
        const other = m.away ? pts(m.away) : Math.round((live.teams.filter((t) => t.member_id !== m.home).reduce((a, t) => a + t.points, 0) / (teams - 1)) * 10) / 10;
        assert.equal(m.away_points, other);
        assert.equal(m.home_result, m.home_points > other ? 'win' : m.home_points < other ? 'loss' : 'tie');
      }
    }
    assert.deepEqual(v.standings.map((s) => s.rank), people.map((_, i) => i + 1));
    assert.equal(v.standings[0].member_id, idOf[people[0]]);
    assert.equal(v.standings[0].wins, 4);
    const games = v.standings.map((s) => s.wins + s.losses + s.ties);
    assert.ok(games.every((g) => g === 4));
    const seeds = v.standings.map((s) => s.member_id);

    // A late workout for a settled week changes nothing.
    const settled = v.standings;
    await trainWeek(start, 1, [people[teams - 1]], () => 40);
    assert.deepEqual((await view(people[0], id)).standings, settled);

    // Playoffs: the last seed in turns up and wins it all.
    const dark = people.find((p) => idOf[p] === seeds[playoffs === 2 ? 3 : 1]);
    let games5 = v.schedule.filter((m) => m.week === 5);
    if (playoffs === 2) {
      assert.deepEqual(games5.filter((m) => m.kind === 'semi').map((m) => [m.home, m.away]), [[seeds[0], seeds[3]], [seeds[1], seeds[2]]]);
      assert.equal(games5.filter((m) => m.kind === 'consolation').length, Math.ceil((teams - 4) / 2));
    } else {
      assert.deepEqual(games5.filter((m) => m.kind === 'final').map((m) => [m.home, m.away]), [[seeds[0], seeds[1]]]);
      assert.equal(games5.filter((m) => m.kind === 'consolation').length, teams === 3 ? 1 : 0);
    }
    for (let w = 5; w <= 4 + playoffs; w += 1) {
      await sameGoals(people[0], id, w);
      await trainWeek(start, w, people, (p) => (p === dark ? 40 : setsOf(p)));
      await at(day(start, w + 1, 1, '12:00:00'));
      v = await view(people[0], id);
    }
    assert.equal(v.status, 'finished');
    assert.ok(v.finished_at);
    const place = (p) => v.members.find((m) => m.member_id === idOf[p]).final_rank;
    assert.equal(place(dark), 1);
    assert.deepEqual(people.map(place).sort((a, b) => a - b), people.map((_, i) => i + 1));
    if (playoffs === 2) {
      const last = v.schedule.filter((m) => m.week === 6);
      // With eight teams a short season can seed the stronger of the two third.
      const strength = (mid) => setsOf(people.find((p) => idOf[p] === mid));
      const [won, lost] = strength(seeds[1]) > strength(seeds[2]) ? [seeds[1], seeds[2]] : [seeds[2], seeds[1]];
      assert.deepEqual(last.filter((m) => m.kind === 'final').map((m) => [m.home, m.away]), [[won, seeds[3]]], 'the higher seed is home');
      assert.deepEqual(last.filter((m) => m.kind === 'third').map((m) => [m.home, m.away]), [[seeds[0], lost]]);
      assert.equal(v.members.find((m) => m.member_id === won).final_rank, 2);
      assert.equal(v.members.find((m) => m.member_id === seeds[0]).final_rank, 3);
    }
    // The playoffs don't touch the table.
    assert.deepEqual(v.standings, settled);
    const mine = (await call(people[0], 'rpc_my_leagues')).leagues.find((l) => l.id === id);
    assert.equal(mine.champion, v.members.find((m) => m.final_rank === 1).team_name);
    assert.equal(mine.my_rank, place(people[0]));

    // Run it back.
    assert.match(await refused(people[1], 'rpc_league_run_it_back', { p_league_id: id, p_consent: false, p_consent_version: '1' }), /Agree/);
    const again = await call(people[1], 'rpc_league_run_it_back', { p_league_id: id, ...YES });
    assert.equal(await call(people[1], 'rpc_league_run_it_back', { p_league_id: id, ...YES }), again);
    assert.match(await refused(people[0], 'rpc_league_run_it_back', { p_league_id: id, ...YES }), /already started/);
    const invite = (await call(people[0], 'rpc_my_leagues')).invites[0];
    assert.equal(invite.league_id, again);
    assert.equal(await call(people[0], 'rpc_join_league', { p_league_id: again, p_code: null, p_team_name: 'Back', ...YES }), again);
  });
}

test('a season nobody opened for weeks catches up in one go, the same as a watched one', async () => {
  await at(NOW);
  const people = [];
  for (let i = 0; i < 4; i += 1) people.push(await person('q'));
  const id = await league(people[0], people.slice(1));
  await call(people[0], 'rpc_start_league_draft', { p_league_id: id });
  const start = (await view(people[0], id)).start_date;
  for (let w = 1; w <= 6; w += 1) await trainWeek(start, w, people, (p) => 16 - people.indexOf(p) * 2);
  await at(day(start, 9, 1, '12:00:00'));
  await db.query(`call private.leagues_tick()`);
  assert.equal((await one(`select status from leagues where id = $1`, [id])).status, 'finished', 'with nobody looking');
  const v = await view(people[0], id);
  assert.equal(teamOf(v, people[0]).final_rank, 1);
  const kept = await rows(`select distinct source from league_lineups li join league_members m on m.id = li.member_id where m.league_id = $1 order by 1`, [id]);
  assert.deepEqual(kept.map((r) => r.source), ['auto', 'carried']);
  assert.equal((await one(`select private.league_due(l) as due from leagues l where l.id = $1`, [id])).due, false, 'nothing left to do');
});

test('a week off, and playing whoever is on one', async () => {
  await at(NOW);
  const [ann, bob, cat, dan] = [await person('ann'), await person('bob'), await person('cat'), await person('dan')];
  const people = [ann, bob, cat, dan];
  const id = await league(ann, [bob, cat, dan]);
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  let v = await view(ann, id);
  const start = v.start_date;
  assert.match(await refused(ann, 'rpc_league_week_off', { p_league_id: id, p_on: true }), /during the regular season/);
  await trainWeek(start, 1, people, (p) => 16 - people.indexOf(p) * 2);
  await at(day(start, 1, 3, '23:00:00'));
  v = await view(ann, id);
  assert.deepEqual(v.week_off, { week: null, can_take: true, can_undo: false });
  await call(ann, 'rpc_league_week_off', { p_league_id: id, p_on: true });
  assert.deepEqual((await view(ann, id)).week_off, { week: 1, can_take: false, can_undo: true });
  await call(ann, 'rpc_league_week_off', { p_league_id: id, p_on: false });
  await call(ann, 'rpc_league_week_off', { p_league_id: id, p_on: true });
  assert.equal((await call(ann, 'rpc_my_leagues')).leagues.find((l) => l.id === id).matchup, null);
  await at(day(start, 1, 4, '01:00:00'));
  assert.match(await refused(ann, 'rpc_league_week_off', { p_league_id: id, p_on: false }), /until the end of Thursday/);
  await at(day(start, 2, 1, '12:00:00'));
  v = await view(ann, id);
  const me = v.my_member_id;
  const game = v.schedule.find((m) => m.week === 1 && [m.home, m.away].includes(me));
  const mineIsHome = game.home === me;
  assert.equal(mineIsHome ? game.home_result : game.away_result, null);
  assert.equal(mineIsHome ? game.home_points : game.away_points, null);
  const w1 = await week(bob, id, 1);
  const opp = mineIsHome ? game.away : game.home;
  const pts = (mid) => w1.teams.find((t) => t.member_id === mid).points;
  const average = w1.teams.filter((t) => t.member_id !== me && t.member_id !== opp).reduce((a, t) => a + t.points, 0) / 2;
  assert.equal(mineIsHome ? game.away_result : game.home_result, pts(opp) > average ? 'win' : pts(opp) < average ? 'loss' : 'tie');
  assert.deepEqual(w1.teams.find((t) => t.member_id === me), { member_id: me, points: 0, goals: [], starters: [], left: false, week_off: true });
  assert.match(await refused(ann, 'rpc_league_week_off', { p_league_id: id, p_on: true }), /used your week off/);
});

test('leaving mid-season keeps the schedule whole and takes their details', async () => {
  await at(NOW);
  const people = [];
  for (let i = 0; i < 5; i += 1) people.push(await person('v'));
  const [ann, bob, cat, dan, eli] = people;
  const id = await league(ann, [bob, cat, dan, eli]);
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  const start = (await view(ann, id)).start_date;
  const idOf = Object.fromEntries((await view(ann, id)).members.map((m) => [m.user_id, m.member_id]));
  await trainWeek(start, 1, people, (p) => 16 - people.indexOf(p) * 2);
  await at(day(start, 2, 1, '12:00:00'));
  await call(bob, 'rpc_league_cheer', { p_league_id: id, p_to_member: idOf[ann], p_phrase: 'respect' });
  const before = await view(bob, id);

  // Ann runs it, and leaves in week 2. Bob joined next.
  await call(ann, 'rpc_leave_league', { p_league_id: id });
  assert.match(await refused(ann, 'rpc_league', { p_league_id: id }), /not in this league/);
  let v = await view(bob, id);
  assert.equal(v.is_commissioner, true);
  const gone = v.members.find((m) => m.member_id === idOf[ann]);
  assert.deepEqual([gone.team_name, gone.username, gone.user_id, gone.status, gone.roster], ['Former member', null, null, 'left', []]);
  assert.equal(v.cheers.length, 0);
  assert.deepEqual(v.schedule.filter((m) => m.week === 1), before.schedule.filter((m) => m.week === 1), 'what was played stands');
  const w1 = (await week(bob, id, 1)).teams.find((t) => t.member_id === idOf[ann]);
  assert.ok(w1.points > 0 && w1.goals.length === 0 && w1.starters.length === 0);
  const left = await one(`
    select (select count(*) from league_lineups where member_id = $1)::int as lineups, (select count(*) from league_picks where member_id = $1)::int as picks,
           (select count(*) from league_scores where member_id = $1 and breakdown <> '{}')::int as details,
           (select start_usual from league_members where id = $1) as usual`, [idOf[ann]]);
  assert.deepEqual(left, { lineups: 0, picks: 0, details: 0, usual: null });
  assert.equal(v.standings.at(-1).member_id, idOf[ann], 'last in the table, and out of the running');

  // Their opponent plays the average, and what they drafted is free again.
  await trainWeek(start, 2, people.slice(1), (p) => 16 - people.indexOf(p) * 2);
  await at(day(start, 3, 1, '12:00:00'));
  v = await view(bob, id);
  const game = v.schedule.find((m) => m.week === 2 && [m.home, m.away].includes(idOf[ann]));
  if (game.away !== null) {
    const theirs = game.home === idOf[ann] ? game.away_result : game.home_result;
    assert.ok(['win', 'loss', 'tie'].includes(theirs));
    assert.equal(game.home === idOf[ann] ? game.home_result : game.away_result, null);
  }

  // Dan deletes his account: the same thing happens.
  await call(dan, 'rpc_delete_my_account');
  assert.equal((await rows(`select 1 from auth.users where id = $1`, [dan])).length, 0);
  v = await view(bob, id);
  assert.equal(v.members.filter((m) => m.status === 'left').length, 2);
  assert.equal(v.status, 'active');

  // Three are left of a league that planned four in the playoffs.
  for (let w = 3; w <= 4; w += 1) await trainWeek(start, w, [bob, cat, eli], (p) => 16 - people.indexOf(p) * 2);
  await at(day(start, 5, 1, '12:00:00'));
  v = await view(bob, id);
  const semis = v.schedule.filter((m) => m.kind === 'semi');
  assert.equal(semis.length, 2);
  assert.equal(semis[0].away, null, 'the first seed goes through');
  // The one who went through leaves before the final: the final is still played.
  await at(day(start, 6, 1, '12:00:00'));
  v = await view(bob, id);
  assert.equal(v.schedule.filter((m) => m.kind === 'final').length, 1);
  await call(cat, 'rpc_leave_league', { p_league_id: id });
  await at(day(start, 7, 1, '12:00:00'));
  v = await view(bob, id);
  assert.equal(v.status, 'finished');
  assert.deepEqual(v.members.filter((m) => m.status === 'active').map((m) => m.final_rank).sort(), [1, 2]);

  // Leaving a finished league works too, and the last one out turns off the lights.
  await call(bob, 'rpc_leave_league', { p_league_id: id });
  await call(eli, 'rpc_leave_league', { p_league_id: id });
  assert.equal((await rows(`select 1 from leagues where id = $1`, [id])).length, 0);
});

test('under two teams the league ends, and can still be left', async () => {
  await at(NOW);
  const [ann, bob] = [await person('ann'), await person('bob')];
  const id = await league(ann, [bob]);
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  await call(bob, 'rpc_leave_league', { p_league_id: id });
  assert.equal((await view(ann, id)).status, 'cancelled');
  assert.match(await refused(ann, 'rpc_league_swap', { p_league_id: id, p_drop: 'act:run', p_add: 'act:walk' }), /once the season is on/);
  await call(ann, 'rpc_leave_league', { p_league_id: id });
  assert.equal((await rows(`select 1 from leagues where id = $1`, [id])).length, 0);

  // Before the draft: the person is just gone, and the job is handed over.
  const forming = await league(ann, [bob]);
  await db.query(`delete from auth.users where id = $1`, [ann]);
  const v = await view(bob, forming);
  assert.equal(v.members.length, 1);
  assert.equal(v.is_commissioner, true);
  // And the last one out of a league that never started takes it along.
  await db.query(`delete from auth.users where id = $1`, [bob]);
  assert.equal((await rows(`select 1 from leagues where id = $1`, [forming])).length, 0);
});

test('whoever is left when a final loses a finalist has won', async () => {
  await at(NOW);
  const [ann, bob] = [await person('ann'), await person('bob')];
  const id = await league(ann, [bob]);
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  const start = (await view(ann, id)).start_date;
  for (let w = 1; w <= 4; w += 1) await trainWeek(start, w, [ann, bob], (p) => (p === ann ? 16 : 12));
  await at(day(start, 5, 2, '12:00:00'));
  await call(ann, 'rpc_leave_league', { p_league_id: id });
  const v = await view(bob, id);
  assert.equal(v.status, 'finished');
  assert.equal(teamOf(v, bob).final_rank, 1);
  assert.equal((await call(bob, 'rpc_my_leagues')).leagues.find((l) => l.id === id).champion, 'Team 2');
});

test('one person\'s impossible numbers never stop the others', async () => {
  await at(NOW);
  const [ann, bob] = [await person('ann'), await person('bob')];
  // Before the draft, during a week, and in the exercise they start.
  await activity(bob, '2026-12-29T10:00:00Z', 'run', 30, 1e306);
  const id = await league(ann, [bob]);
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  const start = (await view(ann, id)).start_date;
  await at(day(start, 1, 0, '09:00:00'));
  await view(ann, id);
  for (const km of [1e308, 'NaN', 'Infinity', 5]) await activity(bob, day(start, 1, 1, '10:00:00'), 'run', 30, km);
  await workout(bob, day(start, 1, 0, '10:00:00'), [['Pull-Up', 0, 5, { bodyweight: true, added: 10, e1rm: 0 }]]);
  await workout(bob, day(start, 1, 2, '10:00:00'), [['Pull-Up', 1e308, 5, { bodyweight: true, added: 1e308, e1rm: 1e308 }]]);
  await db.query(
    `update league_lineups li set goals = $2, starters = $3 from league_members m where m.id = li.member_id and m.user_id = $1 and m.league_id = $4`,
    [bob, JSON.stringify([{ kind: 'distance', target: 5000, usual: 5000, level: 'steady' }]), [`ex:${library['Pull-Up']}`], id]);
  const mine = (await week(bob, id, 1)).teams.find((t) => t.goals.some((g) => 'actual' in g));
  assert.equal(mine.goals[0].actual, 5000, 'the one real run counts');
  await at(day(start, 2, 1, '12:00:00'));
  const v = await view(ann, id);
  assert.ok(v.schedule.filter((m) => m.week === 1).every((m) => m.final));
  assert.equal(v.current_week, 2);
  await call(bob, 'rpc_leave_league', { p_league_id: id });
});

test('a list inside a list can\'t get into a lineup or a queue', async () => {
  await at(NOW);
  const [ann, bob] = [await person('ann'), await person('bob')];
  const id = await league(ann, [bob], { p_pick_seconds: 28800 });
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  const nested = (items) => `{${items.map((i) => `{"${i}"}`).join(',')}}`;
  const queue = await call(ann, 'rpc_league_set_queue', { p_league_id: id, p_items: nested(['act:yoga', 'act:run']) });
  assert.deepEqual(queue.queue.map((q) => q.item), ['act:yoga', 'act:run']);
  for (const u of [ann, bob]) await call(u, 'rpc_league_set_autopilot', { p_league_id: id, p_on: true });
  const li = await lineup(ann, id, 1);
  const saved = await call(ann, 'rpc_save_league_lineup', {
    p_league_id: id, p_week: 1, p_goals: JSON.stringify(li.goals.map(({ kind, target }) => ({ kind, target }))), p_starters: nested(li.roster.map((i) => i.item)),
  });
  assert.equal(saved.starters.length, 3);
  assert.match(
    await errorOf(() => db.query(`update league_lineups set starters = '{{act:run}}' where member_id = (select id from league_members where league_id = $1 and user_id = $2)`, [id, ann])),
    /check constraint/,
  );
});

test('changing time zone never reopens a week, or counts a workout twice', async () => {
  await at(NOW);
  const [ann, bob] = [await person('ann', { tz: 'Asia/Tokyo' }), await person('bob')];
  const id = await league(ann, [bob]);
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  const start = (await view(ann, id)).start_date;
  const move = (tz) => db.query(`update profiles set time_zone = $2 where user_id = $1`, [ann, tz]);
  // Tuesday 00:30 in Tokyo: locked, and still locked from Honolulu.
  await at(day(start, 1, 0, '15:30:00'));
  const goalsOf = (li) => JSON.stringify(li.goals.map(({ kind, target }) => ({ kind, target })));
  let li = await lineup(ann, id, 1);
  assert.equal(new Date(li.locks_at).toISOString(), `${day(start, 1, 0, '15:00:00').slice(0, 19)}.000Z`);
  await move('Pacific/Honolulu');
  li = await lineup(ann, id, 1);
  assert.equal(new Date(li.locks_at).toISOString(), `${day(start, 1, 0, '15:00:00').slice(0, 19)}.000Z`);
  assert.match(await refused(ann, 'rpc_save_league_lineup', { p_league_id: id, p_week: 1, p_goals: goalsOf(li), p_starters: [] }), /locked/);

  // The week ends when Tokyo's does (Sunday 15:00 UTC), and the next begins there.
  await sameGoals(ann, id, 1);
  await workout(ann, day(start, 1, 6, '14:00:00'), bench3());
  await workout(ann, day(start, 1, 6, '16:00:00'), bench3());
  await at(day(start, 2, 1, '12:00:00'));
  await view(ann, id);
  await sameGoals(ann, id, 2);
  const mine = async (w) => (await week(ann, id, w)).teams.find((t) => t.goals.some((g) => 'actual' in g)).goals.find((g) => g.kind === 'sets').actual;
  assert.deepEqual([await mine(1), await mine(2)], [3, 3]);
});

test('the season starts on a Monday nobody has reached', async () => {
  // Sunday evening in Chicago is already Monday in Auckland.
  await at('2027-01-10T23:00:00Z');
  const [ann, bob] = [await person('ann', { tz: 'America/Chicago' }), await person('bob', { tz: 'Pacific/Auckland' })];
  const id = await league(ann, [bob]);
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  const v = await view(ann, id);
  assert.equal(v.start_date, '2027-01-18');
  assert.equal(v.current_week, 0);
});

test('cheers are three a week, from the list', async () => {
  await at(NOW);
  const [ann, bob] = [await person('ann'), await person('bob')];
  const id = await league(ann, [bob]);
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  await at('2027-01-13T12:00:00Z');
  const v = await view(ann, id);
  const [me, them] = [v.my_member_id, teamOf(v, bob).member_id];
  const cheer = (to, phrase) => ({ p_league_id: id, p_to_member: to, p_phrase: phrase });
  assert.match(await refused(ann, 'rpc_league_cheer', cheer(them, 'you stink')), /from the list/);
  assert.match(await refused(ann, 'rpc_league_cheer', cheer(me, 'respect')), /can't send/);
  for (const p of ['good_luck', 'bring_it', 'rematch']) await call(ann, 'rpc_league_cheer', cheer(them, p));
  assert.equal((await view(ann, id)).cheers_left, 0);
  assert.match(await refused(ann, 'rpc_league_cheer', cheer(them, 'respect')), /3 cheers/);
  assert.equal((await view(bob, id)).cheers.length, 3);
  await at('2027-01-20T12:00:00Z');
  assert.equal((await view(ann, id)).cheers_left, 3);
});

test('the download has your side of a league and nobody else\'s, and the moderator sees the names', async () => {
  await at(NOW);
  const [ann, bob] = [await person('ann'), await person('bob')];
  const id = await league(ann, [bob], { p_name: 'Export League', p_team_name: 'Ann Team' });
  await call(ann, 'rpc_start_league_draft', { p_league_id: id });
  await at('2027-01-20T12:00:00Z');
  await view(ann, id);
  const mine = (await call(bob, 'rpc_export_my_data')).leagues;
  assert.equal(mine.teams.length, 1);
  assert.equal(mine.teams[0].team_name, 'Team 2');
  assert.equal(mine.teams[0].drafted.length, 3);
  assert.equal(mine.teams[0].scores.length, 1);
  assert.equal(mine.teams[0].consent_version, '1');
  assert.ok(!JSON.stringify(mine).includes('Ann Team') && !JSON.stringify(mine).includes(ann));
  const text = await rows(`select * from rpc_admin_user_text($1)`, [ann]);
  assert.ok(text.some((t) => t.source === 'league' && t.value === 'Export League'));
  assert.ok(text.some((t) => t.source === 'league team' && t.value === 'Ann Team'));
});

test('without the consent record, no joining and no goals, but always leaving', async () => {
  await at(NOW);
  const [ann, bob] = [await person('ann'), await person('bob')];
  const id = await league(ann, [bob]);
  const code = (await view(ann, id)).join_code;
  const nope = await createUser(db, 'nope@example.com', { consent: false });
  assert.match(await refused(nope, 'rpc_join_league', { p_league_id: null, p_code: code, p_team_name: 'Nope', ...YES }), /Terms and Privacy Policy/);
  await db.query(`update profiles set terms_accepted_at = null where user_id = $1`, [bob]);
  await call(bob, 'rpc_leave_league', { p_league_id: id });
  assert.equal((await view(ann, id)).members.length, 1);
});

test('leagues that never start are cleared away after 60 days', async () => {
  await at(NOW);
  const ann = await person('ann');
  const id = await league(ann, []);
  await at('2027-03-06T15:00:00Z');
  await db.query(`call private.leagues_tick()`);
  assert.equal((await rows(`select 1 from leagues where id = $1`, [id])).length, 1);
  await at('2027-03-08T15:00:00Z');
  await db.query(`call private.leagues_tick()`);
  assert.equal((await rows(`select 1 from leagues where id = $1`, [id])).length, 0);
});

if (process.argv.includes('--record')) {
  test('record what the server answers, for the app\'s tests', async () => {
    const out = {};
    // Ids that don't change from one recording to the next.
    const ids = new Map();
    const tidy = (value) =>
      JSON.parse(
        JSON.stringify(value).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => {
          if (!ids.has(id)) ids.set(id, `00000000-0000-4000-8000-${String(ids.size + 1).padStart(12, '0')}`);
          return ids.get(id);
        }),
      );
    const keep = (name, value) => (out[name] = tidy(value));
    await at(NOW);
    const people = [];
    for (const name of ['ann', 'bob', 'cat', 'dan', 'eli']) people.push(await person(name, { steps: name === 'ann' }));
    const [ann, bob, cat, dan, eli] = people;
    await workout(ann, '2026-12-29T18:00:00Z', [...bench3(), ['Plank', 0, 1, { seconds: 60 }]]);
    await activity(ann, '2026-12-30T18:00:00Z', 'run', 30, 5);
    const id = await league(ann, [bob, cat, dan, eli], { p_pick_seconds: 28800 });
    await befriend(ann, await person('fay'));
    const fay = (await rows(`select addressee_id from friendships where requester_id = $1`, [ann]))[0].addressee_id;
    await call(ann, 'rpc_invite_to_league', { p_league_id: id, p_user_id: fay });
    keep('forming', await view(ann, id));
    keep('invited', await call(fay, 'rpc_my_leagues'));
    keep('preview', await call(fay, 'rpc_league_preview', { p_league_id: id, p_code: null }));
    await call(ann, 'rpc_start_league_draft', { p_league_id: id });
    const on = async () => (await one(`select user_id from league_members where id = $1`, [(await draft(ann, id)).on_clock])).user_id;
    for (let i = 0; i < 6; i += 1) {
      const up = await on();
      await call(up, 'rpc_league_pick', { p_league_id: id, p_item: ['act:run', 'act:yoga', 'act:swim', 'act:cycle', 'act:hike', 'act:row'][i] });
    }
    await call(ann, 'rpc_league_set_queue', { p_league_id: id, p_items: [`ex:${library.Plank}`, 'act:golf'] });
    keep('drafting', await draft(ann, id));
    keep('draftingHub', await view(ann, id));
    keep('draftingMine', await call(await on(), 'rpc_my_leagues'));
    keep('pool', (await call(ann, 'rpc_league_pool', { p_league_id: id })).slice(0, 12));
    for (const p of people) await call(p, 'rpc_league_set_autopilot', { p_league_id: id, p_on: true });
    keep('drafted', await draft(ann, id));
    keep('beforeWeek1', await view(ann, id));
    keep('lineupBefore', await lineup(ann, id, 1));
    const start = (await view(ann, id)).start_date;
    await at(day(start, 1, 0, '09:00:00'));
    await view(ann, id);
    await trainWeek(start, 1, people, (p) => 16 - people.indexOf(p) * 2);
    await at(day(start, 1, 3, '09:00:00'));
    await call(bob, 'rpc_league_week_off', { p_league_id: id, p_on: true });
    const v = await view(ann, id);
    await call(cat, 'rpc_league_cheer', { p_league_id: id, p_to_member: v.my_member_id, p_phrase: 'bring_it' });
    keep('week1', await view(ann, id));
    keep('week1Live', await week(ann, id, 1));
    keep('week1Lineup', await lineup(ann, id, 1));
    keep('week2Lineup', await lineup(ann, id, 2));
    keep('week1Mine', await call(ann, 'rpc_my_leagues'));
    await at(day(start, 2, 1, '12:00:00'));
    await call(dan, 'rpc_leave_league', { p_league_id: id });
    await block(ann, eli);
    keep('week2', await view(ann, id));
    keep('week1Final', await week(ann, id, 1));
    await at(day(start, 5, 1, '12:00:00'));
    keep('playoffs', await view(ann, id));
    keep('playoffsLive', await week(ann, id, 5));
    keep('playoffsMine', await call(ann, 'rpc_my_leagues'));
    await at(day(start, 7, 1, '12:00:00'));
    keep('finished', await view(ann, id));
    keep('finishedWeek', await week(ann, id, 6));
    keep('finishedMine', await call(ann, 'rpc_my_leagues'));
    // The sums both sides do.
    keep('goalSums', await rows(`
      select t as target, a as actual, l as level,
             (round(15 * least(a, t)::numeric / t, 1) + case when a >= t then case l when 'stretch' then 11 when 'push' then 8 else 5 end else 0 end)::float8 as points
        from (values (100), (3), (7), (35000), (5000)) x(t), generate_series(0, 12) i,
             lateral (select floor(t * i / 11.0)::int as a) aa, unnest(array['steady', 'push', 'stretch']) l`));
    keep('levels', await rows(`
      select k.kind, u::float8 as usual, t::float8 as target, private.league_level(k.kind, t, u) as level
        from private.league_goal_kinds() k, unnest(array[1, 3, 4, 20, 40, 5000, 35000]) uu,
             lateral (select uu::numeric as u) b, unnest(array[1.0, 1.09, 1.1, 1.24, 1.25, 1.5]) f, lateral (select round(uu * f) as t) c`));
    writeFileSync(new URL('../../__tests__/fixtures/leagues.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
  });
}
