-- 0056_referrals.sql
--
-- Invite friends, earn free Pro (Rhett, December 2026). A friend counts for
-- you once they have:
--   1. named you as the one who invited them, within 7 days of joining
--      (rpc_set_referrer; once, and never themselves or an older account),
--   2. become your friend (an accepted friendship, no block either way), and
--   3. finished 3 workouts with at least 3 working sets each, on at least 2
--      different days (UTC), started and ended within 14 days of joining.
-- Counting training, not downloads, is deliberate: no store says who
-- installed from whose link, a download is easy to fake, and Apple rejects
-- apps that reward the invited person for downloading or signing up. Only
-- the inviter is rewarded.
--
-- Rewards climb a ladder: a free Pro month at 1 friend, then at 4 (3 more),
-- 9 (5 more), and every 5 after that, at most 6 months in any 365 days. A
-- third month inside 7 days is held for Rhett to check. A month is granted
-- through RevenueCat by the referral-rewards Edge Function; for someone
-- already paying through a store it is banked until their plan ends (a
-- granted month doesn't pause store billing), and lifetime members don't
-- earn months.
--
-- Nothing here is readable across accounts: the inviter sees counts only
-- (rpc_my_referrals), never who.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table if not exists referrals (
  id           uuid primary key default gen_random_uuid(),
  -- Null once the invited account is deleted: a friend who already counted
  -- keeps counting, so nobody's progress goes backwards.
  invitee_id   uuid unique references auth.users (id) on delete set null,
  referrer_id  uuid not null references auth.users (id) on delete cascade,
  created_at   timestamptz not null default now(),
  qualified_at timestamptz,
  check (invitee_id is distinct from referrer_id)
);
create index if not exists referrals_referrer_idx on referrals (referrer_id, qualified_at);

alter table referrals enable row level security;
-- The invited person can see their own row (that they have answered).
drop policy if exists referrals_select_invitee on referrals;
create policy referrals_select_invitee on referrals
  for select using (invitee_id = auth.uid());
-- Read your own row only; no writes, and no table-wide rights such as
-- TRUNCATE from the project's default grants.
revoke all on referrals from anon, authenticated;
grant select on referrals to authenticated;

create table if not exists referral_rewards (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  -- 1 for the first friend, 2 at 4 friends, 3 at 9, then every 5.
  rung          int not null check (rung >= 1),
  earned_at     timestamptz not null default now(),
  --   due       waiting for the Edge Function to grant it
  --   granting  claimed by a run. grant_ends_at is set to the end it is
  --             about to grant before RevenueCat is asked, so a run that dies
  --             mid-grant leaves enough for the next run to check
  --             (rpc_referral_stale) and finish, never granting twice
  --   granted   the month is on the account (grant_ends_at)
  --   banked    already paying through a store; granted once that ends
  --   held      earned unusually fast; Rhett checks it (set to due or revoked)
  --   skipped   a lifetime member
  --   revoked   withdrawn (fraud)
  state         text not null default 'due'
                check (state in ('due', 'granting', 'granted', 'banked', 'held', 'skipped', 'revoked')),
  claimed_at    timestamptz,
  -- After a failed grant: tried again from retry_at, later each time.
  attempts      int not null default 0,
  retry_at      timestamptz,
  granted_at    timestamptz,
  grant_ends_at timestamptz,
  unique (user_id, rung)
);
create index if not exists referral_rewards_state_idx on referral_rewards (state);

alter table referral_rewards enable row level security;
drop policy if exists referral_rewards_select_own on referral_rewards;
create policy referral_rewards_select_own on referral_rewards
  for select using (user_id = auth.uid());
revoke all on referral_rewards from anon, authenticated;
grant select on referral_rewards to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The ladder
-- ---------------------------------------------------------------------------
-- How many counted friends a rung needs: 1, 4, 9, 14, 19…
create or replace function private.referral_threshold(p_rung int)
returns int
language sql
immutable
as $$
  select case when p_rung <= 1 then 1 when p_rung = 2 then 4 else 9 + 5 * (p_rung - 3) end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Naming who invited you
-- ---------------------------------------------------------------------------
-- Answers 'ok' (saved, and a friend request sent to them), 'ok_friends'
-- (saved; you're already friends), 'ok_accept' (saved; they already sent
-- you a request, which you need to accept), 'already_set', 'too_late'
-- (account over 7 days old), 'not_found' (no such username, or a block
-- either way), 'self', or 'not_eligible' (the named account joined after
-- you).
create or replace function rpc_set_referrer(p_username text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  me_created timestamptz;
  them uuid;
  them_created timestamptz;
  handle text := lower(btrim(ltrim(btrim(coalesce(p_username, '')), '@')));
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if exists (select 1 from referrals where invitee_id = uid) then
    return 'already_set';
  end if;
  select created_at into me_created from auth.users where id = uid;
  if me_created is null or me_created < now() - interval '7 days' then
    return 'too_late';
  end if;
  if handle = '' then
    return 'not_found';
  end if;
  select p.user_id, u.created_at into them, them_created
  from profiles p join auth.users u on u.id = p.user_id
  where lower(p.username) = handle
    and p.username_chosen;  -- like search: no one is found by a handle they never chose
  if them is null or private.blocked_either_way(uid, them) then
    return 'not_found';
  end if;
  if them = uid then
    return 'self';
  end if;
  if them_created >= me_created then
    return 'not_eligible';
  end if;

  insert into referrals (invitee_id, referrer_id) values (uid, them)
  on conflict (invitee_id) do nothing;
  if not found then
    return 'already_set';
  end if;

  insert into friendships (requester_id, addressee_id, status)
  values (uid, them, 'pending')
  on conflict do nothing;
  if found then
    return 'ok';
  end if;
  -- Already connected one way or another: say which, so the app can tell
  -- them what's left to do.
  return coalesce((
    select case when f.status = 'accepted' then 'ok_friends'
                when f.requester_id = them then 'ok_accept'
                else 'ok' end
    from friendships f
    where least(f.requester_id, f.addressee_id) = least(uid, them)
      and greatest(f.requester_id, f.addressee_id) = greatest(uid, them)
    limit 1), 'ok');
end $$;

revoke all on function rpc_set_referrer(text) from public, anon;
grant execute on function rpc_set_referrer(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Whether an invited friend counts yet
-- ---------------------------------------------------------------------------
create or replace function private.referral_qualifies(p_invitee uuid, p_referrer uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  with joined as (select created_at from auth.users where id = p_invitee),
  real_workouts as (
    select w.id, w.started_at
    from workouts w, joined j
    where w.user_id = p_invitee
      and w.ended_at is not null
      and w.ended_at >= w.started_at
      and w.ended_at <= now()  -- a phone clock set ahead can't count tomorrow today
      and w.started_at >= j.created_at
      and w.started_at < j.created_at + interval '14 days'
      and w.ended_at < j.created_at + interval '14 days'
      and (select count(*) from sets s where s.workout_id = w.id and not s.is_warmup) >= 3
  )
  select
    (select count(*) from real_workouts) >= 3
    and (select count(distinct (started_at at time zone 'utc')::date) from real_workouts) >= 2
    and exists (
      select 1 from friendships f
      where f.status = 'accepted'
        and least(f.requester_id, f.addressee_id) = least(p_invitee, p_referrer)
        and greatest(f.requester_id, f.addressee_id) = greatest(p_invitee, p_referrer)
    )
    and not private.blocked_either_way(p_invitee, p_referrer);
$$;

revoke all on function private.referral_qualifies(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. The run (Edge Function, service role): count, climb, decide, claim
-- ---------------------------------------------------------------------------
-- Marks newly counted friends, adds the rungs they reach, banks or skips
-- rewards for paying and lifetime members, frees banked ones whose plan has
-- ended, then claims up to p_limit due rewards and returns them with the
-- date the new month should start from (the end of any granted month still
-- running). A claim that never got as far as naming its end
-- (rpc_referral_intend) within 30 minutes goes back to due: nothing was sent.
-- One that did is left for rpc_referral_stale.
create or replace function rpc_referral_run(p_limit int default 20)
returns table (reward_id uuid, user_id uuid, starts_from timestamptz)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  r record;
  counted int;
  top int;
  recent int;
  fast int;
begin
  -- One run at a time: a second one waits here, then sees what the first
  -- claimed, so nobody's months are claimed by two runs at once.
  perform pg_advisory_xact_lock(hashtext('rpc_referral_run'));

  -- Friends who now count. Only invitations young enough to still qualify.
  update referrals rf set qualified_at = now()
  where rf.qualified_at is null
    and rf.invitee_id is not null
    and rf.created_at > now() - interval '21 days'
    and private.referral_qualifies(rf.invitee_id, rf.referrer_id);

  -- Rungs reached.
  for r in select distinct rf.referrer_id as uid from referrals rf where rf.qualified_at is not null loop
    select count(*) into counted from referrals where referrer_id = r.uid and qualified_at is not null;
    loop
      select coalesce(max(rung), 0) into top from referral_rewards where referral_rewards.user_id = r.uid;
      exit when private.referral_threshold(top + 1) > counted;
      select count(*) into recent from referral_rewards
      where referral_rewards.user_id = r.uid and state <> 'revoked' and earned_at > now() - interval '365 days';
      exit when recent >= 6;  -- the yearly cap; the rung comes once the window frees
      select count(*) into fast from referral_rewards
      where referral_rewards.user_id = r.uid and state <> 'revoked' and earned_at > now() - interval '7 days';
      insert into referral_rewards (user_id, rung, state)
      values (r.uid, top + 1, case when fast >= 2 then 'held' else 'due' end);
    end loop;
  end loop;

  -- Lifetime members (no end date) don't earn months.
  update referral_rewards rw set state = 'skipped'
  from subscriptions s
  where rw.state in ('due', 'banked') and s.user_id = rw.user_id
    and s.pro_active and s.expires_at is null;

  -- Paying through a store: bank it until the plan ends.
  update referral_rewards rw set state = 'banked'
  from subscriptions s
  where rw.state = 'due' and s.user_id = rw.user_id
    and s.pro_active and s.expires_at > now() and coalesce(s.store, '') <> 'promotional';

  -- Banked, and the paid plan is over: grant it now.
  update referral_rewards rw set state = 'due'
  where rw.state = 'banked'
    and not exists (
      select 1 from subscriptions s
      where s.user_id = rw.user_id and s.pro_active and s.expires_at > now()
        and coalesce(s.store, '') <> 'promotional'
    );

  -- Claims from a run that died before asking RevenueCat.
  update referral_rewards rw set state = 'due', claimed_at = null
  where rw.state = 'granting' and rw.grant_ends_at is null
    and rw.claimed_at < now() - interval '30 minutes';

  -- Claim a batch of due rewards, oldest first, for this run to grant.
  return query
  with picked as (
    select rw.id from referral_rewards rw
    where rw.state = 'due'
      and (rw.retry_at is null or rw.retry_at <= now())
      -- Not while one of theirs is still in flight: the next month must
      -- start where that one ends.
      and not exists (select 1 from referral_rewards g
                      where g.user_id = rw.user_id and g.state = 'granting')
    order by rw.earned_at, rw.rung
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  ), claimed as (
    update referral_rewards rw set state = 'granting', claimed_at = now(), grant_ends_at = null
    from picked
    where rw.id = picked.id
    returning rw.id, rw.user_id, rw.rung
  )
  select c.id, c.user_id,
         greatest(now(), coalesce((
           select max(g.grant_ends_at) from referral_rewards g
           where g.user_id = c.user_id and g.state = 'granted'), now()))
  from claimed c
  order by c.user_id, c.rung;
end $$;

revoke all on function rpc_referral_run(int) from public, anon, authenticated;
grant execute on function rpc_referral_run(int) to service_role;

-- Before asking RevenueCat: the end this claim is about to grant. False if
-- the claim is no longer this run's.
create or replace function rpc_referral_intend(p_reward uuid, p_ends_at timestamptz)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update referral_rewards set grant_ends_at = p_ends_at, claimed_at = now()
  where id = p_reward and state = 'granting';
  return found;
end $$;

-- Claims whose run died after naming the end, maybe after RevenueCat granted
-- it: the Edge Function checks RevenueCat, then marks them granted or grants
-- the same end again (which can't add time twice).
create or replace function rpc_referral_stale()
returns table (reward_id uuid, user_id uuid, ends_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select rw.id, rw.user_id, rw.grant_ends_at from referral_rewards rw
  where rw.state = 'granting' and rw.grant_ends_at is not null
    and rw.claimed_at < now() - interval '30 minutes'
  order by rw.user_id, rw.rung;
$$;

revoke all on function rpc_referral_intend(uuid, timestamptz) from public, anon, authenticated;
revoke all on function rpc_referral_stale() from public, anon, authenticated;
grant execute on function rpc_referral_intend(uuid, timestamptz) to service_role;
grant execute on function rpc_referral_stale() to service_role;

-- After RevenueCat granted the month, or failed to.
create or replace function rpc_referral_granted(p_reward uuid, p_ends_at timestamptz)
returns void
language sql
security definer
set search_path = public
as $$
  update referral_rewards set state = 'granted', granted_at = now(), grant_ends_at = p_ends_at
  where id = p_reward and state = 'granting';
$$;

create or replace function rpc_referral_grant_failed(p_reward uuid)
returns void
language sql
security definer
set search_path = public
as $$
  -- Back to due, tried again after 1, 2, 4… hours (at most a day), so a
  -- month that keeps failing doesn't hold up everyone else's.
  update referral_rewards
  set state = 'due', claimed_at = null, grant_ends_at = null,
      attempts = attempts + 1,
      retry_at = now() + least(interval '1 hour' * power(2, least(attempts, 5)), interval '24 hours')
  where id = p_reward and state = 'granting';
$$;

revoke all on function rpc_referral_granted(uuid, timestamptz) from public, anon, authenticated;
revoke all on function rpc_referral_grant_failed(uuid) from public, anon, authenticated;
grant execute on function rpc_referral_granted(uuid, timestamptz) to service_role;
grant execute on function rpc_referral_grant_failed(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 6. What the app shows
-- ---------------------------------------------------------------------------
-- Your progress, counts only, plus whether you can still name who invited you.
create or replace function rpc_my_referrals()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  counted int;
  waiting int;
  top int;
  next_at int;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  select count(*) filter (where qualified_at is not null),
         -- Still able to count: the run stops looking after 21 days.
         count(*) filter (where qualified_at is null and invitee_id is not null
                          and created_at > now() - interval '21 days')
    into counted, waiting
  from referrals where referrer_id = uid;
  select coalesce(max(rung), 0) into top from referral_rewards where user_id = uid;
  next_at := private.referral_threshold(top + 1);
  return jsonb_build_object(
    'counted', counted,
    'waiting', waiting,
    'next_at', next_at,
    'to_next', greatest(next_at - counted, 0),
    'months_granted', (select count(*) from referral_rewards where user_id = uid and state = 'granted'),
    'months_banked', (select count(*) from referral_rewards where user_id = uid and state = 'banked'),
    'months_pending', (select count(*) from referral_rewards where user_id = uid and state in ('due', 'granting', 'held')),
    -- Lifetime members don't earn months (the run skips them).
    'lifetime', exists (select 1 from subscriptions s
                        where s.user_id = uid and s.pro_active and s.expires_at is null),
    'invited_by_set', exists (select 1 from referrals where invitee_id = uid),
    'can_name_inviter', not exists (select 1 from referrals where invitee_id = uid)
      and (select created_at from auth.users where id = uid) > now() - interval '7 days'
  );
end $$;

revoke all on function rpc_my_referrals() from public, anon;
grant execute on function rpc_my_referrals() to authenticated;

-- ---------------------------------------------------------------------------
-- 7. "Download my data": whatever it holds today, plus referrals. The export
--    before this migration is kept as private.export_before_referrals, so
--    this adds to it without copying it (and without undoing 0055's photos
--    section on a project that has it). A later migration that rewrites
--    rpc_export_my_data must keep the referrals section.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.export_before_referrals()') is null then
    alter function public.rpc_export_my_data() rename to export_before_referrals;
    alter function public.export_before_referrals() set schema private;
  end if;
end $$;
revoke all on function private.export_before_referrals() from public, anon, authenticated;

create or replace function rpc_export_my_data()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  return private.export_before_referrals() || jsonb_build_object(
    'referrals', jsonb_build_object(
      -- Who you said invited you.
      'invited_by', (select jsonb_build_object('username', p.username, 'named_at', rf.created_at,
                                               'counted_at', rf.qualified_at)
                     from referrals rf left join profiles p on p.user_id = rf.referrer_id
                     where rf.invitee_id = uid),
      -- Friends who named you: dates only, as the app shows counts only.
      'invited', (select coalesce(jsonb_agg(jsonb_build_object('named_at', rf.created_at,
                                                               'counted_at', rf.qualified_at)
                                            order by rf.created_at), '[]'::jsonb)
                  from referrals rf where rf.referrer_id = uid),
      'rewards', (select coalesce(jsonb_agg(to_jsonb(rw) - 'user_id' - 'claimed_at' - 'attempts' - 'retry_at' order by rw.rung), '[]'::jsonb)
                  from referral_rewards rw where rw.user_id = uid)
    )
  );
end $$;

revoke all on function rpc_export_my_data() from public, anon;
grant execute on function rpc_export_my_data() to authenticated;
