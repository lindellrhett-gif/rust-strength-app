-- 0043_hidden_activity_reactions.sql
--
-- Medium 3 from the December 2026 audit. A run taken off the feed after a
-- friend had seen it could still get that friend's reactions from a stale
-- feed card: the feed checks the activity's own share_to_feed, but
-- can_react_to (0008) checked only friendship, the owner's share_workouts and
-- blocks, and feed_subject_owner (0016) would still name the owner of a
-- hidden post.
--
-- Now feed_subject_owner is the one visibility rule, the same as the feed's
-- (private.feed_posts in 0038): your own posts always, and a friend's only
-- while they share workouts, neither of you has blocked the other, and, for
-- an activity, it's on the feed. can_react_to asks it and nothing else. The
-- reaction policies (0008) already go through these two, so reading,
-- inserting and updating reactions all follow it. Deleting your own reaction
-- only checks that it's yours, so a reaction left on a run that's since been
-- hidden can still be taken back.
--
-- Same signatures, so the grants from 0016 stay. Safe to re-run.

create or replace function feed_subject_owner(p_type text, p_id uuid)
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select owner from (
    select case p_type
      when 'workout' then
        (select w.user_id from workouts w where w.id = p_id and w.ended_at is not null)
      when 'activity' then
        (select a.user_id from activities a
         where a.id = p_id and (a.share_to_feed or a.user_id = auth.uid()))
    end as owner
  ) o
  where o.owner = auth.uid()
     or (
       are_friends(auth.uid(), o.owner)
       and coalesce((select p.share_workouts from profiles p where p.user_id = o.owner), true)
       and not exists (
         select 1 from user_blocks b
         where (b.blocker_id = auth.uid() and b.blocked_id = o.owner)
            or (b.blocker_id = o.owner and b.blocked_id = auth.uid())
       )
     );
$$;

create or replace function can_react_to(p_type text, p_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select feed_subject_owner(p_type, p_id) is not null;
$$;
