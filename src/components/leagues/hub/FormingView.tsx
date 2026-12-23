import { useRouter } from 'expo-router';
import { Alert, Platform, Share, StyleSheet, Text, View } from 'react-native';

import { MemberRow } from '../MemberRow';
import { saying } from '../leagueScreen';
import { seasonLine } from '../seasonChoices';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { useFriendships } from '@/data/friends';
import { useLeagueAction } from '@/data/leagues';
import { useProfile } from '@/data/profile';
import { inviteMessage } from '@/domain/leagues/names';
import { LEAGUE_MAX_TEAMS, LEAGUE_MIN_TEAMS, type League } from '@/domain/leagues/types';
import { subscriptionsOn } from '@/lib/purchases';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** Before the draft: who's in, who's been asked, and the ways to bring in the rest. */
export function FormingView({ league }: { league: League }) {
  const router = useRouter();
  const action = useLeagueAction(league.id);
  const teams = league.members.filter((m) => m.status === 'active');
  const boss = teams.find((m) => m.is_commissioner);
  const enough = teams.length >= LEAGUE_MIN_TEAMS;
  const starting = action.isPending && action.variables.type === 'start-draft';

  const start = () =>
    Alert.alert(
      'Start the draft?',
      [
        'Nobody can join after this.',
        league.invites.length > 0
          ? `${league.invites.length} ${league.invites.length === 1 ? 'invite hasn’t' : 'invites haven’t'} been answered.`
          : null,
        league.pick_seconds === 0
          ? 'Every team gets its exercises at once.'
          : 'The order is drawn at random and the first pick starts right away.',
      ]
        .filter(Boolean)
        .join(' '),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Start',
          onPress: () =>
            action.mutate(
              { type: 'start-draft' },
              {
                // An automatic draft is over by the time this answers: the league itself shows what everyone got.
                onSuccess: () => {
                  if (league.pick_seconds > 0) router.push(`/leagues/${league.id}/draft`);
                },
                ...saying('Couldn’t start the draft'),
              },
            ),
        },
      ],
      { cancelable: true },
    );

  return (
    <>
      <Card>
        {league.is_commissioner ? (
          <>
            <Text style={text.heading}>{enough ? 'Everyone in?' : 'Bring in your friends'}</Text>
            <Text style={text.bodyMuted}>
              {enough
                ? 'Start the draft once everyone has joined.'
                : 'You need at least one other team before the draft can start.'}
            </Text>
            <Button label="Start the draft" size="lg" onPress={start} disabled={!enough} loading={starting} />
          </>
        ) : (
          <>
            <Text style={text.heading}>
              {`Waiting for ${boss?.username ? `@${boss.username}` : (boss?.team_name ?? 'whoever runs it')} to start the draft`}
            </Text>
            <Text style={text.bodyMuted}>You can still bring in friends until then.</Text>
          </>
        )}
        <Text style={text.caption}>{seasonLine(league)}</Text>
      </Card>

      {league.join_code ? <InviteCode name={league.name} code={league.join_code} /> : null}

      <Card title={`Teams · ${teams.length} of ${LEAGUE_MAX_TEAMS}`}>
        <View>
          {teams.map((m) => (
            <MemberRow key={m.member_id} member={m} />
          ))}
        </View>
      </Card>

      <InvitesOut league={league} action={action} />
      {teams.length < LEAGUE_MAX_TEAMS ? <FriendsToInvite league={league} action={action} /> : null}
    </>
  );
}

function InviteCode({ name, code }: { name: string; code: string }) {
  const profile = useProfile();
  const share = () => {
    const message = inviteMessage(name, code, Platform.OS, {
      me: { username: profile.data?.username, usernameChosen: profile.data?.username_chosen },
      // Referral rewards are Pro months, so they run only where Pro is sold.
      referrals: subscriptionsOn,
    });
    Share.share({ message }).catch(() => Alert.alert('Couldn’t open the share sheet', 'Please try again.'));
  };
  return (
    <Card title="League code">
      <Text
        style={styles.code}
        selectable
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
        // Letter by letter, or a screen reader tries to say it as a word.
        accessibilityLabel={`League code: ${code.split('').join(' ')}`}
      >
        {code}
      </Text>
      <Text style={text.caption}>Anyone with it can join until the draft starts. Press and hold to copy it.</Text>
      <Button label="Share the code" variant="secondary" onPress={share} />
    </Card>
  );
}

type Action = ReturnType<typeof useLeagueAction>;

function InvitesOut({ league, action }: { league: League; action: Action }) {
  if (league.invites.length === 0) return null;
  return (
    <Card title="Invited">
      <View>
        {league.invites.map((invite) => (
          <View key={invite.user_id} style={styles.person}>
            <Text style={[text.body, styles.name]}>{`@${invite.username}`}</Text>
            {invite.mine || league.is_commissioner ? (
              <Button
                label="Cancel"
                variant="ghost"
                onPress={() =>
                  action.mutate({ type: 'cancel-invite', userId: invite.user_id }, saying('Couldn’t cancel'))
                }
                disabled={action.isPending}
                accessibilityLabel={`Cancel the invite to @${invite.username}`}
              />
            ) : (
              <Text style={text.caption}>Not answered yet</Text>
            )}
          </View>
        ))}
      </View>
    </Card>
  );
}

function FriendsToInvite({ league, action }: { league: League; action: Action }) {
  const router = useRouter();
  const friendships = useFriendships();
  if (!friendships.data) return null;

  const here = new Set([...league.members.map((m) => m.user_id), ...league.invites.map((i) => i.user_id)]);
  const friends = friendships.data.filter((e) => e.status === 'accepted');
  const left = friends.filter((e) => !here.has(e.otherUserId));

  return (
    <Card title="Invite friends">
      {left.length > 0 ? (
        <View>
          {left.map((e) => (
            <View key={e.id} style={styles.person}>
              <View style={styles.name}>
                <Text style={text.body}>{`@${e.username}`}</Text>
                {e.displayName ? <Text style={text.caption}>{e.displayName}</Text> : null}
              </View>
              <Button
                label="Invite"
                variant="secondary"
                onPress={() =>
                  action.mutate({ type: 'invite', userId: e.otherUserId }, saying(`Couldn’t invite @${e.username}`))
                }
                disabled={action.isPending}
                accessibilityLabel={`Invite @${e.username}`}
              />
            </View>
          ))}
        </View>
      ) : (
        <>
          <Text style={text.bodyMuted}>
            {friends.length > 0
              ? 'All your friends are in or invited.'
              : 'You don’t have friends here yet. Share the code, or find people you know.'}
          </Text>
          {friends.length > 0 ? null : (
            <Button label="Find friends" variant="secondary" onPress={() => router.push('/find-friends')} />
          )}
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  code: {
    color: colors.text,
    fontSize: 38,
    fontWeight: '800',
    letterSpacing: 4,
    textAlign: 'center',
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    overflow: 'hidden',
  },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    marginTop: -1,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  name: { flex: 1, gap: 2 },
});
