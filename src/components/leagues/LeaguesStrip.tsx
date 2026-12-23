import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { LeagueCard } from './LeagueCard';
import { useMyLeagues } from '@/data/leagues';
import type { LeagueListItem } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** How long a finished league stays on the Friends tab, so its result gets seen. */
const FINISHED_DAYS = 14;

function worthShowing(item: LeagueListItem, now: Date): boolean {
  if (item.status === 'cancelled') return false;
  if (item.status !== 'finished') return true;
  if (!item.finished_at) return false;
  return now.getTime() - new Date(item.finished_at).getTime() < FINISHED_DAYS * 86_400_000;
}

/**
 * Leagues on the Friends tab: a small card for each invite and each league
 * you're in, or one quiet row to start one. Nothing at all until the list has
 * loaded, or while the server doesn't have leagues yet.
 */
export function LeaguesStrip({ nowMs }: { nowMs: number }) {
  const router = useRouter();
  const my = useMyLeagues();
  if (!my.data) return null;

  const now = new Date(nowMs);
  const leagues = my.data.leagues.filter((l) => worthShowing(l, now));
  const { invites } = my.data;

  if (leagues.length === 0 && invites.length === 0) {
    return (
      <Pressable
        onPress={() => router.push('/leagues')}
        style={({ pressed }) => [styles.start, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Start a league with friends"
      >
        <Ionicons name="medal-outline" size={18} color={colors.textMuted} />
        <Text style={styles.startText}>Start a league with friends</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
      </Pressable>
    );
  }

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroller}
      contentContainerStyle={styles.cards}
    >
      {invites.map((invite) => (
        <Pressable
          key={invite.league_id}
          onPress={() => router.push({ pathname: '/leagues/join', params: { league: invite.league_id } })}
          style={({ pressed }) => [styles.invite, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`${invite.name}. ${invite.invited_by ? `Invite from ${invite.invited_by}` : 'League invite'}`}
        >
          <Text style={styles.inviteName} numberOfLines={1}>
            {invite.name}
          </Text>
          <View style={styles.inviteLine}>
            <Ionicons name="mail-unread-outline" size={15} color={colors.warning} />
            <Text style={styles.inviteFrom} numberOfLines={2}>
              {invite.invited_by ? `Invite from @${invite.invited_by}` : 'League invite'}
            </Text>
          </View>
        </Pressable>
      ))}
      {leagues.map((item) => (
        <LeagueCard
          key={item.id}
          item={item}
          now={now}
          strip
          onPress={() => router.push(`/leagues/${item.id}`)}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  start: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  startText: { ...text.body, color: colors.textMuted, flex: 1 },
  scroller: { flexGrow: 0 },
  // Stretched, so a card with a one-line status is as tall as its neighbour.
  cards: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, alignItems: 'stretch' },
  invite: {
    width: 210,
    gap: spacing.xs,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: colors.surface,
  },
  inviteName: { color: colors.text, fontSize: 15, fontWeight: '700' },
  inviteLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  inviteFrom: { ...text.caption, color: colors.text, flexShrink: 1 },
  pressed: { backgroundColor: colors.surfaceRaised },
});
