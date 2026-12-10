-- 0059_photo_holds_keep.sql
--
-- Two fixes to how photo holds (0055) are kept.
--
-- 1. A released hold is kept 180 days, with what it recorded (who owned the
--    photo, who reported it and why, the upload's internet addresses), as
--    MODERATION.md and the records of processing say. Its foreign key to
--    photo_files deleted it along with the file's row, which cleanup drops
--    within an hour of the last hold being released. Holds now keep the
--    path as plain text and outlive the file; the 180-day sweep in
--    rpc_photo_cleanup_claim still removes them.
--
-- 2. Securing a case (photo-escalate) released every hold on the photo,
--    including the holds other open cases put on the owner's other photos.
--    If that photo was the subject of a second case, closing the second case
--    (which deletes its evidence copy) could then lose a photo the first
--    case still had to keep. The original is still deleted when the case is
--    secured, so links already handed out stop working, but each open case
--    that was keeping it now notes where it went ('photos_escalated': the
--    path, the new case and its evidence copy), and a case can't be released
--    while another open case relies on its copy, unless law enforcement asks
--    for it to be destroyed.

alter table photo_holds drop constraint if exists photo_holds_object_path_fkey;

create or replace function rpc_photo_case_secured(p_case_id bigint)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_case photo_cases%rowtype;
begin
  select * into v_case from photo_cases where id = p_case_id for update;
  if not found or v_case.released_at is not null then
    raise exception 'case not found' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'workout-photo-evidence' and o.name = v_case.evidence_path
  ) then
    raise exception 'evidence copy not found' using errcode = 'P0002';
  end if;
  -- The same lock a report takes, so a report filed since the case opened
  -- (a friend with the card still on screen) is in what the case keeps
  -- before its hold is released.
  perform 1 from photo_files where object_path = v_case.object_path for update;
  update photo_cases
  set secured_at = coalesce(secured_at, now()),
      -- Taken once: a repeat call doesn't replace it with a list that has
      -- lost reports deleted since.
      context = case when secured_at is not null then context else context || jsonb_build_object(
        'reports_when_secured',
        (select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'created_at', r.created_at, 'status', r.status, 'details', r.details,
           'reporter', private.photo_owner_context(r.reporter_id)) order by r.created_at), '[]'::jsonb)
         from user_reports r where r.photo_path = v_case.object_path),
        'holds_when_secured',
        (select coalesce(jsonb_agg(jsonb_build_object(
           'id', h.id, 'reason', h.reason, 'created_at', h.created_at, 'released_at', h.released_at,
           'context', h.context) order by h.created_at), '[]'::jsonb)
         from photo_holds h where h.object_path = v_case.object_path)) end
  where id = p_case_id;
  -- Other open cases keeping this photo (one of their owner's other photos)
  -- now rely on this case's evidence copy: each notes where it went.
  update photo_cases c
  set context = c.context || jsonb_build_object('photos_escalated',
        coalesce(c.context->'photos_escalated', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
          'object_path', v_case.object_path, 'case_id', p_case_id, 'evidence_path', v_case.evidence_path)))
  where c.released_at is null and c.id <> p_case_id
    and exists (
      select 1 from photo_holds h
      where h.object_path = v_case.object_path and h.released_at is null
        and h.reason = 'case' and h.release_note = 'case ' || c.id::text || ': same owner'
    )
    and not coalesce(c.context->'photos_escalated', '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('case_id', p_case_id));
  update photo_holds
  set released_at = now(), release_note = 'moved to case ' || p_case_id::text
  where object_path = v_case.object_path and released_at is null;
  update photo_files set state = 'deleting', claimed_at = now()
  where object_path = v_case.object_path;
  return v_case.object_path;
end $$;

revoke all on function rpc_photo_case_secured(bigint) from public, anon, authenticated;
grant execute on function rpc_photo_case_secured(bigint) to service_role;

/**
 * The case guard (0055), and: a case can't be released while another open
 * case relies on its evidence copy (photos_escalated), unless law
 * enforcement asks for it to be destroyed.
 */
create or replace function private.guard_photo_case()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_other bigint;
begin
  if new.released_at is not null and old.released_at is null
     and new.preserve_until is not null and current_date < new.preserve_until
     and nullif(btrim(coalesce(new.destruction_requested_by, '')), '') is null then
    raise exception 'case % must be kept until % unless law enforcement asks for it to be destroyed (destruction_requested_by)',
      new.id, new.preserve_until using errcode = '22023';
  end if;
  if new.released_at is not null and old.released_at is null
     and nullif(btrim(coalesce(new.destruction_requested_by, '')), '') is null then
    select c.id into v_other from photo_cases c
    where c.released_at is null and c.id <> new.id
      and coalesce(c.context->'photos_escalated', '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('case_id', new.id))
    limit 1;
    if v_other is not null then
      raise exception 'case % keeps a photo for open case %; release that case first', new.id, v_other
        using errcode = '22023';
    end if;
  end if;
  if old.released_at is not null and new.released_at is null then
    raise exception 'a released case can''t be reopened; open a new one' using errcode = '22023';
  end if;
  -- Released: so are the holds it put on the owner's other photos.
  if new.released_at is not null and old.released_at is null then
    update photo_holds
    set released_at = now(), release_note = release_note || ' (case released)'
    where release_note = 'case ' || new.id::text || ': same owner' and released_at is null;
  end if;
  return new;
end $$;
revoke all on function private.guard_photo_case() from public, anon, authenticated;
