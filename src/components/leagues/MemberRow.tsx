import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { TeamName } from './TeamName';
import { Avatar } from '@/components/Avatar';
import type { LeagueMember } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/**
 * One team: its name, who runs it, and what they drafted. A member with no
 * username has left, or is hidden by a block between the two of you, so there
 * is nobody to name and nowhere for a tap to go.
 */
export function MemberRow({
  member,
  showRoster = false,
  onOpenProfile,
  action,
}: {
  member: LeagueMember;
  showRoster?: boolean;
  /** Only for someone whose profile you can open: a friend. */
  onOpenProfile?: () => void;
  /** A control at the right, like Remove. */
  action?: ReactNode;
}) {
  const about = [
    member.username ? `@${member.username}` : null,
    member.status === 'left' ? 'Left the league' : null,
    member.is_commissioner ? 'Runs the league' : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const roster = showRoster ? member.roster.map((r) => r.name).join(', ') : '';

  const who = (
    <>
      <Avatar name={member.username ?? member.team_name} size={36} />
      <View style={styles.words}>
        <TeamName name={member.team_name} isMe={member.is_me} />
        {about ? <Text style={text.caption}>{about}</Text> : null}
        {roster ? <Text style={styles.roster}>{roster}</Text> : null}
      </View>
    </>
  );

  return (
    <View style={styles.row}>
      {onOpenProfile ? (
        <Pressable
          onPress={onOpenProfile}
          style={({ pressed }) => [styles.who, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={[member.team_name, about, roster].filter(Boolean).join('. ')}
          accessibilityHint="Opens their profile"
        >
          {who}
          {action ? null : <Text style={styles.chev}>›</Text>}
        </Pressable>
      ) : (
        <View style={styles.who}>{who}</View>
      )}
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: -1,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, paddingVertical: spacing.sm },
  pressed: { backgroundColor: colors.surfaceRaised },
  words: { flex: 1, gap: 2 },
  roster: { ...text.caption, color: colors.text },
  chev: { color: colors.textFaint, fontSize: 22, fontWeight: '700' },
});
