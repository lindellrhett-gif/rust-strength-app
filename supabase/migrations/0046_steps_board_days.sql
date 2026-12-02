-- 0046_steps_board_days.sql
--
-- Bug 14 from the December 2026 audit. The 7-day board added up 8 days of
-- steps, and the 30-day board 31. The app sends the start of the window as an
-- instant, now less seven days; this turned that into its UTC date and
-- counted from it, which takes in a whole extra date on top of today.
--
-- Steps are stored by the phone's own calendar date, so they're counted now
-- as the last n dates ending on p_today, the phone's today, where n is the
-- window's length in days. Workouts and activities keep the rolling window,
-- since they have times. Worked out on the server, so 1.2.2, already on
-- phones, gets the right total too.
--
-- rpc_friend_leaderboard is as in 0037 apart from the steps window. Same
-- signature, so its grants stay. Safe to re-run.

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
      and (p_since is null or wo.started_at >= p_since)
  ) v on true
  left join lateral (
    select sum(extract(epoch from (wo.ended_at - wo.started_at))) as seconds
    from workouts wo
    where wo.user_id = p.user_id
      and wo.ended_at is not null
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
