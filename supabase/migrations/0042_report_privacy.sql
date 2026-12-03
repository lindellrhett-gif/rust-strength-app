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
-- The staff queue, v_open_reports, shows reviewer_note, so signed-in users
-- lose it too. Giving status its proper type is in 0047.
--
-- Safe to re-run.

-- ---------------------------------------------------------------------------
-- What a signed-in user can do with user_reports
-- ---------------------------------------------------------------------------
revoke all on user_reports from anon, authenticated;
grant select (id, reporter_id, reported_id, reason, details, created_at) on user_reports to authenticated;
grant insert (reporter_id, reported_id, reason, details) on user_reports to authenticated;

-- The queue is for staff, and has reviewer_note in it.
revoke all on v_open_reports from anon, authenticated;
