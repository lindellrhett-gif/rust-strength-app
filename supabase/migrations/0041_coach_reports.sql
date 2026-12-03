-- 0041_coach_reports.sql
--
-- "Report this answer" for the AI coach (store/COACH.md). Someone can flag
-- an answer, note or check-in the coach wrote them, with a reason, so Rhett
-- can review what went wrong.
--
-- The report lives on the message itself (coach_messages.reported_at and
-- report_reason) rather than in a table of its own. So it is already in
-- "Download my data" (rpc_export_my_data copies whole coach_messages rows,
-- 0040), and it goes when the person deletes the chat, turns the coach off or
-- deletes their account, like the message. Reports are read with the service
-- role (the SQL editor); see store/COACH.md for the query.
--
-- People still can't change their messages: the only write is through
-- rpc_coach_report, which sets these two columns on one of their own coach
-- answers.
--
-- Additive: an app without the report button never calls it.

alter table coach_messages add column if not exists reported_at timestamptz;
alter table coach_messages add column if not exists report_reason text
  check (report_reason in ('unsafe', 'wrong', 'other'));

create index if not exists coach_messages_reported
  on coach_messages (reported_at desc) where reported_at is not null;

create or replace function rpc_coach_report(p_message uuid, p_reason text)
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
  if p_reason is null or p_reason not in ('unsafe', 'wrong', 'other') then
    raise exception 'Choose a reason.' using errcode = '22023';
  end if;

  update coach_messages
     set reported_at = now(),
         report_reason = p_reason
   where id = p_message
     and user_id = me
     and role = 'assistant';

  if not found then
    raise exception 'That answer isn’t there any more.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function rpc_coach_report(uuid, text) from public, anon;
grant execute on function rpc_coach_report(uuid, text) to authenticated;
