-- 0055_workout_photos.sql
--
-- A photo on a finished workout, shown on the friends feed (Rhett, December
-- 4, 2026: one photo per workout, added after the workout and changeable or
-- removable any time; each photo checked automatically by Claude before
-- friends can see it; only people who say they're 18 or older can add
-- photos).
--
-- Who sees a photo is exactly who sees the workout on the feed:
-- feed_subject_owner (0043), so you, and friends while you share workouts
-- and neither of you has blocked the other. The app reads photos through
-- signed links that last an hour.
--
-- How a photo gets on:
--   1. Once, the person says they're 18 or older and agrees to photos going
--      to Anthropic for the check (rpc_agree_photo_check).
--   2. The app uploads the file to the workout-photo-uploads bucket, in the
--      person's own folder (at most 10 waiting at a time). Only the server
--      ever reads that bucket.
--   3. The photo-check function (service role) starts a check
--      (rpc_photo_check_begin), which picks the published name, records the
--      file as 'checking' (so it's kept from now on), notes who it's from
--      while that's still known, and makes this check the one the workout
--      is waiting for (photo_intents). The function decodes the upload and
--      encodes a fresh JPEG from its pixels, so nothing but the picture
--      survives, and writes those bytes to the workout-photos bucket. Then
--      Claude looks at those same bytes.
--   4. rpc_photo_check_done records the verdict and, in the same
--      transaction, puts an approved photo on the workout (unless a newer
--      photo or a removal came since), or retires a refused one, holding it
--      for staff if it may show a child at risk.
--   Nobody but the server can write, replace or delete a file in
--   workout-photos, so what friends see is always what Claude saw.
--
-- How files go:
--   photo_files tracks every published file: checking, live (a workout's
--   photo), retired (replaced, removed, refused, or its workout or account
--   deleted) and deleting. Taking a photo off a workout retires its file (a
--   trigger on workout_photos). The photo-cleanup function claims retired
--   files an hour on, deletes them through Storage, then drops their rows.
--   A file with an active hold (photo_holds) is never claimed. Every way of
--   adding or re-adding a hold locks the file's row first, as claiming does,
--   so a hold and a deletion can't cross: a file is either held and kept, or
--   already being deleted and can't be held. Upload leftovers in
--   workout-photo-uploads are deleted a day on.
--
-- Holds (photo_holds) are kept apart from accounts, so they survive either
-- account being deleted: one for each report on a photo, released when
-- staff close the report and held again if they reopen it, and one for each
-- refusal that may show a child at risk, released only by staff. Each keeps
-- a note of who and what it was about. A released hold, and its note, go
-- after 180 days.
--
-- Serious cases (photo_cases): staff escalate a photo with the
-- photo-escalate function. It takes the photo off the feed, copies the file
-- to the workout-photo-evidence bucket (no access for anyone signed in),
-- deletes the original, so links already handed out stop working, and opens
-- a case with what's known about it. A case is released only by staff, not
-- before its preservation date, and never by closing a report.
--
-- Report photo: rpc_report_workout_photo files a user report naming the
-- photo the reporter was shown (reason inappropriate_photo, columns
-- workout_id and photo_path), holds the file, and hides photos on that
-- workout from the reporter straight away (photo_hides).
--
-- Download my data lists your workout photos, their checks and the photos
-- you've hidden.
--
-- Safe to re-run. It refuses to run over a database where an earlier draft
-- of this migration left data (only empty test databases ever ran one).

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- The first drafts, replaced below. None of it was applied to the live
-- project. Their objects are dropped only if they hold nothing.
-- ---------------------------------------------------------------------------
do $$
declare
  problem text;
begin
  if to_regclass('public.photo_evidence') is not null then
    execute 'select ''photo_evidence has rows'' where exists (select 1 from photo_evidence)' into problem;
  end if;
  if problem is null and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'photo_checks' and column_name = 'reviewed_at'
  ) then
    execute 'select ''the draft photo_checks has rows'' where exists (select 1 from photo_checks)' into problem;
  end if;
  if problem is null and to_regclass('public.workout_photos') is not null then
    if to_regclass('public.photo_files') is null then
      execute 'select ''workout_photos has rows from a draft'' where exists (select 1 from workout_photos)' into problem;
    else
      execute 'select ''workout_photos has rows no photo_files row tracks''
               where exists (select 1 from workout_photos p
                             where not exists (select 1 from photo_files f where f.object_path = p.object_path))'
        into problem;
    end if;
  end if;
  if problem is null and to_regclass('storage.objects') is not null then
    if to_regclass('public.photo_files') is null then
      select 'the workout-photos bucket has files from a draft' into problem
      where exists (select 1 from storage.objects o where o.bucket_id = 'workout-photos');
    else
      execute 'select ''the workout-photos bucket has files no photo_files row tracks''
               where exists (select 1 from storage.objects o
                             where o.bucket_id = ''workout-photos''
                               and not exists (select 1 from photo_files f where f.object_path = o.name))'
        into problem;
    end if;
  end if;
  if problem is not null then
    raise exception '0055 stopped: % . An earlier draft of this migration left data behind. This migration only upgrades empty test databases; clear that data first.', problem;
  end if;
end $$;

drop policy if exists workout_photos_upload on storage.objects;
drop policy if exists workout_photos_delete on storage.objects;
drop function if exists rpc_set_workout_photo(uuid, text, int, int);
drop function if exists rpc_set_workout_photo(bigint, int, int);
drop function if exists rpc_report_workout_photo(uuid, text);
drop function if exists rpc_photo_cleanup_batch(int);
drop function if exists rpc_photo_cleanup_batch(int, text[]);
drop function if exists rpc_photo_check_begin(uuid, uuid, text);
drop function if exists rpc_photo_check_begin(uuid, uuid, text, text);
drop function if exists rpc_photo_check_done(bigint, text, text, text);
drop function if exists rpc_remove_workout_photo(uuid);
drop function if exists rpc_agree_photo_check();
drop view if exists v_photo_checks_held;
-- Postgres refuses drop trigger on a table that doesn't exist, even with
-- if exists, so only where a draft made photo_checks.
do $$
begin
  if to_regclass('public.photo_checks') is not null then
    drop trigger if exists photo_checks_keep_evidence on photo_checks;
  end if;
end $$;
drop trigger if exists user_reports_keep_photo_evidence on user_reports;
drop function if exists private.keep_photo_evidence();
drop function if exists private.workout_photo_upload_ok(text);
drop function if exists private.workout_photo_under_review(text);
drop function if exists private.workout_photo_kept(text);
drop function if exists private.photo_check_held(text);
drop table if exists photo_evidence;
-- The draft photo_checks had a different shape (and, from the check above,
-- no rows).
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'photo_checks' and column_name = 'reviewed_at'
  ) then
    drop table photo_checks;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

-- Which photo is on which workout. Written only by the functions below.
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

-- Every file in the workout-photos bucket. No foreign keys to accounts or
-- workouts: a held file outlives both.
create table if not exists photo_files (
  object_path text primary key check (length(object_path) <= 200),
  owner_id    uuid not null,
  workout_id  uuid not null,
  state       text not null default 'checking'
              check (state in ('checking', 'live', 'retired', 'deleting')),
  approved_at timestamptz,
  retired_at  timestamptz,
  claimed_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists photo_files_state_idx on photo_files (state, retired_at);
-- The addresses that submitted the photo for checking: the request's
-- X-Forwarded-For list, as photo-check received it (a client can put
-- anything first; the addresses Supabase's proxies added come last). What
-- a CyberTipline report asks for. Goes with the row, a few hours after the
-- photo comes off, unless a hold or case keeps a note of it.
alter table photo_files add column if not exists upload_ip text
  check (upload_ip is null or length(upload_ip) <= 300);

-- Every check Claude ran, and what came of it. Kept for staff (a run of
-- refused photos from one person is worth a look) and to cap checks at
-- private.photo_checks_per_day() a person, since each one costs money. If
-- the account goes first, user_id is emptied.
create table if not exists photo_checks (
  id          bigint generated always as identity primary key,
  user_id     uuid references auth.users (id) on delete set null,
  workout_id  uuid,
  -- The upload it came from, each used once.
  upload_path text not null unique check (length(upload_path) <= 200),
  -- Null once the file is deleted. The check stays until it's 30 days old,
  -- so the daily cap still counts it (rpc_photo_cleanup_claim drops it).
  object_path text references photo_files (object_path) on delete set null,
  -- What Claude said. Null while the check is running.
  verdict     text check (verdict in ('approved', 'refused', 'failed')),
  category    text check (category is null or category ~ '^[a-z_]{1,40}$'),
  model       text check (model is null or length(model) <= 80),
  created_at  timestamptz not null default now()
);
create index if not exists photo_checks_user_idx on photo_checks (user_id, created_at);
-- For a database that ran an earlier version of this migration, where a
-- check went with its file.
alter table photo_checks alter column object_path drop not null;
alter table photo_checks drop constraint if exists photo_checks_object_path_fkey;
alter table photo_checks add constraint photo_checks_object_path_fkey
  foreign key (object_path) references photo_files (object_path) on delete set null;
create index if not exists photo_checks_path_idx on photo_checks (object_path);
-- What came of it, kept whatever happens to the file later: approved (on
-- the workout), refused, failed, gone (its workout or account went first),
-- superseded (a newer photo or a removal came first) or closed (staff
-- closed a check that never finished).
alter table photo_checks add column if not exists outcome text
  check (outcome in ('approved', 'refused', 'failed', 'gone', 'superseded', 'closed'));
-- When the upload was made, and who it was from (username, display name,
-- email), noted when the check starts while they're still known. The note
-- is emptied once the check ends, unless the photo is held.
alter table photo_checks add column if not exists upload_created_at timestamptz;
alter table photo_checks add column if not exists owner_context jsonb;

-- The check each workout is waiting for: the latest photo submitted, or
-- none once the photo is removed. An older check finishing late doesn't
-- undo a newer photo or a removal.
create table if not exists photo_intents (
  workout_id uuid primary key references workouts (id) on delete cascade,
  check_id   bigint,
  updated_at timestamptz not null default now()
);

-- Why a file must be kept. One row per reason, released one at a time, so
-- releasing one never lets go of another. No foreign keys to accounts or
-- reports: a hold outlives the report, the reporter and the owner.
create table if not exists photo_holds (
  id          bigint generated always as identity primary key,
  object_path text not null references photo_files (object_path) on delete cascade,
  reason      text not null,
  report_id   uuid,
  check_id    bigint,
  owner_id    uuid not null,
  -- Taken when the hold is made: the owner's username, display name and
  -- email, and for a report its reporter (with theirs), reason and details.
  context     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  released_at timestamptz,
  release_note text check (release_note is null or length(release_note) <= 1000)
);
-- 'case': kept while photo-escalate copies the file to a case.
alter table photo_holds drop constraint if exists photo_holds_reason_check;
alter table photo_holds add constraint photo_holds_reason_check
  check (reason in ('report', 'child_safety', 'case'));
create index if not exists photo_holds_active_idx on photo_holds (object_path) where released_at is null;
create index if not exists photo_holds_report_idx on photo_holds (report_id) where report_id is not null;

-- A serious photo, escalated by staff (photo-escalate): its evidence copy
-- and what's known about it. No foreign keys: a case outlives the photo,
-- its workout and both accounts. Released only by staff, never before
-- preserve_until, and with who authorised it.
create table if not exists photo_cases (
  id            bigint generated always as identity primary key,
  object_path   text not null,
  evidence_path text not null unique,
  -- Emptied, with the paths and notes, once the evidence copy is deleted
  -- after release.
  owner_id      uuid,
  workout_id    uuid,
  -- The owner, the check, every report on the photo and every hold's note,
  -- as they were when the case was opened, and again when it was secured.
  context       jsonb not null default '{}'::jsonb,
  opened_note   text check (opened_note is null or length(opened_note) <= 2000),
  opened_at     timestamptz not null default now(),
  -- When the evidence copy was confirmed and the original deleted.
  secured_at    timestamptz,
  -- The CyberTipline report, once made.
  cybertip_report text check (cybertip_report is null or length(cybertip_report) <= 100),
  reported_at   timestamptz,
  preserve_until date,
  released_at   timestamptz,
  release_authorized_by text check (release_authorized_by is null or length(release_authorized_by) <= 200),
  release_note  text check (release_note is null or length(release_note) <= 2000),
  -- When cleanup deleted the evidence copy, after release.
  evidence_deleted_at timestamptz,
  check (released_at is null or release_authorized_by is not null)
);
-- A law enforcement request to destroy the material (18 U.S.C. 2258B(c)):
-- the agency and its reference. The only way to release before
-- preserve_until.
alter table photo_cases add column if not exists destruction_requested_by text
  check (destruction_requested_by is null or length(destruction_requested_by) <= 300);
create unique index if not exists photo_cases_one_open
  on photo_cases (object_path) where released_at is null;
-- A database that ran an earlier draft of this migration had them required.
alter table photo_cases alter column owner_id drop not null;
alter table photo_cases alter column workout_id drop not null;

-- When the person agreed to photos going to Anthropic for the check, which
-- version of the notice they saw, and when they said they're 18 or older.
-- Only rpc_agree_photo_check sets them (private.protect_photo_consent).
alter table profiles add column if not exists photo_check_agreed_at timestamptz;
alter table profiles add column if not exists photo_check_notice int;
alter table profiles add column if not exists photo_adult_at timestamptz;

alter table workout_photos enable row level security;
alter table photo_hides enable row level security;
alter table photo_files enable row level security;
alter table photo_checks enable row level security;
alter table photo_intents enable row level security;
alter table photo_holds enable row level security;
alter table photo_cases enable row level security;

-- The app reads workout_photos and its own hides. Everything else, and every
-- write, is the functions below or staff.
revoke all on workout_photos, photo_hides, photo_files, photo_checks, photo_intents, photo_holds, photo_cases
  from anon, authenticated;
grant select on workout_photos to authenticated;
grant select on photo_hides to authenticated;
grant select, insert, update, delete
  on workout_photos, photo_hides, photo_files, photo_checks, photo_intents, photo_holds, photo_cases
  to service_role;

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

-- Reports can name a photo.
alter type report_reason add value if not exists 'inappropriate_photo';

alter table user_reports add column if not exists workout_id uuid references workouts (id) on delete set null;
alter table user_reports add column if not exists photo_path text
  check (photo_path is null or length(photo_path) <= 200);
-- One report per person per photo, however fast they tap.
create unique index if not exists user_reports_one_per_photo
  on user_reports (reporter_id, photo_path) where photo_path is not null;

/** Checks a person may start in any 24 hours. Each one is a call to Claude. */
create or replace function private.photo_checks_per_day()
returns int language sql immutable as $$ select 30 $$;
revoke all on function private.photo_checks_per_day() from public, anon, authenticated;

/** Uploads a person may have waiting at once. */
create or replace function private.photo_uploads_waiting_max()
returns int language sql immutable as $$ select 10 $$;
revoke all on function private.photo_uploads_waiting_max() from public, anon, authenticated;

/** The version of the photo-check notice the app shows. Raise it when the wording changes, so everyone agrees again. */
create or replace function private.photo_check_notice()
returns int language sql immutable as $$ select 1 $$;
revoke all on function private.photo_check_notice() from public, anon, authenticated;

/** Whether a person has said they're 18 or older and agreed to the current notice. */
create or replace function private.photo_check_ready(p_user_id uuid)
returns boolean
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select exists (
    select 1 from profiles p
    where p.user_id = p_user_id
      and p.photo_check_agreed_at is not null
      and p.photo_adult_at is not null
      and coalesce(p.photo_check_notice, 0) >= private.photo_check_notice()
  );
$$;
revoke all on function private.photo_check_ready(uuid) from public, anon, authenticated;
grant execute on function private.photo_check_ready(uuid) to service_role;

/**
 * Whether a person may upload a photo now: they've said they're 18 or older
 * and agreed to the current notice, and have fewer than
 * private.photo_uploads_waiting_max() uploads waiting.
 */
create or replace function private.photo_upload_allowed(p_user_id uuid)
returns boolean
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  -- Posting photos is part of Pro (Rhett, December 8, 2026).
  select private.photo_check_ready(p_user_id)
     and has_pro(p_user_id)
     and (
       select count(*) from storage.objects o
       where o.bucket_id = 'workout-photo-uploads'
         and o.name like p_user_id::text || '/%'
     ) < private.photo_uploads_waiting_max();
$$;
revoke all on function private.photo_upload_allowed(uuid) from public, anon, authenticated;
grant execute on function private.photo_upload_allowed(uuid) to authenticated, service_role;

/**
 * The consent columns change only through rpc_agree_photo_check: an
 * ordinary profile insert or update from the app keeps what was there.
 */
create or replace function private.protect_photo_consent()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.photo_check_agreed_at := null;
      new.photo_check_notice := null;
      new.photo_adult_at := null;
    else
      new.photo_check_agreed_at := old.photo_check_agreed_at;
      new.photo_check_notice := old.photo_check_notice;
      new.photo_adult_at := old.photo_adult_at;
    end if;
  end if;
  return new;
end $$;
revoke all on function private.protect_photo_consent() from public, anon, authenticated;

drop trigger if exists profiles_protect_photo_consent on profiles;
create trigger profiles_protect_photo_consent
  before insert or update on profiles
  for each row execute function private.protect_photo_consent();

-- ---------------------------------------------------------------------------
-- 2. The buckets
-- ---------------------------------------------------------------------------
-- Uploads: the app writes, only the server reads. Private, JPEG, 2 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workout-photo-uploads', 'workout-photo-uploads', false, 2097152, array['image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Published photos: only the server writes. Private, JPEG, 2 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workout-photos', 'workout-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Evidence copies for photo_cases: no policies at all, so only the service
-- role and staff in the dashboard can reach them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workout-photo-evidence', 'workout-photo-evidence', false, 2097152, array['image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- An upload goes in your own folder as <your id>/<random>.jpg, once you've
-- said you're 18 or older and agreed to the check, and while you have fewer
-- than 10 waiting. There's no read, update or delete policy on it for
-- anyone signed in.
drop policy if exists workout_photo_uploads_insert on storage.objects;
create policy workout_photo_uploads_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'workout-photo-uploads'
    and name ~ ('^' || auth.uid()::text || '/[0-9a-z]{8,40}\.jpg$')
    and private.photo_upload_allowed(auth.uid())
  );

-- A published file can be read by whoever can read the workout_photos row
-- that points at it (that row's policy is the feed's rule plus your hidden
-- photos). No insert, update or delete policy: only the server writes here.
drop policy if exists workout_photos_read on storage.objects;
create policy workout_photos_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'workout-photos'
    and exists (select 1 from workout_photos p where p.object_path = name)
  );

-- ---------------------------------------------------------------------------
-- 3. Agreeing to the check
-- ---------------------------------------------------------------------------
/**
 * You say you're 18 or older and agree to photos being sent to Anthropic
 * for the check, having seen notice version p_notice. Photos are for adults
 * only (Rhett, December 4, 2026), so p_adult must be true.
 */
create or replace function rpc_agree_photo_check(p_notice int, p_adult boolean)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  agreed timestamptz;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_adult is distinct from true then
    raise exception 'photo_adult_required' using errcode = 'P0001';
  end if;
  if p_notice is null or p_notice < private.photo_check_notice() then
    raise exception 'photo_check_notice_old' using errcode = 'P0001';
  end if;
  update profiles
  set photo_check_agreed_at = now(),
      photo_check_notice = p_notice,
      photo_adult_at = coalesce(photo_adult_at, now())
  where user_id = uid
  returning photo_check_agreed_at into agreed;
  return agreed;
end $$;

revoke all on function rpc_agree_photo_check(int, boolean) from public, anon;
grant execute on function rpc_agree_photo_check(int, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Checking a photo and putting it on (the photo-check function)
-- ---------------------------------------------------------------------------

/** The owner's username, display name and email, if the account is still there. */
create or replace function private.photo_owner_context(p_user_id uuid)
returns jsonb
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select jsonb_build_object('user_id', u.id, 'username', p.username, 'display_name', p.display_name, 'email', u.email)
  from auth.users u left join profiles p on p.user_id = u.id
  where u.id = p_user_id;
$$;
revoke all on function private.photo_owner_context(uuid) from public, anon, authenticated;

/**
 * Before the photo-check function asks Claude: has this person said they're
 * 18 or older and agreed, is this a fresh upload of theirs, is the workout
 * theirs and finished, and are they under the daily cap? Picks the
 * published file's name, records it as checking (so it's kept from now on),
 * records the check with who it's from and when the upload was made, and
 * makes it the check the workout is waiting for. The service role only,
 * since it trusts p_user_id (the function takes it from the caller's
 * sign-in).
 */
create or replace function rpc_photo_check_begin(
  p_user_id     uuid,
  p_workout_id  uuid,
  p_upload_path text,
  p_upload_ip   text default null
)
returns table (check_id bigint, object_path text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_path text;
  v_check bigint;
  v_uploaded timestamptz;
  -- Addresses only: digits, hex, dots, colons, commas and spaces.
  v_ip text := nullif(btrim(left(regexp_replace(coalesce(p_upload_ip, ''), '[^0-9A-Fa-f.:, ]', '', 'g'), 300)), '');
begin
  if not private.photo_check_ready(p_user_id) then
    raise exception 'photo_check_consent' using errcode = 'P0001';
  end if;
  -- Posting photos is part of Pro. A photo already up stays up if Pro ends.
  if not has_pro(p_user_id) then
    raise exception 'photo_pro_required' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from workouts w
    where w.id = p_workout_id and w.user_id = p_user_id and w.ended_at is not null
  ) then
    raise exception 'workout not found' using errcode = 'P0002';
  end if;
  if p_upload_path is null
     or p_upload_path !~ ('^' || p_user_id::text || '/[0-9a-z]{8,40}\.jpg$') then
    raise exception 'upload path is not yours' using errcode = '22023';
  end if;
  -- A fresh upload: leftovers are deleted a day on, so one can't vanish
  -- while it's being checked.
  select o.created_at into v_uploaded
  from storage.objects o
  where o.bucket_id = 'workout-photo-uploads' and o.name = p_upload_path
    and o.created_at > now() - interval '1 hour';
  if not found then
    raise exception 'photo not uploaded' using errcode = 'P0002';
  end if;
  -- One check at a time per person, so two at once can't both slip under
  -- the cap, or both take the same upload.
  perform pg_advisory_xact_lock(hashtextextended('photo_check:' || p_user_id::text, 0));
  if exists (select 1 from photo_checks c where c.upload_path = p_upload_path) then
    raise exception 'photo already checked' using errcode = '22023';
  end if;
  if (
    select count(*) from photo_checks c
    where c.user_id = p_user_id and c.created_at > now() - interval '24 hours'
  ) >= private.photo_checks_per_day() then
    raise exception 'photo_check_limit' using errcode = 'P0001';
  end if;

  v_path := p_user_id::text || '/' || p_workout_id::text || '_' || replace(gen_random_uuid()::text, '-', '');
  v_path := v_path || '.jpg';
  insert into photo_files (object_path, owner_id, workout_id, upload_ip)
  values (v_path, p_user_id, p_workout_id, v_ip);
  insert into photo_checks (user_id, workout_id, upload_path, object_path, upload_created_at, owner_context)
  values (p_user_id, p_workout_id, p_upload_path, v_path, v_uploaded, private.photo_owner_context(p_user_id))
  returning id into v_check;
  -- The newest photo submitted is the one the workout is waiting for.
  insert into photo_intents (workout_id, check_id)
  values (p_workout_id, v_check)
  on conflict (workout_id) do update set check_id = excluded.check_id, updated_at = now();

  return query select v_check, v_path;
end $$;

/**
 * What Claude said, and what follows from it, in one transaction:
 *   approved: the photo goes on its workout (any photo it replaces is
 *             retired by the trigger below), unless a newer photo was
 *             submitted or the photo removed since ('superseded'), or the
 *             workout or account went ('gone'); then the file is retired.
 *   refused:  the file is retired. A refusal that may show a child at risk
 *             (minor_at_risk), or one Claude's safety system wouldn't look
 *             at (declined), is held for staff first.
 *   failed:   no verdict (Claude couldn't be reached); the file is retired.
 * Once only: a check's verdict never changes. Approval needs the file to
 * still be checking and in the bucket. Width and height are the server's
 * own reading of the published file. Returns the outcome.
 */
create or replace function rpc_photo_check_done(
  p_check_id bigint,
  p_verdict  text,
  p_category text default null,
  p_model    text default null,
  p_width    int default null,
  p_height   int default null
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c photo_checks%rowtype;
  f photo_files%rowtype;
  v_wanted bigint;
  v_outcome text;
begin
  select * into c from photo_checks where id = p_check_id for update;
  if not found or c.verdict is not null or c.outcome is not null then
    raise exception 'check not found' using errcode = 'P0002';
  end if;
  if p_verdict is null or p_verdict not in ('approved', 'refused', 'failed') then
    raise exception 'bad verdict' using errcode = '22023';
  end if;
  select * into f from photo_files where object_path = c.object_path for update;
  if not found or f.state <> 'checking' then
    raise exception 'check not found' using errcode = 'P0002';
  end if;

  if p_verdict = 'approved' then
    if p_width is null or p_height is null
       or p_width not between 1 and 4096 or p_height not between 1 and 4096 then
      raise exception 'photo size out of range' using errcode = '22023';
    end if;
    if not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'workout-photos' and o.name = f.object_path
    ) then
      raise exception 'photo not published' using errcode = 'P0002';
    end if;
    -- Locks the workout, so two photos approved at once go on one after the
    -- other, and each one replaced is retired.
    perform 1 from workouts w
    where w.id = c.workout_id and w.user_id = c.user_id and w.ended_at is not null
    for update;
    if not found then
      v_outcome := 'gone';
    else
      select i.check_id into v_wanted from photo_intents i where i.workout_id = c.workout_id for update;
      if v_wanted is distinct from c.id then
        v_outcome := 'superseded';
      else
        v_outcome := 'approved';
      end if;
    end if;

    update photo_checks
    set verdict = p_verdict, category = p_category, model = p_model, outcome = v_outcome, owner_context = null
    where id = p_check_id;
    if v_outcome <> 'approved' then
      update photo_files set state = 'retired', retired_at = now() where object_path = f.object_path;
      return v_outcome;
    end if;
    update photo_files set state = 'live', approved_at = now() where object_path = f.object_path;
    insert into workout_photos (workout_id, user_id, object_path, width, height)
    values (c.workout_id, c.user_id, c.object_path, p_width, p_height)
    on conflict (workout_id) do update
      set object_path = excluded.object_path,
          width = excluded.width,
          height = excluded.height,
          created_at = now();
    return 'approved';
  end if;

  if p_verdict = 'refused' and p_category in ('minor_at_risk', 'declined') then
    -- Held: who it's from, from now if the account is still there, else as
    -- noted when the check started.
    insert into photo_holds (object_path, reason, check_id, owner_id, context)
    values (
      f.object_path, 'child_safety', p_check_id, f.owner_id,
      coalesce(private.photo_owner_context(f.owner_id), c.owner_context, '{}'::jsonb)
        || jsonb_build_object(
             'category', p_category,
             'model', p_model,
             'upload_created_at', c.upload_created_at,
             'upload_ip', f.upload_ip,
             'check_started_at', c.created_at,
             'noted_at_check_start', c.owner_context)
    );
    update photo_checks
    set verdict = p_verdict, category = p_category, model = p_model, outcome = 'refused'
    where id = p_check_id;
  else
    update photo_checks
    set verdict = p_verdict, category = p_category, model = p_model, outcome = p_verdict, owner_context = null
    where id = p_check_id;
  end if;
  update photo_files set state = 'retired', retired_at = now() where object_path = f.object_path;
  return p_verdict;
end $$;

/**
 * How one of your uploads' checks came out, for the app when an answer was
 * lost: approved, refused, failed, gone, superseded, closed, or checking
 * while it runs. Null if no check started.
 */
create or replace function rpc_photo_check_status(p_upload_path text)
returns text
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select coalesce(c.outcome, 'checking')
  from photo_checks c
  where c.upload_path = p_upload_path and c.user_id = auth.uid();
$$;

/**
 * Take the photo off one of your workouts, and cancel any photo still being
 * checked for it. Its file is retired and deleted within a few hours.
 */
create or replace function rpc_remove_workout_photo(p_workout_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  removed boolean;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- The same lock rpc_photo_check_done takes before putting a photo on.
  perform 1 from workouts w where w.id = p_workout_id and w.user_id = uid for update;
  if not found then
    return false;
  end if;
  insert into photo_intents (workout_id, check_id)
  values (p_workout_id, null)
  on conflict (workout_id) do update set check_id = null, updated_at = now();
  delete from workout_photos where workout_id = p_workout_id and user_id = uid;
  removed := found;
  return removed;
end $$;

/** A photo off its workout (replaced, removed, or the workout or account deleted): retire its file. */
create or replace function private.retire_photo_file()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' or old.object_path is distinct from new.object_path then
    update photo_files
    set state = 'retired', retired_at = now()
    where object_path = old.object_path and state = 'live';
  end if;
  return null;
end $$;
revoke all on function private.retire_photo_file() from public, anon, authenticated;

drop trigger if exists workout_photos_retire_file on workout_photos;
create trigger workout_photos_retire_file
  after delete or update of object_path on workout_photos
  for each row execute function private.retire_photo_file();

revoke all on function rpc_photo_check_begin(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function rpc_photo_check_begin(uuid, uuid, text, text) to service_role;
revoke all on function rpc_photo_check_done(bigint, text, text, text, int, int) from public, anon, authenticated;
grant execute on function rpc_photo_check_done(bigint, text, text, text, int, int) to service_role;
revoke all on function rpc_photo_check_status(text) from public, anon;
grant execute on function rpc_photo_check_status(text) to authenticated;
revoke all on function rpc_remove_workout_photo(uuid) from public, anon;
grant execute on function rpc_remove_workout_photo(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Deleting files (the photo-cleanup function)
-- ---------------------------------------------------------------------------

/**
 * Published files to delete: retired an hour or more ago with no active
 * hold, plus any claimed over an hour ago whose delete didn't finish. First
 * drops the rows of such files whose object is already gone, checks over 30
 * days old whose file has gone, and holds released over 180 days ago (with
 * the notes they kept). Then each row is locked, checked for holds and
 * marked deleting before it's returned, so a hold waiting on the same row
 * sees 'deleting' and is refused, and a hold that got there first is seen.
 * Returns only files to delete, so an empty answer means nothing is left.
 * The service role only.
 */
create or replace function rpc_photo_cleanup_claim(p_limit int default 100)
returns table (name text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
begin
  delete from photo_checks c
  where c.object_path is null and c.created_at < now() - interval '30 days';
  delete from photo_holds h
  where h.released_at < now() - interval '180 days';
  -- Files already gone from Storage: nothing to delete, just the row.
  delete from photo_files f
  where ((f.state = 'retired' and f.retired_at < now() - interval '1 hour')
      or (f.state = 'deleting' and f.claimed_at < now() - interval '1 hour'))
    and not exists (
      select 1 from photo_holds h
      where h.object_path = f.object_path and h.released_at is null
    )
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'workout-photos' and o.name = f.object_path
    );

  for r in
    select f.object_path
    from photo_files f
    where ((f.state = 'retired' and f.retired_at < now() - interval '1 hour')
        or (f.state = 'deleting' and f.claimed_at < now() - interval '1 hour'))
      -- Held files are left out before the limit, so however many build
      -- up they never crowd out the rest.
      and not exists (
        select 1 from photo_holds h
        where h.object_path = f.object_path and h.released_at is null
      )
    order by coalesce(f.claimed_at, f.retired_at)
    limit greatest(1, least(coalesce(p_limit, 100), 1000))
    for update skip locked
  loop
    -- Checked again now the row is locked: a hold may have come since.
    if exists (
      select 1 from photo_holds h
      where h.object_path = r.object_path and h.released_at is null
    ) then
      continue;
    end if;
    update photo_files set state = 'deleting', claimed_at = now() where object_path = r.object_path;
    name := r.object_path;
    return next;
  end loop;
end $$;

/**
 * After Storage deleted them: drop the rows of claimed files that are gone.
 * Never one with an active hold, which stays for staff to see. Their checks
 * stay until they're 30 days old.
 */
create or replace function rpc_photo_cleanup_done(p_names text[])
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n int;
begin
  delete from photo_files f
  where f.object_path = any (coalesce(p_names, '{}'))
    and f.state = 'deleting'
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'workout-photos' and o.name = f.object_path
    )
    and not exists (
      select 1 from photo_holds h
      where h.object_path = f.object_path and h.released_at is null
    );
  get diagnostics n = row_count;
  return n;
end $$;

/**
 * Upload leftovers a day old. The server copies what it checks to the
 * published bucket before checking it, so nothing here is ever needed for
 * review. p_skip: files this run already failed to delete.
 */
create or replace function rpc_photo_upload_cleanup_batch(p_limit int default 100, p_skip text[] default '{}')
returns table (name text)
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'workout-photo-uploads'
    and o.created_at < now() - interval '1 day'
    and not (o.name = any (coalesce(p_skip, '{}')))
  order by o.created_at
  limit greatest(1, least(coalesce(p_limit, 100), 1000));
$$;

/** Evidence copies of released cases, to delete. */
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
  order by c.released_at
  limit greatest(1, least(coalesce(p_limit, 100), 1000));
$$;

/**
 * After Storage deleted them: note released cases' evidence as deleted and
 * empty what they kept about people: the snapshot, both accounts' ids (also
 * in the paths) and the notes. The case number, its dates, the CyberTipline
 * report number and who authorised the release stay as the record.
 */
create or replace function rpc_photo_case_cleanup_done(p_names text[])
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n int;
begin
  update photo_cases c
  set evidence_deleted_at = now(),
      context = '{}'::jsonb,
      owner_id = null,
      workout_id = null,
      object_path = 'deleted',
      evidence_path = 'deleted:case' || c.id::text,
      opened_note = null,
      release_note = null
  where c.evidence_path = any (coalesce(p_names, '{}'))
    and c.released_at is not null
    and c.evidence_deleted_at is null
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'workout-photo-evidence' and o.name = c.evidence_path
    );
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function rpc_photo_cleanup_claim(int) from public, anon, authenticated;
grant execute on function rpc_photo_cleanup_claim(int) to service_role;
revoke all on function rpc_photo_cleanup_done(text[]) from public, anon, authenticated;
grant execute on function rpc_photo_cleanup_done(text[]) to service_role;
revoke all on function rpc_photo_upload_cleanup_batch(int, text[]) from public, anon, authenticated;
grant execute on function rpc_photo_upload_cleanup_batch(int, text[]) to service_role;
revoke all on function rpc_photo_case_cleanup_batch(int) from public, anon, authenticated;
grant execute on function rpc_photo_case_cleanup_batch(int) to service_role;
revoke all on function rpc_photo_case_cleanup_done(text[]) from public, anon, authenticated;
grant execute on function rpc_photo_case_cleanup_done(text[]) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Report photo, and holds
-- ---------------------------------------------------------------------------

/** What a report hold keeps: the owner, the reporter, and what they said. */
create or replace function private.photo_report_context(p_owner uuid, p_reporter uuid, p_details text)
returns jsonb
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select coalesce(private.photo_owner_context(p_owner), '{}'::jsonb)
    || jsonb_build_object(
         'reporter', private.photo_owner_context(p_reporter),
         'report_reason', 'inappropriate_photo',
         'details', p_details);
$$;
revoke all on function private.photo_report_context(uuid, uuid, text) from public, anon, authenticated;

/**
 * Report the photo you were shown on a friend's workout, named by its file,
 * so a photo swapped in while you were deciding isn't the one reported. It
 * can be a photo that's since been replaced, as long as its file hasn't
 * been deleted yet. The file is held until staff close the report, even if
 * either account is deleted. Photos on that workout are hidden from you at
 * once. Reporting the same photo twice files it once.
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
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  v_owner uuid;
  v_details text := nullif(left(btrim(coalesce(p_details, '')), 1000), '');
  v_report uuid;
  v_ip text;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- Only a workout you can see on the feed.
  v_owner := feed_subject_owner('workout', p_workout_id);
  if v_owner is null then
    raise exception 'photo not found' using errcode = 'P0002';
  end if;
  if v_owner = uid then
    raise exception 'you can''t report your own photo' using errcode = '22023';
  end if;
  -- A file of that workout's that was on the feed and isn't being deleted.
  -- Locked, so cleanup can't claim it until this report and its hold are in.
  select f.upload_ip into v_ip from photo_files f
  where f.object_path = p_object_path
    and f.owner_id = v_owner
    and f.workout_id = p_workout_id
    and f.approved_at is not null
    and f.state in ('live', 'retired')
  for update;
  if not found then
    raise exception 'photo not found' using errcode = 'P0002';
  end if;

  insert into user_reports (reporter_id, reported_id, reason, details, workout_id, photo_path)
  values (uid, v_owner, 'inappropriate_photo', v_details, p_workout_id, p_object_path)
  on conflict (reporter_id, photo_path) where photo_path is not null do nothing
  returning id into v_report;

  if v_report is not null then
    insert into photo_holds (object_path, reason, report_id, owner_id, context)
    values (p_object_path, 'report', v_report, v_owner,
            private.photo_report_context(v_owner, uid, v_details) || jsonb_build_object('upload_ip', v_ip));
  end if;

  insert into photo_hides (user_id, workout_id)
  values (uid, p_workout_id)
  on conflict do nothing;
end $$;

revoke all on function rpc_report_workout_photo(uuid, text, text) from public, anon;
grant execute on function rpc_report_workout_photo(uuid, text, text) to authenticated;

/**
 * Closing a report (dismissed or actioned) releases its hold. Reopening it
 * holds the file again, after locking the file's row as cleanup does; if
 * the file is already being deleted or gone, the reopen is refused, so a
 * report is never open with nothing kept. Deleting a report, which happens
 * when either account is deleted, doesn't release its hold: the hold stays
 * for staff.
 */
create or replace function private.release_report_hold()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  f photo_files%rowtype;
begin
  if new.photo_path is null then
    return null;
  end if;
  if old.status = 'open' and new.status <> 'open' then
    update photo_holds
    set released_at = now(),
        release_note = coalesce(release_note, 'report ' || new.status::text)
    where report_id = new.id and reason = 'report' and released_at is null;
  elsif old.status <> 'open' and new.status = 'open' then
    select * into f from photo_files where object_path = new.photo_path for update;
    if not found or f.state = 'deleting' then
      raise exception 'the photo this report is about has been deleted, so the report can''t be reopened; add a note instead'
        using errcode = 'P0002';
    end if;
    update photo_holds
    set released_at = null, release_note = null
    where report_id = new.id and reason = 'report' and released_at is not null;
    if not found then
      insert into photo_holds (object_path, reason, report_id, owner_id, context)
      values (new.photo_path, 'report', new.id, f.owner_id,
              private.photo_report_context(f.owner_id, new.reporter_id, new.details));
    end if;
  end if;
  return null;
end $$;
revoke all on function private.release_report_hold() from public, anon, authenticated;

drop trigger if exists user_reports_release_photo_hold on user_reports;
create trigger user_reports_release_photo_hold
  after update of status on user_reports
  for each row execute function private.release_report_hold();

-- ---------------------------------------------------------------------------
-- 7. Serious cases (the photo-escalate function) and other staff steps
-- ---------------------------------------------------------------------------

/**
 * Opens a case for a photo (step one of photo-escalate): locks the file,
 * takes it off its workout at once, notes everything known about it, and
 * holds it until the evidence copy is made. Asking again for a photo whose
 * case isn't secured yet returns that case, so a failed run can be repeated.
 * The service role only.
 */
create or replace function rpc_photo_case_open(p_object_path text, p_note text default null)
returns table (case_id bigint, evidence_path text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  f photo_files%rowtype;
  v_case photo_cases%rowtype;
  v_context jsonb;
  v_id bigint;
  v_evidence text;
begin
  select * into f from photo_files where object_path = p_object_path for update;
  if not found or f.state = 'deleting' then
    raise exception 'photo not found, or already being deleted' using errcode = 'P0002';
  end if;
  select * into v_case from photo_cases c where c.object_path = p_object_path and c.released_at is null;
  if found then
    if v_case.secured_at is not null then
      raise exception 'this photo already has case %', v_case.id using errcode = '22023';
    end if;
    return query select v_case.id, v_case.evidence_path;
    return;
  end if;

  -- Off the feed now. A file still being checked is closed, so its check
  -- can't put it on later.
  delete from workout_photos where object_path = p_object_path;
  if f.state = 'checking' then
    update photo_checks set outcome = 'closed' where object_path = p_object_path and outcome is null;
  end if;
  update photo_files set state = 'retired', retired_at = coalesce(retired_at, now())
  where object_path = p_object_path and state in ('live', 'checking');

  v_context := jsonb_build_object(
    'owner', private.photo_owner_context(f.owner_id),
    'file', jsonb_build_object('created_at', f.created_at, 'approved_at', f.approved_at, 'retired_at', f.retired_at,
                               'upload_ip', f.upload_ip),
    'checks', (select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at), '[]'::jsonb)
               from photo_checks c where c.object_path = p_object_path),
    'reports', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', r.id, 'created_at', r.created_at, 'status', r.status, 'details', r.details,
                  'reporter', private.photo_owner_context(r.reporter_id)) order by r.created_at), '[]'::jsonb)
                from user_reports r where r.photo_path = p_object_path),
    'holds', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', h.id, 'reason', h.reason, 'created_at', h.created_at, 'released_at', h.released_at,
                'context', h.context) order by h.created_at), '[]'::jsonb)
              from photo_holds h where h.object_path = p_object_path)
  );
  insert into photo_cases (object_path, evidence_path, owner_id, workout_id, context, opened_note)
  values (p_object_path, 'pending:' || gen_random_uuid()::text, f.owner_id, f.workout_id, v_context,
          nullif(left(btrim(coalesce(p_note, '')), 2000), ''))
  returning id into v_id;
  v_evidence := 'case' || v_id::text || '/' || p_object_path;
  update photo_cases set evidence_path = v_evidence where id = v_id;
  insert into photo_holds (object_path, reason, owner_id, context, release_note)
  values (p_object_path, 'case', f.owner_id, '{}'::jsonb, 'case ' || v_id::text);
  -- The owner's other photos are kept too, while staff look at them: a
  -- report may need them, and the account could be deleted meanwhile.
  -- They stay where they are. Each case holds them for itself, and its
  -- holds are released with the case (or by staff once looked at).
  -- Locked first, as cleanup does, so none is claimed for deletion
  -- underneath; the insert then sees which are still there.
  perform 1 from photo_files o
  where o.owner_id = f.owner_id and o.object_path <> p_object_path
    and o.state in ('checking', 'live', 'retired')
  for update;
  insert into photo_holds (object_path, reason, owner_id, context, release_note)
  select o.object_path, 'case', o.owner_id,
         jsonb_build_object('upload_ip', o.upload_ip, 'created_at', o.created_at, 'state', o.state),
         'case ' || v_id::text || ': same owner'
  from photo_files o
  where o.owner_id = f.owner_id
    and o.object_path <> p_object_path
    and o.state in ('checking', 'live', 'retired');
  update photo_cases
  set context = context || jsonb_build_object('owner_other_files',
        (select coalesce(jsonb_agg(h.object_path order by h.created_at), '[]'::jsonb)
         from photo_holds h where h.release_note = 'case ' || v_id::text || ': same owner'))
  where id = v_id;

  return query select v_id, v_evidence;
end $$;

/**
 * Step two of photo-escalate, once the evidence copy is in
 * workout-photo-evidence: marks the case secured, releases the file's holds
 * (the case keeps what they said) and claims the original for deletion, so
 * links already handed out stop working. Returns the original's name, for
 * the function to delete. The service role only.
 */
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
  update photo_holds
  set released_at = now(), release_note = 'moved to case ' || p_case_id::text
  where object_path = v_case.object_path and released_at is null;
  update photo_files set state = 'deleting', claimed_at = now()
  where object_path = v_case.object_path;
  return v_case.object_path;
end $$;

revoke all on function rpc_photo_case_open(text, text) from public, anon, authenticated;
grant execute on function rpc_photo_case_open(text, text) to service_role;
revoke all on function rpc_photo_case_secured(bigint) from public, anon, authenticated;
grant execute on function rpc_photo_case_secured(bigint) to service_role;

/** A case can't be released before its preservation date. */
create or replace function private.guard_photo_case()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.released_at is not null and old.released_at is null
     and new.preserve_until is not null and current_date < new.preserve_until
     and nullif(btrim(coalesce(new.destruction_requested_by, '')), '') is null then
    raise exception 'case % must be kept until % unless law enforcement asks for it to be destroyed (destruction_requested_by)',
      new.id, new.preserve_until using errcode = '22023';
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

drop trigger if exists photo_cases_guard on photo_cases;
create trigger photo_cases_guard
  before update on photo_cases
  for each row execute function private.guard_photo_case();

/**
 * Staff: close a check that never finished (v_photo_checks_unresolved) and
 * retire its file, in one step. Run in the SQL editor. For a photo that may
 * be abuse material, use photo-escalate instead.
 */
create or replace function private.staff_close_unfinished_check(p_object_path text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform 1 from photo_files where object_path = p_object_path and state = 'checking' for update;
  if not found then
    raise exception 'no unfinished check for that file' using errcode = 'P0002';
  end if;
  update photo_checks
  set outcome = 'closed', owner_context = null,
      category = coalesce(category, 'staff_closed')
  where object_path = p_object_path and outcome is null;
  update photo_files set state = 'retired', retired_at = now() where object_path = p_object_path;
  if p_note is not null then
    raise notice 'closed: %', p_note;
  end if;
end $$;
revoke all on function private.staff_close_unfinished_check(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. Staff views
-- ---------------------------------------------------------------------------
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

-- Staff: active holds, child safety first, with what's known about each.
drop view if exists v_photo_holds;
create view v_photo_holds
with (security_invoker = true) as
select
  h.id,
  h.created_at,
  h.reason,
  h.object_path,
  f.state       as file_state,
  exists (
    select 1 from storage.objects o
    where o.bucket_id = 'workout-photos' and o.name = h.object_path
  ) as file_exists,
  f.workout_id,
  h.owner_id,
  owner.username as owner_username,
  -- False when the account has since been deleted.
  (owner.user_id is not null) as owner_exists,
  h.report_id,
  -- Null when the report has gone: its reporter's or the owner's account
  -- was deleted.
  r.status      as report_status,
  h.release_note,
  h.context
from photo_holds h
join photo_files f on f.object_path = h.object_path
left join profiles owner on owner.user_id = h.owner_id
left join user_reports r on r.id = h.report_id
where h.released_at is null
order by case h.reason when 'child_safety' then 0 when 'case' then 1 else 2 end, h.created_at;

-- Staff: checks that never finished (the function stopped part way). The
-- file is kept until someone looks.
drop view if exists v_photo_checks_unresolved;
create view v_photo_checks_unresolved
with (security_invoker = true) as
select
  f.object_path,
  f.created_at,
  f.owner_id,
  f.workout_id,
  c.id as check_id,
  c.upload_created_at,
  c.owner_context,
  exists (
    select 1 from storage.objects o
    where o.bucket_id = 'workout-photos' and o.name = f.object_path
  ) as file_exists
from photo_files f
left join photo_checks c on c.object_path = f.object_path
where f.state = 'checking' and f.created_at < now() - interval '1 hour'
order by f.created_at;

-- Staff: cases, open first, with their deadlines.
drop view if exists v_photo_cases;
create view v_photo_cases
with (security_invoker = true) as
select
  c.id,
  c.opened_at,
  c.secured_at,
  c.evidence_path,
  c.cybertip_report,
  c.reported_at,
  c.preserve_until,
  c.released_at,
  c.release_authorized_by,
  c.destruction_requested_by,
  c.evidence_deleted_at,
  c.opened_note,
  c.context
from photo_cases c
order by (c.released_at is null) desc, c.opened_at;

revoke all on v_photo_holds, v_photo_checks_unresolved, v_photo_cases from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9. Download my data, as in 0040, with the photos added at the end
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
    -- Workout photos (0055): which photo is on which workout, and each
    -- automatic check of a photo. The pictures themselves are in the app,
    -- on each workout.
    'workout_photos', (select coalesce(jsonb_agg(to_jsonb(wp) || jsonb_build_object('upload_ip', f.upload_ip)
                                                 order by wp.created_at), '[]'::jsonb)
                       from workout_photos wp
                       left join photo_files f on f.object_path = wp.object_path
                       where wp.user_id = uid),
    'photo_checks',   (select coalesce(jsonb_agg(to_jsonb(pc) - 'user_id' - 'owner_context' order by pc.created_at), '[]'::jsonb)
                       from photo_checks pc where pc.user_id = uid),
    'hidden_photos',  (select coalesce(jsonb_agg(to_jsonb(ph) - 'user_id' order by ph.created_at), '[]'::jsonb)
                       from photo_hides ph where ph.user_id = uid)
  ) into result;

  return result;
end $$;

revoke all on function rpc_export_my_data() from public, anon;
grant execute on function rpc_export_my_data() to authenticated;
