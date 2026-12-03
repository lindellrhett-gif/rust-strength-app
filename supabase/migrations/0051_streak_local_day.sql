-- 0051_streak_local_day.sql
--
-- Bug 5 from the December 2026 audit, and Rhett's answer to its question
-- (December 2, 2026): a workout or activity counts on the athlete's local
-- day when it started. Friends' streaks and consistency (streak_stats) used
-- the UTC day, so an 11 p.m. workout in Chicago landed on the next day and
-- didn't count for today. The phone already uses the local day for your own
-- streak (useWorkoutDates in src/data/stats.ts).
--
-- 1. profiles.time_zone: the phone's zone name (America/Chicago), saved by
--    the app when it changes. Null until then, which means UTC, as before.
--    A name the database doesn't know is saved as null, checked once here
--    so the streak functions don't look it up on every row.
-- 2. streak_stats groups each session by the local day in the athlete's
--    zone, and measures the streak to the athlete's own today, as their
--    phone does, not the viewer's (a viewer in Los Angeles is a day behind a
--    friend in Tokyo). Rest days are calendar dates already. Without a saved
--    zone it works as before: UTC days, to the viewer's today.
-- 3. rpc_weekly_coverage (your own sets by muscle this week) counts sets on
--    your local days from week_start, instead of from UTC midnight.
--
-- The zone is the one saved now, not the one where each session happened, so
-- after moving zones old sessions follow the new one, as they do on the
-- phone.
--
-- Additive: an app that never saves a zone keeps the UTC days.
-- Safe to re-run.

alter table profiles add column if not exists time_zone text;

create or replace function private.known_time_zone()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if new.time_zone is not null
     and not exists (select 1 from pg_timezone_names n where n.name = new.time_zone) then
    new.time_zone := null;
  end if;
  return new;
end;
$$;

revoke all on function private.known_time_zone() from public, anon, authenticated;

drop trigger if exists known_time_zone on profiles;
create trigger known_time_zone before insert or update of time_zone on profiles
  for each row execute function private.known_time_zone();

-- Anything saved before the check (a re-run), so no row can trip the
-- functions below.
update profiles p set time_zone = null
 where p.time_zone is not null
   and not exists (select 1 from pg_timezone_names n where n.name = p.time_zone);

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
