-- 0054_workout_photos.sql
--
-- A photo on a finished workout, shown on the friends feed (Rhett, December
-- 4, 2026: one photo per workout, added after the workout and changeable or
-- removable any time).
--
-- Who sees a photo is exactly who sees the workout on the feed:
-- feed_subject_owner (0043), so you, and friends while you share workouts
-- and neither of you has blocked the other. The file is in a private bucket
-- whose read policy asks the same question through workout_photos, so a
-- link to the file is no way around it. The app reads photos through signed
-- links that last an hour.
--
-- 1. workout_photos: one row per workout, pointing at its file. A photo is
--    only put on a workout once Claude has checked it (Rhett, December 4:
--    an automatic check before friends can see it, for Apple guideline 1.2).
--    The app uploads the file, then asks the photo-check function, which
--    records the check in photo_checks (rpc_photo_check_begin and
--    rpc_photo_check_done) and, if the photo passes, puts it on the workout
--    with rpc_set_workout_photo. That takes an approved check and nothing
--    else, and only the service role can call it, so there's no way onto
--    the feed around the check. rpc_set_workout_photo and
--    rpc_remove_workout_photo return the file they replaced or removed so
--    the app can delete it (Supabase only lets files be deleted through the
--    Storage API, not from SQL). Anything the app misses is deleted by the
--    photo-cleanup function, which asks rpc_photo_cleanup_batch for files
--    nothing has used for a day.
-- 2. The workout-photos bucket: private, JPEG only, at most 2 MB a file. The
--    app sends about 1600 px at 80% quality, which is well under that. A
--    file goes in your own folder, named for one of your finished workouts:
--    <your id>/<workout id>_<random>.jpg.
-- 3. Report photo: rpc_report_workout_photo files a user report that names
--    the photo the reporter was shown (new reason inappropriate_photo, new
--    columns workout_id and photo_path) and hides photos on that workout from the reporter straight
--    away (photo_hides). The owner can't delete a file while a report on it
--    is open, so it's still there for review; their photo still comes off
--    the feed when they remove it. The staff queue shows the photo's path.
--    A file is never uploaded twice under one name, and a workout's current
--    photo can't be deleted, so a picture can't be swapped in after its
--    check. Files held for staff survive account deletion (photo_evidence).
-- 4. Download my data lists your workout photos, their checks and the
--    photos you've hidden. Deleting an account deletes its files (delete-account
--    function, and photo-cleanup for anything left); the rows go with the
--    account.
--
-- Safe to re-run.

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 1. Which photo is on which workout
-- ---------------------------------------------------------------------------
create table if not exists workout_photos (
  workout_id  uuid primary key references workouts (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  object_path text not null unique,
  width       int not null check (width between 1 and 4096),
  height      int not null check (height between 1 and 4096),
  created_at  timestamptz not null default now(),
  check (object_path ~ ('^' || user_id::text || '/' || workout_id::text || '_[0-9a-z]{8,40}\.jpg$'))
);
create index if not exists workout_photos_user_idx on workout_photos (user_id);

-- Photos someone reported, which they no longer see. By workout, so a
-- replacement photo on the same workout stays hidden from them too.
create table if not exists photo_hides (
  user_id    uuid not null references auth.users (id) on delete cascade,
  workout_id uuid not null references workouts (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, workout_id)
);

-- Every check Claude ran on a photo, and what it said. Kept for staff (a
-- run of refused photos from one person is worth a look) and to cap checks
-- at PHOTO_CHECKS_PER_DAY a person, since each one costs money. Nobody but
-- the service role reads or writes it.
create table if not exists photo_checks (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  workout_id  uuid references workouts (id) on delete set null,
  object_path text not null check (length(object_path) <= 200),
  -- Null while the check is running.
  verdict     text check (verdict in ('approved', 'refused', 'failed')),
  category    text check (category is null or category ~ '^[a-z_]{1,40}$'),
  model       text check (model is null or length(model) <= 80),
  created_at  timestamptz not null default now(),
  -- Set by staff once they've looked at a held photo (below).
  reviewed_at timestamptz
);
create index if not exists photo_checks_user_idx on photo_checks (user_id, created_at);
-- Photos kept for staff after the account that posted them is gone: a held
-- refusal (below) or a photo with an open report. Deleting an account
-- deletes its checks and reports, so a trigger copies those here first, and
-- neither the delete-account function nor photo-cleanup deletes a file
-- listed here until staff release it (legal/MODERATION.md). No foreign keys,
-- since the account and workout may be gone.
create table if not exists photo_evidence (
  object_path    text primary key,
  why            text not null check (why in ('held_check', 'open_report')),
  category       text,
  former_user_id uuid,
  workout_id     uuid,
  kept_at        timestamptz not null default now(),
  released_at    timestamptz
);
alter table photo_evidence enable row level security;
revoke all on photo_evidence from anon, authenticated;

-- A photo refused because it may show a child at risk, or one Claude's own
-- safety system wouldn't look at, isn't deleted until staff have looked at
-- it: if it is child sexual abuse material, US law requires reporting it to
-- NCMEC and keeping it (legal/MODERATION.md). Every other refused photo is
-- deleted straight away.
create or replace function private.photo_check_held(p_name text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from photo_checks c
    where c.object_path = p_name
      and c.verdict = 'refused'
      and c.category in ('minor_at_risk', 'declined')
      and c.reviewed_at is null
  ) or exists (
    select 1 from photo_evidence e
    where e.object_path = p_name and e.released_at is null
  );
$$;
create index if not exists photo_checks_path_idx on photo_checks (object_path);

alter table workout_photos enable row level security;
alter table photo_hides enable row level security;
alter table photo_checks enable row level security;
revoke all on photo_checks from anon, authenticated;

-- Reading only. Every write goes through the functions below.
revoke all on workout_photos from anon, authenticated;
grant select on workout_photos to authenticated;
revoke all on photo_hides from anon, authenticated;
-- Your own hides are readable, since the photo policy below reads them.
grant select on photo_hides to authenticated;

drop policy if exists photo_hides_select on photo_hides;
create policy photo_hides_select on photo_hides
  for select to authenticated using (user_id = auth.uid());

drop policy if exists workout_photos_select on workout_photos;
create policy workout_photos_select on workout_photos
  for select to authenticated using (
    user_id = auth.uid()
    or (
      feed_subject_owner('workout', workout_id) is not null
      and not exists (
        select 1 from photo_hides h
        where h.user_id = auth.uid() and h.workout_id = workout_photos.workout_id
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 2. The bucket and who may touch its files
-- ---------------------------------------------------------------------------
-- Reports can name a photo (used by section 3, and by the delete policy here).
alter type report_reason add value if not exists 'inappropriate_photo';

alter table user_reports add column if not exists workout_id uuid references workouts (id) on delete set null;
alter table user_reports add column if not exists photo_path text
  check (photo_path is null or length(photo_path) <= 200);
-- One report per person per photo, however fast they tap.
create unique index if not exists user_reports_one_per_photo
  on user_reports (reporter_id, photo_path) where photo_path is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workout-photos', 'workout-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

/**
 * Whether the signed-in person may upload a file by this name: in their own
 * folder, named for a workout of theirs that's finished, and a name never
 * used before. A name that was checked, put on a workout or kept can't be
 * uploaded again, so nobody can swap a different picture in under a name
 * that already passed its check.
 */
create or replace function private.workout_photo_upload_ok(p_name text)
returns boolean
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or p_name is null
     or p_name !~ ('^' || uid::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_[0-9a-z]{8,40}\.jpg$') then
    return false;
  end if;
  return exists (
    select 1 from workouts w
    where w.id = substring(p_name from '/([0-9a-f-]{36})_')::uuid
      and w.user_id = uid
      and w.ended_at is not null
  )
  and not exists (select 1 from photo_checks c where c.object_path = p_name)
  and not exists (select 1 from workout_photos p where p.object_path = p_name)
  and not exists (select 1 from photo_evidence e where e.object_path = p_name);
end $$;

-- The first draft's name for the function below.
drop policy if exists workout_photos_delete on storage.objects;
drop function if exists private.workout_photo_under_review(text);

/**
 * Whether a file must stay: a workout's current photo (delete the photo
 * first, then its file), named in a report still open, or held after its
 * check (private.photo_check_held).
 */
create or replace function private.workout_photo_kept(p_name text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (select 1 from workout_photos p where p.object_path = p_name)
    or exists (
      select 1 from user_reports r
      where r.photo_path = p_name and r.status = 'open'
    )
    or private.photo_check_held(p_name);
$$;

-- In private, which the API doesn't serve, so they can't be called directly
-- (the second would tell anyone whether a photo had been reported). The
-- policies run as the signed-in person, so they need execute on them.
revoke all on function private.workout_photo_upload_ok(text) from public, anon;
grant execute on function private.workout_photo_upload_ok(text) to authenticated;
revoke all on function private.photo_check_held(text) from public, anon, authenticated;
revoke all on function private.workout_photo_kept(text) from public, anon;
grant execute on function private.workout_photo_kept(text) to authenticated;

drop policy if exists workout_photos_upload on storage.objects;
create policy workout_photos_upload on storage.objects
  for insert to authenticated
  with check (bucket_id = 'workout-photos' and private.workout_photo_upload_ok(name));

-- Your own files, and any file a workout_photos row you can read points at.
-- That row's policy is the feed's visibility rule plus your hidden photos.
drop policy if exists workout_photos_read on storage.objects;
create policy workout_photos_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'workout-photos'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (select 1 from workout_photos p where p.object_path = name)
    )
  );

drop policy if exists workout_photos_delete on storage.objects;
create policy workout_photos_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'workout-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not private.workout_photo_kept(name)
  );

-- No update policy: a new photo is a new file, never an overwrite.

-- ---------------------------------------------------------------------------
-- Setting and removing a workout's photo
-- ---------------------------------------------------------------------------

-- The first draft let the app set a photo itself; it's replaced by the
-- checked one below.
drop function if exists rpc_set_workout_photo(uuid, text, int, int);

/** Checks a person may start in any 24 hours. Each one is a call to Claude. */
create or replace function private.photo_checks_per_day()
returns int language sql immutable as $$ select 30 $$;

/**
 * The photo-check function, before it asks Claude: is this an uploaded file
 * of this person's, for one of their finished workouts, and are they under
 * the daily cap? Records the check and returns its id. The service role
 * only, since it trusts p_user_id (the function takes it from the caller's
 * sign-in).
 */
create or replace function rpc_photo_check_begin(
  p_user_id     uuid,
  p_workout_id  uuid,
  p_object_path text
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  check_id bigint;
begin
  if p_user_id is null or not exists (
    select 1 from workouts w
    where w.id = p_workout_id and w.user_id = p_user_id and w.ended_at is not null
  ) then
    raise exception 'workout not found' using errcode = 'P0002';
  end if;
  if p_object_path is null
     or p_object_path !~ ('^' || p_user_id::text || '/' || p_workout_id::text || '_[0-9a-z]{8,40}\.jpg$') then
    raise exception 'photo path does not match the workout' using errcode = '22023';
  end if;
  -- A fresh upload: cleanup only deletes files a day old, so it can't take
  -- one while it's being checked.
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'workout-photos' and o.name = p_object_path
      and o.created_at > now() - interval '1 hour'
  ) then
    raise exception 'photo not uploaded' using errcode = 'P0002';
  end if;
  -- One check at a time per person, so two at once can't both slip under
  -- the cap.
  perform pg_advisory_xact_lock(hashtextextended('photo_check:' || p_user_id::text, 0));
  if (
    select count(*) from photo_checks c
    where c.user_id = p_user_id and c.created_at > now() - interval '24 hours'
  ) >= private.photo_checks_per_day() then
    raise exception 'photo_check_limit' using errcode = 'P0001';
  end if;
  -- Each file is checked once. Checking it again could only change a yes
  -- to a no, and a no deletes the file, which would get around the hold on
  -- a reported or held photo.
  if exists (select 1 from photo_checks c where c.object_path = p_object_path) then
    raise exception 'photo already checked' using errcode = '22023';
  end if;

  insert into photo_checks (user_id, workout_id, object_path)
  values (p_user_id, p_workout_id, p_object_path)
  returning id into check_id;
  return check_id;
end $$;

/** What Claude said about a photo. Once only: a check's verdict never changes. */
create or replace function rpc_photo_check_done(
  p_check_id bigint,
  p_verdict  text,
  p_category text default null,
  p_model    text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update photo_checks
  set verdict = p_verdict,
      category = p_category,
      model = p_model
  where id = p_check_id and verdict is null;
  if not found then
    raise exception 'check not found' using errcode = 'P0002';
  end if;
end $$;

/**
 * Put a photo Claude approved on its workout. The check says whose photo it
 * is, which workout and which file, so nothing else can be put on. Returns
 * the path of the photo it replaced, if any, for the app to delete. The
 * service role only (the photo-check function).
 */
create or replace function rpc_set_workout_photo(
  p_check_id bigint,
  p_width    int,
  p_height   int
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  c photo_checks%rowtype;
  old_path text;
begin
  select * into c from photo_checks where id = p_check_id;
  if not found or c.verdict is distinct from 'approved' then
    raise exception 'photo not approved' using errcode = '42501';
  end if;
  -- Locks the workout, so two changes at once can't both miss the photo
  -- they replace (it would never be handed back to delete).
  perform 1 from workouts w
  where w.id = c.workout_id and w.user_id = c.user_id and w.ended_at is not null
  for update;
  if not found then
    raise exception 'workout not found' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'workout-photos' and o.name = c.object_path
  ) then
    raise exception 'photo not uploaded' using errcode = 'P0002';
  end if;
  if p_width is null or p_height is null
     or p_width not between 1 and 4096 or p_height not between 1 and 4096 then
    raise exception 'photo size out of range' using errcode = '22023';
  end if;

  select object_path into old_path
  from workout_photos where workout_id = c.workout_id;

  insert into workout_photos (workout_id, user_id, object_path, width, height)
  values (c.workout_id, c.user_id, c.object_path, p_width, p_height)
  on conflict (workout_id) do update
    set object_path = excluded.object_path,
        width = excluded.width,
        height = excluded.height,
        created_at = now();

  return case when old_path is distinct from c.object_path then old_path end;
end $$;

/** Take the photo off one of your workouts. Returns its path, for the app to delete. */
create or replace function rpc_remove_workout_photo(p_workout_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  old_path text;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from workout_photos
  where workout_id = p_workout_id and user_id = uid
  returning object_path into old_path;
  return old_path;
end $$;

revoke all on function private.photo_checks_per_day() from public, anon, authenticated;
revoke all on function rpc_photo_check_begin(uuid, uuid, text) from public, anon, authenticated;
grant execute on function rpc_photo_check_begin(uuid, uuid, text) to service_role;
revoke all on function rpc_photo_check_done(bigint, text, text, text) from public, anon, authenticated;
grant execute on function rpc_photo_check_done(bigint, text, text, text) to service_role;
revoke all on function rpc_set_workout_photo(bigint, int, int) from public, anon, authenticated;
grant execute on function rpc_set_workout_photo(bigint, int, int) to service_role;
revoke all on function rpc_remove_workout_photo(uuid) from public, anon;
grant execute on function rpc_remove_workout_photo(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Deleting files nobody points at any more
--
-- The app deletes a photo's file as soon as it's replaced or removed, but
-- that can fail (no signal, a held file, an older app), and a deleted
-- workout or account leaves files behind too. So the photo-cleanup function
-- runs on a schedule with the service role and deletes every file that:
-- isn't any workout's photo, isn't named in an open report, and is more than
-- a day old. The day covers an upload whose photo is still being saved, and
-- two phones changing the same photo at once: a file is only ever deleted
-- once nothing has pointed at it for a while, and nothing points at a
-- replaced file again, since every new photo gets a new name.
-- ---------------------------------------------------------------------------
-- The first draft took only a limit.
drop function if exists rpc_photo_cleanup_batch(int);

/** p_skip: files this run already failed to delete, so it moves past them. */
create or replace function rpc_photo_cleanup_batch(p_limit int default 100, p_skip text[] default '{}')
returns table (name text)
language sql
security definer
set search_path = public
stable
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'workout-photos'
    and o.created_at < now() - interval '1 day'
    and not private.workout_photo_kept(o.name)
    and not (o.name = any (coalesce(p_skip, '{}')))
  order by o.created_at
  limit greatest(1, least(coalesce(p_limit, 100), 1000));
$$;

-- The service role only (the photo-cleanup function).
revoke all on function rpc_photo_cleanup_batch(int, text[]) from public, anon, authenticated;
grant execute on function rpc_photo_cleanup_batch(int, text[]) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Report photo
-- ---------------------------------------------------------------------------
-- The first draft took only the workout; it's replaced by the one below.
drop function if exists rpc_report_workout_photo(uuid, text);

/**
 * Report the photo you were shown on a friend's workout, named by its file,
 * so a photo swapped in while you were deciding isn't the one reported. It
 * can be a photo that's since been replaced, as long as its file is still
 * there; the open report then keeps the file for review. Photos on that
 * workout are hidden from you at once, whatever happens to the report.
 * Reporting the same photo twice files it once.
 *
 * plpgsql so the new reason isn't looked at until it's called: Postgres
 * won't let a value added to a type be used in the same transaction.
 */
create or replace function rpc_report_workout_photo(
  p_workout_id  uuid,
  p_object_path text,
  p_details     text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  owner_id uuid;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- Only a workout you can see on the feed.
  owner_id := feed_subject_owner('workout', p_workout_id);
  if owner_id is null then
    raise exception 'photo not found' using errcode = 'P0002';
  end if;
  if owner_id = uid then
    raise exception 'you can''t report your own photo' using errcode = '22023';
  end if;
  -- A file of that workout's that passed its check (so one that was on the
  -- feed), still in the bucket.
  if p_object_path is null
     or p_object_path !~ ('^' || owner_id::text || '/' || p_workout_id::text || '_[0-9a-z]{8,40}\.jpg$')
     or not exists (
       select 1 from photo_checks c
       where c.object_path = p_object_path and c.verdict = 'approved'
     )
     or not exists (
       select 1 from storage.objects o
       where o.bucket_id = 'workout-photos' and o.name = p_object_path
     ) then
    raise exception 'photo not found' using errcode = 'P0002';
  end if;

  insert into user_reports (reporter_id, reported_id, reason, details, workout_id, photo_path)
  values (
    uid,
    owner_id,
    'inappropriate_photo',
    nullif(left(btrim(coalesce(p_details, '')), 1000), ''),
    p_workout_id,
    p_object_path
  )
  on conflict (reporter_id, photo_path) where photo_path is not null do nothing;

  insert into photo_hides (user_id, workout_id)
  values (uid, p_workout_id)
  on conflict do nothing;
end $$;

revoke all on function rpc_report_workout_photo(uuid, text, text) from public, anon;
grant execute on function rpc_report_workout_photo(uuid, text, text) to authenticated;

/** Copies a held check or an open photo report into photo_evidence before it's deleted. */
create or replace function private.keep_photo_evidence()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'photo_checks' then
    if old.verdict = 'refused' and old.category in ('minor_at_risk', 'declined') and old.reviewed_at is null then
      insert into photo_evidence (object_path, why, category, former_user_id, workout_id)
      values (old.object_path, 'held_check', old.category, old.user_id, old.workout_id)
      on conflict (object_path) do nothing;
    end if;
  elsif old.photo_path is not null and old.status = 'open' then
    insert into photo_evidence (object_path, why, former_user_id, workout_id)
    values (old.photo_path, 'open_report', old.reported_id, old.workout_id)
    on conflict (object_path) do nothing;
  end if;
  return old;
end $$;
revoke all on function private.keep_photo_evidence() from public, anon, authenticated;

drop trigger if exists photo_checks_keep_evidence on photo_checks;
create trigger photo_checks_keep_evidence
  before delete on photo_checks
  for each row execute function private.keep_photo_evidence();
drop trigger if exists user_reports_keep_photo_evidence on user_reports;
create trigger user_reports_keep_photo_evidence
  before delete on user_reports
  for each row execute function private.keep_photo_evidence();

-- The staff queue, as in 0047, with the photo a report is about.
drop view if exists v_open_reports;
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
  (select count(*) from user_reports prior where prior.reported_id = r.reported_id) as reports_against,
  -- A reported photo: its file in the workout-photos bucket, and the workout.
  r.photo_path,
  r.workout_id
from user_reports r
left join profiles reported on reported.user_id = r.reported_id
left join profiles reporter on reporter.user_id = r.reporter_id
order by
  case when r.status = 'open' then 0 else 1 end,
  r.created_at;

revoke all on v_open_reports from anon, authenticated;

-- Staff: refused photos kept until someone has looked (legal/MODERATION.md).
drop view if exists v_photo_checks_held;
create view v_photo_checks_held
with (security_invoker = true) as
select
  c.id,
  c.created_at,
  c.category,
  c.object_path,
  c.workout_id,
  c.user_id,
  p.username,
  (select count(*) from photo_checks prior
   where prior.user_id = c.user_id and prior.verdict = 'refused') as refused_photos
from photo_checks c
left join profiles p on p.user_id = c.user_id
where c.verdict = 'refused'
  and c.category in ('minor_at_risk', 'declined')
  and c.reviewed_at is null
order by c.created_at;

revoke all on v_photo_checks_held from anon, authenticated;


-- ---------------------------------------------------------------------------
-- 4. Download my data, as in 0040, with the photos added at the end
-- ---------------------------------------------------------------------------
create or replace function rpc_export_my_data()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
stable
as $$
declare
  uid uuid := auth.uid();
  result jsonb;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;

  select jsonb_build_object(
    'exported_at', now(),
    'account', (
      select jsonb_build_object('email', u.email, 'created_at', u.created_at)
      from auth.users u where u.id = uid
    ),
    'profile',     (select to_jsonb(p) from profiles p where p.user_id = uid),
    'workouts',    (select coalesce(jsonb_agg(to_jsonb(w)), '[]'::jsonb) from workouts w where w.user_id = uid),
    'sets',        (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from sets s where s.user_id = uid),
    'activities',  (select coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) from activities a where a.user_id = uid),
    'rest_days',   (select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from rest_days r where r.user_id = uid),
    'templates',   (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from workout_templates t where t.user_id = uid),
    'planned',     (select coalesce(jsonb_agg(to_jsonb(pl)), '[]'::jsonb) from planned_sessions pl where pl.user_id = uid),
    'machines',    (select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) from machines m where m.user_id = uid),
    'gyms',        (select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) from gyms g where g.user_id = uid),
    'custom_exercises', (select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) from exercises e where e.user_id = uid),
    'friendships', (select coalesce(jsonb_agg(to_jsonb(f)), '[]'::jsonb) from friendships f
                    where f.requester_id = uid or f.addressee_id = uid),
    'blocks',      (select coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) from user_blocks b where b.blocker_id = uid),
    'badges',      (select coalesce(jsonb_agg(to_jsonb(pb)), '[]'::jsonb) from profile_badges pb where pb.user_id = uid),
    'reactions',   (select coalesce(jsonb_agg(to_jsonb(fr)), '[]'::jsonb) from feed_reactions fr where fr.user_id = uid),
    -- Running (0015 onwards). Routes come out as GeoJSON, which any mapping
    -- tool can open (longitude, latitude, altitude in metres), with the
    -- seconds from the start at each point alongside as route_times.
    'runs',        (select coalesce(jsonb_agg(
                      (to_jsonb(rn) - 'route')
                      || jsonb_build_object('route', case when rn.route is null then null
                                                          else ST_AsGeoJSON(rn.route)::jsonb end)
                      || jsonb_build_object('route_times', (
                           select array_agg(ST_M(dp.geom)::int order by dp.path[1])
                           from ST_DumpPoints(rn.route) dp))
                    ), '[]'::jsonb) from runs rn where rn.user_id = uid),
    'run_best_efforts', (select coalesce(jsonb_agg(to_jsonb(be)), '[]'::jsonb) from run_best_efforts be where be.user_id = uid),
    'run_privacy_zones', (select coalesce(jsonb_agg(jsonb_build_object(
                      'id', z.id, 'label', z.label, 'radius_m', z.radius_m, 'created_at', z.created_at,
                      'lat', ST_Y(z.center::geometry), 'lon', ST_X(z.center::geometry)
                    )), '[]'::jsonb) from run_privacy_zones z where z.user_id = uid),
    'saved_routes', (select coalesce(jsonb_agg(
                      (to_jsonb(sr) - 'route') || jsonb_build_object('route', ST_AsGeoJSON(sr.route)::jsonb)
                    ), '[]'::jsonb) from saved_routes sr where sr.user_id = uid),
    'run_preferences', (select to_jsonb(rp) from run_preferences rp where rp.user_id = uid),
    -- Daily step totals, only ever uploaded while sharing them is on (0024).
    'daily_steps', (select coalesce(jsonb_agg(to_jsonb(ds) order by ds.day), '[]'::jsonb)
                    from daily_steps ds where ds.user_id = uid),
    -- Rust Strength Pro, as last reported by RevenueCat (0026). RevenueCat
    -- and Apple keep their own purchase records.
    'subscription', (select to_jsonb(sb) from subscriptions sb where sb.user_id = uid),
    -- The food diary (0027). Your own foods and recipes only, not the shared
    -- USDA catalog, and without the search index.
    'nutrition', jsonb_build_object(
      'settings',      (select to_jsonb(ns) from nutrition_settings ns where ns.user_id = uid),
      'goals',         (select coalesce(jsonb_agg(to_jsonb(g) order by g.starts_on), '[]'::jsonb)
                        from nutrition_goals g where g.user_id = uid),
      'foods',         (select coalesce(jsonb_agg(to_jsonb(f) - 'search' order by f.created_at), '[]'::jsonb)
                        from foods f where f.owner_id = uid),
      'food_portions', (select coalesce(jsonb_agg(to_jsonb(fp)), '[]'::jsonb)
                        from food_portions fp join foods f on f.id = fp.food_id where f.owner_id = uid),
      'recipe_items',  (select coalesce(jsonb_agg(to_jsonb(ri) order by ri.recipe_id, ri.position), '[]'::jsonb)
                        from recipe_items ri join foods r on r.id = ri.recipe_id where r.owner_id = uid),
      'diary_entries', (select coalesce(jsonb_agg(to_jsonb(e) order by e.day, e.logged_at), '[]'::jsonb)
                        from diary_entries e where e.user_id = uid),
      'diary_days',    (select coalesce(jsonb_agg(to_jsonb(d) order by d.day), '[]'::jsonb)
                        from diary_days d where d.user_id = uid),
      'saved_meals',   (select coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('items', (
                          select coalesce(jsonb_agg(to_jsonb(i) order by i.position), '[]'::jsonb)
                          from saved_meal_items i where i.saved_meal_id = m.id))), '[]'::jsonb)
                        from saved_meals m where m.user_id = uid),
      'water_logs',    (select coalesce(jsonb_agg(to_jsonb(w) order by w.logged_at), '[]'::jsonb)
                        from water_logs w where w.user_id = uid),
      'body_weights',  (select coalesce(jsonb_agg(to_jsonb(b) order by b.measured_on), '[]'::jsonb)
                        from body_weights b where b.user_id = uid)
    ),
    -- The AI coach (0040): what you asked, what it answered, and each call.
    'coach', jsonb_build_object(
      'messages', (select coalesce(jsonb_agg(to_jsonb(cm) order by cm.created_at), '[]'::jsonb)
                   from coach_messages cm where cm.user_id = uid),
      'usage',    (select coalesce(jsonb_agg(to_jsonb(cu) order by cu.created_at), '[]'::jsonb)
                   from coach_usage cu where cu.user_id = uid)
    ),
    -- Workout photos (0054): which photo is on which workout, and each
    -- automatic check of a photo. The pictures themselves are in the app,
    -- on each workout.
    'workout_photos', (select coalesce(jsonb_agg(to_jsonb(wp) order by wp.created_at), '[]'::jsonb)
                       from workout_photos wp where wp.user_id = uid),
    'photo_checks',   (select coalesce(jsonb_agg(to_jsonb(pc) - 'user_id' order by pc.created_at), '[]'::jsonb)
                       from photo_checks pc where pc.user_id = uid),
    'hidden_photos',  (select coalesce(jsonb_agg(to_jsonb(ph) - 'user_id' order by ph.created_at), '[]'::jsonb)
                       from photo_hides ph where ph.user_id = uid)
  ) into result;

  return result;
end $$;

revoke all on function rpc_export_my_data() from public, anon;
grant execute on function rpc_export_my_data() to authenticated;
