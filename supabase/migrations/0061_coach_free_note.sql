-- 0061: one free coach note (app 1.5, UX review December 13, 2026).
--
-- Someone without Pro who turns the coach on gets one note after a workout,
-- so they can see what the coach makes of their own training before paying
-- for it. Everything else about the coach still needs Pro, and the note goes
-- through the same consent, caps and spending ceiling as any other.
--
-- coach_reserve changes (last defined in 0053), and coach_usage gets
-- delivered_at, which the coach function (1.5 deploy) stamps once an answer
-- reaches the person. Safe to run again.

alter table coach_usage add column if not exists delivered_at timestamptz;

-- Notes delivered before this: a row that still names its workout and
-- records a cost was answered and kept.
update coach_usage
   set delivered_at = created_at
 where kind = 'workout_note' and delivered_at is null
   and workout_id is not null and cost_usd is not null;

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

  -- Without Pro: one workout note, ever, to try the coach on real training.
  -- A workout note counts once it was delivered (stamped delivered_at, so
  -- deleting the workout later doesn't free another), or while one is under
  -- way: its row names the workout and is under 10 minutes old (a call that
  -- never finished doesn't hold it forever). A call that failed doesn't
  -- count: its row is deleted (nothing billed) or kept with no workout (it
  -- may have been billed, and the spending ceiling still counts it), so the
  -- person still gets their note. Chat and check-ins need Pro.
  if not has_pro(p_user) and (
       p_kind <> 'workout_note'
       or exists (select 1 from coach_usage u
                  where u.user_id = p_user and u.kind = 'workout_note'
                    and (u.delivered_at is not null
                         or (u.workout_id is not null and u.created_at > now() - interval '10 minutes')))) then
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
