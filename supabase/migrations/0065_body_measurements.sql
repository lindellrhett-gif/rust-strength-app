-- 0065_body_measurements.sql
--
-- Body measurements and private progress photos (2027 roadmap item 12).
--
-- 1. body_measurements: waist, chest, hips, arms, thighs, calves, neck,
--    shoulders (in cm) and body fat (a percentage), one value of each a day.
--    Free for everyone. Only you can read or write yours. The app converts
--    to inches for people who use pounds, as it does for height.
--
-- 2. progress_photos: front, side and back photos with the day they were
--    taken, one of each pose a day. Only you ever see them: they are never
--    on the feed, never shown to friends and never in the coach's context.
--    The files are in their own private bucket, progress-photos, in your own
--    folder (<your id>/<random>.jpg), and only you can read or delete them.
--    Nobody can overwrite a file.
--
--    Adding one needs, on the server as well as in the app:
--      - an 18+ answer (profiles.photo_adult_at, the same answer workout
--        photos ask for; rpc_confirm_photo_adult records it without the
--        workout photos' check notice, which doesn't apply here),
--      - Rust Strength Pro (has_pro), like adding workout photos,
--      - the Terms and health-data consent (0048),
--      - fewer than private.progress_photos_max() files already stored.
--    Seeing, deleting and downloading your photos never needs Pro.
--
--    No automatic check (photo-check) runs on these: nobody but the owner
--    can see them, so there is nothing to moderate and no reason to send
--    body photos to anyone. The phone re-encodes each photo (1600 px, 80%
--    JPEG), which leaves out the location and camera details.
--
--    Deleting a photo deletes its row; the app then deletes the file through
--    Storage. A file with no row (a failed delete or save, or a deleted
--    account) is deleted by photo-cleanup: a day after upload, or on the next
--    run once the account is gone (rpc_progress_photo_cleanup_batch).
--
-- 3. Download my data adds both: the measurements, and the list of photos
--    (day, pose, file name). The pictures themselves are in the app, as for
--    workout photos.
--
-- APPLY with Rhett's OK, then redeploy photo-cleanup (it sweeps the new
-- bucket too). Safe to re-run.

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 1. Measurements
-- ---------------------------------------------------------------------------
create table if not exists body_measurements (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  measured_on date not null check (measured_on between date '2000-01-01' and date '2100-01-01'),
  -- src/domain/bodyMeasurements.ts lists the same kinds.
  kind        text not null check (kind in (
                'waist', 'chest', 'hips', 'arm_left', 'arm_right', 'thigh_left', 'thigh_right',
                'calf', 'neck', 'shoulders', 'body_fat')),
  -- Centimetres, or a percentage for body_fat. Wide bounds against nonsense;
  -- the app has tighter ones for each kind.
  value       numeric(6, 2) not null,
  created_at  timestamptz not null default now(),
  unique (user_id, measured_on, kind),
  check (
    (kind = 'body_fat' and value >= 1 and value <= 75)
    or (kind <> 'body_fat' and value >= 10 and value <= 300)
  )
);
create index if not exists body_measurements_user_kind_idx on body_measurements (user_id, kind, measured_on);

alter table body_measurements enable row level security;
drop policy if exists body_measurements_all_own on body_measurements;
create policy body_measurements_all_own on body_measurements for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on body_measurements from anon;

-- ---------------------------------------------------------------------------
-- 2. Progress photos: the table
-- ---------------------------------------------------------------------------
create table if not exists progress_photos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  taken_on    date not null check (taken_on between date '2000-01-01' and date '2100-01-01'),
  pose        text not null check (pose in ('front', 'side', 'back')),
  object_path text not null unique,
  width       int not null check (width between 1 and 4096),
  height      int not null check (height between 1 and 4096),
  created_at  timestamptz not null default now(),
  unique (user_id, taken_on, pose),
  -- In the owner's own folder, named as the upload policy below allows.
  check (object_path ~ ('^' || user_id::text || '/[0-9a-z]{8,40}\.jpg$'))
);

alter table progress_photos enable row level security;

-- You read and delete your own rows. Adding or replacing one is
-- rpc_save_progress_photo, which checks the file is really there.
revoke all on progress_photos from anon, authenticated;
grant select, delete on progress_photos to authenticated;
grant select, insert, update, delete on progress_photos to service_role;

drop policy if exists progress_photos_select_own on progress_photos;
create policy progress_photos_select_own on progress_photos
  for select to authenticated using (user_id = auth.uid());
drop policy if exists progress_photos_delete_own on progress_photos;
create policy progress_photos_delete_own on progress_photos
  for delete to authenticated using (user_id = auth.uid());

-- New health data needs a consent record, as for the other health tables
-- (0048). Deletes are never refused.
do $$
declare
  t text;
begin
  foreach t in array array['body_measurements', 'progress_photos'] loop
    execute format('drop trigger if exists require_health_consent on %I', t);
    execute format(
      'create trigger require_health_consent before insert or update on %I
         for each row execute function private.require_health_consent()',
      t
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Progress photos: who may add one
-- ---------------------------------------------------------------------------
/** The most progress photo files one person can keep: three poses a week for about six years. */
create or replace function private.progress_photos_max()
returns int language sql immutable set search_path = public, pg_temp as $$ select 1000 $$;
revoke all on function private.progress_photos_max() from public, anon, authenticated;

/**
 * Whether a person may upload a progress photo now: they've said they're 18
 * or older, have the Terms and health-data consent on record, have Pro, and
 * have fewer than private.progress_photos_max() files stored. Only ever
 * about the person asking, so it can't tell anyone about another account.
 */
create or replace function private.progress_photo_upload_allowed(p_user_id uuid)
returns boolean
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select p_user_id = auth.uid()
     and exists (
           select 1 from profiles p
           where p.user_id = p_user_id
             and p.photo_adult_at is not null
             and p.terms_accepted_at is not null
             and p.age_confirmed_at is not null
         )
     and has_pro(p_user_id)
     and (
       select count(*) from storage.objects o
       where o.bucket_id = 'progress-photos'
         and starts_with(o.name, p_user_id::text || '/')
     ) < private.progress_photos_max();
$$;
revoke all on function private.progress_photo_upload_allowed(uuid) from public, anon, authenticated;
grant execute on function private.progress_photo_upload_allowed(uuid) to authenticated, service_role;

/**
 * You say you're 18 or older, for photos. The same answer workout photos
 * record (0055), without their check notice: progress photos aren't sent
 * anywhere. Photos are for adults only, so p_adult must be true.
 */
create or replace function rpc_confirm_photo_adult(p_adult boolean)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  adult_at timestamptz;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_adult is distinct from true then
    raise exception 'photo_adult_required' using errcode = 'P0001';
  end if;
  update profiles
  set photo_adult_at = coalesce(photo_adult_at, now())
  where user_id = uid
  returning photo_adult_at into adult_at;
  return adult_at;
end $$;
revoke all on function rpc_confirm_photo_adult(boolean) from public, anon;
grant execute on function rpc_confirm_photo_adult(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Progress photos: the bucket
-- ---------------------------------------------------------------------------
-- Private, JPEG, 2 MB, like the workout photo buckets.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('progress-photos', 'progress-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- An upload goes in your own folder as <your id>/<random>.jpg, while
-- private.progress_photo_upload_allowed says yes. No update policy, so a file
-- is never replaced in place.
drop policy if exists progress_photos_upload on storage.objects;
create policy progress_photos_upload on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'progress-photos'
    and name ~ ('^' || auth.uid()::text || '/[0-9a-z]{8,40}\.jpg$')
    and private.progress_photo_upload_allowed(auth.uid())
  );

-- Only you can read or delete the files in your folder.
drop policy if exists progress_photos_read_own on storage.objects;
create policy progress_photos_read_own on storage.objects
  for select to authenticated
  using (bucket_id = 'progress-photos' and starts_with(name, auth.uid()::text || '/'));

drop policy if exists progress_photos_delete_own_file on storage.objects;
create policy progress_photos_delete_own_file on storage.objects
  for delete to authenticated
  using (bucket_id = 'progress-photos' and starts_with(name, auth.uid()::text || '/'));

-- ---------------------------------------------------------------------------
-- 5. Progress photos: saving one
-- ---------------------------------------------------------------------------
/**
 * Puts an uploaded file on a day and pose, replacing the photo there.
 * Returns the replaced file's name, for the app to delete, or null. The file
 * must already be in your folder of the bucket.
 */
create or replace function rpc_save_progress_photo(
  p_taken_on date,
  p_pose text,
  p_object_path text,
  p_width int,
  p_height int
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  old_path text;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not exists (select 1 from profiles p where p.user_id = uid and p.photo_adult_at is not null) then
    raise exception 'photo_adult_required' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'progress-photos'
      and o.name = p_object_path
      and starts_with(o.name, uid::text || '/')
  ) then
    raise exception 'progress_photo_not_uploaded' using errcode = 'P0001';
  end if;

  select pp.object_path into old_path
  from progress_photos pp
  where pp.user_id = uid and pp.taken_on = p_taken_on and pp.pose = p_pose
  for update;

  insert into progress_photos (user_id, taken_on, pose, object_path, width, height)
  values (uid, p_taken_on, p_pose, p_object_path, p_width, p_height)
  on conflict (user_id, taken_on, pose) do update
    set object_path = excluded.object_path,
        width = excluded.width,
        height = excluded.height,
        created_at = now();

  return case when old_path is distinct from p_object_path then old_path end;
end $$;
revoke all on function rpc_save_progress_photo(date, text, text, int, int) from public, anon;
grant execute on function rpc_save_progress_photo(date, text, text, int, int) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Progress photos: files nothing points at (photo-cleanup)
-- ---------------------------------------------------------------------------
/**
 * Files in progress-photos with no row: a day after upload (time for the
 * app to save the row), or straight away once their account is gone.
 */
create or replace function rpc_progress_photo_cleanup_batch(p_limit int default 100, p_skip text[] default '{}')
returns table (name text)
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'progress-photos'
    and not exists (select 1 from progress_photos pp where pp.object_path = o.name)
    and (
      o.created_at < now() - interval '1 day'
      or not exists (select 1 from auth.users u where u.id::text = split_part(o.name, '/', 1))
    )
    and not (o.name = any (coalesce(p_skip, '{}')))
  order by o.created_at
  limit greatest(1, least(coalesce(p_limit, 100), 1000));
$$;
revoke all on function rpc_progress_photo_cleanup_batch(int, text[]) from public, anon, authenticated;
grant execute on function rpc_progress_photo_cleanup_batch(int, text[]) to service_role;

-- ---------------------------------------------------------------------------
-- 7. Download my data: whatever it holds today, plus these. The export
--    before this migration is kept as private.export_before_body, so this
--    adds to it without copying it. A later migration that rewrites
--    rpc_export_my_data must keep these sections.
--    The new wrapper is made only on the run that keeps the old export, so
--    running this file again, or after a later migration has wrapped it in
--    turn, leaves the chain as it is and drops no section.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.export_before_body()') is null then
    alter function public.rpc_export_my_data() rename to export_before_body;
    alter function public.export_before_body() set schema private;
    create function public.rpc_export_my_data()
    returns jsonb
    language plpgsql
    security definer
    set search_path = public
    stable
    as $fn$
    declare
      uid uuid := auth.uid();
    begin
      if uid is null then
        raise exception 'not signed in';
      end if;
      return private.export_before_body() || jsonb_build_object(
        -- Centimetres, or a percentage for body_fat.
        'body_measurements', (select coalesce(jsonb_agg(to_jsonb(m) - 'user_id' order by m.measured_on, m.kind), '[]'::jsonb)
                              from body_measurements m where m.user_id = uid),
        -- Which photo you took on which day. The pictures themselves are in
        -- the app, under Progress > Body.
        'progress_photos', (select coalesce(jsonb_agg(to_jsonb(pp) - 'user_id' order by pp.taken_on, pp.pose), '[]'::jsonb)
                            from progress_photos pp where pp.user_id = uid)
      );
    end $fn$;
  end if;
end $$;
revoke all on function private.export_before_body() from public, anon, authenticated;

revoke all on function rpc_export_my_data() from public, anon;
grant execute on function rpc_export_my_data() to authenticated;
