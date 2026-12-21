-- 0064_programs.sql
--
-- Programs (app/programs, src/domain/programs): a multi-week program from the
-- app's library, followed with automatic progression. The programs
-- themselves ship with the app as data (src/domain/programs/library.ts);
-- what is the user's own is here: which program they follow, their training
-- days, how far through it they are, and the weight each lift is on now.
--
-- One row per account: starting another program replaces it, stopping
-- deletes it. The app works out every change on the phone (where the sets
-- just logged are) and writes the whole row in one go, from the offline
-- queue (src/data/mutationDefaults.ts), so starting a program, finishing a
-- program session and pausing all work with no signal. Writing the same row
-- twice leaves the same row, so a replayed write is harmless.
--
-- `targets` holds each lift's weight, by the program exercise's key:
--   { "squat": { "weight": 135, "failures": 0, "reason": "up", "change": 10,
--                "heavyHit": null }, ... }
-- in `unit`. The app converts them when the profile's unit changes.
--
-- RLS: your own row only, to read, write and delete. It is training data,
-- so writing it needs the consent record, as for workouts (0048). Deleting
-- the account deletes it (on delete cascade), and rpc_export_my_data
-- includes it. Additive and safe to re-run. Until it is applied the app
-- treats the account as following no program, and saving one fails.

create table if not exists user_programs (
  user_id            uuid primary key references auth.users (id) on delete cascade,
  program_id         text not null check (program_id ~ '^[a-z0-9-]{1,60}$'),
  status             text not null default 'active' check (status in ('active', 'paused')),
  -- Weekdays, Sunday = 0, as the reminders keep them.
  training_days      smallint[] not null
                       check (cardinality(training_days) between 1 and 7
                              and training_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  started_on         date not null,
  completed          int not null default 0 check (completed between 0 and 10000),
  last_session_on    date,
  -- Workouts by id, with no foreign key: a program write can reach the
  -- server before the workout it names (they are in different queues), and
  -- deleting a workout shouldn't touch the program.
  current_workout_id uuid,
  last_workout_id    uuid,
  unit               weight_unit not null,
  targets            jsonb not null default '{}'::jsonb
                       check (jsonb_typeof(targets) = 'object' and octet_length(targets::text) <= 16384),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- updated_at is the server's, whatever the app sends.
create or replace function private.user_programs_touch()
returns trigger
language plpgsql
set search_path = public, pg_catalog
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
  else
    new.created_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.user_programs_touch() from public, anon, authenticated;
drop trigger if exists user_programs_touch on user_programs;
create trigger user_programs_touch before insert or update on user_programs
  for each row execute function private.user_programs_touch();

-- Training data: the consent record first (0048).
drop trigger if exists require_health_consent on user_programs;
create trigger require_health_consent before insert or update on user_programs
  for each row execute function private.require_health_consent();

alter table user_programs enable row level security;

drop policy if exists user_programs_select_own on user_programs;
create policy user_programs_select_own on user_programs
  for select to authenticated using (user_id = auth.uid());
drop policy if exists user_programs_insert_own on user_programs;
create policy user_programs_insert_own on user_programs
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists user_programs_update_own on user_programs;
create policy user_programs_update_own on user_programs
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists user_programs_delete_own on user_programs;
create policy user_programs_delete_own on user_programs
  for delete to authenticated using (user_id = auth.uid());

revoke all on user_programs from anon, authenticated;
grant select, insert, update, delete on user_programs to authenticated;

-- ---------------------------------------------------------------------------
-- Download my data: as in 0062, with the program.
-- ---------------------------------------------------------------------------
create or replace function rpc_export_my_data()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  return private.export_before_referrals() || jsonb_build_object(
    'referrals', jsonb_build_object(
      -- Who you said invited you.
      'invited_by', (select jsonb_build_object('username', p.username, 'named_at', rf.created_at,
                                               'counted_at', rf.qualified_at)
                     from referrals rf left join profiles p on p.user_id = rf.referrer_id
                     where rf.invitee_id = uid),
      -- Friends who named you: counts only, as the app shows.
      'invited', (select jsonb_build_object('counted', count(*))
                  from referrals rf where rf.referrer_id = uid and rf.qualified_at is not null),
      'rewards', (select coalesce(jsonb_agg(to_jsonb(rw) - 'user_id' - 'claimed_at' - 'attempts' - 'retry_at' order by rw.rung), '[]'::jsonb)
                  from referral_rewards rw where rw.user_id = uid)
    ),
    -- Each import call (0062). The workouts it added are under workouts,
    -- with their import_source and import_key.
    'workout_imports', (select coalesce(jsonb_agg(to_jsonb(c) - 'user_id' order by c.called_at), '[]'::jsonb)
                        from workout_import_calls c where c.user_id = uid),
    -- The program you follow (0064), or null.
    'program', (select to_jsonb(up) - 'user_id' from user_programs up where up.user_id = uid)
  );
end $$;

revoke all on function rpc_export_my_data() from public, anon;
grant execute on function rpc_export_my_data() to authenticated;
