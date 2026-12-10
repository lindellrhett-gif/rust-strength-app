-- 0059_photo_holds_keep.sql
--
-- Two fixes to how photo holds and cases (0055) are kept.
--
-- 1. A released hold is kept 180 days, with what it recorded (who owned the
--    photo, who reported it and why, the upload's internet addresses), as
--    MODERATION.md and the records of processing say. Its foreign key to
--    photo_files deleted it along with the file's row, which cleanup drops
--    within an hour of the last hold being released. Holds now keep the
--    path as plain text and outlive the file; the 180-day sweep in
--    rpc_photo_cleanup_claim still removes them.
--
-- 2. A case keeps the owner's other photos while it's open. If one of those
--    is escalated as a case of its own, securing that case deletes the
--    original and its evidence copy is what's left. Releasing the second
--    case then let cleanup delete that copy while the first was still open.
--    Now a released case's evidence copy is kept while any other case for
--    the same owner is open. Closing cases stays as it was (no case can
--    block another's closing); only the deleting of copies waits.
--
-- Run it while no photos are being posted or reported (before 1.4.0 is
-- out, nobody can): dropping the key briefly locks photo_holds and
-- photo_files. It gives up after 5 seconds rather than queueing behind a
-- report; run it again if it does.

set lock_timeout = '5s';

alter table photo_holds drop constraint if exists photo_holds_object_path_fkey;

reset lock_timeout;

/**
 * Evidence copies of released cases, for photo-cleanup to delete, except
 * while another case for the same owner is open: that case may need them.
 */
create or replace function rpc_photo_case_cleanup_batch(p_limit int default 100)
returns table (name text)
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select c.evidence_path
  from photo_cases c
  where c.released_at is not null and c.evidence_deleted_at is null
    and (
      -- Law enforcement asked for it to be destroyed: no waiting.
      nullif(btrim(coalesce(c.destruction_requested_by, '')), '') is not null
      or not exists (
        select 1 from photo_cases o
        where o.released_at is null and o.id <> c.id
          and o.owner_id is not null and o.owner_id = c.owner_id
      )
    )
  order by c.released_at
  limit greatest(1, least(coalesce(p_limit, 100), 1000));
$$;

revoke all on function rpc_photo_case_cleanup_batch(int) from public, anon, authenticated;
grant execute on function rpc_photo_case_cleanup_batch(int) to service_role;
