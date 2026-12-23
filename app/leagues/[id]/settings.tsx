import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View, type AlertButton } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card } from '@/components';
import { ChoicePill } from '@/components/ChoicePill';
import { useOnScreen } from '@/components/leagues/draft/onScreen';
import { saying, useLeaveWhenGone } from '@/components/leagues/leagueScreen';
import { NoLeague } from '@/components/leagues/LoadState';
import { MemberRow } from '@/components/leagues/MemberRow';
import { ReportMember, type Person } from '@/components/leagues/ReportMember';
import { CLOCK_CHOICES, ROUND_CHOICES, WEEK_CHOICES } from '@/components/leagues/seasonChoices';
import { SettingGroup, SettingRow } from '@/components/SettingRow';
import { useTextPrompt } from '@/components/TextPrompt';
import { leagueError, useExitLeague, useLeague, useLeagueAction, type LeagueAction } from '@/data/leagues';
import { leagueNameProblem, NAME_MAX, pickClockHelp, teamNameProblem } from '@/domain/leagues/names';
import { refused } from '@/domain/leagues/refusal';
import type { League, LeagueMember } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** Names, how the season is set up, the people in it, and the ways out. */
export default function LeagueSettingsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const onScreen = useOnScreen();
  const league = useLeague(id, onScreen);
  const data = refused(league.error) ? undefined : league.data;
  useLeaveWhenGone(league.data, onScreen);

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      {/* The name prompt opens from in here, and without this its first tap would only close the keyboard. */}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {data ? (
          <Settings league={data} />
        ) : (
          <NoLeague league={league} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Settings({ league }: { league: League }) {
  const router = useRouter();
  const action = useLeagueAction(league.id);
  const [prompt, ask] = useTextPrompt();
  const [reporting, setReporting] = useState<Person | null>(null);

  const me = league.members.find((m) => m.is_me);
  const forming = league.status === 'forming';
  const running = league.is_commissioner;
  const over = league.status === 'finished' || league.status === 'cancelled';
  const change = (next: LeagueAction) => action.mutate(next, saying('Couldn’t save that'));
  const saving = action.isPending && action.variables.type === 'update' ? action.variables : null;

  const rename = (what: {
    title: string;
    now: string;
    problem: (name: string) => string | null;
    change: (name: string) => LeagueAction;
  }) => {
    const askWith = (value: string) =>
      ask({
        title: what.title,
        defaultValue: value,
        maxLength: NAME_MAX,
        onSubmit: (typed) => {
          const name = typed.trim();
          if (name === what.now) return;
          const problem = what.problem(name);
          if (problem) refuse(`${problem}.`, typed);
          else action.mutate(what.change(name), { onError: (error) => refuse(leagueError(error), typed) });
        },
      });
    // Back to what they typed, so one wrong letter isn't the whole name again.
    const refuse = (why: string, typed: string) =>
      Alert.alert('Couldn’t save that', why, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Change it', onPress: () => askWith(typed) },
      ]);
    askWith(what.now);
  };

  return (
    <>
      <SettingGroup title="Names" footer="Everyone in the league sees these.">
        <SettingRow
          label="Your team"
          value={me?.team_name}
          onPress={
            over
              ? undefined
              : () =>
                  rename({
                    title: 'Team name',
                    now: me?.team_name ?? '',
                    problem: teamNameProblem,
                    change: (teamName) => ({ type: 'rename-team', teamName }),
                  })
          }
        />
        <SettingRow
          label="League"
          value={league.name}
          onPress={
            running && !over
              ? () =>
                  rename({
                    title: 'League name',
                    now: league.name,
                    problem: leagueNameProblem,
                    change: (name) => ({ type: 'update', name }),
                  })
              : undefined
          }
        />
      </SettingGroup>

      <SeasonSettings
        league={league}
        editable={running && forming}
        saving={saving}
        busy={action.isPending}
        onChange={change}
      />

      <People league={league} onReport={setReporting} onChange={change} />

      {running && forming && league.invites.length > 0 ? (
        <Card title="Invited">
          <View>
            {league.invites.map((invite) => (
              <View key={invite.user_id} style={styles.invite}>
                <Text style={[text.body, styles.grow]}>{`@${invite.username}`}</Text>
                <Button
                  label="Cancel"
                  variant="ghost"
                  onPress={() => change({ type: 'cancel-invite', userId: invite.user_id })}
                  disabled={action.isPending}
                  accessibilityLabel={`Cancel the invite to @${invite.username}`}
                />
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      <SettingGroup>
        <SettingRow label="How leagues work" onPress={() => router.push('/leagues/rules')} />
      </SettingGroup>

      <WaysOut league={league} />

      {prompt}
      {reporting ? <ReportMember who={reporting} onDone={() => setReporting(null)} /> : null}
    </>
  );
}

/** What was chosen when the league was made. Only whoever runs it can change it, and only before the draft. */
function SeasonSettings({
  league,
  editable,
  saving,
  busy,
  onChange,
}: {
  league: League;
  editable: boolean;
  /** The change on its way to the server, shown as chosen until it answers. */
  saving: Extract<LeagueAction, { type: 'update' }> | null;
  busy: boolean;
  onChange: (action: LeagueAction) => void;
}) {
  const clock = saving?.pickSeconds ?? league.pick_seconds;
  const rows = [
    {
      label: 'Regular season',
      value: saving?.seasonWeeks ?? league.season_weeks,
      choices: WEEK_CHOICES,
      save: (seasonWeeks: number) => onChange({ type: 'update', seasonWeeks }),
    },
    {
      label: 'Exercises each',
      value: saving?.draftRounds ?? league.draft_rounds,
      choices: ROUND_CHOICES,
      save: (draftRounds: number) => onChange({ type: 'update', draftRounds }),
    },
    {
      label: 'Draft clock',
      value: clock,
      choices: CLOCK_CHOICES,
      help: { title: 'Draft clock', body: pickClockHelp(clock) },
      save: (pickSeconds: number) => onChange({ type: 'update', pickSeconds }),
    },
  ];
  const footer = editable
    ? 'You can change these until the draft starts.'
    : league.status === 'forming'
      ? 'Whoever runs the league can change these until the draft starts.'
      : 'These were set before the draft.';
  return (
    <SettingGroup title="Season and draft" footer={footer}>
      {rows.map((row) => {
        const shown = row.choices.find((c) => c.value === row.value)?.label ?? `${row.value}`;
        return (
          <SettingRow key={row.label} label={row.label} help={row.help} value={editable ? undefined : shown}>
            {editable ? (
              <ChoicePill
                title={row.label}
                value={String(row.value)}
                choices={row.choices.map((c) => ({ id: String(c.value), label: c.label }))}
                onChange={(next) => {
                  if (Number(next) !== row.value) row.save(Number(next));
                }}
                disabled={busy}
              />
            ) : null}
          </SettingRow>
        );
      })}
    </SettingGroup>
  );
}

function People({
  league,
  onReport,
  onChange,
}: {
  league: League;
  onReport: (who: Person) => void;
  onChange: (action: LeagueAction) => void;
}) {
  // After the draft everyone's exercises and games hang together, so people leave rather than being removed.
  const canRemove = league.is_commissioner && league.status === 'forming';

  const askRemove = (m: LeagueMember) =>
    Alert.alert(
      `Remove ${m.team_name}?`,
      // Taking someone out also changes the league's code, for everyone.
      'They can’t come back with the old code. Anyone else you gave it to needs the new one.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => onChange({ type: 'remove-member', memberId: m.member_id }),
        },
      ],
      { cancelable: true },
    );

  /** Nobody to report once they've left, or while one of you blocks the other. */
  const optionsFor = (m: LeagueMember): AlertButton[] => {
    if (m.is_me || m.status === 'left') return [];
    const { user_id, username } = m;
    return [
      ...(user_id && username
        ? [{ text: 'Report', onPress: () => onReport({ userId: user_id, username }) }]
        : []),
      ...(canRemove
        ? [{ text: 'Remove from league', style: 'destructive' as const, onPress: () => askRemove(m) }]
        : []),
    ];
  };

  return (
    <Card title="People">
      <View>
        {league.members.map((m) => {
          const options = optionsFor(m);
          const who = m.username ? `@${m.username}` : m.team_name;
          return (
            <MemberRow
              key={m.member_id}
              member={m}
              action={
                options.length > 0 ? (
                  <Pressable
                    onPress={() =>
                      options.length === 1
                        ? options[0].onPress?.()
                        : Alert.alert(who, undefined, [{ text: 'Cancel', style: 'cancel' }, ...options], {
                            cancelable: true,
                          })
                    }
                    style={({ pressed }) => [styles.more, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={`${options.map((o) => o.text).join(' or ')}: ${who}`}
                  >
                    <Ionicons name="ellipsis-horizontal" size={20} color={colors.primary} />
                  </Pressable>
                ) : undefined
              }
            />
          );
        })}
      </View>
    </Card>
  );
}

/** Leaving, for anyone at any time, and deleting, for whoever runs a league that hasn't begun. */
function WaysOut({ league }: { league: League }) {
  const exit = useExitLeague(league.id, (how, error) =>
    saying(how === 'leave' ? 'Couldn’t leave' : 'Couldn’t delete the league').onError(error),
  );
  const teams = league.members.filter((m) => m.status === 'active');
  const canDelete = league.is_commissioner && (league.status === 'forming' || league.status === 'drafting');
  // The only one in it: leaving and deleting are the same thing. A season that
  // is over can still be left, which is how its goals and scores are deleted.
  const canLeave = !(canDelete && teams.length <= 1);

  const leaveMeans = () => {
    if (league.status === 'forming') return 'Your team is removed. You can join again until the draft starts.';
    return [
      'Your goals and lineups in this league are deleted and your team shows as Former member.',
      league.status !== 'finished' && teams.length === 2 ? 'With one team left, the league ends.' : null,
    ]
      .filter(Boolean)
      .join(' ');
  };

  const askLeave = () =>
    Alert.alert(
      `Leave ${league.name}?`,
      leaveMeans(),
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: () => exit.mutate('leave') },
      ],
      { cancelable: true },
    );
  const askDelete = () =>
    Alert.alert(
      `Delete ${league.name}?`,
      'It goes away for everyone in it, with every team and pick. This can’t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => exit.mutate('delete') },
      ],
      { cancelable: true },
    );

  return (
    <View style={styles.out}>
      {canLeave ? (
        <Button
          label="Leave league"
          variant="danger"
          onPress={askLeave}
          loading={exit.isPending && exit.variables === 'leave'}
          disabled={exit.isPending}
        />
      ) : null}
      {canDelete ? (
        <Button
          label="Delete league"
          variant="danger"
          onPress={askDelete}
          loading={exit.isPending && exit.variables === 'delete'}
          disabled={exit.isPending}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.xl },
  invite: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  grow: { flex: 1 },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: colors.surfaceRaised },
  out: { gap: spacing.md },
});
