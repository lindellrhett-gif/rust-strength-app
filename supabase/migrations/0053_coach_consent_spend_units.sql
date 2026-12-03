-- 0053_coach_consent_spend_units.sql
--
-- Fixes from the outside (Codex) review of 1.3.0, December 3, 2026.
--
-- 1. Turning the coach off is one locked step (rpc_coach_turn_off): consent
--    is taken back and every coach message deleted together. It used to be
--    two separate calls from the app, with the coach function saving an
--    answer in a third, so an answer still being written when the coach was
--    turned off could be saved after the delete, leaving a message behind
--    with consent withdrawn (reproduced in PGlite by the review).
-- 2. The coach function saves answers only through coach_save_messages,
--    which takes the same per-person lock as turning off, deleting the chat
--    and coach_reserve, and saves nothing unless consent is still the one
--    the call started under (so off and on again doesn't let it back in),
--    and, for the chat, unless the chat wasn't deleted since the question
--    was asked (profiles.coach_chat_cleared_at, set by rpc_coach_delete_chat).
-- 3. A spending ceiling in coach_reserve: at most $10 of estimated AI cost
--    per person in any 30 days, across chat, notes and check-ins. A call
--    whose cost isn't known (under way, or timed out and possibly billed)
--    counts as $0.25, more than the most one call can cost (store/COACH.md
--    puts the worst chat message at about $0.20). The per-kind caps stay;
--    a typical account (about $1.40 a month) and one at every cap with
--    typical answers (about $6) never reach the ceiling.
-- 4. Weights stamped with their unit. All of a person's weights are kept in
--    the profile's unit (0052), but a set queued offline on one phone could
--    land after the unit was switched on another, and 180 lb was saved as
--    180 kg. The app now sends the unit a weight was entered in
--    (sets.entered_unit, profiles.body_weight_entered_unit); a trigger
--    converts it to the profile's unit as it's saved, locked against
--    rpc_change_unit, then clears the stamp. The stamp is never stored: the
--    columns are always null once saved. An older app that doesn't send it
--    keeps the old behaviour. On an update only the weights that changed are
--    converted, since the others are already in the profile's unit.
--
-- APPLY with Rhett's OK, BEFORE deploying the coach function from this
-- change (it calls coach_save_messages) and before any 1.3 build with these
-- fixes reaches people. The app falls back to the old calls if this isn't
-- there yet. Safe to re-run.

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 1 and 2. Consent, deletion and saving under one lock.
-- ---------------------------------------------------------------------------
alter table profiles add column if not exists coach_chat_cleared_at timestamptz;

create or replace function rpc_coach_turn_off()
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in again.' using errcode = '28000';
  end if;
  -- The same lock as coach_reserve and coach_save_messages.
  perform pg_advisory_xact_lock(hashtext('coach:' || me::text));
  update profiles
     set coach_consented_at = null,
         coach_chat_cleared_at = now()
   where user_id = me;
  delete from coach_messages where user_id = me;
end;
$$;

revoke all on function rpc_coach_turn_off() from public, anon;
grant execute on function rpc_coach_turn_off() to authenticated;

create or replace function rpc_coach_delete_chat()
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in again.' using errcode = '28000';
  end if;
  perform pg_advisory_xact_lock(hashtext('coach:' || me::text));
  update profiles set coach_chat_cleared_at = now() where user_id = me;
  delete from coach_messages where user_id = me and kind = 'chat';
end;
$$;

revoke all on function rpc_coach_delete_chat() from public, anon;
grant execute on function rpc_coach_delete_chat() to authenticated;

-- Returns 'saved', 'no_consent' (turned off, or off and on again, since the
-- call started), 'cleared' (the chat was deleted after the question) or
-- 'duplicate' (a note or check-in already saved by a call at the same time).
-- When the question was asked is the call's coach_usage row (made by
-- coach_reserve under this lock), so it's the database's clock, the same
-- one rpc_coach_delete_chat stamps, never the function's.
-- p_rows: [{kind, role, content, workout_id?, week_start?}].
drop function if exists coach_save_messages(uuid, timestamptz, timestamptz, jsonb);
create or replace function coach_save_messages(
  p_user         uuid,
  p_consented_at timestamptz,
  p_usage_id     uuid,
  p_rows         jsonb
)
returns text
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_consented timestamptz;
  v_cleared   timestamptz;
  v_asked     timestamptz;
begin
  perform pg_advisory_xact_lock(hashtext('coach:' || p_user::text));

  select p.coach_consented_at, p.coach_chat_cleared_at
    into v_consented, v_cleared
    from profiles p
   where p.user_id = p_user;
  if v_consented is null or p_consented_at is null or v_consented <> p_consented_at then
    return 'no_consent';
  end if;

  select u.created_at into v_asked
    from coach_usage u
   where u.id = p_usage_id and u.user_id = p_user;
  -- No usage row to date the question by: a chat answer isn't saved, in case
  -- the chat was deleted since.
  if exists (select 1 from jsonb_array_elements(p_rows) r where r->>'kind' = 'chat')
     and (v_asked is null or (v_cleared is not null and v_cleared >= v_asked)) then
    return 'cleared';
  end if;

  begin
    -- The question at the time it was asked, the answer now.
    insert into coach_messages (user_id, kind, role, content, workout_id, week_start, created_at)
    select p_user, r.kind, r.role, r.content, r.workout_id, r.week_start,
           case when r.role = 'user' then coalesce(v_asked, now()) else now() end
      from jsonb_to_recordset(p_rows)
        as r(kind text, role text, content text, workout_id uuid, week_start date);
  exception when unique_violation then
    return 'duplicate';
  end;
  return 'saved';
end;
$$;

revoke all on function coach_save_messages(uuid, timestamptz, uuid, jsonb) from public, anon, authenticated;
grant execute on function coach_save_messages(uuid, timestamptz, uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 3. coach_reserve, as in 0040, plus the spending ceiling.
-- ---------------------------------------------------------------------------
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
  spent      numeric;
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

  -- The spending ceiling, across every kind: $10 in any 30 days, a call of
  -- unknown cost counted as $0.25.
  select coalesce(sum(coalesce(u.cost_usd, 0.25)), 0)
    into spent
  from coach_usage u
  where u.user_id = p_user and u.created_at > now() - interval '30 days';
  if spent >= 10 then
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
-- 4. Weights stamped with the unit they were entered in.
-- ---------------------------------------------------------------------------
alter table sets add column if not exists entered_unit weight_unit;
alter table profiles add column if not exists body_weight_entered_unit weight_unit;

create or replace function private.sets_entered_unit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_unit weight_unit;
  f double precision;
begin
  if new.entered_unit is null then
    return new;
  end if;
  -- Shares the profile's lock with rpc_change_unit (which takes it for
  -- update): a set saved while the unit is being switched waits, then is
  -- converted to the new unit, or is saved first and converted with the rest.
  select p.unit into v_unit from profiles p where p.user_id = new.user_id for share;
  if v_unit is not null and v_unit <> new.entered_unit then
    f := case when v_unit = 'kg' then 0.45359237 else 1 / 0.45359237 end;
    if tg_op = 'INSERT' or new.weight is distinct from old.weight then
      new.weight := private.unit_convert(new.weight, f);
    end if;
    if tg_op = 'INSERT' or new.assist_weight is distinct from old.assist_weight then
      new.assist_weight := private.unit_convert(new.assist_weight, f);
    end if;
    if tg_op = 'INSERT' or new.added_weight is distinct from old.added_weight then
      new.added_weight := private.unit_convert(new.added_weight, f);
    end if;
    if tg_op = 'INSERT' or new.e1rm is distinct from old.e1rm then
      new.e1rm := round((new.e1rm * f)::numeric, 2)::float8;
    end if;
  end if;
  new.entered_unit := null;
  return new;
end;
$$;

revoke all on function private.sets_entered_unit() from public, anon, authenticated;

drop trigger if exists sets_entered_unit on sets;
create trigger sets_entered_unit
  before insert or update on sets
  for each row execute function private.sets_entered_unit();

-- A profile update converts only a body weight it changes, against the unit
-- the row had: the profile's own row lock already orders it with
-- rpc_change_unit.
create or replace function private.profiles_body_weight_entered_unit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  f double precision;
begin
  if new.body_weight_entered_unit is null then
    return new;
  end if;
  if new.body_weight_entered_unit <> new.unit and new.body_weight is distinct from old.body_weight then
    f := case when new.unit = 'kg' then 0.45359237 else 1 / 0.45359237 end;
    new.body_weight := private.unit_convert(new.body_weight, f);
  end if;
  new.body_weight_entered_unit := null;
  return new;
end;
$$;

revoke all on function private.profiles_body_weight_entered_unit() from public, anon, authenticated;

drop trigger if exists profiles_body_weight_entered_unit on profiles;
create trigger profiles_body_weight_entered_unit
  before update on profiles
  for each row execute function private.profiles_body_weight_entered_unit();
