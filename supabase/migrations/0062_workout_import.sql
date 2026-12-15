-- 0062_workout_import.sql
--
-- Importing workout history from Strong, Hevy and a Rust Strength CSV export
-- (app 1.6, Profile > Your data). The app reads the file on the phone, the
-- person checks how each exercise matches the library, and the workouts are
-- sent here in chunks of up to 50 through rpc_import_workouts.
--
-- 1. workouts.import_source ('strong', 'hevy' or 'rust_strength') marks an
--    imported workout; null is a session logged in the app. import_key is
--    the source, the start time to the second (as the file wrote it, when
--    it gives no time zone) and the name, hashed, and is
--    unique per person, so sending the same file again, or a chunk again
--    after a dropped connection, adds nothing twice. Neither can be changed
--    afterwards (a trigger keeps them), or clearing the mark would turn
--    years of imported history into "new" sessions.
--
-- 2. rpc_import_workouts writes one chunk in one transaction, as the caller
--    (security invoker), so the sets policy (0038: own workout, an exercise
--    they can see), the consent rule (0048) and the unit stamp (0053) apply
--    exactly as they do to a set logged in the app. It checks everything
--    first: at most 50 workouts and 3,000 sets a call, 150 sets a workout,
--    believable dates (from 2000, never in the future, at most a day long),
--    weights, reps, RPE and hold times in the ranges the app allows. The
--    estimated max is worked out here with the app's formula
--    (src/domain/recommender.ts e1rmFromSet), not taken from the phone.
--    A workout already in the log with the same start time and name,
--    imported or not, is skipped as a duplicate: that is how a Rust Strength
--    export imported back into the same account adds nothing.
--
-- 3. Rate: calls are logged in workout_import_calls (the person's own rows,
--    readable by them, in their data export, deleted with the account) and
--    one person's calls run one at a time. At most 200 calls an hour, 600 a
--    day, and 5,000 imported workouts a day: years of Strong history fit in
--    a few minutes, and a loop gets stopped.
--
-- WHAT IMPORTED HISTORY COUNTS FOR. The rule: it is your training history,
-- so everything that helps you train uses it; it was not earned in the app,
-- so nothing that is shown off, ranked or rewarded counts it. An import can
-- add years of sessions in a minute, typed by anyone into a spreadsheet.
--
--   Counts (unchanged, they read sets whatever their workout):
--     - the next-weight recommender, "last time", machine conversions and
--       progress charts (src/data/sets.ts)
--     - personal records and their history: v_exercise_prs and the plain
--       columns of v_all_time_totals, the Progress tab's figures, and the
--       records a new session is measured against (rpc_workout_summary and
--       the record count on a feed post, private.feed_posts)
--     - the AI coach (rpc_coach_context), which should know your history
--     - your own history list, workout screens, privacy export
--
--   Doesn't count (changed below):
--     - the friends feed and a friend's view of your posts: an imported
--       workout is never a post (private.feed_posts), for you or friends,
--       even with "Show my sessions in the feed" on, and even though the
--       Profile help says older sessions you log do appear
--     - streaks and consistency, yours and as friends see them
--       (streak_stats; the app's own streak drops them on the phone)
--     - the friends leaderboard: weight lifted and training time
--       (rpc_friend_leaderboard), and the streak and consistency there
--     - what friends see on your profile (rpc_friend_stats: workouts,
--       volume, sets, reps, time, training days, the strength score behind
--       your level; rpc_friend_prs: your bests and trophy shelf)
--     - XP, level and trophies: v_all_time_totals and v_exercise_prs get
--       earned_* columns that leave imports out, which the app's level and
--       trophies read (src/data/level.ts); rpc_weekly_coverage (the
--       all-muscle-groups-this-week trophy and Today's chart) leaves them out
--     - a referral: an invited friend's imported workouts never make them
--       count (private.referral_qualifies)
--     - notifications: nothing on the server sends any for a workout, and
--       the app's own (level-up, rating prompt, reminders) don't run for an
--       import
--
-- Additive: the new columns are null for every existing workout, so every
-- figure stays as it was. Apply before the app that imports ships (an older
-- app never sends imports and reads the views by name). Safe to re-run.

-- ---------------------------------------------------------------------------
-- 1. The mark on an imported workout
-- ---------------------------------------------------------------------------
alter table workouts add column if not exists import_source text;
alter table workouts add column if not exists import_key text;

alter table workouts drop constraint if exists workouts_import_source_check;
alter table workouts add constraint workouts_import_source_check
  check (import_source is null or import_source in ('strong', 'hevy', 'rust_strength'));
alter table workouts drop constraint if exists workouts_import_key_check;
alter table workouts add constraint workouts_import_key_check
  check ((import_key is null) = (import_source is null)
         and (import_key is null or char_length(import_key) <= 100));

create unique index if not exists workouts_import_key_per_user
  on workouts (user_id, import_key) where import_key is not null;

-- An imported workout stays imported, and a logged one stays logged.
create or replace function private.workouts_keep_import_mark()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.import_source := old.import_source;
  new.import_key := old.import_key;
  return new;
end;
$$;

revoke all on function private.workouts_keep_import_mark() from public, anon, authenticated;

drop trigger if exists workouts_keep_import_mark on workouts;
create trigger workouts_keep_import_mark
  before update of import_source, import_key on workouts
  for each row execute function private.workouts_keep_import_mark();

-- ---------------------------------------------------------------------------
-- 2. The call log, for the rate limits
-- ---------------------------------------------------------------------------
create table if not exists workout_import_calls (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  called_at      timestamptz not null default now(),
  source         text not null check (source in ('strong', 'hevy', 'rust_strength')),
  -- Insertable from the app (the RPC runs as the caller), so held to what a
  -- real call can log: a row can only make the limits tighter, never looser.
  workouts_sent  int not null check (workouts_sent between 0 and 50),
  workouts_added int not null check (workouts_added between 0 and workouts_sent),
  sets_added     int not null check (sets_added between 0 and 3000)
);
create index if not exists workout_import_calls_user_idx on workout_import_calls (user_id, called_at desc);

-- And always stamped now, so a row can't be dated out of the window.
create or replace function private.workout_import_calls_stamp()
returns trigger
language plpgsql
set search_path = public, pg_catalog
as $$
begin
  new.called_at := now();
  return new;
end;
$$;
revoke all on function private.workout_import_calls_stamp() from public, anon, authenticated;
drop trigger if exists workout_import_calls_stamp on workout_import_calls;
create trigger workout_import_calls_stamp
  before insert on workout_import_calls
  for each row execute function private.workout_import_calls_stamp();

alter table workout_import_calls enable row level security;
-- Your own rows: read them, and rpc_import_workouts (run as you) adds them.
-- No update or delete, so the limits can't be reset from the app.
drop policy if exists workout_import_calls_select_own on workout_import_calls;
create policy workout_import_calls_select_own on workout_import_calls
  for select to authenticated using (user_id = auth.uid());
drop policy if exists workout_import_calls_insert_own on workout_import_calls;
create policy workout_import_calls_insert_own on workout_import_calls
  for insert to authenticated with check (user_id = auth.uid());
revoke all on workout_import_calls from anon, authenticated;
grant select, insert on workout_import_calls to authenticated;

-- ---------------------------------------------------------------------------
-- 3. rpc_import_workouts
-- ---------------------------------------------------------------------------
-- p_workouts: [{ started_at, ended_at, name, note, sets: [{ exercise_id,
-- weight, reps, rpe, is_warmup, is_bodyweight, added_weight, assist_weight,
-- duration_seconds, performed_at }] }], weights in p_unit (converted to the
-- profile's unit by the 0053 trigger). Sets keep their order. A set without
-- its own time (Strong and Hevy don't record one) is stamped a second after
-- the one before, from the workout's start; one with a time (a Rust Strength
-- export) keeps it, within a day of its workout.
create or replace function rpc_import_workouts(
  p_source   text,
  p_unit     text,
  p_workouts jsonb
)
returns table (added int, duplicates int, sets_added int)
language plpgsql
security invoker
set search_path = public, pg_catalog
as $$
declare
  uid          uuid := auth.uid();
  v_max_weight double precision;
  v_count      int;
  v_calls_hour int;
  v_calls_day  int;
  v_added_day  int;
  v_total_sets int := 0;
  v_low        int;
  v_high       int;
  w            jsonb;
  s            jsonb;
  v_start      timestamptz;
  v_end        timestamptz;
  v_at         timestamptz;
  v_name       text;
  v_note       text;
  v_key        text;
  v_id         uuid;
  v_rows       int;
  v_added      int := 0;
  v_dupes      int := 0;
  v_sets       int := 0;
begin
  if uid is null then
    raise exception 'Sign in to import workouts.' using errcode = '42501';
  end if;
  if p_source is null or p_source not in ('strong', 'hevy', 'rust_strength') then
    raise exception 'Unknown import source.' using errcode = '22023';
  end if;
  if p_unit is null or p_unit not in ('lb', 'kg') then
    raise exception 'Choose lb or kg.' using errcode = '22023';
  end if;
  if p_workouts is null or jsonb_typeof(p_workouts) <> 'array' then
    raise exception 'Send a list of workouts.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_workouts);
  if v_count = 0 then
    return query select 0, 0, 0;
    return;
  end if;
  if v_count > 50 then
    raise exception 'Send at most 50 workouts at a time.' using errcode = '22023';
  end if;
  -- About 1,000 lb in kg, and the same in lb with room for a sled.
  v_max_weight := case when p_unit = 'kg' then 1000 else 2200 end;

  -- Everything checked before anything is written.
  for w in select value from jsonb_array_elements(p_workouts) loop
    -- coalesce: a missing key's type is null, and a null test never raises.
    if jsonb_typeof(w) <> 'object'
       or coalesce(jsonb_typeof(w -> 'started_at'), 'null') <> 'string'
       or coalesce(jsonb_typeof(w -> 'ended_at'), 'null') <> 'string'
       or coalesce(jsonb_typeof(w -> 'sets'), 'null') <> 'array' then
      raise exception 'A workout is missing its times or sets.' using errcode = '22023';
    end if;
    begin
      v_start := (w ->> 'started_at')::timestamptz;
      v_end := (w ->> 'ended_at')::timestamptz;
    exception when others then
      raise exception 'A workout''s date couldn''t be read.' using errcode = '22023';
    end;
    if v_start < timestamptz '2000-01-01' or v_end < v_start
       or v_end > now() + interval '5 minutes'
       or v_end - v_start > interval '1 day' then
      raise exception 'A workout''s date isn''t believable: from 2000, not in the future, at most a day long.'
        using errcode = '22023';
    end if;
    if coalesce(jsonb_typeof(w -> 'local_start'), 'null') not in ('string', 'null')
       or coalesce(w ->> 'local_start', '2000-01-01T00:00:00') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$' then
      raise exception 'A workout''s local start time couldn''t be read.' using errcode = '22023';
    end if;
    if coalesce(jsonb_typeof(w -> 'name'), 'null') not in ('string', 'null')
       or char_length(btrim(coalesce(w ->> 'name', ''))) > 60 then
      raise exception 'Keep workout names to 60 characters.' using errcode = '22023';
    end if;
    if coalesce(jsonb_typeof(w -> 'note'), 'null') not in ('string', 'null')
       or char_length(coalesce(w ->> 'note', '')) > 2000 then
      raise exception 'Keep workout notes under 2000 characters.' using errcode = '22023';
    end if;
    if jsonb_array_length(w -> 'sets') = 0 or jsonb_array_length(w -> 'sets') > 150 then
      raise exception 'A workout has 1 to 150 sets.' using errcode = '22023';
    end if;
    v_total_sets := v_total_sets + jsonb_array_length(w -> 'sets');

    for s in select value from jsonb_array_elements(w -> 'sets') loop
      if jsonb_typeof(s) <> 'object'
         or coalesce(s ->> 'exercise_id', '') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
         or coalesce(jsonb_typeof(s -> 'weight'), 'null') <> 'number'
         or coalesce(jsonb_typeof(s -> 'reps'), 'null') <> 'number'
         or coalesce(jsonb_typeof(s -> 'rpe'), 'null') not in ('number', 'null')
         or coalesce(jsonb_typeof(s -> 'is_warmup'), 'null') not in ('boolean', 'null')
         or coalesce(jsonb_typeof(s -> 'is_bodyweight'), 'null') not in ('boolean', 'null')
         or coalesce(jsonb_typeof(s -> 'added_weight'), 'null') not in ('number', 'null')
         or coalesce(jsonb_typeof(s -> 'assist_weight'), 'null') not in ('number', 'null')
         or coalesce(jsonb_typeof(s -> 'duration_seconds'), 'null') not in ('number', 'null')
         or coalesce(jsonb_typeof(s -> 'performed_at'), 'null') not in ('string', 'null') then
        raise exception 'A set is missing its exercise, weight or reps.' using errcode = '22023';
      end if;
      if (s ->> 'weight')::float8 < 0 or (s ->> 'weight')::float8 > v_max_weight
         or coalesce((s ->> 'added_weight')::float8, 0) not between 0 and v_max_weight
         or coalesce((s ->> 'assist_weight')::float8, 0) not between 0 and v_max_weight then
        raise exception 'A weight is out of range.' using errcode = '22023';
      end if;
      if (s ->> 'reps')::numeric <> trunc((s ->> 'reps')::numeric)
         or (s ->> 'reps')::int not between 1 and 1000 then
        raise exception 'Reps are a whole number from 1 to 1000.' using errcode = '22023';
      end if;
      if (s ->> 'rpe') is not null and (s ->> 'rpe')::float8 not between 5 and 10 then
        raise exception 'RPE is 5 to 10.' using errcode = '22023';
      end if;
      if (s ->> 'duration_seconds') is not null and (
           (s ->> 'duration_seconds')::numeric <> trunc((s ->> 'duration_seconds')::numeric)
           or (s ->> 'duration_seconds')::int not between 1 and 86400
           or (s ->> 'reps')::int <> 1) then
        raise exception 'A hold is 1 second to a day, logged as one rep.' using errcode = '22023';
      end if;
      if (s ->> 'performed_at') is not null then
        begin
          v_at := (s ->> 'performed_at')::timestamptz;
        exception when others then
          raise exception 'A set''s time couldn''t be read.' using errcode = '22023';
        end;
        if v_at < v_start - interval '1 day' or v_at > v_end + interval '1 day'
           or v_at > now() + interval '5 minutes' then
          raise exception 'A set''s time is too far from its workout.' using errcode = '22023';
        end if;
      end if;
    end loop;
  end loop;
  if v_total_sets > 3000 then
    raise exception 'Send at most 3000 sets at a time.' using errcode = '22023';
  end if;

  -- RLS would refuse these anyway; this says why.
  if exists (
    select 1
    from jsonb_array_elements(p_workouts) wk, jsonb_array_elements(wk.value -> 'sets') st
    where not exists (
      select 1 from exercises e
      where e.id = (st.value ->> 'exercise_id')::uuid and (e.user_id is null or e.user_id = uid)
    )
  ) then
    raise exception 'An exercise in this import wasn''t found. Check the matches and try again.'
      using errcode = '22023';
  end if;

  -- One import at a time for each person, so the counts below can't be raced.
  perform pg_advisory_xact_lock(hashtextextended('rpc_import_workouts:' || uid::text, 0));
  select count(*) filter (where c.called_at > now() - interval '1 hour'),
         count(*),
         coalesce(sum(c.workouts_added), 0)
    into v_calls_hour, v_calls_day, v_added_day
    from workout_import_calls c
   where c.user_id = uid and c.called_at > now() - interval '1 day';
  if v_calls_hour >= 200 or v_calls_day >= 600 then
    raise exception 'That''s a lot of importing for one day. Try again tomorrow.' using errcode = '54000';
  end if;
  if v_added_day + v_count > 5000 then
    raise exception 'That''s the most workouts that can be imported in a day. Try again tomorrow.'
      using errcode = '54000';
  end if;

  select p.target_rep_low, p.target_rep_high into v_low, v_high from profiles p where p.user_id = uid;

  for w in select value from jsonb_array_elements(p_workouts) loop
    v_start := (w ->> 'started_at')::timestamptz;
    v_end := (w ->> 'ended_at')::timestamptz;
    v_name := nullif(btrim(w ->> 'name'), '');
    v_note := nullif(btrim(w ->> 'note'), '');
    -- Known by the file's own wall-clock text when it has no zone (Strong,
    -- Hevy), so a time-zone change between two imports of one file can't
    -- make every workout new; otherwise by the instant.
    v_key := p_source || ':' || md5(
      coalesce(w ->> 'local_start', extract(epoch from date_trunc('second', v_start))::bigint::text)
      || '|' || coalesce(lower(v_name), '')
    );

    -- Imported before, or the same session already in the log: same start
    -- second and the same name (no name matches no name). Two different
    -- sessions that happen to share a start second both go in.
    if exists (
      select 1 from workouts x
      where x.user_id = uid
        and (x.import_key = v_key
             or (date_trunc('second', x.started_at) = date_trunc('second', v_start)
                 and lower(coalesce(nullif(btrim(x.name), ''), '')) = lower(coalesce(v_name, ''))))
    ) then
      v_dupes := v_dupes + 1;
      continue;
    end if;

    v_id := null;
    insert into workouts (user_id, started_at, ended_at, name, note, import_source, import_key)
    values (uid, v_start, v_end, v_name, v_note, p_source, v_key)
    on conflict (user_id, import_key) where import_key is not null do nothing
    returning id into v_id;
    if v_id is null then
      v_dupes := v_dupes + 1;
      continue;
    end if;
    v_added := v_added + 1;

    insert into sets (user_id, workout_id, exercise_id, weight, reps, rpe, is_warmup, is_bodyweight,
                      assist_weight, added_weight, duration_seconds, target_rep_low, target_rep_high,
                      e1rm, order_index, performed_at, entered_unit)
    select uid, v_id, (x.s ->> 'exercise_id')::uuid, x.weight, x.reps, x.rpe, x.warmup,
           coalesce((x.s ->> 'is_bodyweight')::boolean, false),
           (x.s ->> 'assist_weight')::float8, (x.s ->> 'added_weight')::float8,
           (x.s ->> 'duration_seconds')::int,
           coalesce(v_low, 6), coalesce(v_high, 8),
           -- src/domain/recommender.ts e1rmFromSet: Epley on reps plus reps in
           -- reserve (10 - RPE, 0 to 5), at most 12, a true single as itself;
           -- none for a warm-up.
           case
             when x.warmup or x.weight <= 0 then 0
             when x.reps + x.rir = 1 then x.weight
             else round((x.weight * (1 + least(x.reps + x.rir, 12) / 30.0))::numeric, 1)::float8
           end,
           (x.i - 1)::int,
           coalesce((x.s ->> 'performed_at')::timestamptz, v_start + (x.i - 1) * interval '1 second'),
           p_unit::weight_unit
    from (
      select t.s, t.i,
             (t.s ->> 'weight')::float8 as weight,
             (t.s ->> 'reps')::int as reps,
             (t.s ->> 'rpe')::real as rpe,
             coalesce((t.s ->> 'is_warmup')::boolean, false) as warmup,
             case when (t.s ->> 'rpe') is null then 0
                  else greatest(0, least(5, 10 - (t.s ->> 'rpe')::float8)) end as rir
      from jsonb_array_elements(w -> 'sets') with ordinality as t(s, i)
    ) x;
    get diagnostics v_rows = row_count;
    v_sets := v_sets + v_rows;
  end loop;

  insert into workout_import_calls (user_id, source, workouts_sent, workouts_added, sets_added)
  values (uid, p_source, v_count, v_added, v_sets);

  return query select v_added, v_dupes, v_sets;
end $$;

revoke all on function rpc_import_workouts(text, text, jsonb) from public, anon;
grant execute on function rpc_import_workouts(text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Totals and bests: earned_* leaves imported workouts out (XP, level,
--    trophies). The plain columns are unchanged and still count everything
--    (your history). Appended at the end: `create or replace view` can only
--    add columns there.
-- ---------------------------------------------------------------------------
create or replace view v_all_time_totals
with (security_invoker = true) as
with set_totals as (
  select
    s.user_id,
    coalesce(sum(s.weight * s.reps), 0)::float8 as volume,
    coalesce(sum(s.reps), 0)::bigint          as total_reps,
    count(*)::bigint                          as total_sets,
    coalesce(sum(s.weight * s.reps) filter (where w.import_source is null), 0)::float8 as earned_volume,
    coalesce(sum(s.reps) filter (where w.import_source is null), 0)::bigint          as earned_reps,
    count(*) filter (where w.import_source is null)::bigint                          as earned_sets
  from sets s
  left join workouts w on w.id = s.workout_id
  group by s.user_id
),
workout_totals as (
  select
    user_id,
    count(*) filter (where ended_at is not null)::bigint as total_workouts,
    coalesce(sum(extract(epoch from (ended_at - started_at)))
      filter (where ended_at is not null), 0)::bigint    as total_seconds,
    count(*) filter (where ended_at is not null and import_source is null)::bigint as earned_workouts,
    coalesce(sum(extract(epoch from (ended_at - started_at)))
      filter (where ended_at is not null and import_source is null), 0)::bigint    as earned_seconds
  from workouts
  group by user_id
)
select
  coalesce(w.user_id, s.user_id)   as user_id,
  coalesce(s.volume, 0)::float8    as volume,
  coalesce(s.total_reps, 0)::bigint as total_reps,
  coalesce(s.total_sets, 0)::bigint as total_sets,
  coalesce(w.total_workouts, 0)::bigint as total_workouts,
  coalesce(w.total_seconds, 0)::bigint  as total_seconds,
  coalesce(s.earned_volume, 0)::float8     as earned_volume,
  coalesce(s.earned_reps, 0)::bigint       as earned_reps,
  coalesce(s.earned_sets, 0)::bigint       as earned_sets,
  coalesce(w.earned_workouts, 0)::bigint   as earned_workouts,
  coalesce(w.earned_seconds, 0)::bigint    as earned_seconds
from workout_totals w
full outer join set_totals s on s.user_id = w.user_id;

create or replace view v_exercise_prs
with (security_invoker = true) as
select
  s.user_id,
  s.exercise_id,
  e.name                         as exercise_name,
  e.muscle_group,
  max(s.e1rm)::float8            as best_e1rm,
  max(s.weight)::float8          as best_weight,
  max(s.weight * s.reps)::float8 as best_set_volume,
  max(s.reps)::int               as best_reps,
  -- Null for an exercise done only in imported workouts.
  (max(s.e1rm) filter (where w.import_source is null))::float8   as earned_best_e1rm,
  (max(s.weight) filter (where w.import_source is null))::float8 as earned_best_weight,
  (max(s.reps) filter (where w.import_source is null))::int      as earned_best_reps
from sets s
join exercises e on e.id = s.exercise_id
left join workouts w on w.id = s.workout_id
where s.is_warmup = false
group by s.user_id, s.exercise_id, e.name, e.muscle_group;

-- ---------------------------------------------------------------------------
-- 5. Streaks and consistency, and this week's muscle groups: as in 0051,
--    without imported workouts.
-- ---------------------------------------------------------------------------
create or replace function streak_stats(p_user uuid, p_today date)
returns table (current_streak int, best_streak int, consistency_30 int)
language sql
stable
set search_path = public
as $$
  with saved as (
    select (select p.time_zone from profiles p where p.user_id = p_user) as tz
  ),
  -- The athlete's zone and today, or UTC days to the caller's today without one.
  zone as (
    select coalesce(s.tz, 'UTC') as tz,
           case when s.tz is null then p_today else (now() at time zone s.tz)::date end as today
    from saved s
  ),
  covered as (
    select d, bool_or(trained) as trained
    from (
      select (wo.started_at at time zone z.tz)::date as d, true as trained
      from workouts wo
      cross join zone z
      where wo.user_id = p_user and wo.ended_at is not null
        and wo.import_source is null
      union all
      select (a.performed_at at time zone z.tz)::date, true
      from activities a
      cross join zone z
      where a.user_id = p_user
      union all
      select r.rest_date, false
      from rest_days r
      where r.user_id = p_user
    ) x
    where d <= (select z.today from zone z)
    group by d
  ),
  islands as (
    select d, trained, d - (row_number() over (order by d))::int as grp
    from covered
  ),
  runs as (
    select min(d) as start_d, max(d) as end_d,
           count(*) filter (where trained)::int as trained_days
    from islands
    group by grp
  )
  select
    coalesce((select r.trained_days from runs r where r.end_d >= (select z.today from zone z) - 1), 0),
    coalesce((select max(r.trained_days) from runs r), 0),
    round(100.0 * (select count(*) from covered c where c.d > (select z.today from zone z) - 30) / 30)::int;
$$;

revoke all on function streak_stats(uuid, date) from public, anon, authenticated;

create or replace function rpc_weekly_coverage(week_start date)
returns table (muscle_group muscle_group, set_count bigint)
language sql
security invoker
stable
set search_path = public
as $$
  with zone as (
    select coalesce((select p.time_zone from profiles p where p.user_id = auth.uid()), 'UTC') as tz
  )
  select e.muscle_group, count(*)::bigint
  from sets s
  join exercises e on e.id = s.exercise_id
  cross join zone z
  where s.user_id = auth.uid()
    and not exists (select 1 from workouts iw where iw.id = s.workout_id and iw.import_source is not null)
    and s.is_warmup = false
    -- A day either side covers any zone, and keeps the index on performed_at.
    and s.performed_at >= (week_start - 1)::timestamptz
    and s.performed_at < (week_start + 8)::timestamptz
    and (s.performed_at at time zone z.tz)::date >= week_start
    and (s.performed_at at time zone z.tz)::date < week_start + 7
  group by e.muscle_group;
$$;

revoke execute on function rpc_weekly_coverage(date) from public, anon;
grant execute on function rpc_weekly_coverage(date) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The feed: as in 0050, with imported workouts never a post.
-- ---------------------------------------------------------------------------
create or replace function private.feed_posts(
  p_limit  int,
  p_before timestamptz,
  p_author uuid
)
returns table (
  subject_type     text,
  subject_id       uuid,
  user_id          uuid,
  username         text,
  display_name     text,
  occurred_at      timestamptz,
  name             text,
  duration_seconds int,
  volume           double precision,
  total_sets       int,
  total_reps       int,
  exercise_names   text[],
  record_count     int,
  activity_kind    text,
  distance         double precision,
  distance_unit    text,
  badge_ids        text[],
  reaction_counts  jsonb,
  my_reaction      text,
  route_preview    text,
  featured_trophies text[],
  unit             text
)
language sql
set search_path = public
stable
as $$
with me as (
  select auth.uid() as uid
),
authors as (
  select
    case when f.requester_id = m.uid then f.addressee_id else f.requester_id end as uid
  from friendships f
  cross join me m
  where f.status = 'accepted'
    and (f.requester_id = m.uid or f.addressee_id = m.uid)
  union
  select uid from me
),
allowed as (
  select a.uid
  from authors a
  cross join me m
  where (p_author is null or a.uid = p_author)
    and (
      a.uid = m.uid
      or (
        coalesce((select p.share_workouts from profiles p where p.user_id = a.uid), true)
        and not exists (
          select 1 from user_blocks b
          where (b.blocker_id = m.uid and b.blocked_id = a.uid)
             or (b.blocker_id = a.uid and b.blocked_id = m.uid)
        )
      )
    )
),

-- Candidates first. These two reads are index-only work and cap how many rows
-- the aggregates below ever touch.
workout_candidates as (
  select w.id, w.user_id, w.started_at, w.ended_at, w.name
  from workouts w
  join allowed al on al.uid = w.user_id
  where w.ended_at is not null
    -- Imported history is never a post (0062).
    and w.import_source is null
    and (p_before is null or w.started_at < p_before)
  order by w.started_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100))
),
activity_candidates as (
  select a.id, a.user_id, a.performed_at, a.name, a.duration_seconds,
         a.kind, a.distance, a.distance_unit
  from activities a
  join allowed al on al.uid = a.user_id
  -- A run kept off the feed is still in your own.
  where (a.share_to_feed or a.user_id = auth.uid())
    and (p_before is null or a.performed_at < p_before)
  order by a.performed_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100))
),

workout_posts as (
  select
    'workout'::text                                                  as subject_type,
    w.id                                                             as subject_id,
    w.user_id                                                        as user_id,
    w.started_at                                                     as occurred_at,
    w.name                                                           as name,
    greatest(0, extract(epoch from (w.ended_at - w.started_at)))::int as duration_seconds,
    coalesce(agg.volume, 0)::float8                                  as volume,
    coalesce(agg.total_sets, 0)::int                                 as total_sets,
    coalesce(agg.total_reps, 0)::int                                 as total_reps,
    coalesce(names.names, '{}'::text[])                              as exercise_names,
    coalesce(recs.n, 0)::int                                         as record_count,
    null::text                                                       as activity_kind,
    null::float8                                                     as distance,
    null::text                                                       as distance_unit,
    null::text                                                       as route_preview
  from workout_candidates w
  left join lateral (
    select
      sum(s.weight * s.reps)
        filter (where w.user_id = auth.uid() or not private.reveals_bodyweight(s)) as volume,
      count(*)               as total_sets,
      sum(s.reps)            as total_reps
    from sets s
    where s.workout_id = w.id and s.user_id = w.user_id and s.is_warmup = false
  ) agg on true
  left join lateral (
    -- Exercises in the order they were first worked, so the chips read like
    -- the session did.
    select array_agg(x.ex_name order by x.first_order) as names
    from (
      select e.name as ex_name, min(s.order_index) as first_order
      from sets s
      join exercises e on e.id = s.exercise_id
      where s.workout_id = w.id and s.user_id = w.user_id and s.is_warmup = false
      group by e.name
    ) x
  ) names on true
  left join lateral (
    -- A record is an exercise whose heaviest weight or best e1RM in this
    -- session beat everything the user had done before it, counted once even
    -- if both did: the same records the workout summary shows
    -- (rpc_workout_summary, src/domain/workoutSummary.ts).
    select count(*)::int as n
    from (
      select s.exercise_id, max(s.weight) as best_weight, max(s.e1rm) as best_e1rm
      from sets s
      where s.workout_id = w.id and s.user_id = w.user_id and s.is_warmup = false
      group by s.exercise_id
    ) cur
    left join lateral (
      select max(p.weight) as weight, max(p.e1rm) as e1rm
      from sets p
      where p.user_id = w.user_id
        and p.exercise_id = cur.exercise_id
        and p.is_warmup = false
        and p.workout_id <> w.id
        and p.performed_at < w.started_at
    ) prev on true
    where (cur.best_weight > 0 and cur.best_weight > coalesce(prev.weight, 0))
       or (cur.best_e1rm > 0 and cur.best_e1rm > coalesce(prev.e1rm, 0))
  ) recs on true
),
activity_posts as (
  select
    'activity'::text        as subject_type,
    a.id                    as subject_id,
    a.user_id               as user_id,
    a.performed_at          as occurred_at,
    a.name                  as name,
    a.duration_seconds      as duration_seconds,
    0::float8               as volume,
    0                       as total_sets,
    0                       as total_reps,
    '{}'::text[]            as exercise_names,
    0                       as record_count,
    a.kind::text            as activity_kind,
    a.distance::float8      as distance,
    a.distance_unit::text   as distance_unit,
    -- The map only when its owner chose to share it (or it's your own run),
    -- and only the trimmed, simplified line: never the raw route, never the
    -- zones themselves.
    case
      when a.kind = 'run'
       and (a.user_id = auth.uid()
            or exists (select 1 from runs rn where rn.activity_id = a.id and rn.map_visibility = 'friends'))
      then run_shared_route(a.id)
    end                     as route_preview
  from activity_candidates a
),
posts as (
  select * from workout_posts
  union all
  select * from activity_posts
  order by occurred_at desc
  limit greatest(1, least(coalesce(p_limit, 30), 100))
)
select
  p.subject_type,
  p.subject_id,
  p.user_id,
  pr.username,
  pr.display_name,
  p.occurred_at,
  p.name,
  p.duration_seconds,
  p.volume,
  p.total_sets,
  p.total_reps,
  p.exercise_names,
  p.record_count,
  p.activity_kind,
  p.distance,
  p.distance_unit,
  coalesce((
    select array_agg(pb.badge_id order by pb.granted_at)
    from profile_badges pb
    where pb.user_id = p.user_id
  ), '{}'::text[]) as badge_ids,
  coalesce((
    select jsonb_object_agg(r.reaction, r.n)
    from (
      select fr.reaction, count(*) as n
      from feed_reactions fr
      where fr.subject_type = p.subject_type and fr.subject_id = p.subject_id
      group by fr.reaction
    ) r
  ), '{}'::jsonb) as reaction_counts,
  (
    select fr.reaction
    from feed_reactions fr
    where fr.subject_type = p.subject_type
      and fr.subject_id = p.subject_id
      and fr.user_id = auth.uid()
  ) as my_reaction,
  p.route_preview,
  coalesce(pr.featured_trophies, '{}'::text[]) as featured_trophies,
  pr.unit::text as unit
from posts p
join profiles pr on pr.user_id = p.user_id
order by p.occurred_at desc;
$$;

-- Reached only through rpc_friend_feed and rpc_friend_posts (0035), which run as its owner.
revoke all on function private.feed_posts(int, timestamptz, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. The friends leaderboard: as in 0046, without imported workouts' weight
--    and time (the streak and consistency come from streak_stats above).
-- ---------------------------------------------------------------------------
create or replace function rpc_friend_leaderboard(
  p_since timestamptz default null,
  p_today date default current_date
)
returns table (
  user_id          uuid,
  username         text,
  display_name     text,
  unit             weight_unit,
  is_me            boolean,
  total_volume     double precision,
  workout_seconds  bigint,
  activity_seconds bigint,
  current_streak   int,
  consistency_30   int,
  run_distance_m   double precision,
  steps            bigint
)
language sql
security definer
set search_path = public
stable
as $$
  with people as (
    select auth.uid() as id
    union
    select case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
    from friendships f
    where f.status = 'accepted'
      and (f.requester_id = auth.uid() or f.addressee_id = auth.uid())
  )
  select
    p.user_id,
    p.username,
    p.display_name,
    p.unit,
    p.user_id = auth.uid(),
    coalesce(v.volume, 0)::float8,
    coalesce(t.seconds, 0)::bigint,
    coalesce(a.seconds, 0)::bigint,
    ss.current_streak,
    ss.consistency_30,
    coalesce(a.run_metres, 0)::float8,
    case when p.share_steps then coalesce(ds.steps, 0)::bigint end
  from people
  join profiles p on p.user_id = people.id
  left join lateral (
    select sum(s.weight * s.reps)
             filter (where p.user_id = auth.uid() or not private.reveals_bodyweight(s)) as volume
    from sets s
    join workouts wo on wo.id = s.workout_id
    where s.user_id = p.user_id
      and wo.ended_at is not null
      and wo.import_source is null
      and (p_since is null or wo.started_at >= p_since)
  ) v on true
  left join lateral (
    select sum(extract(epoch from (wo.ended_at - wo.started_at))) as seconds
    from workouts wo
    where wo.user_id = p.user_id
      and wo.ended_at is not null
      and wo.import_source is null
      and (p_since is null or wo.started_at >= p_since)
  ) t on true
  left join lateral (
    select
      sum(ac.duration_seconds) as seconds,
      sum(run_metres(ac)) filter (where ac.kind = 'run') as run_metres
    from activities ac
    where ac.user_id = p.user_id
      and (p_since is null or ac.performed_at >= p_since)
  ) a on true
  left join lateral (
    select sum(d.steps) as steps
    from daily_steps d
    where d.user_id = p.user_id
      -- The last n calendar days on the phone, today included: a 7-day
      -- board ending today starts six days earlier. No upper end, so a
      -- friend a time zone ahead still counts their own today.
      and (p_since is null
           or d.day > p_today - greatest(1, round(extract(epoch from (now() - p_since)) / 86400))::int)
  ) ds on true
  cross join lateral streak_stats(p.user_id, p_today) ss
  where auth.uid() is not null;
$$;

revoke all on function rpc_friend_leaderboard(timestamptz, date) from public, anon;
grant execute on function rpc_friend_leaderboard(timestamptz, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. What a friend sees on your profile: as in 0037, without imported
--    workouts. Same signatures and columns, so grants and apps carry on.
-- ---------------------------------------------------------------------------
create or replace function rpc_friend_prs(target uuid)
returns table (
  exercise_name text,
  best_weight   double precision,
  best_reps     int,
  best_e1rm     double precision,
  bodyweight    boolean
)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if target <> auth.uid() and not are_friends(auth.uid(), target) then
    raise exception 'not friends';
  end if;

  return query
  select
    x.ex_name,
    case when x.uses_bw and target <> auth.uid() then null else x.w_best end,
    x.r_best,
    case when x.uses_bw and target <> auth.uid() then null else x.e_best end,
    x.uses_bw
  from (
    select
      e.name                 as ex_name,
      max(s.weight)::float8  as w_best,
      max(s.reps)::int       as r_best,
      max(s.e1rm)::float8    as e_best,
      bool_or(
        e.load_type in ('bodyweight', 'assisted')
        or s.is_bodyweight
        or s.assist_weight is not null
        or s.added_weight is not null
      )                      as uses_bw
    from sets s
    join exercises e on e.id = s.exercise_id
    where s.user_id = target and s.is_warmup = false
      and not exists (select 1 from workouts iw where iw.id = s.workout_id and iw.import_source is not null)
    group by e.name
  ) x;
end $$;

revoke all on function rpc_friend_prs(uuid) from public, anon;
grant execute on function rpc_friend_prs(uuid) to authenticated;

create or replace function rpc_friend_stats(target uuid, p_today date default current_date)
returns table (
  user_id            uuid,
  username           text,
  display_name       text,
  total_workouts     bigint,
  total_volume       double precision,
  total_reps         bigint,
  total_sets         bigint,
  total_seconds      bigint,
  workout_dates      text[],
  activity_seconds   bigint,
  activity_count     bigint,
  activity_kinds     bigint,
  friend_count       bigint,
  current_streak     int,
  best_streak        int,
  consistency_30     int,
  run_distance_m     double precision,
  steps_total        bigint,
  reactions_received bigint,
  featured_trophies  text[],
  unit               text,
  strength_score     double precision
)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if target <> auth.uid() and not are_friends(auth.uid(), target) then
    raise exception 'not friends';
  end if;

  return query
  select
    p.user_id,
    p.username,
    p.display_name,
    coalesce(w.total_workouts, 0),
    coalesce(st.volume, 0)::float8,
    coalesce(st.total_reps, 0),
    coalesce(st.total_sets, 0),
    coalesce(w.total_seconds, 0),
    coalesce(w.dates, array[]::text[]),
    coalesce(a.total_seconds, 0),
    coalesce(a.total_activities, 0),
    coalesce(a.distinct_kinds, 0),
    coalesce(f.friend_count, 0),
    ss.current_streak,
    ss.best_streak,
    ss.consistency_30,
    coalesce(a.run_metres, 0)::float8,
    case when p.share_steps
      then coalesce((select sum(d.steps) from daily_steps d where d.user_id = p.user_id), 0)::bigint
    end,
    reactions_received(p.user_id),
    p.featured_trophies,
    p.unit::text,
    -- The sum of their best estimated max on each exercise, the figure their
    -- own phone scores XP from. A friend's total leaves out the exercises
    -- shown to them as BW, or it would give the bodyweight away.
    coalesce((
      select sum(b.best)
      from (
        select max(s2.e1rm) as best
        from sets s2
        join exercises e2 on e2.id = s2.exercise_id
        where s2.user_id = p.user_id and s2.is_warmup = false
          and not exists (select 1 from workouts iw where iw.id = s2.workout_id and iw.import_source is not null)
        group by lower(e2.name)
        having target = auth.uid() or not bool_or(private.reveals_bodyweight(s2))
      ) b
      where b.best > 0
    ), 0)::float8
  from profiles p
  -- Workouts on their own: joining sets here is what multiplied the time.
  left join lateral (
    select
      count(*) filter (where wo.ended_at is not null)::bigint as total_workouts,
      sum(extract(epoch from (wo.ended_at - wo.started_at)))
        filter (where wo.ended_at is not null)::bigint        as total_seconds,
      array_agg(distinct to_char(wo.started_at, 'YYYY-MM-DD'))
        filter (where wo.ended_at is not null)                as dates
    from workouts wo
    where wo.user_id = p.user_id
      and wo.import_source is null
  ) w on true
  left join lateral (
    select
      sum(s.weight * s.reps)
        filter (where target = auth.uid() or not private.reveals_bodyweight(s)) as volume,
      sum(s.reps)::bigint     as total_reps,
      count(*)::bigint        as total_sets
    from sets s
    where s.user_id = p.user_id
      and not exists (select 1 from workouts iw where iw.id = s.workout_id and iw.import_source is not null)
  ) st on true
  left join lateral (
    select
      sum(ac.duration_seconds)::bigint as total_seconds,
      count(*)::bigint                 as total_activities,
      count(distinct ac.kind)::bigint  as distinct_kinds,
      sum(run_metres(ac)) filter (where ac.kind = 'run') as run_metres
    from activities ac
    where ac.user_id = p.user_id
  ) a on true
  left join lateral (
    select count(*)::bigint as friend_count
    from friendships fr
    where fr.status = 'accepted'
      and (fr.requester_id = p.user_id or fr.addressee_id = p.user_id)
  ) f on true
  cross join lateral streak_stats(p.user_id, p_today) ss
  where p.user_id = target;
end $$;

revoke all on function rpc_friend_stats(uuid, date) from public, anon;
grant execute on function rpc_friend_stats(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Referrals: as in 0056, counting only workouts logged in the app.
-- ---------------------------------------------------------------------------
create or replace function private.referral_qualifies(p_invitee uuid, p_referrer uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  with joined as (select created_at from auth.users where id = p_invitee),
  real_workouts as (
    select w.id, w.started_at
    from workouts w, joined j
    where w.user_id = p_invitee
      and w.ended_at is not null
      and w.import_source is null
      and w.ended_at >= w.started_at
      and w.ended_at <= now()  -- a phone clock set ahead can't count tomorrow today
      and w.started_at >= j.created_at
      and w.started_at < j.created_at + interval '14 days'
      and w.ended_at < j.created_at + interval '14 days'
      and (select count(*) from sets s where s.workout_id = w.id and not s.is_warmup) >= 3
  )
  select
    (select count(*) from real_workouts) >= 3
    and (select count(distinct (started_at at time zone 'utc')::date) from real_workouts) >= 2
    and exists (
      select 1 from friendships f
      where f.status = 'accepted'
        and least(f.requester_id, f.addressee_id) = least(p_invitee, p_referrer)
        and greatest(f.requester_id, f.addressee_id) = greatest(p_invitee, p_referrer)
    )
    and not private.blocked_either_way(p_invitee, p_referrer);
$$;

revoke all on function private.referral_qualifies(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 10. Download my data: as in 0058, with the import calls. Workouts and sets
--     already go out whole (to_jsonb), new columns included. Deleting the
--     account removes the calls with it (on delete cascade).
-- ---------------------------------------------------------------------------
create or replace function rpc_export_my_data()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  return private.export_before_referrals() || jsonb_build_object(
    'referrals', jsonb_build_object(
      -- Who you said invited you.
      'invited_by', (select jsonb_build_object('username', p.username, 'named_at', rf.created_at,
                                               'counted_at', rf.qualified_at)
                     from referrals rf left join profiles p on p.user_id = rf.referrer_id
                     where rf.invitee_id = uid),
      -- Friends who named you: counts only, as the app shows.
      'invited', (select jsonb_build_object('counted', count(*))
                  from referrals rf where rf.referrer_id = uid and rf.qualified_at is not null),
      'rewards', (select coalesce(jsonb_agg(to_jsonb(rw) - 'user_id' - 'claimed_at' - 'attempts' - 'retry_at' order by rw.rung), '[]'::jsonb)
                  from referral_rewards rw where rw.user_id = uid)
    ),
    -- Each import call (0062). The workouts it added are under workouts,
    -- with their import_source and import_key.
    'workout_imports', (select coalesce(jsonb_agg(to_jsonb(c) - 'user_id' order by c.called_at), '[]'::jsonb)
                        from workout_import_calls c where c.user_id = uid)
  );
end $$;

revoke all on function rpc_export_my_data() from public, anon;
grant execute on function rpc_export_my_data() to authenticated;
