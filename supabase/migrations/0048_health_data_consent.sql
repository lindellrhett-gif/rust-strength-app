-- 0048_health_data_consent.sql
--
-- High 4 from the December 2026 audit, the database half. The app now asks
-- for consent before any training screen opens (ConsentGateProvider, in
-- 1.3), but the tables only checked that a row was the person's own. This
-- refuses new health data from a signed-in person whose profile has no
-- consent record, so a skipped or broken consent screen can't let data in.
--
-- The consent record is what the consent screen and sign-up save on the
-- profile: terms_accepted_at and age_confirmed_at (0007). From documents
-- version 1.6.0 accepting them includes the explicit health-data consent
-- (src/domain/consent.ts). This checks only that a record exists, not its
-- version: someone still on an older build who agreed to an older version
-- keeps logging, and the app asks them again for a newer one.
--
-- What it covers: inserts and updates on the tables that hold training,
-- runs, steps, bodyweight and the food diary. Not covered:
--   - deletes, so anyone can always remove their data, including the
--     updates a delete makes elsewhere (a deleted machine or food sets its
--     column to null on sets and diary entries): changes made by another
--     trigger or a foreign key's action aren't checked again;
--   - profiles, so the consent itself can be saved;
--   - the service role and the SQL editor (no signed-in user), so staff,
--     imports and the coach function's own writes are unaffected.
-- A write made by another trigger isn't checked again either, so a new
-- trigger that writes to one of these tables must check consent itself.
-- A trigger rather than a row policy, because the save RPCs (rpc_save_run,
-- rpc_sync_daily_steps and others) run as their owner and skip row policies;
-- triggers run either way.
--
-- APPLY with Rhett's OK. Before applying, check that every account that
-- logged anything recently has a record:
--   select count(*) from profiles p
--    where (p.terms_accepted_at is null or p.age_confirmed_at is null)
--      and exists (select 1 from workouts w where w.user_id = p.user_id
--                   and w.started_at > now() - interval '30 days');
--
-- Safe to re-run.

create schema if not exists private;

create or replace function private.require_health_consent()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  me uuid := auth.uid();
begin
  -- The service role and the SQL editor: no signed-in person to ask. And a
  -- change made by a foreign key's action or another trigger, under a write
  -- that was checked or a delete that's always allowed.
  if me is null or pg_trigger_depth() > 1 then
    return new;
  end if;
  if not exists (
    select 1 from profiles p
     where p.user_id = me
       and p.terms_accepted_at is not null
       and p.age_confirmed_at is not null
  ) then
    raise exception 'Agree to the Terms and Privacy Policy first, then try again.'
      using errcode = '42501', hint = 'no_consent';
  end if;
  return new;
end;
$$;

revoke all on function private.require_health_consent() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'workouts', 'sets', 'workout_exercises', 'activities', 'runs', 'rest_days',
    'daily_steps', 'body_weights', 'diary_entries', 'diary_days', 'water_logs',
    'nutrition_goals'
  ] loop
    execute format('drop trigger if exists require_health_consent on %I', t);
    execute format(
      'create trigger require_health_consent before insert or update on %I
         for each row execute function private.require_health_consent()',
      t
    );
  end loop;
end;
$$;
