-- 0040_coach.sql
--
-- The AI coach (store/COACH.md), a Rust Strength Pro feature.
--
-- 1. Two answers on the profile: when the person agreed to the coach reading
--    their training (null means never, or turned off), and whether they said
--    they're 18 or older. Under 18 the coach runs in teen mode: no calorie
--    deficits, weight-loss targets or cutting advice.
-- 2. coach_messages: the chat, the note after a workout and the Monday
--    check-in. Only the coach function writes them (with the service role);
--    the person can read and delete their own, and they leave with the
--    account.
-- 3. coach_usage: one row per call to the AI, with its token counts and an
--    estimated cost. It is what the caps count, so the person can read their
--    own rows but not change or delete them. Deleting the coach history
--    doesn't hand the calls back, and a deleted note or check-in isn't made
--    again.
-- 4. coach_reserve: checks Pro, consent and the caps and records the call, in
--    one locked step so two messages sent at once can't both slip under them.
--    Only the coach function (the service role) can call it.
-- 5. rpc_coach_quota: what's left, for the app.
-- 6. rpc_coach_context: the summary of the person's own last 8 weeks the
--    coach reads. It runs as the caller, so row-level security keeps it to
--    their own data; friends' data and steps are never in it.
-- 7. "Download my data" gains the coach history and usage.
--
-- The caps (also in supabase/functions/_shared/coach.ts and the app) count
-- rolling windows, not calendar days, so the phone's time zone can't move
-- them: 20 chat messages in any 24 hours and 150 in any 30 days; 6 workout
-- notes in 24 hours and 60 in 30 days; one check-in per week, at most 8 calls
-- in 30 days. Notes and check-ins don't count toward the chat cap.
--
-- APPLY ONLY with the owner's OK, before the coach function is deployed.

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 1. Profile answers.
-- ---------------------------------------------------------------------------
alter table profiles add column if not exists coach_consented_at timestamptz;
alter table profiles add column if not exists coach_adult boolean;

-- ---------------------------------------------------------------------------
-- 2. Messages.
-- ---------------------------------------------------------------------------
create table if not exists coach_messages (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('chat', 'workout_note', 'weekly')),
  role        text not null check (role in ('user', 'assistant')),
  content     text not null check (char_length(content) between 1 and 20000),
  -- The workout a note is about, and the Monday a check-in covers the week
  -- before.
  workout_id  uuid references workouts (id) on delete cascade,
  week_start  date,
  created_at  timestamptz not null default now(),
  check ((kind = 'workout_note') = (workout_id is not null)),
  check ((kind = 'weekly') = (week_start is not null))
);

create index if not exists coach_messages_user_created on coach_messages (user_id, created_at desc);
-- One note per workout and one check-in per week: asking again returns it.
create unique index if not exists coach_messages_one_note
  on coach_messages (workout_id) where kind = 'workout_note' and role = 'assistant';
create unique index if not exists coach_messages_one_weekly
  on coach_messages (user_id, week_start) where kind = 'weekly' and role = 'assistant';

alter table coach_messages enable row level security;
drop policy if exists coach_messages_select_own on coach_messages;
create policy coach_messages_select_own on coach_messages
  for select to authenticated using (user_id = auth.uid());
drop policy if exists coach_messages_delete_own on coach_messages;
create policy coach_messages_delete_own on coach_messages
  for delete to authenticated using (user_id = auth.uid());
-- Read and delete only, not even truncate.
revoke all on coach_messages from anon, authenticated;
grant select, delete on coach_messages to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Usage.
-- ---------------------------------------------------------------------------
create table if not exists coach_usage (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  kind                text not null check (kind in ('chat', 'workout_note', 'weekly')),
  created_at          timestamptz not null default now(),
  -- What a note or check-in was about, so it's made only once.
  workout_id          uuid references workouts (id) on delete set null,
  week_start          date,
  -- Filled in once the AI has answered. A call that fails is deleted, so it
  -- doesn't use up the cap.
  model               text,
  input_tokens        int,
  output_tokens       int,
  cache_read_tokens   int,
  cache_write_tokens  int,
  cost_usd            numeric(10, 6)
);

create index if not exists coach_usage_user_created on coach_usage (user_id, created_at desc);
create index if not exists coach_usage_workout on coach_usage (workout_id) where workout_id is not null;
create index if not exists coach_usage_week on coach_usage (user_id, week_start) where week_start is not null;

alter table coach_usage enable row level security;
drop policy if exists coach_usage_select_own on coach_usage;
create policy coach_usage_select_own on coach_usage
  for select to authenticated using (user_id = auth.uid());
revoke all on coach_usage from anon, authenticated;
grant select on coach_usage to authenticated;

-- ---------------------------------------------------------------------------
-- A time zone name from the phone, or UTC. Only real zone names (like
-- America/Chicago), not POSIX strings like "X+1:15" that can shift the clock
-- by days. The zone only sets "today" for the summary; the caps don't use it.
-- ---------------------------------------------------------------------------
create or replace function private.coach_tz(p_tz text)
returns text
language sql
stable
set search_path = pg_catalog
as $$
  select coalesce((select n.name from pg_timezone_names n where n.name = p_tz limit 1), 'UTC')
$$;

grant usage on schema private to authenticated, service_role;
revoke all on function private.coach_tz(text) from public, anon;
grant execute on function private.coach_tz(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Reserve a call: Pro, consent, the caps, then a usage row, under a lock.
--    A note needs its workout and a check-in its week, and each is made once:
--    a usage row for it already (done, or under way) means no new call.
-- ---------------------------------------------------------------------------
drop function if exists coach_reserve(uuid, text, text);
create or replace function coach_reserve(
  p_user    uuid,
  p_kind    text,
  p_workout uuid default null,
  p_week    date default null
)
returns table (status text, usage_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  used_day   int;
  used_month int;
  new_id     uuid;
begin
  if p_kind not in ('chat', 'workout_note', 'weekly')
     or (p_kind = 'workout_note' and p_workout is null)
     or (p_kind = 'weekly' and p_week is null) then
    return query select 'bad_kind'::text, null::uuid;
    return;
  end if;

  -- One reservation at a time per person.
  perform pg_advisory_xact_lock(hashtext('coach:' || p_user::text));

  if not has_pro(p_user) then
    return query select 'not_pro'::text, null::uuid;
    return;
  end if;
  if not exists (select 1 from profiles p where p.user_id = p_user and p.coach_consented_at is not null) then
    return query select 'no_consent'::text, null::uuid;
    return;
  end if;

  if (p_kind = 'workout_note' and exists (
        select 1 from coach_usage u where u.user_id = p_user and u.workout_id = p_workout))
     or (p_kind = 'weekly' and exists (
        select 1 from coach_usage u where u.user_id = p_user and u.kind = 'weekly' and u.week_start = p_week)) then
    return query select 'done_before'::text, null::uuid;
    return;
  end if;

  select count(*) filter (where u.created_at > now() - interval '24 hours'),
         count(*)
    into used_day, used_month
  from coach_usage u
  where u.user_id = p_user and u.kind = p_kind and u.created_at > now() - interval '30 days';

  if (p_kind = 'chat' and used_day >= 20)
     or (p_kind = 'workout_note' and used_day >= 6) then
    return query select 'limit_day'::text, null::uuid;
    return;
  end if;
  if (p_kind = 'chat' and used_month >= 150)
     or (p_kind = 'workout_note' and used_month >= 60)
     or (p_kind = 'weekly' and used_month >= 8) then
    return query select 'limit_month'::text, null::uuid;
    return;
  end if;

  insert into coach_usage (user_id, kind, workout_id, week_start)
  values (p_user, p_kind, p_workout, p_week)
  returning id into new_id;
  return query select 'ok'::text, new_id;
end $$;

revoke all on function coach_reserve(uuid, text, uuid, date) from public, anon, authenticated;
grant execute on function coach_reserve(uuid, text, uuid, date) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Chat messages used in the last 24 hours and 30 days, for the app.
--    Counts the caller's own rows only.
-- ---------------------------------------------------------------------------
drop function if exists rpc_coach_quota(text);
create or replace function rpc_coach_quota()
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'day_used',    (select count(*) from coach_usage u
                    where u.user_id = auth.uid() and u.kind = 'chat' and u.created_at > now() - interval '24 hours'),
    'day_limit',   20,
    'month_used',  (select count(*) from coach_usage u
                    where u.user_id = auth.uid() and u.kind = 'chat' and u.created_at > now() - interval '30 days'),
    'month_limit', 150
  )
$$;

revoke all on function rpc_coach_quota() from public, anon;
grant execute on function rpc_coach_quota() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The coach's summary of the caller's last 8 weeks. Runs as the caller.
--    Weights are in the profile's unit, as they were logged; body weights in
--    kilograms. p_workout adds every set of one finished workout, for the
--    note after it.
-- ---------------------------------------------------------------------------
create or replace function rpc_coach_context(p_tz text default 'UTC', p_workout uuid default null)
returns jsonb
language plpgsql
stable
set search_path = public
as $$
declare
  uid   uuid := auth.uid();
  tz    text := private.coach_tz(p_tz);
  today date := (now() at time zone tz)::date;
  since timestamptz := (today - 55)::timestamp at time zone tz;
  result jsonb;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;

  with
  w as (
    select w.id, w.name, w.started_at, w.ended_at, (w.started_at at time zone tz)::date as day
    from workouts w
    where w.user_id = uid and w.ended_at is not null and w.started_at >= since
  ),
  s as (
    select s.*, e.name as ex_name, e.muscle_group::text as muscle, w.day
    from sets s
    join w on w.id = s.workout_id
    join exercises e on e.id = s.exercise_id
    where s.user_id = uid and not s.is_warmup
  ),
  best_set as (
    select distinct on (s.workout_id, s.exercise_id)
           s.workout_id, s.exercise_id, s.ex_name, s.muscle, s.weight, s.reps, s.rpe, s.e1rm, s.is_bodyweight
    from s
    order by s.workout_id, s.exercise_id, s.e1rm desc, s.weight desc
  ),
  per_ex as (
    select s.workout_id, s.exercise_id, count(*)::int as sets, min(s.order_index) as first_order
    from s group by s.workout_id, s.exercise_id
  ),
  top_ex as (
    select s.exercise_id, count(*) as n from s group by s.exercise_id order by n desc limit 12
  )
  select jsonb_build_object(
    'today',     today,
    'weekday',   to_char(today, 'FMDay'),
    'unit',      p.unit,
    'rep_range', jsonb_build_array(p.target_rep_low, p.target_rep_high),
    'body_weight_profile', p.body_weight,
    'equipment', to_jsonb(p.equipment),
    'adult',     p.coach_adult,

    'workouts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', w.day,
        'name', w.name,
        'minutes', round(extract(epoch from (w.ended_at - w.started_at)) / 60),
        'exercises', coalesce((
          select jsonb_agg(jsonb_build_object(
            'name', b.ex_name, 'muscle', b.muscle, 'sets', pe.sets,
            'top_weight', b.weight, 'top_reps', b.reps, 'top_rpe', b.rpe,
            'e1rm', round(b.e1rm::numeric, 1), 'bodyweight', b.is_bodyweight
          ) order by pe.first_order)
          from per_ex pe
          join best_set b on b.workout_id = pe.workout_id and b.exercise_id = pe.exercise_id
          where pe.workout_id = w.id
        ), '[]'::jsonb)
      ) order by w.started_at desc)
      from (select * from w order by started_at desc limit 40) w
    ), '[]'::jsonb),

    'weeks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'week_start', wk.week_start,
        'workouts', (select count(*) from w where date_trunc('week', w.day)::date = wk.week_start),
        'sets', (select count(*) from s where date_trunc('week', s.day)::date = wk.week_start),
        'volume', (select round(coalesce(sum(s.weight * s.reps), 0)::numeric)
                   from s where date_trunc('week', s.day)::date = wk.week_start and not s.is_bodyweight),
        'activities', (select count(*) from activities a
                       where a.user_id = uid and a.performed_at >= since
                         and date_trunc('week', (a.performed_at at time zone tz)::date)::date = wk.week_start),
        'sets_by_muscle', coalesce((
          select jsonb_object_agg(m.muscle, m.n)
          from (select s.muscle, count(*) as n from s
                where date_trunc('week', s.day)::date = wk.week_start group by s.muscle) m
        ), '{}'::jsonb)
      ) order by wk.week_start desc)
      from (select distinct date_trunc('week', d)::date as week_start
            from generate_series(today - 55, today, interval '1 day') d) wk
    ), '[]'::jsonb),

    'trends', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', e.name,
        'muscle', e.muscle_group::text,
        'weekly_best_e1rm', (
          select jsonb_agg(jsonb_build_object('week_start', x.week_start, 'e1rm', x.best) order by x.week_start)
          from (select date_trunc('week', s.day)::date as week_start, round(max(s.e1rm)::numeric, 1) as best
                from s where s.exercise_id = t.exercise_id group by 1) x
        ),
        'best_ever_e1rm', (select round(max(a.e1rm)::numeric, 1) from sets a
                           where a.user_id = uid and a.exercise_id = t.exercise_id and not a.is_warmup),
        'best_ever_on', (select (a.performed_at at time zone tz)::date from sets a
                         where a.user_id = uid and a.exercise_id = t.exercise_id and not a.is_warmup
                         order by a.e1rm desc, a.performed_at limit 1)
      ) order by t.n desc)
      from top_ex t join exercises e on e.id = t.exercise_id
    ), '[]'::jsonb),

    'activities', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', (a.performed_at at time zone tz)::date,
        'kind', a.kind::text,
        'name', a.name,
        'minutes', round(a.duration_seconds / 60.0),
        'distance', a.distance,
        'distance_unit', a.distance_unit
      ) order by a.performed_at desc)
      from (select * from activities a where a.user_id = uid and a.performed_at >= since
            order by a.performed_at desc limit 40) a
    ), '[]'::jsonb),

    'nutrition', (
      with days as (
        select d.day, sum(d.kcal) as kcal, sum(d.protein_g) as protein, sum(d.carbs_g) as carbs, sum(d.fat_g) as fat
        from diary_entries d
        where d.user_id = uid and d.day between today - 27 and today - 1
        group by d.day
      ),
      goal as (
        select g.kcal, g.protein_g, g.carbs_g, g.fat_g from nutrition_goals g
        where g.user_id = uid and g.starts_on <= today
        order by g.starts_on desc limit 1
      )
      select case when (select count(*) from days) = 0 then null else jsonb_build_object(
        'days_logged_of_last_27', (select count(*) from days),
        'avg_kcal',      (select round(avg(kcal)::numeric) from days),
        'avg_protein_g', (select round(avg(protein)::numeric) from days),
        'avg_carbs_g',   (select round(avg(carbs)::numeric) from days),
        'avg_fat_g',     (select round(avg(fat)::numeric) from days),
        'goal', (select to_jsonb(goal) from goal),
        'protein_goal_days_hit', (select count(*) from days, goal
                                  where goal.protein_g is not null and days.protein >= goal.protein_g)
      ) end
    ),

    'weigh_ins_kg', coalesce((
      select jsonb_agg(jsonb_build_object('date', b.measured_on, 'kg', round(b.kg::numeric, 1)) order by b.measured_on)
      from body_weights b
      where b.user_id = uid and b.measured_on >= today - 55
    ), '[]'::jsonb),

    'focus_workout', (
      select jsonb_build_object(
        'date', (fw.started_at at time zone tz)::date,
        'name', fw.name,
        'minutes', round(extract(epoch from (fw.ended_at - fw.started_at)) / 60),
        'sets', coalesce((
          select jsonb_agg(jsonb_build_object(
            'exercise', e.name, 'weight', fs.weight, 'reps', fs.reps, 'rpe', fs.rpe,
            'warmup', fs.is_warmup, 'e1rm', round(fs.e1rm::numeric, 1)
          ) order by fs.order_index, fs.performed_at)
          from sets fs join exercises e on e.id = fs.exercise_id
          where fs.workout_id = fw.id and fs.user_id = uid
        ), '[]'::jsonb),
        'previous_best_e1rm', coalesce((
          select jsonb_object_agg(x.name, x.prev)
          from (
            select e.name, (select round(max(p.e1rm)::numeric, 1) from sets p
                            where p.user_id = uid and p.exercise_id = fs.exercise_id and not p.is_warmup
                              and p.workout_id <> fw.id and p.performed_at < fw.started_at) as prev
            from (select distinct exercise_id from sets where workout_id = fw.id and user_id = uid) fs
            join exercises e on e.id = fs.exercise_id
          ) x where x.prev is not null
        ), '{}'::jsonb)
      )
      from workouts fw
      where p_workout is not null and fw.id = p_workout and fw.user_id = uid and fw.ended_at is not null
    )
  )
  into result
  from profiles p
  where p.user_id = uid;

  return result;
end $$;

revoke all on function rpc_coach_context(text, uuid) from public, anon;
grant execute on function rpc_coach_context(text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. "Download my data": as in 0027, plus the coach under "coach".
-- ---------------------------------------------------------------------------
create or replace function rpc_export_my_data()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
stable
as $$
declare
  uid uuid := auth.uid();
  result jsonb;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;

  select jsonb_build_object(
    'exported_at', now(),
    'account', (
      select jsonb_build_object('email', u.email, 'created_at', u.created_at)
      from auth.users u where u.id = uid
    ),
    'profile',     (select to_jsonb(p) from profiles p where p.user_id = uid),
    'workouts',    (select coalesce(jsonb_agg(to_jsonb(w)), '[]'::jsonb) from workouts w where w.user_id = uid),
    'sets',        (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from sets s where s.user_id = uid),
    'activities',  (select coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) from activities a where a.user_id = uid),
    'rest_days',   (select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from rest_days r where r.user_id = uid),
    'templates',   (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from workout_templates t where t.user_id = uid),
    'planned',     (select coalesce(jsonb_agg(to_jsonb(pl)), '[]'::jsonb) from planned_sessions pl where pl.user_id = uid),
    'machines',    (select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) from machines m where m.user_id = uid),
    'gyms',        (select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) from gyms g where g.user_id = uid),
    'custom_exercises', (select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) from exercises e where e.user_id = uid),
    'friendships', (select coalesce(jsonb_agg(to_jsonb(f)), '[]'::jsonb) from friendships f
                    where f.requester_id = uid or f.addressee_id = uid),
    'blocks',      (select coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) from user_blocks b where b.blocker_id = uid),
    'badges',      (select coalesce(jsonb_agg(to_jsonb(pb)), '[]'::jsonb) from profile_badges pb where pb.user_id = uid),
    'reactions',   (select coalesce(jsonb_agg(to_jsonb(fr)), '[]'::jsonb) from feed_reactions fr where fr.user_id = uid),
    -- Running (0015 onwards). Routes come out as GeoJSON, which any mapping
    -- tool can open (longitude, latitude, altitude in metres), with the
    -- seconds from the start at each point alongside as route_times.
    'runs',        (select coalesce(jsonb_agg(
                      (to_jsonb(rn) - 'route')
                      || jsonb_build_object('route', case when rn.route is null then null
                                                          else ST_AsGeoJSON(rn.route)::jsonb end)
                      || jsonb_build_object('route_times', (
                           select array_agg(ST_M(dp.geom)::int order by dp.path[1])
                           from ST_DumpPoints(rn.route) dp))
                    ), '[]'::jsonb) from runs rn where rn.user_id = uid),
    'run_best_efforts', (select coalesce(jsonb_agg(to_jsonb(be)), '[]'::jsonb) from run_best_efforts be where be.user_id = uid),
    'run_privacy_zones', (select coalesce(jsonb_agg(jsonb_build_object(
                      'id', z.id, 'label', z.label, 'radius_m', z.radius_m, 'created_at', z.created_at,
                      'lat', ST_Y(z.center::geometry), 'lon', ST_X(z.center::geometry)
                    )), '[]'::jsonb) from run_privacy_zones z where z.user_id = uid),
    'saved_routes', (select coalesce(jsonb_agg(
                      (to_jsonb(sr) - 'route') || jsonb_build_object('route', ST_AsGeoJSON(sr.route)::jsonb)
                    ), '[]'::jsonb) from saved_routes sr where sr.user_id = uid),
    'run_preferences', (select to_jsonb(rp) from run_preferences rp where rp.user_id = uid),
    -- Daily step totals, only ever uploaded while sharing them is on (0024).
    'daily_steps', (select coalesce(jsonb_agg(to_jsonb(ds) order by ds.day), '[]'::jsonb)
                    from daily_steps ds where ds.user_id = uid),
    -- Rust Strength Pro, as last reported by RevenueCat (0026). RevenueCat
    -- and Apple keep their own purchase records.
    'subscription', (select to_jsonb(sb) from subscriptions sb where sb.user_id = uid),
    -- The food diary (0027). Your own foods and recipes only, not the shared
    -- USDA catalog, and without the search index.
    'nutrition', jsonb_build_object(
      'settings',      (select to_jsonb(ns) from nutrition_settings ns where ns.user_id = uid),
      'goals',         (select coalesce(jsonb_agg(to_jsonb(g) order by g.starts_on), '[]'::jsonb)
                        from nutrition_goals g where g.user_id = uid),
      'foods',         (select coalesce(jsonb_agg(to_jsonb(f) - 'search' order by f.created_at), '[]'::jsonb)
                        from foods f where f.owner_id = uid),
      'food_portions', (select coalesce(jsonb_agg(to_jsonb(fp)), '[]'::jsonb)
                        from food_portions fp join foods f on f.id = fp.food_id where f.owner_id = uid),
      'recipe_items',  (select coalesce(jsonb_agg(to_jsonb(ri) order by ri.recipe_id, ri.position), '[]'::jsonb)
                        from recipe_items ri join foods r on r.id = ri.recipe_id where r.owner_id = uid),
      'diary_entries', (select coalesce(jsonb_agg(to_jsonb(e) order by e.day, e.logged_at), '[]'::jsonb)
                        from diary_entries e where e.user_id = uid),
      'diary_days',    (select coalesce(jsonb_agg(to_jsonb(d) order by d.day), '[]'::jsonb)
                        from diary_days d where d.user_id = uid),
      'saved_meals',   (select coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('items', (
                          select coalesce(jsonb_agg(to_jsonb(i) order by i.position), '[]'::jsonb)
                          from saved_meal_items i where i.saved_meal_id = m.id))), '[]'::jsonb)
                        from saved_meals m where m.user_id = uid),
      'water_logs',    (select coalesce(jsonb_agg(to_jsonb(w) order by w.logged_at), '[]'::jsonb)
                        from water_logs w where w.user_id = uid),
      'body_weights',  (select coalesce(jsonb_agg(to_jsonb(b) order by b.measured_on), '[]'::jsonb)
                        from body_weights b where b.user_id = uid)
    ),
    -- The AI coach (0040): what you asked, what it answered, and each call.
    'coach', jsonb_build_object(
      'messages', (select coalesce(jsonb_agg(to_jsonb(cm) order by cm.created_at), '[]'::jsonb)
                   from coach_messages cm where cm.user_id = uid),
      'usage',    (select coalesce(jsonb_agg(to_jsonb(cu) order by cu.created_at), '[]'::jsonb)
                   from coach_usage cu where cu.user_id = uid)
    )
  ) into result;

  return result;
end $$;

revoke all on function rpc_export_my_data() from public, anon;
grant execute on function rpc_export_my_data() to authenticated;
