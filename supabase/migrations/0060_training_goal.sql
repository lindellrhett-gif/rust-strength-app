-- 0060_training_goal.sql
--
-- The first-run questions (app 1.5): what someone is training for, why it
-- matters to them, how long they've lifted and how many days a week they can
-- train. The app asks them once after sign-up, they can change them in
-- Profile, and the AI coach reads them (supabase/functions/coach) so its
-- advice points at the goal from the first answer.
--
-- Every answer is one of a fixed list, never free text: nothing personal can
-- be typed into it, and it reaches the coach as written here. There is no
-- weight-loss goal, because the app doesn't know yet whether someone is an
-- adult, and weight-loss goals are offered only to adults (Privacy Policy,
-- section 1).
--
-- profiles is readable by its owner only (0034), so friends never see these.
-- The data export (to_jsonb of the profile row) and account deletion pick
-- them up with the rest of the row.
--
-- training_answered_at: when the questions were last answered. Null means
-- never, and the app asks on first run; skipping leaves it null.
--
-- coach_goal_consented_at: when they agreed to the coach reading the
-- answers: set by the coach's consent screen from app 1.5 (which lists them),
-- or by "Let the AI coach read these" on the questions for someone whose
-- coach was already on. The coach function sends the answers only while it
-- is set; the trigger below clears it whenever the coach consent changes
-- without it.
--
-- Additive: an app that doesn't know the columns never writes them.
-- Safe to re-run.

alter table profiles add column if not exists training_goal text;
alter table profiles add column if not exists training_why text;
alter table profiles add column if not exists training_experience text;
alter table profiles add column if not exists training_days smallint;
alter table profiles add column if not exists training_answered_at timestamptz;
alter table profiles add column if not exists coach_goal_consented_at timestamptz;

do $$ begin
  alter table profiles add constraint profiles_training_goal_known
    check (training_goal in ('strength', 'muscle', 'health', 'sport', 'comeback'));
exception when duplicate_object then null;
end $$;

do $$ begin
  alter table profiles add constraint profiles_training_why_known
    check (training_why in ('confidence', 'longevity', 'energy', 'sport', 'prove'));
exception when duplicate_object then null;
end $$;

do $$ begin
  alter table profiles add constraint profiles_training_experience_known
    check (training_experience in ('new', 'under_1', 'one_to_3', 'over_3'));
exception when duplicate_object then null;
end $$;

do $$ begin
  alter table profiles add constraint profiles_training_days_range
    check (training_days between 1 and 7);
exception when duplicate_object then null;
end $$;

-- training_rep_if_default: a stamp the app sends with the first-run answers,
-- never stored. With it, the rep range in the same change is kept only if
-- the stored range is still the starting 6 to 8, decided here against the
-- row rather than against the phone's copy: a save queued offline doesn't
-- overwrite a range chosen on another phone meanwhile.
alter table profiles add column if not exists training_rep_if_default boolean;

-- Any change to the coach consent that doesn't also set the goal permission
-- clears it: turning the coach off (rpc_coach_turn_off), or turning it on
-- from an app older than 1.5, whose consent screen didn't list the answers.
-- Decided here, so phone clocks never come into it.
create or replace function private.profiles_training_goal_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if new.training_rep_if_default
     and (old.target_rep_low <> 6 or old.target_rep_high <> 8) then
    new.target_rep_low := old.target_rep_low;
    new.target_rep_high := old.target_rep_high;
  end if;
  new.training_rep_if_default := null;

  if new.coach_consented_at is distinct from old.coach_consented_at
     and new.coach_goal_consented_at is not distinct from old.coach_goal_consented_at then
    new.coach_goal_consented_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.profiles_training_goal_guard() from public, anon, authenticated;

drop trigger if exists profiles_training_goal_guard on profiles;
create trigger profiles_training_goal_guard
  before update on profiles
  for each row execute function private.profiles_training_goal_guard();
