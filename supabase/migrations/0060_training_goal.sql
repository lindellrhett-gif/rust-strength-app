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
-- coach was already on. The coach function sends the answers only while this
-- is at or after coach_consented_at, so turning the coach on again from an
-- older app, whose consent screen didn't list them, stops it.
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
