-- 0051_change_unit.sql
--
-- Bug 4 from the December 2026 audit, and Rhett's answer to its question
-- (December 2, 2026): all of a person's weights are kept in one unit. Sets
-- have no unit of their own, so changing Units from lb to kg only relabelled
-- them: a 180 lb squat became 180 kg, along with the bodyweight, every
-- e1RM, volume and XP.
--
-- rpc_change_unit switches the profile's unit and converts everything
-- stored in it, in one transaction: the weight, assist and added weight and
-- e1RM of every set, the suggested weights in workouts, the bodyweight on
-- the profile and each machine's increment. Weigh-ins and the food goal are
-- already in kg. The app sends a unit change only through this function,
-- and not while other writes are waiting to be sent, since those were
-- written in the old unit.
--
-- Values are rounded to 0.01 (private.unit_convert), and every plate step
-- comes back exactly after switching there and back. Choosing the unit
-- already set does nothing.
--
-- Additive: an older app that still patches profiles.unit keeps working as
-- before, relabelling only.
-- Safe to re-run.

-- x converted by factor f, to 0.01, or to a quarter (the smallest plate
-- step) when it's within 0.02 of one and converting that quarter back gives
-- x again. So 225 lb -> 102.06 kg -> 225 lb and 135 lb -> 61.24 kg -> 135 lb,
-- and a value can't creep when someone switches back and forth.
create or replace function private.unit_convert(x double precision, f double precision)
returns double precision
language sql
immutable
set search_path = pg_catalog
as $$
  select case
    when x is null then null
    when abs(x * f - round((x * f * 4)::numeric) / 4) < 0.02
     and round((round((x * f * 4)::numeric) / 4 / f)::numeric, 2) = round(x::numeric, 2)
      then (round((x * f * 4)::numeric) / 4)::float8
    else round((x * f)::numeric, 2)::float8
  end
$$;

revoke all on function private.unit_convert(double precision, double precision) from public, anon, authenticated;
-- An earlier draft's name for it.
drop function if exists private.unit_round(double precision);

create or replace function rpc_change_unit(p_unit text)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  me uuid := auth.uid();
  v_from weight_unit;
  v_to weight_unit;
  f double precision;
begin
  if me is null then
    raise exception 'Sign in again.' using errcode = '28000';
  end if;
  if p_unit is null or p_unit not in ('lb', 'kg') then
    raise exception 'Choose lb or kg.' using errcode = '22023';
  end if;
  v_to := p_unit::weight_unit;

  -- Locks the profile, so two changes at once convert only once.
  select unit into v_from from profiles where user_id = me for update;
  if not found then
    raise exception 'Your profile isn’t there yet. Try again.' using errcode = 'P0002';
  end if;
  if v_from = v_to then
    return;
  end if;

  f := case when v_to = 'kg' then 0.45359237 else 1 / 0.45359237 end;

  update sets
     set weight = private.unit_convert(weight, f),
         e1rm = round((e1rm * f)::numeric, 2)::float8,
         assist_weight = private.unit_convert(assist_weight, f),
         added_weight = private.unit_convert(added_weight, f)
   where user_id = me;

  update workout_exercises
     set suggested_weight = private.unit_convert(suggested_weight, f)
   where user_id = me and suggested_weight is not null;

  update machines
     set increment = greatest(0.01, private.unit_convert(increment, f))::real
   where user_id = me;

  update profiles
     set unit = v_to,
         body_weight = private.unit_convert(body_weight, f)
   where user_id = me;
end;
$$;

revoke all on function rpc_change_unit(text) from public, anon;
grant execute on function rpc_change_unit(text) to authenticated;
