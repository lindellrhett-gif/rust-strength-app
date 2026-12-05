-- 0054_coach_heaviest_set.sql
--
-- The coach's workout summary names one set per exercise, and it was the set
-- with the best estimated 1RM, labelled "top". When a heavier set had a lower
-- estimate, the coach never saw it: on December 4, 2026 a bench workout had
-- 280 x 1 at RPE 9.5 (e1RM 294) and then 290 x 1 at RPE 10 (e1RM 290), and
-- the coach said the top set was 280 and that 290 hadn't been saved.
--
-- rpc_coach_context now also returns, per exercise in each workout, the
-- heaviest working set (heaviest_weight, heaviest_reps, heaviest_rpe): most
-- weight, then most reps, then best estimate. The existing top_* keys and
-- e1rm are unchanged (the best-estimate set), so a coach function from
-- before this change reads the result as before. The coach function from
-- this change names the heaviest set when it's heavier than the
-- best-estimate one (or the same weight for more reps), and reads the old
-- result as before when this hasn't been applied yet.
--
-- It also returns recent_workouts: every set (warm-ups included, flagged)
-- of the two newest finished workouts, so the coach can talk about a whole
-- session, not one set per lift. Older workouts keep the two sets per
-- exercise. Rhett's Dec 3 and Dec 4 workouts (24 sets) add about 200
-- tokens to each call; the cap of 60 sets a workout is about 1,500 at most.
--
-- focus_workout lists its sets by performed_at instead of order_index, for
-- the reason given at recent_workouts.
--
-- Only rpc_coach_context changes: the heavy_set CTE, the three keys,
-- recent_workouts and the focus_workout set order. Same signature, so grants carry over; they're restated
-- anyway.
-- Safe to re-run. Apply before or after deploying the coach function; either
-- order works.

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
  heavy_set as (
    select distinct on (s.workout_id, s.exercise_id)
           s.workout_id, s.exercise_id, s.weight, s.reps, s.rpe
    from s
    order by s.workout_id, s.exercise_id, s.weight desc, s.reps desc, s.e1rm desc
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
            'e1rm', round(b.e1rm::numeric, 1), 'bodyweight', b.is_bodyweight,
            'heaviest_weight', h.weight, 'heaviest_reps', h.reps, 'heaviest_rpe', h.rpe
          ) order by pe.first_order)
          from per_ex pe
          join best_set b on b.workout_id = pe.workout_id and b.exercise_id = pe.exercise_id
          join heavy_set h on h.workout_id = pe.workout_id and h.exercise_id = pe.exercise_id
          where pe.workout_id = w.id
        ), '[]'::jsonb)
      ) order by w.started_at desc)
      from (select * from w order by started_at desc limit 40) w
    ), '[]'::jsonb),

    -- Every set of the two newest finished workouts, warm-ups included, in
    -- the order they were done (at most 60 a workout). For a note, the two
    -- before the workout it's about: focus_workout already has its sets.
    -- Sets go by performed_at: order_index is the set count when a set was
    -- logged, so a set deleted mid-workout can leave two with one index.
    'recent_workouts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', r.day,
        'name', r.name,
        'total_sets', (select count(*) from sets c where c.workout_id = r.id and c.user_id = uid),
        'sets', coalesce((
          select jsonb_agg(jsonb_build_object(
            'exercise', e.name, 'weight', rs.weight, 'reps', rs.reps, 'rpe', rs.rpe,
            'warmup', rs.is_warmup, 'bodyweight', rs.is_bodyweight, 'seconds', rs.duration_seconds,
            'added', rs.added_weight, 'assist', rs.assist_weight
          ) order by rs.performed_at, rs.id)
          from (select * from sets x where x.workout_id = r.id and x.user_id = uid
                order by x.performed_at, x.id limit 60) rs
          join exercises e on e.id = rs.exercise_id
        ), '[]'::jsonb)
      ) order by r.started_at desc)
      from (select * from w
            where p_workout is null
               or w.started_at < (select f.started_at from workouts f
                                  where f.id = p_workout and f.user_id = uid)
            order by started_at desc limit 2) r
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
          ) order by fs.performed_at, fs.id)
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
