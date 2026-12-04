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
-- 1. workout_photos: one row per workout, pointing at its file. Written only
--    through rpc_set_workout_photo and rpc_remove_workout_photo, which return
--    the file they replaced or removed so the app can delete it (Supabase
--    only lets files be deleted through the Storage API, not from SQL).
-- 2. The workout-photos bucket: private, JPEG only, at most 2 MB a file. The
--    app sends about 1600 px at 80% quality, which is well under that. A
--    file goes in your own folder, named for one of your finished workouts:
--    <your id>/<workout id>_<random>.jpg.
-- 3. Report photo: rpc_report_workout_photo files a user report that names
--    the photo (new reason inappropriate_photo, new columns workout_id and
--    photo_path) and hides photos on that workout from the reporter straight
--    away (photo_hides). The owner can't delete a file while a report on it
--    is open, so it's still there for review; their photo still comes off
--    the feed when they remove it. The staff queue shows the photo's path.
-- 4. Download my data lists your workout photos and the photos you've
--    hidden. Deleting an account deletes its files (delete-account
--    function); the rows go with the account.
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

alter table workout_photos enable row level security;
alter table photo_hides enable row level security;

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
 * folder, named for a workout of theirs that's finished.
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
  );
end $$;

/** Whether a file is named in a report still open, so it's kept for review. */
create or replace function private.workout_photo_under_review(p_name text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from user_reports r
    where r.photo_path = p_name and r.status = 'open'
  );
$$;

-- In private, which the API doesn't serve, so they can't be called directly
-- (the second would tell anyone whether a photo had been reported). The
-- policies run as the signed-in person, so they need execute on them.
revoke all on function private.workout_photo_upload_ok(text) from public, anon;
grant execute on function private.workout_photo_upload_ok(text) to authenticated;
revoke all on function private.workout_photo_under_review(text) from public, anon;
grant execute on function private.workout_photo_under_review(text) to authenticated;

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
    and not private.workout_photo_under_review(name)
  );

-- No update policy: a new photo is a new file, never an overwrite.

-- ---------------------------------------------------------------------------
-- Setting and removing a workout's photo
-- ---------------------------------------------------------------------------

/**
 * Put an uploaded file on one of your finished workouts. Returns the path of
 * the photo it replaced, if any, for the app to delete.
 */
create or replace function rpc_set_workout_photo(
  p_workout_id  uuid,
  p_object_path text,
  p_width       int,
  p_height      int
)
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
  -- Locks the workout, so two changes at once can't both miss the photo
  -- they replace (it would never be handed back to delete).
  perform 1 from workouts w
  where w.id = p_workout_id and w.user_id = uid and w.ended_at is not null
  for update;
  if not found then
    raise exception 'workout not found' using errcode = 'P0002';
  end if;
  if p_object_path is null
     or p_object_path !~ ('^' || uid::text || '/' || p_workout_id::text || '_[0-9a-z]{8,40}\.jpg$') then
    raise exception 'photo path does not match the workout' using errcode = '22023';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'workout-photos' and o.name = p_object_path
  ) then
    raise exception 'photo not uploaded' using errcode = 'P0002';
  end if;
  if p_width is null or p_height is null
     or p_width not between 1 and 4096 or p_height not between 1 and 4096 then
    raise exception 'photo size out of range' using errcode = '22023';
  end if;

  select object_path into old_path
  from workout_photos where workout_id = p_workout_id;

  insert into workout_photos (workout_id, user_id, object_path, width, height)
  values (p_workout_id, uid, p_object_path, p_width, p_height)
  on conflict (workout_id) do update
    set object_path = excluded.object_path,
        width = excluded.width,
        height = excluded.height,
        created_at = now();

  return case when old_path is distinct from p_object_path then old_path end;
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

revoke all on function rpc_set_workout_photo(uuid, text, int, int) from public, anon;
grant execute on function rpc_set_workout_photo(uuid, text, int, int) to authenticated;
revoke all on function rpc_remove_workout_photo(uuid) from public, anon;
grant execute on function rpc_remove_workout_photo(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Report photo
-- ---------------------------------------------------------------------------
/**
 * Report the photo on a friend's workout. It's hidden from you at once,
 * whatever happens to the report. Reporting the same photo twice files it
 * once.
 *
 * plpgsql so the new reason isn't looked at until it's called: Postgres
 * won't let a value added to a type be used in the same transaction.
 */
create or replace function rpc_report_workout_photo(p_workout_id uuid, p_details text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  photo workout_photos%rowtype;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select * into photo from workout_photos where workout_id = p_workout_id;
  if not found or feed_subject_owner('workout', p_workout_id) is null then
    raise exception 'photo not found' using errcode = 'P0002';
  end if;
  if photo.user_id = uid then
    raise exception 'you can''t report your own photo' using errcode = '22023';
  end if;

  insert into user_reports (reporter_id, reported_id, reason, details, workout_id, photo_path)
  values (
    uid,
    photo.user_id,
    'inappropriate_photo',
    nullif(left(btrim(coalesce(p_details, '')), 1000), ''),
    p_workout_id,
    photo.object_path
  )
  on conflict (reporter_id, photo_path) where photo_path is not null do nothing;

  insert into photo_hides (user_id, workout_id)
  values (uid, p_workout_id)
  on conflict do nothing;
end $$;

revoke all on function rpc_report_workout_photo(uuid, text) from public, anon;
grant execute on function rpc_report_workout_photo(uuid, text) to authenticated;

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
    -- Workout photos (0054): which photo is on which workout. The pictures
    -- themselves are in the app, on each workout.
    'workout_photos', (select coalesce(jsonb_agg(to_jsonb(wp) order by wp.created_at), '[]'::jsonb)
                       from workout_photos wp where wp.user_id = uid),
    'hidden_photos',  (select coalesce(jsonb_agg(to_jsonb(ph) - 'user_id' order by ph.created_at), '[]'::jsonb)
                       from photo_hides ph where ph.user_id = uid)
  ) into result;

  return result;
end $$;

revoke all on function rpc_export_my_data() from public, anon;
grant execute on function rpc_export_my_data() to authenticated;
