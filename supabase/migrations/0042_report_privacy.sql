-- 0042_report_privacy.sql
--
-- Medium 1 from the December 2026 audit. The reporter's SELECT policy covers
-- the whole report row, so the person who filed a report could read the
-- moderator's reviewer_note about the person they reported, and could set
-- status, reviewed_at and created_at themselves when filing it.
--
-- Postgres can't hide columns with a row policy, so this uses column grants:
-- a reporter can read back what they wrote and nothing staff add, and can
-- write only the report itself. The server sets status and the times. Staff
-- work in the SQL editor, which isn't affected.
--
-- It also gives status the report_status type 0010 meant it to have. 0007
-- had already made status a text column, so 0010's "add column if not exists"
-- did nothing and status stayed text, here and on the live database (checked
-- December 2, 2026: text, no reports yet). Anything that isn't one of the
-- three states goes back to open, so a person looks at it again.
--
-- Safe to re-run.

-- ---------------------------------------------------------------------------
-- What a signed-in user can do with user_reports
-- ---------------------------------------------------------------------------
revoke all on user_reports from anon, authenticated;
grant select (id, reporter_id, reported_id, reason, details, created_at) on user_reports to authenticated;
grant insert (reporter_id, reported_id, reason, details) on user_reports to authenticated;

-- ---------------------------------------------------------------------------
-- status as report_status
--
-- The view and the open-reports index both read status, so they come off
-- first and go back on afterwards, as in 0010.
-- ---------------------------------------------------------------------------
drop view if exists v_open_reports;
drop index if exists user_reports_open_idx;

do $$ begin
  if (select data_type from information_schema.columns
      where table_schema = 'public' and table_name = 'user_reports' and column_name = 'status') = 'text' then
    alter table user_reports alter column status drop default;
    alter table user_reports alter column status type report_status
      using (case when status in ('open', 'actioned', 'dismissed') then status else 'open' end)::report_status;
    alter table user_reports alter column status set default 'open';
  end if;
end $$;

create index if not exists user_reports_open_idx
  on user_reports (created_at) where status = 'open';

-- ---------------------------------------------------------------------------
-- The queue itself.
--
-- As in 0010, security_invoker, so it grants nothing new. Signed-in users
-- can't read it at all now, since it shows reviewer_note; the service role,
-- which is what the SQL editor uses, still sees everything.
-- ---------------------------------------------------------------------------
create view v_open_reports
with (security_invoker = true) as
select
  r.id,
  r.created_at,
  r.status,
  r.reason,
  r.details,
  r.reviewed_at,
  r.reviewer_note,
  r.reported_id,
  reported.username     as reported_username,
  reported.display_name as reported_display_name,
  r.reporter_id,
  reporter.username     as reporter_username,
  -- How many times this person has been reported, by anyone, ever. A first
  -- report and a fifth report are not the same situation.
  (select count(*) from user_reports prior where prior.reported_id = r.reported_id) as reports_against
from user_reports r
left join profiles reported on reported.user_id = r.reported_id
left join profiles reporter on reporter.user_id = r.reporter_id
order by
  case when r.status = 'open' then 0 else 1 end,
  r.created_at;

-- The queue is for staff, and has reviewer_note in it.
revoke all on v_open_reports from anon, authenticated;
