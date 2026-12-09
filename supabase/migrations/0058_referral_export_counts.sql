-- 0058_referral_export_counts.sql
--
-- "Download my data" for someone who invited friends listed the date each
-- friend named them and the date each counted. The naming date matches the
-- friend request it sends, so the dates could tell the inviter which friend
-- counted, which the app and the Privacy Policy (legal 1.9.0) say they never
-- learn. The inviter's export now gives counts only; their own rewards and
-- who they said invited them stay as they were.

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
      -- Friends who named you: counts only, as the app shows.
      'invited', (select jsonb_build_object('named_you', count(*),
                                            'counted', count(*) filter (where rf.qualified_at is not null))
                  from referrals rf where rf.referrer_id = uid),
      'rewards', (select coalesce(jsonb_agg(to_jsonb(rw) - 'user_id' - 'claimed_at' - 'attempts' - 'retry_at' order by rw.rung), '[]'::jsonb)
                  from referral_rewards rw where rw.user_id = uid)
    )
  );
end $$;

revoke all on function rpc_export_my_data() from public, anon;
grant execute on function rpc_export_my_data() to authenticated;
