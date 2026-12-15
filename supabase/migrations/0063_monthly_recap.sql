-- 0063_monthly_recap.sql
--
-- The monthly recap (app/recap.tsx, src/domain/monthlyRecap.ts): a calendar
-- month of training on one screen and one shareable card. The app reads the
-- month's workouts and sets itself, through the usual tables and their RLS.
-- What it can't read without fetching years of sets is where each lift
-- stood before the month began, which a record is measured against. That is
-- this function.
--
-- rpc_bests_before(p_before, p_exercise_ids, p_imported_before): for each
-- of the caller's exercises listed, the heaviest working weight and the best
-- estimated 1RM in workouts started before p_before (warm-ups left out). The
-- same marks rpc_workout_summary measures a session against, at the start of
-- a month rather than of a session, so a lift counts once for the month if
-- its weight or its estimated max beat them (src/domain/workoutSummary.ts).
--
-- Imported workouts (0062) are history, and history can only make a record
-- harder to set, never easier, as on the feed. So they count up to
-- p_imported_before when it's given (the end of the month): an imported
-- session dated inside the month is never out-lifted by a "record" set in
-- it. The recap's own numbers leave imported workouts out (the app filters
-- on workouts.import_source), since its card is made to be shared.
--
-- Security invoker, so the sets policy applies as it does to any read of
-- your own sets; it is also filtered to the caller, which keeps it on the
-- (user_id, exercise_id, performed_at) index. Read-only, additive, and safe
-- to re-run. Until it is applied the app shows the recap without records.

create or replace function rpc_bests_before(
  p_before          timestamptz,
  p_exercise_ids    uuid[],
  p_imported_before timestamptz default null
)
returns table (exercise_id uuid, best_weight double precision, best_e1rm double precision)
language plpgsql
security invoker
stable
set search_path = public, pg_catalog
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to see your recap.' using errcode = '42501';
  end if;
  if p_before is null or p_exercise_ids is null then
    raise exception 'Send a time and a list of exercises.' using errcode = '22023';
  end if;
  -- A month's exercises: generous, and still a bounded query.
  if cardinality(p_exercise_ids) > 500 then
    raise exception 'Ask for at most 500 exercises at a time.' using errcode = '22023';
  end if;

  return query
  select s.exercise_id, max(s.weight)::float8, max(s.e1rm)::float8
  from sets s
  join workouts w on w.id = s.workout_id
  where s.user_id = auth.uid()
    and w.user_id = auth.uid()
    and s.exercise_id = any (p_exercise_ids)
    and s.is_warmup = false
    and (w.started_at < p_before
         or (w.import_source is not null and w.started_at < coalesce(p_imported_before, p_before)))
  group by s.exercise_id;
end $$;

revoke all on function rpc_bests_before(timestamptz, uuid[], timestamptz) from public, anon;
grant execute on function rpc_bests_before(timestamptz, uuid[], timestamptz) to authenticated;
