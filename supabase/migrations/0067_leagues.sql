-- 0067_leagues.sql
--
-- Leagues: a season between friends, in the shape of fantasy football but
-- played with your own training (Rhett, December 23, 2026). Friends draft
-- exercises, set four goals of their own each week, and play one other team a
-- week, with standings and playoffs. Free for everyone, no money, no prizes.
-- The rules and the reasons for them are in store/LEAGUES.md; the shapes the
-- app reads are in src/domain/leagues/types.ts.
--
-- How it fits together:
--
-- 1. Every table here is closed to the app: row level security on, no
--    policies, no grants. The app only calls the rpc_* functions below, and
--    each one first checks that the caller is in the league.
-- 2. Nobody needs to be friends with everyone in a league, so joining has its
--    own consent (consented_at, consent_version), and what members see of each
--    other is points and percentages. Exact targets, weights, distances and
--    steps are only ever sent to the person they belong to
--    (private.league_public_score).
-- 3. Goals are measured against the person's own usual, so a beginner can
--    beat a strong lifter, and credit stops at the goal, so there is nothing
--    to gain from training past it. Body weight, food and exact loads are
--    never scored.
-- 4. private.league_advance() moves a league on when something is due: a
--    pick whose clock ran out, lineups for a week that began, a week whose
--    scores are final. Every read calls it first, and pg_cron calls it every
--    five minutes for the leagues nobody is looking at. It takes the league's
--    row lock, so two phones can't do the same step twice.
-- 5. Leaving a league, or deleting the account, removes the person's goals,
--    lineups, picks and breakdowns at once. Their team stays in the schedule
--    as "Former member" with its final points, so nobody else's season breaks.
--
-- 6. rpc_delete_my_account (0008) and rpc_admin_user_text are declared again
--    here to cover leagues, and the export gets a section.
--
-- Additive, and safe to re-run. An app that doesn't know about leagues is not
-- affected.

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists leagues (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (char_length(name) between 2 and 30),
  status             text not null default 'forming'
                     check (status in ('forming', 'drafting', 'active', 'finished', 'cancelled')),
  -- Only until the draft starts.
  join_code          text unique,
  season_weeks       int not null default 6 check (season_weeks in (4, 6, 8)),
  draft_rounds       int not null default 5 check (draft_rounds between 3 and 6),
  -- 0: the server drafts for everyone at once.
  pick_seconds       int not null default 28800 check (pick_seconds in (0, 60, 28800)),
  -- Fixed when the draft starts, from the number of teams.
  playoff_weeks      int check (playoff_weeks in (1, 2)),
  current_pick       int,
  pick_deadline      timestamptz,
  draft_paused_at    timestamptz,
  -- The Monday of week 1.
  start_date         date,
  previous_league_id uuid references leagues (id) on delete set null,
  created_at         timestamptz not null default now(),
  finished_at        timestamptz
);
create index if not exists leagues_open_idx on leagues (status) where status in ('forming', 'drafting', 'active');
create index if not exists leagues_previous_idx on leagues (previous_league_id) where previous_league_id is not null;

create table if not exists league_members (
  id              uuid primary key default gen_random_uuid(),
  league_id       uuid not null references leagues (id) on delete cascade,
  -- Null once they've left, or deleted their account (the trigger below).
  user_id         uuid references auth.users (id) on delete set null,
  team_name       text not null check (char_length(team_name) between 2 and 30),
  is_commissioner boolean not null default false,
  status          text not null default 'active' check (status in ('active', 'left')),
  consented_at    timestamptz not null,
  consent_version text not null check (char_length(consent_version) between 1 and 20),
  -- Set when the draft starts.
  draft_position  int,
  autopilot       boolean not null default false,
  missed_picks    int not null default 0,
  -- Their usual when the season started: later usuals can't fall far below it.
  start_usual     jsonb,
  week_off        int,
  final_rank      int,
  joined_at       timestamptz not null default now(),
  left_at         timestamptz,
  unique (league_id, user_id)
);
create index if not exists league_members_user_idx on league_members (user_id) where user_id is not null;

create table if not exists league_invites (
  league_id  uuid not null references leagues (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (league_id, user_id)
);
create index if not exists league_invites_user_idx on league_invites (user_id);
create index if not exists league_invites_by_idx on league_invites (invited_by);

-- What each team holds. item is 'ex:<library exercise id>' or
-- 'act:<activity kind>'.
create table if not exists league_picks (
  id           uuid primary key default gen_random_uuid(),
  league_id    uuid not null references leagues (id) on delete cascade,
  member_id    uuid not null references league_members (id) on delete cascade,
  item         text not null check (char_length(item) <= 60),
  -- Null for one added by a swap during the season.
  pick_number  int,
  auto         boolean not null default false,
  added_week   int not null default 0,
  dropped_week int,
  created_at   timestamptz not null default now()
);
create unique index if not exists league_picks_one_owner on league_picks (league_id, item) where dropped_week is null;
create unique index if not exists league_picks_one_per_turn on league_picks (league_id, pick_number) where pick_number is not null;
create index if not exists league_picks_member_idx on league_picks (member_id);

create table if not exists league_queue (
  member_id uuid not null references league_members (id) on delete cascade,
  item      text not null check (char_length(item) <= 60),
  rank      int not null,
  primary key (member_id, item)
);

create table if not exists league_lineups (
  member_id uuid not null references league_members (id) on delete cascade,
  week      int not null check (week between 1 and 10),
  -- [{kind, target, usual, level}], with the usual and level as they were
  -- when it was saved: training during the week doesn't move the goalposts.
  goals     jsonb not null,
  starters  text[] not null default '{}' check (coalesce(array_ndims(starters), 1) = 1),
  source    text not null check (source in ('set', 'carried', 'auto')),
  -- Where the person was: the week's days, and when it locks, stay put even if
  -- they change time zone during it.
  time_zone text not null default 'UTC',
  saved_at  timestamptz not null default now(),
  primary key (member_id, week)
);

create table if not exists league_matchups (
  id          uuid primary key default gen_random_uuid(),
  league_id   uuid not null references leagues (id) on delete cascade,
  week        int not null,
  kind        text not null check (kind in ('regular', 'semi', 'final', 'third', 'consolation')),
  slot        int not null,
  home_member uuid not null references league_members (id) on delete cascade,
  -- Null: the league average, or in the playoffs a place in the next round.
  away_member uuid references league_members (id) on delete cascade,
  home_points numeric(6, 1),
  away_points numeric(6, 1),
  home_result text check (home_result in ('win', 'loss', 'tie')),
  away_result text check (away_result in ('win', 'loss', 'tie')),
  final       boolean not null default false,
  unique (league_id, week, slot)
);
create index if not exists league_matchups_home_idx on league_matchups (home_member);
create index if not exists league_matchups_away_idx on league_matchups (away_member);

-- Points once a week is final. A week off has no row.
create table if not exists league_scores (
  member_id uuid not null references league_members (id) on delete cascade,
  week      int not null,
  points    numeric(6, 1) not null,
  -- {goals, starters}, with the numbers behind them. Emptied when they leave.
  breakdown jsonb not null default '{}'::jsonb,
  primary key (member_id, week)
);

create table if not exists league_cheers (
  id          uuid primary key default gen_random_uuid(),
  league_id   uuid not null references leagues (id) on delete cascade,
  week        int not null,
  from_member uuid not null references league_members (id) on delete cascade,
  to_member   uuid not null references league_members (id) on delete cascade,
  phrase      text not null
              check (phrase in ('good_luck', 'bring_it', 'nice_work', 'too_close', 'respect', 'rematch')),
  created_at  timestamptz not null default now()
);
create index if not exists league_cheers_league_idx on league_cheers (league_id, week);
create index if not exists league_cheers_from_idx on league_cheers (from_member, week);
create index if not exists league_cheers_to_idx on league_cheers (to_member);

-- Wrong join codes, so codes can't be guessed. Kept for an hour.
create table if not exists league_code_misses (
  user_id   uuid not null references auth.users (id) on delete cascade,
  missed_at timestamptz not null default now()
);
create index if not exists league_code_misses_idx on league_code_misses (user_id, missed_at);

do $$
declare
  t text;
begin
  foreach t in array array[
    'leagues', 'league_members', 'league_invites', 'league_picks', 'league_queue', 'league_lineups',
    'league_matchups', 'league_scores', 'league_cheers', 'league_code_misses'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on table %I from public, anon, authenticated', t);
  end loop;
  -- Joining and setting goals need the same consent record as logging
  -- training does (0048). Leaving never does.
  foreach t in array array['league_members', 'league_lineups'] loop
    if not exists (select 1 from pg_trigger g where g.tgname = 'require_health_consent' and g.tgrelid = t::regclass) then
      execute format(
        'create trigger require_health_consent before insert on %I
           for each row execute function private.require_health_consent()', t);
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Time
-- ---------------------------------------------------------------------------

-- The only clock leagues read, so the tests can play a whole season.
create or replace function private.league_now()
returns timestamptz language sql stable set search_path = pg_catalog
as $$ select now() $$;

create or replace function private.league_tz(p_user uuid)
returns text language sql stable set search_path = public, pg_catalog
as $$ select coalesce((select p.time_zone from profiles p where p.user_id = p_user), 'UTC') $$;

create or replace function private.league_today(p_user uuid)
returns date language sql stable set search_path = public, pg_catalog
as $$ select (private.league_now() at time zone private.league_tz(p_user))::date $$;

create or replace function private.league_week_start(l leagues, p_week int)
returns date language sql immutable set search_path = pg_catalog
as $$ select l.start_date + (p_week - 1) * 7 $$;

-- The zone a week is counted in for someone: the one their lineup was made in,
-- so moving the phone's clock can't reopen a locked week.
create or replace function private.league_week_tz(m league_members, p_week int)
returns text language sql stable set search_path = public, pg_catalog
as $$
  select coalesce((select li.time_zone from league_lineups li where li.member_id = m.id and li.week = p_week),
                  private.league_tz(m.user_id))
$$;

-- When a week begins for someone: where the last one ended, so that nothing
-- done while changing time zones counts twice, or not at all.
create or replace function private.league_week_began(l leagues, m league_members, p_week int)
returns timestamptz language sql stable set search_path = public, pg_catalog
as $$
  select private.league_week_start(l, p_week)::timestamp at time zone private.league_week_tz(m, greatest(p_week - 1, 1))
$$;

-- A lineup locks as Monday ends, where the person is.
create or replace function private.league_locks_at(l leagues, m league_members, p_week int)
returns timestamptz language sql stable set search_path = public, pg_catalog
as $$ select (private.league_week_start(l, p_week) + 1)::timestamp at time zone private.league_week_tz(m, p_week) $$;

-- Tuesday noon UTC: the week is over everywhere by Monday noon, and a workout
-- logged with no signal gets another day to arrive.
create or replace function private.league_final_at(l leagues, p_week int)
returns timestamptz language sql immutable set search_path = public, pg_catalog
as $$ select ((private.league_week_start(l, p_week) + 8)::timestamp + interval '12 hours') at time zone 'UTC' $$;

create or replace function private.league_playoff_weeks(l leagues)
returns int language sql stable set search_path = public, pg_catalog
as $$
  select coalesce(l.playoff_weeks,
                  case when (select count(*) from league_members m where m.league_id = l.id and m.status = 'active') >= 4
                       then 2 else 1 end)
$$;

create or replace function private.league_total_weeks(l leagues)
returns int language sql stable set search_path = public, pg_catalog
as $$ select l.season_weeks + private.league_playoff_weeks(l) $$;

-- The week a person's own calendar is in: 0 before week 1, never past the last.
create or replace function private.league_current_week(l leagues, p_user uuid)
returns int language sql stable set search_path = public, pg_catalog
as $$
  select case when l.start_date is null then null
              else least(private.league_total_weeks(l),
                         greatest(0, floor((private.league_today(p_user) - l.start_date) / 7.0)::int + 1)) end
$$;

-- When a pick's clock runs out. The 8-hour clock stops from 11 PM to 7 AM
-- where the picker is; the 60-second one is for drafting together, and doesn't.
create or replace function private.league_pick_deadline(p_from timestamptz, p_seconds int, p_tz text)
returns timestamptz language plpgsql stable set search_path = pg_catalog
as $$
declare
  t         timestamp := p_from at time zone p_tz;
  remaining interval := make_interval(secs => p_seconds);
  night     timestamp;
begin
  if p_seconds < 3600 then
    return p_from + remaining;
  end if;
  loop
    if t::time >= time '23:00' then
      t := date_trunc('day', t) + interval '1 day 7 hours';
    elsif t::time < time '07:00' then
      t := date_trunc('day', t) + interval '7 hours';
    end if;
    night := date_trunc('day', t) + interval '23 hours';
    if t + remaining <= night then
      return (t + remaining) at time zone p_tz;
    end if;
    remaining := remaining - (night - t);
    t := night;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Names
-- ---------------------------------------------------------------------------

-- A league or team name, tidied and checked. Everyone in the league reads it,
-- so it can't pose as the app or carry the worst words. It's a small filter
-- on purpose, and it leaves alone words that are ordinary in another language
-- or a phrase ("en retard", "Maine Coons"); Report and the moderator's list
-- (rpc_admin_user_text) cover the rest.
create or replace function private.league_name(p_name text, p_what text)
returns text language plpgsql immutable set search_path = pg_catalog
as $$
declare
  n     text;
  plain text;
begin
  -- Control characters, and the ones that are invisible or turn text around.
  n := regexp_replace(coalesce(p_name, ''),
         '[\u0001-\u001f\u007f-\u009f\u034f\u115f\u1160\u180e\u200b\u200c\u200e\u200f\u2028-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0]', ' ', 'g');
  n := replace(n, U&'\00AD', '');
  n := btrim(regexp_replace(n, '\s+', ' ', 'g'));
  if char_length(n) < 2 or char_length(n) > 30 then
    raise exception '% names are 2 to 30 characters.', p_what;
  end if;
  if n !~ '[[:alnum:]]' then
    raise exception 'Use at least one letter or number in the % name.', lower(p_what);
  end if;

  -- To compare: no accents, nor the joiners and variation selectors that emoji
  -- are allowed to keep, digits and look-alike letters read as the letters they
  -- stand for, single spaces between words, and letters that were spaced out
  -- ("k k k") put back together.
  plain := regexp_replace(lower(normalize(n, NFKD)), '[\u0300-\u036f\u180b-\u180f\u200d\ufe00-\ufe0f\U000e0000-\U000e0fff]', '', 'g');
  plain := translate(plain,
    '013457@$!|' || U&'\0430\0435\043E\0440\0441\0443\0445\0456\0455\0501\03BF\03B1' || U&'\0410\0415\041E\0420\0421\0423\0425\0406\0405\0500\039F\0391',
    'oieastasii' || 'aeopcyxisdoa' || 'aeopcyxisdoa');
  plain := btrim(regexp_replace(plain, '[^a-z]+', ' ', 'g'));
  plain := regexp_replace(plain, '(\m[a-z]) (?=[a-z]\M)', '\1', 'g');

  if plain ~ '\m(rust ?strength|bluestem|admins?|administrators?|moderators?)\M'
     or plain ~ '\m(rust|app) (official|support|staff|team|mods?|help)\M'
     or plain ~ '\m(official|support|staff) (rust|app|support|staff)\M'
     or plain in ('support', 'official', 'staff', 'mod', 'mods')
  then
    raise exception 'That name could be mistaken for Rust Strength itself. Pick another one.';
  end if;
  if plain ~ '\m(fags?|spics|gooks?|wetbacks?|trann(y|ies)|retarded|kikes|rapists?|raping|nazis?|hitler|kkk|paedos?|pa?edophiles?|child porn)\M'
     or plain ~ '\mspic\M(?! and span)' or plain ~ '\mchinks?\M(?! in )' or plain ~ '(?<!maine )\mcoons?\M'
     or plain ~ '(?<!s)(nigg(er|a)|cunt)' or plain ~ '(faggot|sieg ?heil|heil hitler|kill (yo)?ur ?self)'
  then
    raise exception 'Pick another name. Everyone in the league will see it.';
  end if;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 4. What can be drafted
-- ---------------------------------------------------------------------------

-- An item's name, or null when it isn't something you can draft: only
-- exercises from the shared library (your own are private to you) and named
-- activity kinds.
create or replace function private.league_item_name(p_item text)
returns text language plpgsql stable set search_path = public, pg_catalog
as $$
begin
  if p_item ~ '^ex:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return (select e.name from exercises e where e.id = substr(p_item, 4)::uuid and e.user_id is null);
  elsif p_item ~ '^act:[a-z_]+$' and p_item <> 'act:other' then
    return (select case k::text when 'hiit' then 'HIIT' when 'crossfit' then 'CrossFit' when 'spin' then 'Spin Class'
                                else initcap(replace(k::text, '_', ' ')) end
              from unnest(enum_range(null::activity_kind)) k
             where k::text = substr(p_item, 5));
  end if;
  return null;
end $$;

-- How many sessions someone did each draftable thing in since a time.
create or replace function private.league_sessions(p_user uuid, p_since timestamptz)
returns table (item text, sessions int)
language sql stable rows 50 set search_path = public, pg_catalog
as $$
  select 'ex:' || s.exercise_id, count(distinct s.workout_id)::int
    from workouts w
    join sets s on s.workout_id = w.id and s.user_id = w.user_id and not s.is_warmup
    join exercises e on e.id = s.exercise_id and e.user_id is null
   where w.user_id = p_user and w.ended_at is not null and w.started_at >= p_since
   group by s.exercise_id
  union all
  select 'act:' || a.kind::text, count(*)::int
    from activities a
   where a.user_id = p_user and a.performed_at >= p_since and a.kind::text <> 'other'
   group by a.kind
$$;

-- ---------------------------------------------------------------------------
-- 5. Goals: what was done, what's usual, what a target can be
-- ---------------------------------------------------------------------------

-- A number someone's app sent, kept to what a person could do: the columns
-- take any amount, and one typo of a distance would otherwise overflow the sums
-- for the whole league. Anything past the cap, or not a number, counts as 0.
create or replace function private.league_sane(p_value double precision, p_most double precision)
returns numeric language sql immutable set search_path = pg_catalog
as $$ select case when p_value >= 0 and p_value <= p_most then p_value::numeric else 0 end $$;

-- What someone did between two of their own calendar days, or from p_began if
-- the first day started elsewhere. Imported workouts (0062) count toward the
-- usual but never toward points.
create or replace function private.league_actuals(p_user uuid, p_from date, p_to date, p_tz text, p_began timestamptz,
                                                  p_imported boolean)
returns table (workouts numeric, sets numeric, muscles numeric, cardio numeric, distance numeric, steps numeric,
               rest numeric, logged boolean)
language sql stable rows 1 set search_path = public, pg_catalog
as $$
  with span as (
    select p_tz as tz, (private.league_now() at time zone p_tz)::date as today,
           coalesce(p_began, p_from::timestamp at time zone p_tz) as t0,
           (p_to + 1)::timestamp at time zone p_tz as t1
  ),
  lifted as (
    select wo.id, (wo.started_at at time zone span.tz)::date as d
      from span
      join workouts wo on wo.user_id = p_user and wo.started_at >= span.t0 and wo.started_at < span.t1
     where wo.ended_at is not null and (p_imported or wo.import_source is null)
  ),
  worked as (
    select l.d, e.muscle_group as m
      from lifted l
      join sets st on st.workout_id = l.id and st.user_id = p_user and not st.is_warmup
      join exercises e on e.id = st.exercise_id
  ),
  moved as (
    select (ac.performed_at at time zone span.tz)::date as d, ac.duration_seconds as secs,
           case when ac.kind = 'run' and coalesce(ac.distance, 0) <= 1000000
                then private.league_sane(run_metres(ac), 1000000) else 0 end as metres
      from span
      join activities ac on ac.user_id = p_user and ac.performed_at >= span.t0 and ac.performed_at < span.t1
  ),
  rested as (
    select r.rest_date as d
      from span
      join rest_days r on r.user_id = p_user and r.rest_date between p_from and least(p_to, span.today)
     where not exists (select 1 from lifted l where l.d = r.rest_date)
       and not exists (select 1 from moved mv where mv.d = r.rest_date)
  )
  select
    (select count(distinct k.d) from worked k)::numeric,
    (select count(*) from worked)::numeric,
    (select count(*) from (select 1 from worked k group by k.m having count(*) >= 3) g)::numeric,
    floor(coalesce((select sum(mv.secs) from moved mv), 0) / 60.0)::numeric,
    floor(coalesce((select sum(mv.metres) from moved mv), 0))::numeric,
    coalesce((select sum(ds.steps) from daily_steps ds
                join profiles p on p.user_id = ds.user_id and p.share_steps
               where ds.user_id = p_user and ds.day between p_from and p_to), 0)::numeric,
    (select count(*) from rested)::numeric,
    exists (select 1 from lifted) or exists (select 1 from moved) or exists (select 1 from rested)
$$;

-- Each kind of goal: its order when the server fills a lineup, the usual
-- someone new starts from, the least a usual counts as, and the limits and
-- step of a target.
create or replace function private.league_goal_kinds()
returns table (kind text, pref int, fresh numeric, least_usual numeric, lowest numeric, highest numeric, step numeric)
language sql immutable rows 7 set search_path = pg_catalog
as $$
  values ('workouts', 1, 2::numeric, 1::numeric, 1::numeric, 6::numeric, 1::numeric),
         ('sets',     2, 20,     12,     5,      150,    1),
         ('cardio',   3, 60,     40,     20,     420,    5),
         ('distance', 4, 5000,   3000,   1000,   100000, 100),
         ('steps',    5, 35000,  21000,  14000,  140000, 1000),
         ('muscles',  6, 4,      3,      2,      10,     1),
         ('rest',     7, 1,      1,      1,      2,      1)
$$;

-- Someone's usual for each kind: the average of the last six full weeks
-- before p_monday, leaving out weeks with nothing logged, and never under 90%
-- of what it was when the season started, so nobody can coast before a season
-- and collect on "stretch" goals during it. Whole numbers, so the app can say
-- "your usual: 4 days". seen: they've done this kind in those weeks.
create or replace function private.league_usual(p_user uuid, p_monday date, p_start jsonb)
returns table (kind text, usual numeric, seen boolean)
language sql stable rows 7 set search_path = public, pg_catalog
as $$
  with zone as materialized (select private.league_tz(p_user) as tz),
  weeks as (
    select a.*
      from generate_series(1, 6) n
      cross join zone z
      cross join lateral private.league_actuals(p_user, p_monday - n * 7, p_monday - n * 7 + 6, z.tz, null, true) a
  ),
  averages as (
    select 'workouts' as kind, avg(w.workouts) filter (where w.logged) as v from weeks w
    union all select 'sets', avg(w.sets) filter (where w.logged) from weeks w
    union all select 'muscles', avg(w.muscles) filter (where w.logged) from weeks w
    union all select 'cardio', avg(w.cardio) filter (where w.logged) from weeks w
    union all select 'distance', avg(w.distance) filter (where w.logged) from weeks w
    union all select 'steps', avg(w.steps) filter (where w.steps > 0) from weeks w
    union all select 'rest', avg(w.rest) filter (where w.logged) from weeks w
  )
  select k.kind,
         round(greatest(
           case when coalesce(a.v, 0) = 0 then k.fresh else greatest(a.v, k.least_usual) end,
           0.9 * coalesce((p_start ->> k.kind)::numeric, 0))),
         coalesce(a.v, 0) > 0
    from private.league_goal_kinds() k
    join averages a on a.kind = k.kind
$$;

create or replace function private.league_level(p_kind text, p_target numeric, p_usual numeric)
returns text language sql immutable set search_path = pg_catalog
as $$
  select case when p_kind = 'rest' or p_usual <= 0 then 'steady'
              when p_target >= 1.25 * p_usual then 'stretch'
              when p_target >= 1.10 * p_usual then 'push'
              else 'steady' end
$$;

-- What a target can be, and the three ready-made ones. From 90% of the usual
-- to 150% of it (130% for running, where a big jump is how people get hurt),
-- inside the kind's own limits, and always with room for one step up.
create or replace function private.league_option(p_kind text, p_usual numeric)
returns table (lo numeric, hi numeric, steady numeric, push numeric, stretch numeric)
language sql immutable rows 1 set search_path = pg_catalog
as $$
  with k as (select * from private.league_goal_kinds() g where g.kind = p_kind),
  a as (
    select k.*,
           case when k.kind = 'rest' then k.lowest
                else least(k.highest, greatest(k.lowest, ceil(0.9 * p_usual / k.step) * k.step)) end as lo,
           floor((case when k.kind = 'distance' then 1.3 else 1.5 end) * p_usual / k.step) * k.step as top
      from k
  ),
  b as (
    select a.*,
           case when a.kind = 'rest' then a.highest
                else least(a.highest, greatest(a.top, a.lo + a.step)) end as hi,
           ceil(1.10 * p_usual / a.step) * a.step as at_push,
           ceil(1.25 * p_usual / a.step) * a.step as at_stretch
      from a
  )
  select b.lo, b.hi,
         least(b.hi, greatest(b.lo, round(p_usual / b.step) * b.step)),
         case when b.kind <> 'rest' and b.at_push < b.at_stretch and b.at_push between b.lo and b.hi then b.at_push end,
         case when b.kind <> 'rest' and b.at_stretch between b.lo and b.hi then b.at_stretch end
    from b
$$;

-- ---------------------------------------------------------------------------
-- 6. Lineups
-- ---------------------------------------------------------------------------

-- The Monday a lineup's usual is worked out from: the week's own, or this
-- week's for a lineup set ahead of time, so an unfinished week never counts.
create or replace function private.league_usual_monday(l leagues, p_week int, p_user uuid)
returns date language sql stable set search_path = public, pg_catalog
as $$
  select least(private.league_week_start(l, p_week), date_trunc('week', private.league_today(p_user)::timestamp)::date)
$$;

create or replace function private.league_shares_steps(p_user uuid)
returns boolean language sql stable set search_path = public, pg_catalog
as $$ select coalesce((select p.share_steps from profiles p where p.user_id = p_user), false) $$;

create or replace function private.league_roster(p_member uuid)
returns table (item text, name text, ord int)
language sql stable rows 6 set search_path = public, pg_catalog
as $$
  select pk.item, private.league_item_name(pk.item),
         row_number() over (order by pk.pick_number nulls last, pk.created_at, pk.item)::int
    from league_picks pk
   where pk.member_id = p_member and pk.dropped_week is null
     -- One the library no longer has can't be scored.
     and private.league_item_name(pk.item) is not null
$$;

-- The lineup a week starts with when nobody has set one: last week's, moved
-- inside this week's limits, or else one at their usual from what they do.
create or replace function private.league_propose_lineup(l leagues, m league_members, p_week int)
returns jsonb language plpgsql stable set search_path = public, pg_catalog
as $$
declare
  before   league_lineups;
  goals    jsonb := '[]'::jsonb;
  chosen   text[] := '{}';
  starters text[];
  r        record;
  o        record;
  t        numeric;
begin
  select * into before from league_lineups x where x.member_id = m.id and x.week < p_week order by x.week desc limit 1;
  for r in
    select u.kind, u.usual, (g.value ->> 'target')::numeric as target
      from private.league_usual(m.user_id, private.league_usual_monday(l, p_week, m.user_id), m.start_usual) u
      join private.league_goal_kinds() k on k.kind = u.kind
      left join jsonb_array_elements(coalesce(before.goals, '[]'::jsonb)) with ordinality g(value, n)
             on g.value ->> 'kind' = u.kind
     where u.kind <> 'steps' or private.league_shares_steps(m.user_id)
     order by g.n nulls last, u.seen desc, k.pref
     limit 4
  loop
    select * into o from private.league_option(r.kind, r.usual);
    t := case when r.target is null then o.steady else least(o.hi, greatest(o.lo, r.target)) end;
    goals := goals || jsonb_build_object('kind', r.kind, 'target', t, 'usual', r.usual,
                                         'level', private.league_level(r.kind, t, r.usual));
    chosen := chosen || r.kind;
  end loop;

  select coalesce(array_agg(x.item order by x.n), '{}') into starters
    from (
      select ro.item, row_number() over (
               order by array_position(coalesce(before.starters, '{}'), ro.item) nulls last,
                        coalesce(s.sessions, 0) desc, ro.ord) as n
        from private.league_roster(m.id) ro
        left join private.league_sessions(m.user_id, private.league_now() - interval '84 days') s on s.item = ro.item
    ) x
   where x.n <= 3;

  return jsonb_build_object('goals', goals, 'starters', to_jsonb(starters),
                            'source', case when before.member_id is null then 'auto' else 'carried' end);
end $$;

-- Gives everyone whose week has begun a lineup, if they haven't set one. If
-- something in one person's history can't be worked out, they get the starting
-- numbers instead: one person's data must never hold up the whole league.
create or replace function private.league_ensure_lineups(l leagues, p_week int)
returns void language plpgsql set search_path = public, pg_catalog
as $$
declare
  m league_members;
  x jsonb;
begin
  for m in
    select * from league_members mm
     where mm.league_id = l.id and mm.status = 'active' and mm.user_id is not null
       and private.league_today(mm.user_id) >= private.league_week_start(l, p_week)
       and not exists (select 1 from league_lineups li where li.member_id = mm.id and li.week = p_week)
     order by mm.id
  loop
    begin
      x := private.league_propose_lineup(l, m, p_week);
    exception when others then
      raise warning 'league member % got a plain lineup: %', m.id, sqlerrm;
      x := (select jsonb_build_object('source', 'auto', 'starters', '[]'::jsonb, 'goals', jsonb_agg(
                     jsonb_build_object('kind', k.kind, 'target', k.fresh, 'usual', k.fresh, 'level', 'steady') order by k.pref))
              from private.league_goal_kinds() k where k.kind in ('workouts', 'sets', 'muscles', 'rest'));
    end;
    insert into league_lineups (member_id, week, goals, starters, source, time_zone, saved_at)
    values (m.id, p_week, x -> 'goals', array(select jsonb_array_elements_text(x -> 'starters')), x ->> 'source',
            private.league_tz(m.user_id), private.league_now())
    on conflict do nothing;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Points
-- ---------------------------------------------------------------------------

-- Whether someone beat their own record on an exercise in a week. The same
-- records the feed and the workout summary count (a heavier weight or a better
-- estimated max), with two differences: a hold counts by its length, and a
-- bodyweight or assisted set is judged with a stand-in body weight, so that
-- gaining weight is never a record. A first time isn't a record. Imported
-- workouts count as history, never as the new record.
create or replace function private.league_beat_record(p_user uuid, p_exercise uuid, p_from timestamptz, p_to timestamptz)
returns boolean language sql stable set search_path = public, pg_catalog
as $$
  with ex as (select e.load_type::text as load_type from exercises e where e.id = p_exercise),
  body as (select case p.unit when 'kg' then 75 else 165 end as w from profiles p where p.user_id = p_user),
  sets_done as (
    select wo.started_at >= p_from and wo.import_source is null as new,
           ex.load_type,
           ex.load_type in ('bodyweight', 'assisted') or st.is_bodyweight as own_weight,
           greatest(0, body.w + private.league_sane(st.added_weight, 5000) - private.league_sane(st.assist_weight, 5000)) as moved,
           least(st.reps, 100) as reps, coalesce(st.duration_seconds, 0) as seconds,
           private.league_sane(st.weight, 5000) as weight, private.league_sane(st.e1rm, 10000) as e1rm
      from ex
      cross join body
      join sets st on st.user_id = p_user and st.exercise_id = p_exercise and not st.is_warmup
      join workouts wo on wo.id = st.workout_id and wo.ended_at is not null and wo.started_at < p_to
  ),
  done as (
    select x.new,
           case when x.load_type = 'timed' then x.seconds when x.own_weight then x.moved else x.weight end as load,
           case when x.load_type = 'timed' then 0 when x.own_weight then x.moved * (1 + x.reps / 30.0) else x.e1rm end as best
      from sets_done x
  )
  select coalesce(
    (select max(d.load) filter (where d.new) > max(d.load) filter (where not d.new)
         or max(d.best) filter (where d.new) > max(d.best) filter (where not d.new)
       from done d), false)
$$;

-- One team's week: {points, goals, starters}, with the numbers behind them.
create or replace function private.league_work_out_score(l leagues, m league_members, p_week int)
returns jsonb language plpgsql stable set search_path = public, pg_catalog
as $$
declare
  li      league_lineups;
  d0      date := private.league_week_start(l, p_week);
  tz      text := private.league_week_tz(m, p_week);
  t0      timestamptz := private.league_week_began(l, m, p_week);
  t1      timestamptz := (private.league_week_start(l, p_week) + 7)::timestamp at time zone private.league_week_tz(m, p_week);
  done    jsonb;
  goals   jsonb := '[]'::jsonb;
  starts  jsonb := '[]'::jsonb;
  total   numeric := 0;
  g       jsonb;
  item    text;
  target  numeric;
  actual  numeric;
  bonus   numeric;
  pts     numeric;
  extra   boolean;
begin
  select * into li from league_lineups x where x.member_id = m.id and x.week = p_week;
  if li.member_id is null or m.user_id is null then
    return jsonb_build_object('points', 0, 'goals', goals, 'starters', starts);
  end if;
  select to_jsonb(a) into done from private.league_actuals(m.user_id, d0, d0 + 6, tz, t0, false) a;

  for g in select value from jsonb_array_elements(li.goals) loop
    target := (g ->> 'target')::numeric;
    actual := coalesce((done ->> (g ->> 'kind'))::numeric, 0);
    bonus := case g ->> 'level' when 'stretch' then 11 when 'push' then 8 else 5 end;
    -- Multiplied before dividing, as goalPoints in src/domain/leagues/goals.ts does.
    pts := round(15 * least(actual, target) / target, 1) + case when actual >= target then bonus else 0 end;
    total := total + pts;
    goals := goals || jsonb_build_object(
      'kind', g ->> 'kind', 'level', g ->> 'level',
      'percent', floor(100 * least(actual, target) / target)::int,
      'met', actual >= target, 'points', pts, 'max_points', 15 + bonus,
      'target', target, 'usual', (g ->> 'usual')::numeric, 'actual', actual);
  end loop;

  foreach item in array li.starters loop
    if item like 'ex:%' then
      select count(*) into actual
        from workouts wo
        join sets st on st.workout_id = wo.id and st.user_id = wo.user_id and not st.is_warmup
       where wo.user_id = m.user_id and wo.ended_at is not null and wo.import_source is null
         and wo.started_at >= t0 and wo.started_at < t1
         and st.exercise_id = substr(item, 4)::uuid;
      extra := actual > 0 and private.league_beat_record(m.user_id, substr(item, 4)::uuid, t0, t1);
      pts := 2 * least(actual, 3) + case when extra then 4 else 0 end;
    else
      select coalesce(floor(sum(x.secs) / 60.0), 0), count(*) filter (where x.secs >= 600) >= 2 into actual, extra
        from (select sum(ac.duration_seconds) as secs
                from activities ac
               where ac.user_id = m.user_id and ac.kind::text = substr(item, 5)
                 and ac.performed_at >= t0 and ac.performed_at < t1
               group by (ac.performed_at at time zone tz)::date) x;
      pts := 3 * least(floor(actual / 10), 2) + case when extra then 4 else 0 end;
    end if;
    total := total + pts;
    starts := starts || jsonb_build_object('item', item, 'name', coalesce(private.league_item_name(item), 'Exercise'),
                                           'points', pts, 'bonus', extra, 'actual', actual);
  end loop;
  return jsonb_build_object('points', total, 'goals', goals, 'starters', starts);
end $$;

-- The same, and no points rather than an error when something in one person's
-- training can't be worked out: the others' week goes on.
create or replace function private.league_score(l leagues, m league_members, p_week int)
returns jsonb language plpgsql stable set search_path = public, pg_catalog
as $$
begin
  return private.league_work_out_score(l, m, p_week);
exception when others then
  raise warning 'league member % could not be scored: %', m.id, sqlerrm;
  return '{"points": 0, "goals": [], "starters": []}'::jsonb;
end $$;

-- A score as everyone else in the league sees it: how far along, never how much.
create or replace function private.league_public_score(p_score jsonb)
returns jsonb language sql immutable set search_path = pg_catalog
as $$
  select p_score || jsonb_build_object(
    'goals', (select coalesce(jsonb_agg(g - 'target' - 'usual' - 'actual' order by n), '[]'::jsonb)
                from jsonb_array_elements(coalesce(p_score -> 'goals', '[]'::jsonb)) with ordinality x(g, n)),
    'starters', (select coalesce(jsonb_agg(s - 'actual' order by n), '[]'::jsonb)
                   from jsonb_array_elements(coalesce(p_score -> 'starters', '[]'::jsonb)) with ordinality x(s, n)))
$$;

create or replace function private.league_standings(p_league uuid)
returns table (member_id uuid, rank int, wins int, losses int, ties int, points numeric)
language sql stable rows 8 set search_path = public, pg_catalog
as $$
  with games as (
    select mu.home_member as mid, mu.home_result as res from league_matchups mu
     where mu.league_id = p_league and mu.kind = 'regular' and mu.final
    union all
    select mu.away_member, mu.away_result from league_matchups mu
     where mu.league_id = p_league and mu.kind = 'regular' and mu.final and mu.away_member is not null
  ),
  tally as (
    select m.id, m.joined_at, m.status = 'left' and m.final_rank is null as gone,
           count(*) filter (where g.res = 'win')::int as w,
           count(*) filter (where g.res = 'loss')::int as l,
           count(*) filter (where g.res = 'tie')::int as t,
           coalesce((select sum(s.points) from league_scores s
                       join leagues lg on lg.id = p_league
                      where s.member_id = m.id and s.week <= lg.season_weeks), 0) as pts
      from league_members m
      left join games g on g.mid = m.id
     where m.league_id = p_league and m.draft_position is not null
     group by m.id
  )
  select x.id,
         row_number() over (order by x.gone, (x.w + 0.5 * x.t) / nullif(x.w + x.l + x.t, 0) desc nulls last,
                                     x.pts desc, x.joined_at, x.id)::int,
         x.w, x.l, x.t, x.pts
    from tally x
$$;

-- ---------------------------------------------------------------------------
-- 8. Schedule, final scores, playoffs
-- ---------------------------------------------------------------------------

-- Round robin by the circle method, over again when the season is longer than
-- one round. With an odd number of teams, the one left over plays the average.
create or replace function private.league_make_schedule(l leagues)
returns void language plpgsql set search_path = public, pg_catalog
as $$
declare
  ids  uuid[];
  n    int;
  ring uuid[];
  a    uuid;
  b    uuid;
  slot int;
begin
  select array_agg(m.id order by m.draft_position) into ids
    from league_members m where m.league_id = l.id and m.status = 'active';
  if cardinality(ids) % 2 = 1 then
    ids := ids || null::uuid;
  end if;
  n := cardinality(ids);
  for w in 1..l.season_weeks loop
    -- The first stays put and the others move round one place a week.
    ring := array[ids[1]];
    for i in 0..n - 2 loop
      ring := ring || ids[2 + (i + w - 1) % (n - 1)];
    end loop;
    slot := 0;
    for i in 1..n / 2 loop
      a := ring[i];
      b := ring[n + 1 - i];
      if a is null then
        a := b;
        b := null;
      end if;
      slot := slot + 1;
      insert into league_matchups (league_id, week, kind, slot, home_member, away_member)
      values (l.id, w, 'regular', slot, a, b);
    end loop;
  end loop;
end $$;

-- Pairs up the teams that are out of the running, for a game that doesn't
-- change the standings. p_shift moves the pairs on by one for a second week.
create or replace function private.league_consolation(p_league uuid, p_week int, p_ids uuid[], p_shift int)
returns void language plpgsql set search_path = public, pg_catalog
as $$
declare
  n int := coalesce(cardinality(p_ids), 0);
begin
  for i in 1..(n + 1) / 2 loop
    insert into league_matchups (league_id, week, kind, slot, home_member, away_member)
    values (p_league, p_week, 'consolation', 2 + i,
            p_ids[1 + (2 * i - 2 + p_shift) % n],
            case when 2 * i <= n then p_ids[1 + (2 * i - 1 + p_shift) % n] end);
  end loop;
end $$;

-- After the regular season, or after the semifinals: the games of the next week.
create or replace function private.league_next_round(l leagues, p_week int)
returns void language plpgsql set search_path = public, pg_catalog
as $$
declare
  seeds   uuid[];
  winners uuid[];
  losers  uuid[];
  nextw   int := p_week + 1;
begin
  -- Whoever is still here, best first.
  select coalesce(array_agg(s.member_id order by s.rank), '{}') into seeds
    from private.league_standings(l.id) s
    join league_members m on m.id = s.member_id and m.status = 'active';

  if p_week = l.season_weeks and l.playoff_weeks = 2 then
    if cardinality(seeds) >= 1 then
      insert into league_matchups (league_id, week, kind, slot, home_member, away_member)
      values (l.id, nextw, 'semi', 1, seeds[1], seeds[4]);
    end if;
    if cardinality(seeds) >= 2 then
      insert into league_matchups (league_id, week, kind, slot, home_member, away_member)
      values (l.id, nextw, 'semi', 2, seeds[2], seeds[3]);
    end if;
    perform private.league_consolation(l.id, nextw, seeds[5:], 0);
  elsif p_week = l.season_weeks then
    insert into league_matchups (league_id, week, kind, slot, home_member, away_member)
    values (l.id, nextw, 'final', 1, seeds[1], seeds[2]);
    perform private.league_consolation(l.id, nextw, seeds[3:], 0);
  else
    -- A semifinal's winner and loser, leaving out anyone who has gone since.
    select coalesce(array_agg(x.mid order by array_position(seeds, x.mid)) filter (where x.res = 'win'), '{}'),
           coalesce(array_agg(x.mid order by array_position(seeds, x.mid)) filter (where x.res = 'loss'), '{}')
      into winners, losers
      from (select mu.home_member as mid, mu.home_result as res from league_matchups mu
             where mu.league_id = l.id and mu.week = p_week and mu.kind = 'semi'
            union all
            select mu.away_member, mu.away_result from league_matchups mu
             where mu.league_id = l.id and mu.week = p_week and mu.kind = 'semi') x
     where x.mid = any (seeds);
    -- Both finalists gone: the best of the rest play for it.
    if cardinality(winners) = 0 then
      winners := losers;
      losers := '{}';
    end if;
    if cardinality(winners) = 0 then
      winners := seeds[1:2];
    end if;
    if cardinality(winners) >= 1 then
      insert into league_matchups (league_id, week, kind, slot, home_member, away_member)
      values (l.id, nextw, 'final', 1, winners[1], winners[2]);
    end if;
    if cardinality(losers) >= 1 then
      insert into league_matchups (league_id, week, kind, slot, home_member, away_member)
      values (l.id, nextw, 'third', 2, losers[1], losers[2]);
    end if;
    perform private.league_consolation(l.id, nextw,
      array(select x from unnest(seeds) with ordinality u(x, n)
             where x <> all (winners) and x <> all (losers) order by n), 1);
  end if;
end $$;

-- Whether a team plays in a week: it hasn't left, and isn't on its week off.
create or replace function private.league_plays(p_member uuid, p_week int)
returns boolean language sql stable set search_path = public, pg_catalog
as $$
  select coalesce((select m.status = 'active' and m.week_off is distinct from p_week
                     from league_members m where m.id = p_member), false)
$$;

-- The average of the week's other teams. Null when there are none.
create or replace function private.league_average(p_league uuid, p_week int, p_except uuid)
returns numeric language sql stable set search_path = public, pg_catalog
as $$
  select round(avg(s.points), 1)
    from league_scores s
    join league_members m on m.id = s.member_id
   where m.league_id = p_league and s.week = p_week and m.id <> p_except
     and m.status = 'active' and m.week_off is distinct from p_week
$$;

create or replace function private.league_finish(p_league uuid)
returns void language plpgsql set search_path = public, pg_catalog
as $$
begin
  update league_members m
     set final_rank = r.place
    from (
      select s.member_id,
             row_number() over (order by coalesce(g.place, 5), s.rank)::int as place
        from private.league_standings(p_league) s
        join league_members mm on mm.id = s.member_id and mm.status = 'active'
        left join lateral (
          select case when mu.kind = 'final' then 1 else 3 end
                 + case when (case when mu.home_member = s.member_id then mu.home_result else mu.away_result end) = 'win'
                        then 0 else 1 end as place
            from league_matchups mu
           where mu.league_id = p_league and mu.kind in ('final', 'third')
             and s.member_id in (mu.home_member, mu.away_member)
           limit 1
        ) g on true
    ) r
   where m.id = r.member_id;
  update leagues set status = 'finished', finished_at = private.league_now() where id = p_league;
end $$;

-- Settles a week: everyone's points, then every game's result.
create or replace function private.league_finalize_week(l leagues, p_week int)
returns void language plpgsql set search_path = public, pg_catalog
as $$
declare
  g        league_matchups;
  playoff  boolean;
  home_in  boolean;
  away_in  boolean;
  hp       numeric;
  ap       numeric;
  hr       text;
  ar       text;
begin
  insert into league_scores (member_id, week, points, breakdown)
  select m.id, p_week, (x.s ->> 'points')::numeric, x.s - 'points'
    from league_members m
    cross join lateral (select private.league_score(l, m, p_week) as s) x
   where m.league_id = l.id and m.status = 'active' and m.week_off is distinct from p_week
  on conflict do nothing;

  for g in select * from league_matchups mu where mu.league_id = l.id and mu.week = p_week and not mu.final order by mu.slot
  loop
    playoff := g.kind in ('semi', 'final', 'third');
    home_in := private.league_plays(g.home_member, p_week);
    away_in := g.away_member is not null and private.league_plays(g.away_member, p_week);
    hp := (select s.points from league_scores s where s.member_id = g.home_member and s.week = p_week);
    ap := (select s.points from league_scores s where s.member_id = g.away_member and s.week = p_week);
    hr := null;
    ar := null;
    if home_in and away_in then
      hr := case when hp > ap then 'win' when hp < ap then 'loss' when playoff then 'win' else 'tie' end;
      ar := case hr when 'win' then 'loss' when 'loss' then 'win' else 'tie' end;
    elsif home_in then
      if playoff then
        hr := 'win';
      else
        ap := private.league_average(l.id, p_week, g.home_member);
        hr := case when ap is null then null when hp > ap then 'win' when hp < ap then 'loss' else 'tie' end;
        -- The average stands in for a missing opponent, but it isn't their score.
        if g.away_member is not null then
          ap := null;
        end if;
      end if;
    elsif away_in then
      if playoff then
        ar := 'win';
      else
        hp := private.league_average(l.id, p_week, g.away_member);
        ar := case when hp is null then null when ap > hp then 'win' when ap < hp then 'loss' else 'tie' end;
        hp := null;
      end if;
    end if;
    update league_matchups
       set home_points = hp, away_points = ap, home_result = hr, away_result = ar, final = true
     where id = g.id;
  end loop;

  if p_week >= private.league_total_weeks(l) then
    perform private.league_finish(l.id);
  elsif p_week >= l.season_weeks then
    perform private.league_next_round(l, p_week);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 9. The draft
-- ---------------------------------------------------------------------------

create or replace function private.league_teams_drafting(p_league uuid)
returns int language sql stable set search_path = public, pg_catalog
as $$ select count(*)::int from league_members m where m.league_id = p_league and m.draft_position is not null $$;

-- Whose pick it is: down the order in odd rounds, back up it in even ones.
create or replace function private.league_on_clock(l leagues)
returns league_members language sql stable set search_path = public, pg_catalog
as $$
  select m.*
    from league_members m
    cross join (select private.league_teams_drafting(l.id) as n) t
   where m.league_id = l.id and t.n > 0
     and m.draft_position = case when ((l.current_pick - 1) / t.n) % 2 = 0
                                 then (l.current_pick - 1) % t.n + 1
                                 else t.n - (l.current_pick - 1) % t.n end
$$;

-- What the server picks for someone: their queue first, then what they've
-- trained most lately, then lifts most people do, then anything left.
create or replace function private.league_best_item(p_league uuid, m league_members)
returns text language sql stable set search_path = public, pg_catalog
as $$
  with wanted as (
    select q.item, 1 as src, q.rank as ord, ''::text as name from league_queue q where q.member_id = m.id
    union all
    select s.item, 2, -s.sessions, '' from private.league_sessions(m.user_id, private.league_now() - interval '84 days') s
    union all
    select 'ex:' || e.id, 3, coalesce(array_position(array[
             'Barbell Back Squat', 'Barbell Bench Press', 'Conventional Deadlift', 'Lat Pulldown', 'Overhead Press', 'Leg Press',
             'Bent-Over Barbell Row', 'Dumbbell Bench Press', 'Pull-Up', 'Romanian Deadlift', 'Seated Cable Row',
             'Push-Up', 'Leg Extension', 'Seated Leg Curl', 'Dumbbell Curl', 'Lateral Raise', 'Hip Thrust', 'Plank',
             'Seated Dumbbell Shoulder Press', 'Triceps Pushdown', 'Standing Calf Raise', 'Face Pull'
           ], e.name), 1000), e.name
      from exercises e where e.user_id is null
  )
  -- Sorted first, so the slower name check runs on the one or two at the top.
  select x.item from (
    select w.item from wanted w
     where not exists (select 1 from league_picks pk
                        where pk.league_id = p_league and pk.item = w.item and pk.dropped_week is null)
     order by w.src, w.ord, w.name, w.item
     offset 0) x
   where private.league_item_name(x.item) is not null
   limit 1
$$;

-- Records a pick and starts the next one's clock.
create or replace function private.league_make_pick(l leagues, m league_members, p_item text, p_auto boolean)
returns void language plpgsql set search_path = public, pg_catalog
as $$
declare
  nxt leagues := l;
  who league_members;
begin
  if p_item is not null then
    insert into league_picks (league_id, member_id, item, pick_number, auto)
    values (l.id, m.id, p_item, l.current_pick, p_auto);
  end if;
  nxt.current_pick := l.current_pick + 1;
  who := private.league_on_clock(nxt);
  update leagues
     set current_pick = nxt.current_pick,
         pick_deadline = case when l.pick_seconds > 0 then
           private.league_pick_deadline(private.league_now(), l.pick_seconds, private.league_tz(who.user_id)) end
   where id = l.id;
end $$;

-- The draft is over: the season starts the next Monday, counted from where
-- it's latest, so nobody's Monday has already begun.
create or replace function private.league_start_season(p_league uuid)
returns void language plpgsql set search_path = public, pg_catalog
as $$
declare
  l     leagues;
  m     league_members;
  today date;
begin
  select max(private.league_today(x.user_id)) into today
    from league_members x where x.league_id = p_league and x.status = 'active' and x.user_id is not null;
  update leagues
     set status = 'active', current_pick = null, pick_deadline = null, draft_paused_at = null,
         start_date = date_trunc('week', today::timestamp)::date + 7
   where id = p_league
  returning * into l;
  for m in select * from league_members x where x.league_id = p_league and x.status = 'active' and x.user_id is not null order by x.id
  loop
    begin
      update league_members x
         set start_usual = (select jsonb_object_agg(u.kind, u.usual) from private.league_usual(
               m.user_id, date_trunc('week', private.league_today(m.user_id)::timestamp)::date, null) u)
       where x.id = m.id;
    exception when others then
      raise warning 'league member % starts without a usual: %', m.id, sqlerrm;
    end;
  end loop;
  delete from league_queue q using league_members x where x.id = q.member_id and x.league_id = p_league;
  perform private.league_make_schedule(l);
end $$;

-- ---------------------------------------------------------------------------
-- 10. Moving a league on
-- ---------------------------------------------------------------------------

create or replace function private.league_first_open_week(p_league uuid)
returns int language sql stable set search_path = public, pg_catalog
as $$ select min(mu.week) from league_matchups mu where mu.league_id = p_league and not mu.final $$;

-- Whether anything is waiting to happen. Cheap, and takes no lock: most reads
-- stop here.
create or replace function private.league_due(l leagues)
returns boolean language plpgsql stable set search_path = public, pg_catalog
as $$
declare
  who  league_members;
  t    timestamptz := private.league_now();
  w    int;
begin
  if l.status = 'drafting' then
    if l.draft_paused_at is not null then
      return l.draft_paused_at < t - interval '3 days';
    end if;
    who := private.league_on_clock(l);
    return who.id is null or who.status = 'left' or who.autopilot or l.pick_seconds = 0 or l.pick_deadline <= t
        or l.current_pick > l.draft_rounds * private.league_teams_drafting(l.id);
  elsif l.status = 'active' then
    w := private.league_first_open_week(l.id);
    if w is null or private.league_final_at(l, w) <= t then
      return true;
    end if;
    -- A lineup to make, for someone whose week has begun. Two weeks overlap
    -- between Monday and Tuesday noon.
    return exists (
      select 1 from league_members m
        cross join generate_series(w, least(w + 1, private.league_total_weeks(l))) g(week)
       where m.league_id = l.id and m.status = 'active' and m.user_id is not null
         and private.league_today(m.user_id) >= private.league_week_start(l, g.week)
         and not exists (select 1 from league_lineups li where li.member_id = m.id and li.week = g.week));
  end if;
  return false;
end $$;

create or replace function private.league_advance(p_league uuid)
returns void language plpgsql set search_path = public, pg_catalog
as $$
declare
  l   leagues;
  who league_members;
  w   int;
begin
  select * into l from leagues where id = p_league;
  if l.id is null or not private.league_due(l) then
    return;
  end if;
  select * into l from leagues where id = p_league for update;

  while l.status = 'drafting' loop
    if l.draft_paused_at is not null then
      -- Whoever paused it went quiet for three days: the draft carries on.
      exit when l.draft_paused_at >= private.league_now() - interval '3 days';
      who := private.league_on_clock(l);
      update leagues
         set draft_paused_at = null,
             pick_deadline = private.league_pick_deadline(private.league_now(), l.pick_seconds, private.league_tz(who.user_id))
       where id = l.id;
    elsif l.current_pick > l.draft_rounds * private.league_teams_drafting(l.id) then
      perform private.league_start_season(l.id);
    else
      who := private.league_on_clock(l);
      if who.status = 'left' then
        perform private.league_make_pick(l, who, null, true);
      elsif who.autopilot or l.pick_seconds = 0 or l.pick_deadline <= private.league_now() then
        if not who.autopilot and l.pick_seconds > 0 then
          update league_members
             set missed_picks = missed_picks + 1, autopilot = missed_picks + 1 >= 2
           where id = who.id;
        end if;
        perform private.league_make_pick(l, who, private.league_best_item(l.id, who), true);
      else
        exit;
      end if;
    end if;
    select * into l from leagues where id = p_league;
  end loop;

  while l.status = 'active' loop
    w := private.league_first_open_week(l.id);
    if w is null then
      -- Everyone in the last games left.
      perform private.league_finish(l.id);
      exit;
    end if;
    perform private.league_ensure_lineups(l, w);
    if private.league_final_at(l, w) > private.league_now() then
      if w < private.league_total_weeks(l) then
        perform private.league_ensure_lineups(l, w + 1);
      end if;
      exit;
    end if;
    perform private.league_finalize_week(l, w);
    select * into l from leagues where id = p_league;
  end loop;
end $$;

-- For pg_cron: the leagues nobody has open. One transaction for each league,
-- so nobody waits on more than their own (every league settles its week at the
-- same minute), and one that fails doesn't hold up the others. No "set
-- search_path" here: a procedure with one can't commit, so names are spelled out.
create or replace procedure private.leagues_tick()
language plpgsql
as $$
declare
  one uuid;
begin
  delete from public.league_code_misses where missed_at < now() - interval '1 hour';
  -- Leagues that never started: nobody is waiting on them after two months.
  delete from public.leagues where status = 'forming' and created_at < private.league_now() - interval '60 days';
  commit;
  for one in select l.id from public.leagues l where l.status in ('drafting', 'active') order by l.id loop
    begin
      perform private.league_advance(one);
    exception when others then
      raise warning 'league % could not move on: %', one, sqlerrm;
    end;
    commit;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 11. Leaving
-- ---------------------------------------------------------------------------

create or replace function private.league_member_leaves(p_member uuid)
returns void language plpgsql set search_path = public, pg_catalog
as $$
declare
  m league_members;
  l leagues;
begin
  -- Anything already due is settled while their training is still there to
  -- count. Leaving works whatever this does.
  begin
    perform private.league_advance(x.league_id) from league_members x where x.id = p_member and x.user_id is not null;
  exception when others then
    raise warning 'the league of member % could not move on: %', p_member, sqlerrm;
  end;
  -- The league first, then the member: someone else may have left, and handed
  -- them the league, while this was waiting.
  select x.* into l from leagues x where x.id = (select y.league_id from league_members y where y.id = p_member) for update;
  select * into m from league_members where id = p_member;
  if m.id is null or m.status = 'left' then
    return;
  end if;

  if l.status = 'forming' then
    delete from league_members where id = m.id;
  else
    update league_members
       set status = 'left', user_id = null, team_name = 'Former member', is_commissioner = false, autopilot = false,
           start_usual = null, left_at = private.league_now()
     where id = m.id;
    delete from league_queue where member_id = m.id;
    delete from league_lineups where member_id = m.id;
    delete from league_picks where member_id = m.id;
    delete from league_cheers where m.id in (from_member, to_member);
    update league_scores set breakdown = '{}'::jsonb where member_id = m.id;
  end if;
  -- The invites they sent go with them.
  delete from league_invites where league_id = l.id and invited_by = m.user_id;

  if not exists (select 1 from league_members x where x.league_id = l.id and x.status = 'active') then
    delete from leagues where id = l.id;
    return;
  end if;
  if not exists (select 1 from league_members x where x.league_id = l.id and x.status = 'active' and x.is_commissioner) then
    update league_members set is_commissioner = true
     where id = (select x.id from league_members x where x.league_id = l.id and x.status = 'active'
                  order by x.joined_at, x.id limit 1);
  end if;
  if l.status in ('drafting', 'active')
     and (select count(*) from league_members x where x.league_id = l.id and x.status = 'active') < 2 then
    if l.status = 'active' and private.league_first_open_week(l.id) > l.season_weeks then
      -- In the playoffs, whoever is left has won.
      delete from league_matchups where league_id = l.id and not final;
      perform private.league_finish(l.id);
      return;
    end if;
    update leagues
       set status = 'cancelled', finished_at = private.league_now(), current_pick = null, pick_deadline = null,
           draft_paused_at = null
     where id = l.id;
  end if;
end $$;

-- Deleting the account empties user_id (the foreign key), which leaves the
-- league too. The app's own way of deleting an account leaves them first (see
-- rpc_delete_my_account below); this is for one deleted from the dashboard.
create or replace function private.league_member_gone()
returns trigger language plpgsql security definer set search_path = public, pg_catalog
as $$
begin
  perform private.league_member_leaves(new.id);
  return null;
end $$;

do $$
begin
  if not exists (select 1 from pg_trigger g where g.tgname = 'league_member_gone' and g.tgrelid = 'league_members'::regclass) then
    create trigger league_member_gone after update of user_id on league_members
      for each row when (old.user_id is not null and new.user_id is null and new.status = 'active')
      execute function private.league_member_gone();
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 12. What the app reads
-- ---------------------------------------------------------------------------

-- The caller's place in a league. Every rpc_* below starts here.
create or replace function private.league_me(p_league uuid)
returns league_members language plpgsql stable set search_path = public, pg_catalog
as $$
declare
  m league_members;
begin
  if auth.uid() is null then
    raise exception 'Sign in to see your leagues.';
  end if;
  select * into m from league_members x
   where x.league_id = p_league and x.user_id = auth.uid() and x.status = 'active';
  if m.id is null then
    raise exception 'You''re not in this league anymore.';
  end if;
  return m;
end $$;

-- The league, held still while something changes.
create or replace function private.league_hold(p_league uuid)
returns leagues language plpgsql set search_path = public, pg_catalog
as $$
declare
  l leagues;
begin
  select * into l from leagues where id = p_league for update;
  if l.id is null then
    raise exception 'This league is gone. Whoever runs it may have deleted it.';
  end if;
  return l;
end $$;

-- The same, for its members. Take it before reading the caller's own row with
-- league_me: that row can change while this waits.
create or replace function private.league_lock(p_league uuid)
returns leagues language plpgsql set search_path = public, pg_catalog
as $$
begin
  perform private.league_me(p_league);
  return private.league_hold(p_league);
end $$;

-- The same, for the draft room, with anything due done first: a clock that has
-- run out is a missed pick, even if nobody has looked since.
create or replace function private.league_lock_draft(p_league uuid)
returns leagues language plpgsql set search_path = public, pg_catalog
as $$
declare
  l leagues := private.league_lock(p_league);
begin
  perform private.league_advance(l.id);
  select * into l from leagues where id = p_league;
  if l.status <> 'drafting' then
    raise exception 'The draft is over.';
  end if;
  return l;
end $$;

-- Who a team is, as the caller may see it. Someone who left is a former
-- member; between two people where one blocked the other, neither sees the
-- other's name.
create or replace function private.league_who(m league_members)
returns jsonb language sql stable set search_path = public, pg_catalog
as $$
  select case
    when m.id is null then null
    when m.status = 'left' or m.user_id is null
      then jsonb_build_object('user_id', null, 'username', null, 'team_name', 'Former member')
    when private.blocked_either_way(auth.uid(), m.user_id)
      then jsonb_build_object('user_id', null, 'username', null, 'team_name', 'Hidden team')
    else jsonb_build_object('user_id', m.user_id, 'team_name', m.team_name,
                            'username', (select p.username from profiles p where p.user_id = m.user_id)) end
$$;

create or replace function private.league_who(p_member uuid)
returns jsonb language sql stable set search_path = public, pg_catalog
as $$ select private.league_who(m) from league_members m where m.id = p_member $$;

create or replace function private.league_week_is_final(p_league uuid, p_week int)
returns boolean language sql stable set search_path = public, pg_catalog
as $$
  select coalesce(bool_and(mu.final), false) from league_matchups mu where mu.league_id = p_league and mu.week = p_week
$$;

-- One team's week: the settled score once it's final, or as it stands now.
create or replace function private.league_score_now(l leagues, m league_members, p_week int, p_final boolean)
returns jsonb language sql stable set search_path = public, pg_catalog
as $$
  select case
    when p_final then coalesce(
      (select jsonb_build_object('goals', '[]'::jsonb, 'starters', '[]'::jsonb) || s.breakdown || jsonb_build_object('points', s.points)
         from league_scores s where s.member_id = m.id and s.week = p_week),
      '{"points": 0, "goals": [], "starters": []}'::jsonb)
    when m.status = 'left' or m.week_off is not distinct from p_week
      then '{"points": 0, "goals": [], "starters": []}'::jsonb
    else private.league_score(l, m, p_week) end
$$;

create or replace function rpc_my_leagues()
returns jsonb language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  me      uuid := auth.uid();
  l       leagues;
  m       league_members;
  mu      league_matchups;
  opp     league_members;
  st      record;
  wk      int;
  fin     boolean;
  mine    numeric;
  theirs  numeric;
  out     jsonb := '[]'::jsonb;
  one     jsonb;
  drafter league_members;
begin
  if me is null then
    raise exception 'Sign in to see your leagues.';
  end if;
  -- Everything due first, always in the same order, so two people opening the
  -- app at once can't each hold a league the other needs. One league that can't
  -- move on doesn't hide the others.
  for m in select x.* from league_members x where x.user_id = me and x.status = 'active' order by x.league_id loop
    begin
      perform private.league_advance(m.league_id);
    exception when others then
      raise warning 'league % could not move on: %', m.league_id, sqlerrm;
    end;
  end loop;
  for m in
    select x.* from league_members x join leagues lg on lg.id = x.league_id
     where x.user_id = me and x.status = 'active'
     order by lg.status in ('finished', 'cancelled'), coalesce(lg.finished_at, lg.created_at) desc
  loop
    select * into l from leagues where id = m.league_id;
    select * into m from league_members where id = m.id;
    wk := private.league_current_week(l, me);
    select s.* into st from private.league_standings(l.id) s where s.member_id = m.id;
    one := null;
    if l.status = 'active' and wk >= 1 and m.week_off is distinct from wk then
      select * into mu from league_matchups x
       where x.league_id = l.id and x.week = wk and m.id in (x.home_member, x.away_member);
      if mu.id is not null then
        fin := mu.final;
        select * into opp from league_members x
         where x.id = case when mu.home_member = m.id then mu.away_member else mu.home_member end;
        mine := (private.league_score_now(l, m, wk, fin) ->> 'points')::numeric;
        if opp.id is not null and private.league_plays(opp.id, wk) then
          theirs := (private.league_score_now(l, opp, wk, fin) ->> 'points')::numeric;
          one := jsonb_build_object('kind', mu.kind, 'my_points', mine,
                                    'opponent', private.league_who(opp) ->> 'team_name', 'opponent_points', theirs);
        else
          theirs := case when mu.kind in ('regular', 'consolation') then (
            select round(avg((private.league_score_now(l, x, wk, fin) ->> 'points')::numeric), 1)
              from league_members x
             where x.league_id = l.id and x.id <> m.id and private.league_plays(x.id, wk)) end;
          one := jsonb_build_object('kind', mu.kind, 'my_points', mine, 'opponent', null, 'opponent_points', theirs);
        end if;
      end if;
    end if;
    drafter := null;
    if l.status = 'drafting' then
      drafter := private.league_on_clock(l);
    end if;
    out := out || jsonb_build_object(
      'id', l.id, 'name', l.name, 'status', l.status,
      'members', (select count(*) from league_members x where x.league_id = l.id and x.status = 'active'),
      'is_commissioner', m.is_commissioner, 'my_team', m.team_name,
      'season_weeks', l.season_weeks, 'total_weeks', private.league_total_weeks(l),
      'week', nullif(wk, 0), 'start_date', l.start_date,
      'my_rank', case when l.status = 'finished' then m.final_rank
                      when exists (select 1 from league_matchups x where x.league_id = l.id and x.final) then st.rank end,
      'wins', coalesce(st.wins, 0), 'losses', coalesce(st.losses, 0), 'ties', coalesce(st.ties, 0),
      'matchup', one,
      'my_turn', coalesce(drafter.id = m.id and l.draft_paused_at is null, false),
      'pick_deadline', case when l.draft_paused_at is null then l.pick_deadline end,
      'needs_lineup', l.status = 'active'
        and m.week_off is distinct from greatest(wk, 1)
        and private.league_now() < private.league_locks_at(l, m, greatest(wk, 1))
        and not exists (select 1 from league_lineups li
                         where li.member_id = m.id and li.week = greatest(wk, 1) and li.source = 'set'),
      'champion', case when l.status = 'finished' then
        (select private.league_who(x) ->> 'team_name' from league_members x where x.league_id = l.id and x.final_rank = 1) end,
      'finished_at', l.finished_at);
  end loop;

  return jsonb_build_object(
    'leagues', out,
    'invites', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'league_id', lg.id, 'name', lg.name,
               'invited_by', (select p.username from profiles p where p.user_id = i.invited_by),
               'members', (select count(*) from league_members x where x.league_id = lg.id and x.status = 'active'),
               'season_weeks', lg.season_weeks, 'draft_rounds', lg.draft_rounds, 'pick_seconds', lg.pick_seconds,
               'created_at', i.created_at) order by i.created_at desc), '[]'::jsonb)
        from league_invites i
        join leagues lg on lg.id = i.league_id and lg.status = 'forming'
       where i.user_id = me
         -- Someone in it blocked them, or the other way round: they couldn't join.
         and not exists (select 1 from league_members x
                          where x.league_id = lg.id and x.status = 'active' and private.blocked_either_way(me, x.user_id))
    ),
    'server_now', private.league_now());
end $$;

create or replace function rpc_league(p_league_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  me league_members;
  l  leagues;
  wk int;
  at int;
  thursday boolean;
begin
  me := private.league_me(p_league_id);
  perform private.league_advance(p_league_id);
  me := private.league_me(p_league_id);
  select * into l from leagues where id = p_league_id;
  wk := private.league_current_week(l, me.user_id);
  -- Swaps and cheers before week 1 count with week 1's.
  at := greatest(coalesce(wk, 1), 1);
  thursday := l.start_date is not null and private.league_today(me.user_id) <= private.league_week_start(l, at) + 3;

  return jsonb_build_object(
    'id', l.id, 'name', l.name, 'status', l.status, 'is_commissioner', me.is_commissioner, 'my_member_id', me.id,
    'join_code', case when l.status = 'forming' then l.join_code end,
    'season_weeks', l.season_weeks, 'playoff_weeks', private.league_playoff_weeks(l),
    'total_weeks', private.league_total_weeks(l), 'draft_rounds', l.draft_rounds, 'pick_seconds', l.pick_seconds,
    'start_date', l.start_date, 'current_week', wk, 'created_at', l.created_at, 'finished_at', l.finished_at,
    'server_now', private.league_now(),
    'members', (
      select jsonb_agg(private.league_who(m) || jsonb_build_object(
               'member_id', m.id, 'is_me', m.id = me.id, 'is_commissioner', m.is_commissioner, 'status', m.status,
               'week_off', case when m.status = 'active' then m.week_off end, 'final_rank', m.final_rank,
               'roster', (select coalesce(jsonb_agg(jsonb_build_object('item', r.item, 'name', r.name) order by r.ord), '[]'::jsonb)
                            from private.league_roster(m.id) r))
             order by m.draft_position nulls last, m.joined_at, m.id)
        from league_members m where m.league_id = l.id),
    'invites', case when l.status = 'forming' then (
      select coalesce(jsonb_agg(jsonb_build_object('user_id', i.user_id, 'username', p.username, 'mine', i.invited_by = me.user_id)
                                order by i.created_at), '[]'::jsonb)
        from league_invites i join profiles p on p.user_id = i.user_id
       where i.league_id = l.id and (me.is_commissioner or i.invited_by = me.user_id)
         and not private.blocked_either_way(me.user_id, i.user_id)) else '[]'::jsonb end,
    'standings', (
      select coalesce(jsonb_agg(to_jsonb(s) order by s.rank), '[]'::jsonb) from private.league_standings(l.id) s),
    'schedule', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'week', mu.week, 'kind', mu.kind, 'slot', mu.slot, 'home', mu.home_member, 'away', mu.away_member,
               'home_points', mu.home_points, 'away_points', mu.away_points, 'home_result', mu.home_result,
               'away_result', mu.away_result, 'final', mu.final) order by mu.week, mu.slot), '[]'::jsonb)
        from league_matchups mu where mu.league_id = l.id),
    'cheers', (
      select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'week', c.week, 'from', c.from_member, 'to', c.to_member,
                                                   'phrase', c.phrase, 'created_at', c.created_at)
                                order by c.created_at desc), '[]'::jsonb)
        from league_cheers c
        join league_members f on f.id = c.from_member
        join league_members t on t.id = c.to_member
       where c.league_id = l.id and c.week >= at - 1
         and not private.blocked_either_way(me.user_id, f.user_id)
         and not private.blocked_either_way(me.user_id, t.user_id)),
    'cheers_left', case when l.status = 'active' then greatest(0, 3 - (
      select count(*) from league_cheers c where c.from_member = me.id and c.week = at)) else 0 end,
    'swap_available', l.status = 'active' and not exists (
      select 1 from league_picks pk where pk.member_id = me.id and pk.pick_number is null and pk.added_week = at),
    'week_off', jsonb_build_object(
      'week', me.week_off,
      'can_take', l.status = 'active' and me.week_off is null and wk between 1 and l.season_weeks and thursday,
      'can_undo', l.status = 'active' and me.week_off is not null and me.week_off = wk and thursday));
end $$;

create or replace function rpc_league_week(p_league_id uuid, p_week int)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  me  league_members;
  l   leagues;
  fin boolean;
begin
  me := private.league_me(p_league_id);
  perform private.league_advance(p_league_id);
  select * into l from leagues where id = p_league_id;
  if l.start_date is null or p_week is null or p_week < 1 or p_week > private.league_total_weeks(l) then
    raise exception 'That week isn''t part of this season.';
  end if;
  fin := private.league_week_is_final(l.id, p_week);
  return jsonb_build_object(
    'league_id', l.id, 'week', p_week,
    'start', private.league_week_start(l, p_week), 'end', private.league_week_start(l, p_week) + 6,
    'final', fin, 'final_at', private.league_final_at(l, p_week), 'server_now', private.league_now(),
    'teams', (
      select coalesce(jsonb_agg(
               (case when m.id = me.id then x.s else private.league_public_score(x.s) end)
               || jsonb_build_object('member_id', m.id, 'left', m.status = 'left',
                                     'week_off', m.status = 'active' and m.week_off is not distinct from p_week)
               order by m.draft_position), '[]'::jsonb)
        from league_members m
        cross join lateral (select private.league_score_now(l, m, p_week, fin) as s) x
       where m.league_id = l.id and m.draft_position is not null));
end $$;

create or replace function private.league_lineup_json(l leagues, m league_members, p_week int)
returns jsonb language plpgsql stable set search_path = public, pg_catalog
as $$
declare
  li     league_lineups;
  x      jsonb;
  locked boolean := private.league_now() >= private.league_locks_at(l, m, p_week) or l.status <> 'active';
begin
  select * into li from league_lineups y where y.member_id = m.id and y.week = p_week;
  if li.member_id is not null then
    x := jsonb_build_object('goals', li.goals, 'starters', to_jsonb(li.starters), 'source', li.source);
  elsif locked then
    x := '{"goals": [], "starters": [], "source": "auto"}'::jsonb;
  else
    x := private.league_propose_lineup(l, m, p_week);
  end if;
  return x || jsonb_build_object(
    'league_id', l.id, 'week', p_week,
    'start', private.league_week_start(l, p_week), 'end', private.league_week_start(l, p_week) + 6,
    'locked', locked, 'locks_at', private.league_locks_at(l, m, p_week), 'server_now', private.league_now(),
    'week_off', m.week_off is not distinct from p_week,
    'options', case when locked then '[]'::jsonb else (
      select jsonb_agg(jsonb_build_object(
               'kind', u.kind, 'available', u.kind <> 'steps' or private.league_shares_steps(m.user_id),
               'usual', u.usual, 'min', o.lo, 'max', o.hi, 'steady', o.steady, 'push', o.push, 'stretch', o.stretch)
             order by k.pref)
        from private.league_usual(m.user_id, private.league_usual_monday(l, p_week, m.user_id), m.start_usual) u
        join private.league_goal_kinds() k on k.kind = u.kind
        cross join lateral private.league_option(u.kind, u.usual) o) end,
    'roster', (select coalesce(jsonb_agg(jsonb_build_object('item', r.item, 'name', r.name) order by r.ord), '[]'::jsonb)
                 from private.league_roster(m.id) r));
end $$;

create or replace function private.league_check_week(l leagues, m league_members, p_week int)
returns void language plpgsql stable set search_path = public, pg_catalog
as $$
begin
  if l.start_date is null or p_week is null or p_week < 1 or p_week > private.league_total_weeks(l) then
    raise exception 'That week isn''t part of this season.';
  end if;
  if p_week > private.league_current_week(l, m.user_id) + 1 then
    raise exception 'You can set that lineup once the week before it starts.';
  end if;
end $$;

create or replace function rpc_league_lineup(p_league_id uuid, p_week int)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  me league_members;
  l  leagues;
begin
  me := private.league_me(p_league_id);
  perform private.league_advance(p_league_id);
  me := private.league_me(p_league_id);
  select * into l from leagues where id = p_league_id;
  perform private.league_check_week(l, me, p_week);
  return private.league_lineup_json(l, me, p_week);
end $$;

-- The draft room, for whoever asks.
create or replace function private.league_draft_json(p_league uuid)
returns jsonb language plpgsql stable set search_path = public, pg_catalog
as $$
declare
  me  league_members := private.league_me(p_league);
  l   leagues;
  who league_members;
begin
  select * into l from leagues where id = p_league;
  if l.status = 'drafting' then
    who := private.league_on_clock(l);
  end if;
  return jsonb_build_object(
    'league_id', l.id, 'name', l.name, 'status', l.status, 'is_commissioner', me.is_commissioner,
    'my_member_id', me.id, 'rounds', l.draft_rounds, 'pick_seconds', l.pick_seconds,
    'paused', l.draft_paused_at is not null, 'current_pick', l.current_pick,
    'total_picks', l.draft_rounds * private.league_teams_drafting(l.id),
    'on_clock', who.id, 'deadline', case when l.draft_paused_at is null then l.pick_deadline end,
    'server_now', private.league_now(),
    'teams', (
      select coalesce(jsonb_agg(private.league_who(m) - 'user_id' || jsonb_build_object(
               'member_id', m.id, 'is_me', m.id = me.id, 'position', m.draft_position,
               -- Whether the server picks for someone is theirs to know.
               'autopilot', m.id = me.id and m.autopilot, 'left', m.status = 'left') order by m.draft_position), '[]'::jsonb)
        from league_members m where m.league_id = l.id and m.draft_position is not null),
    'picks', (
      select coalesce(jsonb_agg(jsonb_build_object('pick', pk.pick_number, 'member_id', pk.member_id, 'item', pk.item,
                                                   'name', coalesce(private.league_item_name(pk.item), 'Exercise'),
                                                   'auto', pk.auto) order by pk.pick_number), '[]'::jsonb)
        from league_picks pk where pk.league_id = l.id and pk.pick_number is not null),
    'queue', (
      select coalesce(jsonb_agg(jsonb_build_object('item', q.item, 'name', private.league_item_name(q.item)) order by q.rank), '[]'::jsonb)
        from league_queue q
       where q.member_id = me.id and private.league_item_name(q.item) is not null
         and not exists (select 1 from league_picks pk
                          where pk.league_id = l.id and pk.item = q.item and pk.dropped_week is null)));
end $$;

create or replace function rpc_league_draft(p_league_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
begin
  perform private.league_me(p_league_id);
  perform private.league_advance(p_league_id);
  return private.league_draft_json(p_league_id);
end $$;

create or replace function rpc_league_pool(p_league_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog
as $$
declare
  me league_members := private.league_me(p_league_id);
begin
  return (
    with done as (select * from private.league_sessions(me.user_id, private.league_now() - interval '84 days')),
    pool as (
      select 'ex:' || e.id as item, e.name, 'exercise' as type, e.muscle_group::text as muscle, e.equipment::text as equipment
        from exercises e where e.user_id is null
      union all
      select 'act:' || k::text, private.league_item_name('act:' || k::text), 'activity', null, null
        from unnest(enum_range(null::activity_kind)) k where k::text <> 'other'
    )
    select jsonb_agg(jsonb_build_object('item', p.item, 'name', p.name, 'type', p.type, 'muscle', p.muscle,
                                        'equipment', p.equipment, 'sessions', coalesce(d.sessions, 0))
                     order by coalesce(d.sessions, 0) desc, p.name)
      from pool p left join done d on d.item = p.item);
end $$;

-- What you'd be joining. Null for a code that doesn't work, whatever the
-- reason, so a code says nothing to someone it wasn't meant for. The miss is
-- counted, which is why this returns null instead of raising: an error would
-- undo the count.
create or replace function rpc_league_preview(p_league_id uuid default null, p_code text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  me uuid := auth.uid();
  l  leagues;
begin
  if me is null then
    raise exception 'Sign in to join a league.';
  end if;
  if p_league_id is not null then
    select * into l from leagues lg
     where lg.id = p_league_id
       and (exists (select 1 from league_invites i where i.league_id = lg.id and i.user_id = me)
            or exists (select 1 from league_members m where m.league_id = lg.id and m.user_id = me));
  else
    if (select count(*) from league_code_misses c
         where c.user_id = me and c.missed_at > now() - interval '1 hour') >= 10 then
      raise exception 'That''s a lot of codes that didn''t work. Try again in an hour.';
    end if;
    select * into l from leagues lg where lg.join_code = upper(btrim(coalesce(p_code, '')));
  end if;
  if l.id is null
     or (l.status <> 'forming' and not exists (select 1 from league_members m where m.league_id = l.id and m.user_id = me))
     or exists (select 1 from league_members m
                 where m.league_id = l.id and m.status = 'active' and private.blocked_either_way(me, m.user_id)
                   and not exists (select 1 from league_members mine where mine.league_id = l.id and mine.user_id = me))
  then
    if p_league_id is null then
      insert into league_code_misses (user_id) values (me);
    end if;
    return null;
  end if;
  return jsonb_build_object(
    'id', l.id, 'name', l.name,
    'commissioner', (select private.league_who(m) ->> 'username' from league_members m
                      where m.league_id = l.id and m.is_commissioner),
    -- So a bad name can be reported without joining first.
    'commissioner_id', (select private.league_who(m) ->> 'user_id' from league_members m
                         where m.league_id = l.id and m.is_commissioner),
    'teams', (select jsonb_agg(private.league_who(m) - 'user_id' order by m.joined_at, m.id)
                from league_members m where m.league_id = l.id and m.status = 'active'),
    'season_weeks', l.season_weeks, 'draft_rounds', l.draft_rounds, 'pick_seconds', l.pick_seconds,
    'already_in', exists (select 1 from league_members m where m.league_id = l.id and m.user_id = me),
    'full', (select count(*) >= 12 from league_members m where m.league_id = l.id and m.status = 'active'));
end $$;

-- ---------------------------------------------------------------------------
-- 13. What the app does
-- ---------------------------------------------------------------------------

create or replace function private.league_check_join(p_user uuid, p_consent boolean, p_version text)
returns void language plpgsql volatile set search_path = public, pg_catalog
as $$
begin
  if p_user is null then
    raise exception 'Sign in to play in a league.';
  end if;
  if p_consent is not true or coalesce(btrim(p_version), '') = '' or char_length(p_version) > 20 then
    raise exception 'Agree to what the league will see before you join.';
  end if;
  -- One at a time for one person, so two taps can't both be the fifth.
  perform pg_advisory_xact_lock(hashtext('league_check_join'), hashtext(p_user::text));
  if (select count(*) from league_members m join leagues l on l.id = m.league_id
       where m.user_id = p_user and m.status = 'active' and l.status in ('forming', 'drafting', 'active')) >= 5 then
    raise exception 'You can be in 5 leagues at a time. Finish or leave one first.';
  end if;
end $$;

create or replace function private.league_check_runs_it(m league_members)
returns void language plpgsql immutable set search_path = pg_catalog
as $$
begin
  if not m.is_commissioner then
    raise exception 'Only whoever runs the league can do that.';
  end if;
end $$;

-- Eight letters and numbers, without the ones that look alike.
create or replace function private.league_new_code()
returns text language plpgsql volatile set search_path = public, pg_catalog
as $$
declare
  letters constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  bytes   bytea;
  code    text;
begin
  loop
    -- Bytes 6 and 8 of a random uuid are partly fixed, so none of those.
    bytes := substring(uuid_send(gen_random_uuid()) from 1 for 4) || substring(uuid_send(gen_random_uuid()) from 1 for 4);
    select string_agg(substr(letters, get_byte(bytes, i) % 31 + 1, 1), '') into code from generate_series(0, 7) i;
    exit when not exists (select 1 from leagues l where l.join_code = code);
  end loop;
  return code;
end $$;

create or replace function rpc_create_league(
  p_name            text,
  p_team_name       text,
  p_season_weeks    int,
  p_draft_rounds    int,
  p_pick_seconds    int,
  p_consent         boolean,
  p_consent_version text
)
returns uuid language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  me uuid := auth.uid();
  made uuid;
begin
  perform private.league_check_join(me, p_consent, p_consent_version);
  if p_season_weeks is null or p_season_weeks not in (4, 6, 8) or p_draft_rounds is null
     or p_draft_rounds not between 3 and 6 or p_pick_seconds is null or p_pick_seconds not in (0, 60, 28800) then
    raise exception 'Pick a season length, a number of rounds and a draft clock from the list.';
  end if;
  insert into leagues (name, join_code, season_weeks, draft_rounds, pick_seconds, created_at)
  values (private.league_name(p_name, 'League'), private.league_new_code(), p_season_weeks, p_draft_rounds,
          p_pick_seconds, private.league_now())
  returning id into made;
  insert into league_members (league_id, user_id, team_name, is_commissioner, consented_at, consent_version, joined_at)
  values (made, me, private.league_name(p_team_name, 'Team'), true, private.league_now(), btrim(p_consent_version),
          private.league_now());
  return made;
end $$;

-- Null for a code that doesn't work, as rpc_league_preview does.
create or replace function rpc_join_league(
  p_league_id       uuid,
  p_code            text,
  p_team_name       text,
  p_consent         boolean,
  p_consent_version text
)
returns uuid language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  me uuid := auth.uid();
  l  leagues;
  look jsonb;
begin
  if me is null then
    raise exception 'Sign in to join a league.';
  end if;
  look := rpc_league_preview(p_league_id, p_code);
  if look is null then
    return null;
  end if;
  if (look ->> 'already_in')::boolean then
    return (look ->> 'id')::uuid;
  end if;
  perform private.league_check_join(me, p_consent, p_consent_version);
  l := private.league_hold((look ->> 'id')::uuid);
  if l.status <> 'forming' then
    raise exception 'The draft has started, so nobody else can join.';
  end if;
  if (select count(*) from league_members m where m.league_id = l.id) >= 12 then
    raise exception 'This league is full. It takes 12 teams.';
  end if;
  insert into league_members (league_id, user_id, team_name, consented_at, consent_version, joined_at)
  values (l.id, me, private.league_name(p_team_name, 'Team'), private.league_now(), btrim(p_consent_version),
          private.league_now())
  on conflict (league_id, user_id) do nothing;
  delete from league_invites i where i.league_id = l.id and i.user_id = me;
  return l.id;
end $$;

create or replace function rpc_update_league(
  p_league_id    uuid,
  p_name         text default null,
  p_season_weeks int default null,
  p_draft_rounds int default null,
  p_pick_seconds int default null
)
returns void language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  l  leagues := private.league_lock(p_league_id);
  me league_members := private.league_me(p_league_id);
begin
  perform private.league_check_runs_it(me);
  if l.status in ('finished', 'cancelled') then
    raise exception 'This season is over.';
  end if;
  if l.status <> 'forming' and (p_season_weeks is not null or p_draft_rounds is not null or p_pick_seconds is not null) then
    raise exception 'The draft has started, so only the name can change now.';
  end if;
  if p_season_weeks not in (4, 6, 8) or p_draft_rounds not between 3 and 6 or p_pick_seconds not in (0, 60, 28800) then
    raise exception 'Pick a season length, a number of rounds and a draft clock from the list.';
  end if;
  update leagues
     set name = case when p_name is null then name else private.league_name(p_name, 'League') end,
         season_weeks = coalesce(p_season_weeks, season_weeks),
         draft_rounds = coalesce(p_draft_rounds, draft_rounds),
         pick_seconds = coalesce(p_pick_seconds, pick_seconds)
   where id = l.id;
end $$;

create or replace function rpc_invite_to_league(p_league_id uuid, p_user_id uuid)
returns void language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  l  leagues := private.league_lock(p_league_id);
  me league_members := private.league_me(p_league_id);
begin
  if l.status <> 'forming' then
    raise exception 'The draft has started, so nobody else can join.';
  end if;
  if not are_friends(me.user_id, p_user_id) or private.blocked_either_way(me.user_id, p_user_id) then
    raise exception 'You can invite your friends. Share the code with anyone else.';
  end if;
  if exists (select 1 from league_members m where m.league_id = l.id and m.user_id = p_user_id) then
    return;
  end if;
  if (select count(*) from league_invites i where i.league_id = l.id) >= 30 then
    raise exception 'That''s a lot of invites. Cancel one, or share the code.';
  end if;
  insert into league_invites (league_id, user_id, invited_by, created_at)
  values (l.id, p_user_id, me.user_id, private.league_now())
  on conflict do nothing;
end $$;

create or replace function rpc_cancel_league_invite(p_league_id uuid, p_user_id uuid)
returns void language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  me league_members := private.league_me(p_league_id);
begin
  delete from league_invites i
   where i.league_id = p_league_id and i.user_id = p_user_id and (me.is_commissioner or i.invited_by = me.user_id);
end $$;

create or replace function rpc_decline_league_invite(p_league_id uuid)
returns void language sql volatile security definer set search_path = public, pg_catalog
as $$ delete from league_invites i where i.league_id = p_league_id and i.user_id = auth.uid() $$;

create or replace function rpc_remove_league_member(p_league_id uuid, p_member_id uuid)
returns void language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  l  leagues := private.league_lock(p_league_id);
  me league_members := private.league_me(p_league_id);
  gone uuid;
begin
  perform private.league_check_runs_it(me);
  if l.status <> 'forming' then
    raise exception 'Once the draft starts, people leave a league themselves.';
  end if;
  if p_member_id = me.id then
    raise exception 'To take yourself out, leave the league.';
  end if;
  select m.user_id into gone from league_members m where m.id = p_member_id and m.league_id = l.id;
  if gone is null then
    return;
  end if;
  delete from league_members m where m.id = p_member_id;
  -- Not back with the code they have, and nobody comes in on their invite.
  delete from league_invites i where i.league_id = l.id and i.invited_by = gone;
  update leagues set join_code = private.league_new_code() where id = l.id;
end $$;

create or replace function rpc_rename_league_team(p_league_id uuid, p_team_name text)
returns void language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  me league_members := private.league_me(p_league_id);
begin
  update league_members set team_name = private.league_name(p_team_name, 'Team') where id = me.id;
end $$;

create or replace function rpc_leave_league(p_league_id uuid)
returns void language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  me league_members := private.league_me(p_league_id);
begin
  perform private.league_member_leaves(me.id);
  -- They may have been the one on the clock. Leaving works whatever this does.
  begin
    perform private.league_advance(p_league_id);
  exception when others then
    raise warning 'league % could not move on: %', p_league_id, sqlerrm;
  end;
end $$;

create or replace function rpc_delete_league(p_league_id uuid)
returns void language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  l  leagues := private.league_lock(p_league_id);
  me league_members := private.league_me(p_league_id);
begin
  perform private.league_check_runs_it(me);
  if l.status not in ('forming', 'drafting') then
    raise exception 'A season that has started belongs to everyone in it. You can leave it instead.';
  end if;
  delete from leagues where id = l.id;
end $$;

create or replace function rpc_league_run_it_back(p_league_id uuid, p_consent boolean, p_consent_version text)
returns uuid language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  l   leagues := private.league_lock(p_league_id);
  me  league_members := private.league_me(p_league_id);
  nxt leagues;
  made uuid;
begin
  if l.status not in ('finished', 'cancelled') then
    raise exception 'Finish this season first.';
  end if;
  select * into nxt from leagues x
   where x.previous_league_id = l.id and x.status in ('forming', 'drafting', 'active')
   order by x.created_at desc limit 1;
  if nxt.id is not null then
    if exists (select 1 from league_members m where m.league_id = nxt.id and m.user_id = me.user_id) then
      return nxt.id;
    end if;
    raise exception 'Someone already started the next season. Look for the invite in Leagues, or ask them for the code.';
  end if;
  made := rpc_create_league(l.name, me.team_name, l.season_weeks, l.draft_rounds, l.pick_seconds, p_consent, p_consent_version);
  update leagues set previous_league_id = l.id where id = made;
  insert into league_invites (league_id, user_id, invited_by, created_at)
  select made, m.user_id, me.user_id, private.league_now()
    from league_members m
   where m.league_id = l.id and m.status = 'active' and m.user_id <> me.user_id
     and not private.blocked_either_way(me.user_id, m.user_id);
  return made;
end $$;

create or replace function rpc_start_league_draft(p_league_id uuid)
returns void language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  l     leagues := private.league_lock(p_league_id);
  me    league_members := private.league_me(p_league_id);
  teams int;
  who   league_members;
begin
  perform private.league_check_runs_it(me);
  if l.status <> 'forming' then
    raise exception 'The draft has already started.';
  end if;
  select count(*) into teams from league_members m where m.league_id = l.id;
  if teams < 2 then
    raise exception 'You need at least two teams to draft.';
  end if;
  update league_members m
     set draft_position = r.n
    from (select x.id, row_number() over (order by random())::int as n from league_members x where x.league_id = l.id) r
   where m.id = r.id;
  update leagues
     set status = 'drafting', join_code = null, current_pick = 1, playoff_weeks = case when teams >= 4 then 2 else 1 end
   where id = l.id
  returning * into l;
  who := private.league_on_clock(l);
  if l.pick_seconds > 0 then
    update leagues
       set pick_deadline = private.league_pick_deadline(private.league_now(), l.pick_seconds, private.league_tz(who.user_id))
     where id = l.id;
  end if;
  delete from league_invites i where i.league_id = l.id;
  perform private.league_advance(l.id);
end $$;

create or replace function rpc_league_pick(p_league_id uuid, p_item text)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  l   leagues := private.league_lock_draft(p_league_id);
  me  league_members := private.league_me(p_league_id);
  who league_members;
begin
  if l.draft_paused_at is not null then
    raise exception 'The draft is paused.';
  end if;
  who := private.league_on_clock(l);
  if who.id is distinct from me.id then
    raise exception 'It isn''t your pick. If the clock ran out, a pick was made for you.';
  end if;
  if private.league_item_name(p_item) is null then
    raise exception 'That can''t be drafted. Pick something from the list.';
  end if;
  if exists (select 1 from league_picks pk where pk.league_id = l.id and pk.item = p_item and pk.dropped_week is null) then
    raise exception 'Someone already has that one. Pick another.';
  end if;
  -- Someone who picks is back, whatever they missed before.
  update league_members set missed_picks = 0, autopilot = false where id = me.id;
  perform private.league_make_pick(l, me, p_item, false);
  perform private.league_advance(l.id);
  return private.league_draft_json(l.id);
end $$;

create or replace function rpc_league_set_queue(p_league_id uuid, p_items text[])
returns jsonb language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  l  leagues := private.league_lock(p_league_id);
  me league_members := private.league_me(p_league_id);
begin
  if l.status not in ('forming', 'drafting') then
    raise exception 'The draft is over.';
  end if;
  delete from league_queue where member_id = me.id;
  insert into league_queue (member_id, item, rank)
  select me.id, u.item, min(u.n)::int
    from (select x.item, x.n from unnest(p_items) with ordinality x(item, n) order by x.n limit 60) u
   where private.league_item_name(u.item) is not null
   group by u.item;
  return private.league_draft_json(l.id);
end $$;

create or replace function rpc_league_set_autopilot(p_league_id uuid, p_on boolean)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  l  leagues := private.league_lock_draft(p_league_id);
  me league_members := private.league_me(p_league_id);
begin
  update league_members set autopilot = coalesce(p_on, false), missed_picks = 0 where id = me.id;
  perform private.league_advance(l.id);
  return private.league_draft_json(l.id);
end $$;

create or replace function rpc_league_pause_draft(p_league_id uuid, p_paused boolean)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  l   leagues := private.league_lock_draft(p_league_id);
  me  league_members := private.league_me(p_league_id);
  who league_members;
begin
  perform private.league_check_runs_it(me);
  if p_paused and l.draft_paused_at is null then
    update leagues set draft_paused_at = private.league_now() where id = l.id;
  elsif not p_paused and l.draft_paused_at is not null then
    -- Whoever was on the clock gets a whole one again.
    who := private.league_on_clock(l);
    update leagues
       set draft_paused_at = null,
           pick_deadline = private.league_pick_deadline(private.league_now(), l.pick_seconds, private.league_tz(who.user_id))
     where id = l.id;
    perform private.league_advance(l.id);
  end if;
  return private.league_draft_json(l.id);
end $$;

create or replace function rpc_league_force_pick(p_league_id uuid, p_member_id uuid, p_pick int)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  l   leagues := private.league_lock_draft(p_league_id);
  me  league_members := private.league_me(p_league_id);
  who league_members;
begin
  perform private.league_check_runs_it(me);
  if l.draft_paused_at is not null then
    raise exception 'The draft is paused.';
  end if;
  who := private.league_on_clock(l);
  -- They picked while the commissioner was deciding: leave the next turn be,
  -- even when it's theirs again at the end of a round.
  if who.id is distinct from p_member_id or l.current_pick is distinct from p_pick then
    raise exception 'They''ve already picked.';
  end if;
  perform private.league_make_pick(l, who, private.league_best_item(l.id, who), true);
  perform private.league_advance(l.id);
  return private.league_draft_json(l.id);
end $$;

create or replace function rpc_save_league_lineup(p_league_id uuid, p_week int, p_goals jsonb, p_starters text[])
returns jsonb language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  me    league_members;
  l     leagues;
  g     jsonb;
  k     text;
  t     numeric;
  r     record;
  kept  jsonb;
  kinds text[] := '{}';
  goals jsonb := '[]'::jsonb;
  -- Flat, whatever shape was sent.
  picks text[] := array(select x from unnest(p_starters) x);
begin
  perform private.league_me(p_league_id);
  perform private.league_advance(p_league_id);
  l := private.league_lock(p_league_id);
  me := private.league_me(p_league_id);
  if l.status <> 'active' then
    raise exception 'This season is over.';
  end if;
  perform private.league_check_week(l, me, p_week);
  if private.league_now() >= private.league_locks_at(l, me, p_week) then
    raise exception 'Lineups locked at the end of Monday. You can set next week''s now.';
  end if;
  if me.week_off is not distinct from p_week then
    raise exception 'You''re taking this week off.';
  end if;

  if jsonb_typeof(p_goals) is distinct from 'array' or jsonb_array_length(p_goals) <> 4 then
    raise exception 'Pick 4 goals.';
  end if;
  for g in select value from jsonb_array_elements(p_goals) loop
    k := g ->> 'kind';
    if jsonb_typeof(g -> 'target') is distinct from 'number' or k is null then
      raise exception 'Give every goal a target.';
    end if;
    t := (g ->> 'target')::numeric;
    if k = any (kinds) then
      raise exception 'Pick 4 different goals.';
    end if;
    kinds := kinds || k;
    if k = 'steps' and not private.league_shares_steps(me.user_id) then
      raise exception 'Turn on daily steps to use them as a goal.';
    end if;
    -- A goal left as it was stays as it was, even if a workout that arrived
    -- late has moved their usual since.
    kept := null;
    select x into kept from league_lineups li, jsonb_array_elements(li.goals) x
     where li.member_id = me.id and li.week = p_week and x ->> 'kind' = k and (x ->> 'target')::numeric = t;
    if kept is not null then
      goals := goals || kept;
      continue;
    end if;
    select u.usual, o.lo, o.hi into r
      from private.league_usual(me.user_id, private.league_usual_monday(l, p_week, me.user_id), me.start_usual) u
      cross join lateral private.league_option(u.kind, u.usual) o
     where u.kind = k;
    if r.usual is null then
      raise exception 'That isn''t a goal this league knows.';
    end if;
    if t <> trunc(t) or t < r.lo or t > r.hi then
      raise exception 'One of your targets is outside its limits for this week. Set it again and save.';
    end if;
    goals := goals || jsonb_build_object('kind', k, 'target', t, 'usual', r.usual, 'level', private.league_level(k, t, r.usual));
  end loop;

  if cardinality(picks) > 3 or (select count(distinct x) from unnest(picks) x) <> cardinality(picks) then
    raise exception 'Pick up to 3 different starters.';
  end if;
  if exists (select 1 from unnest(picks) x where x is null or x not in (select ro.item from private.league_roster(me.id) ro)) then
    raise exception 'One of your starters isn''t on your team anymore. Pick again.';
  end if;

  insert into league_lineups (member_id, week, goals, starters, source, time_zone, saved_at)
  values (me.id, p_week, goals, picks, 'set', private.league_tz(me.user_id), private.league_now())
  on conflict (member_id, week) do update
    set goals = excluded.goals, starters = excluded.starters, source = 'set', saved_at = excluded.saved_at;
  return private.league_lineup_json(l, me, p_week);
end $$;

create or replace function rpc_league_swap(p_league_id uuid, p_drop text, p_add text)
returns void language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  me league_members;
  l  leagues;
  wk int;
begin
  perform private.league_me(p_league_id);
  perform private.league_advance(p_league_id);
  l := private.league_lock(p_league_id);
  me := private.league_me(p_league_id);
  if l.status <> 'active' then
    raise exception 'You can swap once the season is on.';
  end if;
  wk := greatest(private.league_current_week(l, me.user_id), 1);
  if exists (select 1 from league_picks pk where pk.member_id = me.id and pk.pick_number is null and pk.added_week = wk) then
    raise exception 'You''ve made this week''s swap. You get another on Monday.';
  end if;
  if not exists (select 1 from league_picks pk where pk.member_id = me.id and pk.item = p_drop and pk.dropped_week is null) then
    raise exception 'You don''t have that one to drop.';
  end if;
  if private.league_item_name(p_add) is null then
    raise exception 'That can''t be added. Pick something from the list.';
  end if;
  if exists (select 1 from league_picks pk where pk.league_id = l.id and pk.item = p_add and pk.dropped_week is null) then
    raise exception 'Someone already has that one. Pick another.';
  end if;
  if private.league_now() >= private.league_locks_at(l, me, wk)
     and exists (select 1 from league_lineups li where li.member_id = me.id and li.week = wk and p_drop = any (li.starters)) then
    raise exception 'That one is a starter in this week''s lineup. You can drop it next week.';
  end if;
  update league_picks set dropped_week = wk where member_id = me.id and item = p_drop and dropped_week is null;
  insert into league_picks (league_id, member_id, item, added_week, created_at)
  values (l.id, me.id, p_add, wk, private.league_now());
  -- The new one takes the old one's place in lineups that can still change.
  update league_lineups li
     set starters = array_replace(li.starters, p_drop, p_add)
   where li.member_id = me.id and p_drop = any (li.starters)
     and private.league_now() < private.league_locks_at(l, me, li.week);
end $$;

create or replace function rpc_league_week_off(p_league_id uuid, p_on boolean)
returns void language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  me league_members;
  l  leagues;
  wk int;
begin
  perform private.league_me(p_league_id);
  perform private.league_advance(p_league_id);
  l := private.league_lock(p_league_id);
  me := private.league_me(p_league_id);
  wk := private.league_current_week(l, me.user_id);
  if l.status <> 'active' or wk is null or wk < 1 or wk > l.season_weeks then
    raise exception 'You can take a week off during the regular season.';
  end if;
  if private.league_today(me.user_id) > private.league_week_start(l, wk) + 3 then
    raise exception 'A week off can be taken or undone until the end of Thursday.';
  end if;
  if p_on then
    if me.week_off = wk then
      return;
    elsif me.week_off is not null then
      raise exception 'You''ve used your week off this season.';
    end if;
    update league_members set week_off = wk where id = me.id;
  elsif me.week_off = wk then
    update league_members set week_off = null where id = me.id;
  end if;
end $$;

create or replace function rpc_league_cheer(p_league_id uuid, p_to_member uuid, p_phrase text)
returns void language plpgsql volatile security definer set search_path = public, pg_catalog
as $$
declare
  l  leagues := private.league_lock(p_league_id);
  me league_members := private.league_me(p_league_id);
  t  league_members;
  wk int;
begin
  if l.status <> 'active' then
    raise exception 'You can send cheers while the season is on.';
  end if;
  if p_phrase is null or p_phrase not in ('good_luck', 'bring_it', 'nice_work', 'too_close', 'respect', 'rematch') then
    raise exception 'Pick a cheer from the list.';
  end if;
  select * into t from league_members m where m.id = p_to_member and m.league_id = l.id and m.status = 'active' and m.id <> me.id;
  if t.id is null or private.blocked_either_way(me.user_id, t.user_id) then
    raise exception 'You can''t send them a cheer.';
  end if;
  wk := greatest(private.league_current_week(l, me.user_id), 1);
  if (select count(*) from league_cheers c where c.from_member = me.id and c.week = wk) >= 3 then
    raise exception 'That''s your 3 cheers for this week.';
  end if;
  insert into league_cheers (league_id, week, from_member, to_member, phrase, created_at)
  values (l.id, wk, me.id, t.id, p_phrase, private.league_now());
end $$;

-- ---------------------------------------------------------------------------
-- 14. Who may call what
-- ---------------------------------------------------------------------------

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig, n.nspname as ns
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname = 'private' and p.proname ~ '^leagues?_')
        or (n.nspname = 'public' and (p.proname like 'rpc\_league%' or p.proname in (
              'rpc_my_leagues', 'rpc_create_league', 'rpc_join_league', 'rpc_update_league', 'rpc_invite_to_league',
              'rpc_cancel_league_invite', 'rpc_decline_league_invite', 'rpc_remove_league_member',
              'rpc_rename_league_team', 'rpc_leave_league', 'rpc_delete_league', 'rpc_start_league_draft',
              'rpc_save_league_lineup')))
  loop
    execute format('revoke all on routine %s from public, anon, authenticated', f.sig);
    if f.ns = 'public' then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 15. Download my data, and the moderator's list
-- ---------------------------------------------------------------------------

-- The export as it stands is kept as private.export_before_leagues and added
-- to, as 0056 did. A later migration that rewrites rpc_export_my_data must
-- keep this section.
do $wrap$
begin
  if to_regprocedure('private.export_before_leagues()') is null then
    alter function public.rpc_export_my_data() rename to export_before_leagues;
    alter function public.export_before_leagues() set schema private;
    create function public.rpc_export_my_data()
    returns jsonb
    language plpgsql
    security definer
    set search_path = public
    stable
    as $body$
    declare
      uid uuid := auth.uid();
    begin
      if uid is null then
        raise exception 'not signed in';
      end if;
      return private.export_before_leagues() || jsonb_build_object('leagues', private.league_export(uid));
    end $body$;
  end if;
end;
$wrap$;

create or replace function private.league_export(p_user uuid)
returns jsonb language sql stable set search_path = public, pg_catalog
as $$
  select jsonb_build_object(
    'teams', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'league', l.name, 'league_status', l.status, 'season_start', l.start_date,
        'team_name', m.team_name, 'runs_the_league', m.is_commissioner, 'joined_at', m.joined_at,
        'consented_at', m.consented_at, 'consent_version', m.consent_version,
        'usual_at_the_start', m.start_usual, 'week_off', m.week_off, 'final_place', m.final_rank,
        'drafted', (select coalesce(jsonb_agg(jsonb_build_object(
                      'item', pk.item, 'name', private.league_item_name(pk.item), 'pick', pk.pick_number,
                      'picked_by_the_server', pk.auto, 'added_week', pk.added_week, 'dropped_week', pk.dropped_week)
                      order by pk.created_at, pk.pick_number), '[]'::jsonb) from league_picks pk where pk.member_id = m.id),
        'draft_queue', (select coalesce(jsonb_agg(q.item order by q.rank), '[]'::jsonb) from league_queue q where q.member_id = m.id),
        'lineups', (select coalesce(jsonb_agg(to_jsonb(li) - 'member_id' order by li.week), '[]'::jsonb)
                      from league_lineups li where li.member_id = m.id),
        'scores', (select coalesce(jsonb_agg(to_jsonb(s) - 'member_id' order by s.week), '[]'::jsonb)
                     from league_scores s where s.member_id = m.id),
        'cheers_sent', (select coalesce(jsonb_agg(jsonb_build_object('week', c.week, 'phrase', c.phrase, 'sent_at', c.created_at)
                                                  order by c.created_at), '[]'::jsonb) from league_cheers c where c.from_member = m.id)
      ) order by m.joined_at), '[]'::jsonb)
        from league_members m join leagues l on l.id = m.league_id
       where m.user_id = p_user),
    'invites', (
      select coalesce(jsonb_agg(jsonb_build_object('league', l.name, 'invited_at', i.created_at) order by i.created_at), '[]'::jsonb)
        from league_invites i join leagues l on l.id = i.league_id where i.user_id = p_user))
$$;

revoke all on function private.league_export(uuid) from public, anon, authenticated;
revoke all on function private.export_before_leagues() from public, anon, authenticated;
revoke all on function rpc_export_my_data() from public, anon;
grant execute on function rpc_export_my_data() to authenticated;

-- 0010's list of everything a person has written, now with the names they
-- gave a team, and a league they run.
create or replace function rpc_admin_user_text(target uuid)
returns table (source text, value text)
language sql
security definer
set search_path = public
stable
as $$
  select 'username', p.username from profiles p where p.user_id = target
  union all
  select 'display_name', p.display_name from profiles p
    where p.user_id = target and p.display_name is not null
  union all
  select 'exercise', e.name from exercises e where e.user_id = target
  union all
  select 'machine', m.label from machines m where m.user_id = target
  union all
  select 'gym', g.name from gyms g where g.user_id = target
  union all
  select 'preset', t.name from workout_templates t where t.user_id = target
  union all
  select 'workout', w.name from workouts w
    where w.user_id = target and w.name is not null
  union all
  select 'activity', a.name from activities a
    where a.user_id = target and a.name is not null
  union all
  select 'league team', lm.team_name from league_members lm where lm.user_id = target
  union all
  select 'league', l.name from league_members lm join leagues l on l.id = lm.league_id
    where lm.user_id = target and lm.is_commissioner;
$$;

revoke all on function rpc_admin_user_text(uuid) from public, anon, authenticated;

-- 0008's account deletion, leaving their leagues first: one league at a time
-- and in the order everything else takes them, so it can't deadlock with a
-- league that's moving on.
create or replace function rpc_delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  m  league_members;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  for m in select * from league_members x where x.user_id = me and x.status = 'active' order by x.league_id loop
    perform private.league_member_leaves(m.id);
  end loop;
  -- Reactions this user left on other people's posts have no cascade path;
  -- the ones on their own posts go with the posts.
  delete from feed_reactions where user_id = me;
  delete from auth.users where id = me;
end $$;

revoke all on function rpc_delete_my_account() from public, anon;
grant execute on function rpc_delete_my_account() to authenticated;

-- ---------------------------------------------------------------------------
-- 16. Every five minutes, where pg_cron is on
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('leagues-tick', '*/5 * * * *', 'call private.leagues_tick()');
  end if;
end;
$$;
