-- 0045_blocked_users_list.sql
--
-- Bug 8 from the December 2026 audit. The Privacy Center's blocked list asked
-- for each blocked person's profile through user_blocks_blocked_id_fkey, but
-- that key points at auth.users, not profiles, so the request failed and the
-- screen said nobody was blocked. Since 0034 a profile is readable only by
-- its owner anyway, so even a working join would have had no name in it.
--
-- This returns the caller's own blocks, newest first, with the blocked
-- person's handle and nothing else about them. SECURITY DEFINER to read that
-- one column past the profiles policy; scoped to the caller by auth.uid(),
-- with no arguments to point it anywhere else.
--
-- Additive, so it can go on before the app that uses it. Safe to re-run.

create or replace function rpc_my_blocked_users()
returns table (id uuid, blocked_id uuid, username text, created_at timestamptz)
language sql
security definer
set search_path = public
stable
as $$
  select b.id, b.blocked_id, p.username, b.created_at
  from user_blocks b
  left join profiles p on p.user_id = b.blocked_id
  where b.blocker_id = auth.uid()
  order by b.created_at desc;
$$;

revoke all on function rpc_my_blocked_users() from public, anon;
grant execute on function rpc_my_blocked_users() to authenticated;
