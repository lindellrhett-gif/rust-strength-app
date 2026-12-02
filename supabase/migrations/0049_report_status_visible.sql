-- 0050_report_status_visible.sql
--
-- Rhett's answer to the audit's question on what reporters see (December 2,
-- 2026): the status of their report, and nothing else staff add. 0042 hid
-- every staff column; this lets a reporter read status (open, actioned,
-- dismissed) on their own reports. reviewer_note and reviewed_at stay
-- hidden, and status still can't be set by the reporter.
--
-- Safe to re-run.

grant select (status) on user_reports to authenticated;
