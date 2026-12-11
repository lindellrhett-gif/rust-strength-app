import { useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Button } from './Button';
import { Card } from './Card';
import { Field } from './Field';
import { useInviteFriends } from './InviteFriendsButton';
import { useProfile } from '@/data/profile';
import { useMyReferrals, useSetReferrer } from '@/data/referrals';
import { useProStatus } from '@/data/subscription';
import { proForLife } from '@/domain/subscription';
import {
  REFERRAL_RULES,
  referralDetail,
  referralHeadline,
  rungProgress,
  setReferrerMessage,
} from '@/domain/referrals';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/**
 * Invite friends, earn free Pro (migration 0056), on the Friends tab: your
 * progress to the next free month and an Invite button, and for a new
 * account, "Who invited you?". Lifetime members see only that question, as
 * they don't earn months. Shows nothing until the counts load, or where
 * Pro isn't sold (the web, a build without subscriptions), since the rewards
 * are Pro months.
 */
export function ReferralCard({ style }: { style?: StyleProp<ViewStyle> } = {}) {
  const status = useMyReferrals();
  const profile = useProfile();
  const invite = useInviteFriends();
  const pro = useProStatus();
  const s = status.data;
  // Waits for Pro too, which can say lifetime where the server doesn't.
  if (!s || (pro.data === undefined && !pro.isError)) return null;
  // Lifetime members have nothing to earn; a new one can still say who
  // invited them, since that is what counts for the friend. The server only
  // knows Pro with no end date; Pro given for life ends ~200 years out, which
  // the app's own status reads as lifetime.
  if (s.lifetime || proForLife(pro.data)) {
    return s.can_name_inviter ? (
      <Card style={style}>
        <WhoInvitedYou alone />
      </Card>
    ) : null;
  }

  const progress = rungProgress(s);
  const detail = referralDetail(s);
  const noHandle = profile.data != null && !profile.data.username_chosen;

  return (
    <Card style={style}>
      {s.can_name_inviter ? <WhoInvitedYou /> : null}
      <Text style={text.heading}>{referralHeadline(s)}</Text>
      <View
        style={styles.track}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={`${s.counted} of ${s.next_at} friends for your next free month`}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
      >
        <View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} />
      </View>
      {detail ? <Text style={text.body}>{detail}</Text> : null}
      <Text style={text.caption}>{REFERRAL_RULES}</Text>
      {noHandle ? (
        <Text style={text.caption}>Choose a username in Profile first, so friends can name you.</Text>
      ) : null}
      <Button label="Invite friends" onPress={invite} />
    </Card>
  );
}

/** A new account names the friend who invited them, once, in their first week. */
function WhoInvitedYou({ alone = false }: { alone?: boolean } = {}) {
  const setReferrer = useSetReferrer();
  const [name, setName] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; message: string } | null>(null);

  if (message?.ok) return <Text style={text.body}>{message.message}</Text>;

  const save = () =>
    setReferrer.mutate(name, {
      onSuccess: (result) => setMessage(setReferrerMessage(result)),
      onError: () => setMessage({ ok: false, message: 'Couldn’t save that. Check your connection and try again.' }),
    });

  return (
    <View style={[styles.who, alone && styles.whoAlone]}>
      <Field
        label="Did a friend invite you? Enter their @username"
        value={name}
        onChangeText={(v) => {
          setName(v);
          setMessage(null);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={() => name.trim() && save()}
        error={message && !message.ok ? message.message : undefined}
        placeholder="@username"
      />
      <Button
        label="Save"
        variant="secondary"
        onPress={save}
        disabled={!name.trim()}
        loading={setReferrer.isPending}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  who: { gap: spacing.sm, paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  // The only thing on the card: nothing below it to divide it from.
  whoAlone: { paddingBottom: 0, borderBottomWidth: 0 },
  track: { height: 6, borderRadius: radius.pill, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: 6, borderRadius: radius.pill, backgroundColor: colors.primary },
});
