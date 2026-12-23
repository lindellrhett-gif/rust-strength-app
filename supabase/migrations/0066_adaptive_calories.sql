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
--  3. rpc_answer_calorie_checkin saves the answer, and on an acceptance the
--     new goal, in one transaction, so a goal never changes without its
--     record or the other way round. Security invoker, so the row policies,
--     the Pro policies and the consent trigger all apply as to any write.
--  4. "Download my data" adds the check-ins under nutrition.calorie_checkins.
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
-- 3. Answering a check-in
-- ---------------------------------------------------------------------------
-- p_checkin: a calorie_checkins row as JSON (user_id is the caller's,
-- whatever is sent). p_goal: on an acceptance, the nutrition_goals row to
-- save, starting on the check-in's day with the suggested calories;
-- otherwise null. Answering again the same day replaces both, except that
-- an acceptance can't be turned into "kept".
create or replace function rpc_answer_calorie_checkin(p_checkin jsonb, p_goal jsonb default null)
returns void
language plpgsql
security invoker
set search_path = public, pg_catalog
as $$
declare
  me uuid := auth.uid();
  c calorie_checkins;
  g nutrition_goals;
begin
  if me is null then
    raise exception 'Sign in to answer the check-in.' using errcode = '42501';
  end if;
  if p_checkin is null or jsonb_typeof(p_checkin) <> 'object' then
    raise exception 'Send the check-in.' using errcode = '22023';
  end if;
  c := jsonb_populate_record(null::calorie_checkins, p_checkin);

  -- An acceptance stands: undoing it is a change on the Goals screen, not a
  -- second answer, which would leave the accepted goal without its record.
  if exists (select 1 from calorie_checkins x
              where x.user_id = me and x.checkin_on = c.checkin_on and x.decision = 'accepted')
     and c.decision is distinct from 'accepted' then
    raise exception 'You''ve already accepted this check-in. Change your goal on the Goals screen.' using errcode = '22023';
  end if;

  if c.decision = 'accepted' then
    if p_goal is null or jsonb_typeof(p_goal) <> 'object' then
      raise exception 'An accepted check-in needs its goal.' using errcode = '22023';
    end if;
    g := jsonb_populate_record(null::nutrition_goals, p_goal);
    if g.starts_on is distinct from c.checkin_on or g.kcal is distinct from c.suggested_kcal then
      raise exception 'The goal must be the one suggested, from the check-in''s day.' using errcode = '22023';
    end if;
    insert into nutrition_goals (user_id, starts_on, kcal, protein_g, carbs_g, fat_g, macro_mode, targets, meal_split)
    values (me, g.starts_on, g.kcal, g.protein_g, g.carbs_g, g.fat_g, coalesce(g.macro_mode, 'percent'),
            coalesce(g.targets, '{}'::jsonb), g.meal_split)
    on conflict (user_id, starts_on) do update set
      kcal = excluded.kcal, protein_g = excluded.protein_g, carbs_g = excluded.carbs_g, fat_g = excluded.fat_g,
      macro_mode = excluded.macro_mode, targets = excluded.targets, meal_split = excluded.meal_split;
  elsif p_goal is not null then
    raise exception 'Only an accepted check-in changes the goal.' using errcode = '22023';
  end if;

  insert into calorie_checkins (user_id, checkin_on, decision, status, previous_kcal, suggested_kcal, expenditure_kcal,
                                avg_intake_kcal, trend_kg_per_week, logged_days, weigh_ins, rate_kg_per_week,
                                confidence, notes, explanation)
  values (me, c.checkin_on, c.decision, c.status, c.previous_kcal, c.suggested_kcal, c.expenditure_kcal,
          c.avg_intake_kcal, c.trend_kg_per_week, coalesce(c.logged_days, 0), coalesce(c.weigh_ins, 0),
          coalesce(c.rate_kg_per_week, 0), coalesce(c.confidence, 0), coalesce(c.notes, '{}'),
          coalesce(c.explanation, ''))
  on conflict (user_id, checkin_on) do update set
    decision = excluded.decision, status = excluded.status, previous_kcal = excluded.previous_kcal,
    suggested_kcal = excluded.suggested_kcal, expenditure_kcal = excluded.expenditure_kcal,
    avg_intake_kcal = excluded.avg_intake_kcal, trend_kg_per_week = excluded.trend_kg_per_week,
    logged_days = excluded.logged_days, weigh_ins = excluded.weigh_ins, rate_kg_per_week = excluded.rate_kg_per_week,
    confidence = excluded.confidence, notes = excluded.notes, explanation = excluded.explanation,
    created_at = now();
end $$;

revoke all on function rpc_answer_calorie_checkin(jsonb, jsonb) from public, anon;
grant execute on function rpc_answer_calorie_checkin(jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Download my data. The new wrapper is made only on the run that keeps
--    the old export, so running this file again, or after a later
--    migration has wrapped it in turn, leaves the chain as it is.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.export_before_checkins()') is null then
    alter function public.rpc_export_my_data() rename to export_before_checkins;
    alter function public.export_before_checkins() set schema private;
    create function public.rpc_export_my_data()
    returns jsonb
    language plpgsql
    security definer
    set search_path = public
    stable
    as $fn$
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
    end $fn$;
  end if;
end $$;
revoke all on function private.export_before_checkins() from public, anon, authenticated;

revoke all on function rpc_export_my_data() from public, anon;
grant execute on function rpc_export_my_data() to authenticated;
