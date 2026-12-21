-- 0066_adaptive_calories.sql
--
-- Adaptive calorie goals (src/domain/nutrition/adaptive.ts), part of the
-- food diary and so of Rust Strength Pro. Once a week, on the day the
-- person chose, the diary works out what they really burn from four weeks
-- of logged food and weigh-ins and suggests a goal for the rate they chose.
-- The phone does the arithmetic; nothing changes until they accept, and
-- this keeps the record of each check-in.
--
--  1. nutrition_settings.goal_mode ('fixed' or 'adaptive') and
--     checkin_weekday (0 is Sunday, as in JavaScript). The rate aimed for is
--     the existing weekly_change_kg.
--  2. calorie_checkins: one row per check-in answered, with what was shown
--     (the estimate, the suggestion and the lines explaining it) and what
--     the person chose. Accepting also saves an ordinary nutrition_goals row
--     starting that day, so the diary itself needs nothing new.
--     Your own rows only (RLS), writes need Pro (as 0039) and a consent
--     record (as 0048). Deleting the account removes them (on delete
--     cascade from auth.users).
--  3. "Download my data" adds the check-ins under nutrition.calorie_checkins.
--     The export as it stands is kept as private.export_before_checkins and
--     added to, as 0056 did, so whatever earlier migrations put in it stays.
--     A later migration that rewrites rpc_export_my_data must keep this
--     section.
--
-- The AI coach doesn't read any of this yet (rpc_coach_context is unchanged).
--
-- Additive and safe to re-run. Until it is applied, the app's adaptive
-- switch can't be saved and the diary works as before.

-- ---------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------
alter table nutrition_settings
  add column if not exists goal_mode text not null default 'fixed',
  add column if not exists checkin_weekday smallint not null default 1;

alter table nutrition_settings drop constraint if exists nutrition_settings_goal_mode_check;
alter table nutrition_settings add constraint nutrition_settings_goal_mode_check
  check (goal_mode in ('fixed', 'adaptive'));
alter table nutrition_settings drop constraint if exists nutrition_settings_checkin_weekday_check;
alter table nutrition_settings add constraint nutrition_settings_checkin_weekday_check
  check (checkin_weekday between 0 and 6);

-- ---------------------------------------------------------------------------
-- 2. calorie_checkins
-- ---------------------------------------------------------------------------
create table if not exists calorie_checkins (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  -- The local date it was answered. Answering again the same day replaces it.
  checkin_on         date not null check (checkin_on between date '2000-01-01' and date '2100-01-01'),
  decision           text not null check (decision in ('accepted', 'kept')),
  -- 'suggestion', or why there wasn't one.
  status             text not null check (status in ('suggestion', 'not_enough_data', 'inconsistent')),
  -- The goal in force when it was shown, and the one suggested.
  previous_kcal      int check (previous_kcal is null or previous_kcal between 0 and 20000),
  suggested_kcal     int check (suggested_kcal is null or suggested_kcal between 800 and 10000),
  -- What the estimate said: burned a day, eaten a day, the weight trend.
  expenditure_kcal   int check (expenditure_kcal is null or expenditure_kcal between 500 and 10000),
  avg_intake_kcal    int check (avg_intake_kcal is null or avg_intake_kcal between 0 and 20000),
  trend_kg_per_week  real check (trend_kg_per_week is null or trend_kg_per_week between -10 and 10),
  logged_days        smallint not null default 0 check (logged_days between 0 and 366),
  weigh_ins          smallint not null default 0 check (weigh_ins between 0 and 366),
  -- The rate aimed for, after the guardrails (negative to lose).
  rate_kg_per_week   real not null default 0 check (rate_kg_per_week between -1 and 1),
  confidence         real not null default 0 check (confidence between 0 and 1),
  -- Which guardrails and adjustments applied: 'floor', 'no_loss_under_18', ...
  notes              text[] not null default '{}'
                     check (cardinality(notes) <= 20 and char_length(array_to_string(notes, '')) <= 400),
  -- The lines shown, as shown.
  explanation        text not null default '' check (char_length(explanation) <= 2000),
  -- A suggestion accepted has a suggestion.
  check (decision = 'kept' or (status = 'suggestion' and suggested_kcal is not null)),
  created_at         timestamptz not null default now(),
  unique (user_id, checkin_on)
);

alter table calorie_checkins enable row level security;
drop policy if exists calorie_checkins_all_own on calorie_checkins;
create policy calorie_checkins_all_own on calorie_checkins for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Pro to add or change, as for the rest of the diary (0039). Reading and
-- deleting stay open.
drop policy if exists calorie_checkins_pro_insert on calorie_checkins;
drop policy if exists calorie_checkins_pro_update on calorie_checkins;
create policy calorie_checkins_pro_insert on calorie_checkins
  as restrictive for insert to authenticated with check (private.i_have_pro());
create policy calorie_checkins_pro_update on calorie_checkins
  as restrictive for update to authenticated using (true) with check (private.i_have_pro());

-- A consent record to add or change, as for the rest of the health data (0048).
drop trigger if exists require_health_consent on calorie_checkins;
create trigger require_health_consent before insert or update on calorie_checkins
  for each row execute function private.require_health_consent();

revoke all on calorie_checkins from anon;

-- ---------------------------------------------------------------------------
-- 3. Download my data
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.export_before_checkins()') is null then
    alter function public.rpc_export_my_data() rename to export_before_checkins;
    alter function public.export_before_checkins() set schema private;
  end if;
end $$;
revoke all on function private.export_before_checkins() from public, anon, authenticated;

create or replace function rpc_export_my_data()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  uid uuid := auth.uid();
  before jsonb;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  before := private.export_before_checkins();
  return jsonb_set(
    before,
    '{nutrition}',
    coalesce(before -> 'nutrition', '{}'::jsonb) || jsonb_build_object(
      'calorie_checkins', (select coalesce(jsonb_agg(to_jsonb(c) - 'user_id' order by c.checkin_on), '[]'::jsonb)
                           from calorie_checkins c where c.user_id = uid)
    )
  );
end $$;

revoke all on function rpc_export_my_data() from public, anon;
grant execute on function rpc_export_my_data() to authenticated;
