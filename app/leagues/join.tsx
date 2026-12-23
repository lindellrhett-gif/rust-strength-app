import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, Field } from '@/components';
import { keyboardAware } from '@/components/keyboard';
import { ConsentCheck } from '@/components/leagues/ConsentCheck';
import { oneParam, saying, useLeagueNav } from '@/components/leagues/leagueScreen';
import { LeagueSkeleton, LoadProblem } from '@/components/leagues/LoadState';
import { ReportMember } from '@/components/leagues/ReportMember';
import { seasonLine } from '@/components/leagues/seasonChoices';
import { TeamName } from '@/components/leagues/TeamName';
import { SettingGroup, SettingRow } from '@/components/SettingRow';
import { leagueError, useJoinLeague, useLeaguePreview } from '@/data/leagues';
import { useProfile } from '@/data/profile';
import { isCompleteCode, NAME_MAX, normalizeCode, suggestTeamName, teamNameProblem } from '@/domain/leagues/names';
import { LEAGUE_MAX_TEAMS, type LeaguePreview } from '@/domain/leagues/types';
import { useAuth } from '@/providers/AuthProvider';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/**
 * Joining a league: from an invite (?league=), from a link (?code=), or by
 * typing a code. Who is in it and how it's set up show before anything is
 * agreed to.
 */
export default function JoinLeagueScreen() {
  const params = useLocalSearchParams<{ code?: string | string[]; league?: string | string[] }>();
  const leagueId = oneParam(params.league);
  const linkCode = normalizeCode(oneParam(params.code) ?? '');
  const router = useRouter();
  const { goBack, home } = useLeagueNav();
  // A link that launched the app has no screen underneath, so there's no back button either.
  const [alone] = useState(() => !router.canGoBack());
  return (
    <>
      {alone ? (
        <Stack.Screen
          options={{
            headerLeft: () => (
              <Pressable
                onPress={goBack}
                hitSlop={12}
                style={styles.close}
                accessibilityRole="button"
                accessibilityLabel={`Close, go to ${home}`}
              >
                <Ionicons name="close" size={24} color={colors.primary} />
              </Pressable>
            ),
          }}
        />
      ) : null}
      {/* A second link can land on this screen while it's open: that's another league, so start over. */}
      <JoinLeague key={leagueId ?? linkCode} leagueId={leagueId} linkCode={linkCode} />
    </>
  );
}

function JoinLeague({ leagueId, linkCode }: { leagueId: string | undefined; linkCode: string }) {
  const router = useRouter();
  const { session } = useAuth();
  const [typed, setTyped] = useState(linkCode);
  const [asked, setAsked] = useState(isCompleteCode(linkCode) ? linkCode : null);

  const source = leagueId ? { leagueId } : asked ? { code: asked } : null;
  // A link can be opened by someone who isn't signed in, and the server only answers members.
  const preview = useLeaguePreview(session ? source : null);

  if (!session) {
    return (
      <Page>
        <Card>
          <Text style={text.heading}>Sign in to join this league</Text>
          <Text style={text.bodyMuted}>The league opens again once you&apos;re in.</Text>
          <Button label="Sign in" onPress={() => router.replace('/(auth)/sign-in')} />
        </Card>
      </Page>
    );
  }

  if (preview.data) {
    return (
      <Page>
        <JoinForm preview={preview.data} source={source ?? {}} />
      </Page>
    );
  }

  if (leagueId) {
    return (
      <Page>
        {preview.isLoading ? (
          <LeagueSkeleton label="Loading the league" />
        ) : (
          <LoadProblem
            title="Couldn't open this invite"
            message={leagueError(preview.error)}
            retrying={preview.isFetching}
            onRetry={() => void preview.refetch()}
          />
        )}
      </Page>
    );
  }

  const code = normalizeCode(typed);
  const look = () => {
    if (!isCompleteCode(code)) return;
    if (code === asked) void preview.refetch();
    else setAsked(code);
  };
  const problem = code === asked && preview.isError && !preview.isFetching ? leagueError(preview.error) : undefined;

  return (
    <Page>
      <Card>
        <Text style={text.bodyMuted}>
          Ask whoever runs the league for its code. It works until their draft starts.
        </Text>
        <Field
          label="League code"
          value={typed}
          onChangeText={(next) => setTyped(normalizeCode(next))}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          placeholder="ABCD2345"
          returnKeyType="done"
          onSubmitEditing={look}
          accessibilityLabel="League code"
          error={problem}
          style={styles.code}
        />
        <Button
          label="Find the league"
          onPress={look}
          disabled={!isCompleteCode(code)}
          loading={preview.isFetching}
        />
      </Card>
    </Page>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content} {...keyboardAware}>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

function JoinForm({ preview, source }: { preview: LeaguePreview; source: { leagueId?: string; code?: string } }) {
  const router = useRouter();
  const { goBack, openLeague } = useLeagueNav();
  const profile = useProfile();
  const join = useJoinLeague();
  // Null until it's been typed in, so the suggestion can arrive with the profile.
  const [typedTeam, setTypedTeam] = useState<string | null>(null);
  const teamName = typedTeam ?? suggestTeamName(profile.data?.username);
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);
  const [reporting, setReporting] = useState(false);
  const teamField = useRef<TextInput>(null);
  const runBy =
    preview.commissioner && preview.commissioner_id
      ? { userId: preview.commissioner_id, username: preview.commissioner }
      : null;
  const teamProblem = teamNameProblem(teamName);

  const submit = () => {
    setTried(true);
    if (!agreed) return;
    if (teamProblem) {
      teamField.current?.focus();
      return;
    }
    join.mutate(
      { ...source, teamName: teamName.trim() },
      { onSuccess: openLeague, ...saying('Couldn’t join') },
    );
  };

  return (
    <>
      <View style={styles.head}>
        <Text style={text.title}>{preview.name}</Text>
        {preview.commissioner ? <Text style={text.body}>{`Run by @${preview.commissioner}`}</Text> : null}
        <Text style={text.bodyMuted}>{seasonLine(preview)}</Text>
      </View>

      <Card title={`Teams · ${preview.teams.length} of ${LEAGUE_MAX_TEAMS}`}>
        {preview.teams.map((team, i) => (
          <View key={`${i}-${team.team_name}`} style={styles.team}>
            <TeamName name={team.team_name} />
            {team.username ? <Text style={text.caption}>{`@${team.username}`}</Text> : null}
          </View>
        ))}
      </Card>

      <SettingGroup>
        <SettingRow label="How leagues work" onPress={() => router.push('/leagues/rules')} />
        {runBy && !preview.already_in ? (
          <SettingRow label={`Report @${runBy.username}`} onPress={() => setReporting(true)} />
        ) : null}
      </SettingGroup>
      {reporting && runBy ? (
        <ReportMember who={runBy} onBlocked={goBack} onDone={() => setReporting(false)} />
      ) : null}

      {preview.already_in ? (
        <View style={styles.form}>
          <Text style={text.body}>You&apos;re already in this league.</Text>
          <Button label="Open the league" size="lg" onPress={() => openLeague(preview.id)} />
        </View>
      ) : preview.full ? (
        <View style={styles.form}>
          <Text style={text.body}>{`This league is full: ${LEAGUE_MAX_TEAMS} teams have joined.`}</Text>
          <Button label="Back" variant="secondary" onPress={goBack} />
        </View>
      ) : (
        <View style={styles.form}>
          <Field
            ref={teamField}
            label="Your team name"
            value={teamName}
            onChangeText={setTypedTeam}
            maxLength={NAME_MAX}
            returnKeyType="done"
            accessibilityLabel="Your team name"
            error={(tried && teamProblem) || undefined}
          />
          <ConsentCheck checked={agreed} onToggle={() => setAgreed((on) => !on)} />
          <Button label="Join league" size="lg" onPress={submit} disabled={!agreed} loading={join.isPending} />
          <Button label="Not now" variant="ghost" onPress={goBack} />
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.xl },
  // Android puts the title right next to it.
  close: { marginRight: Platform.OS === 'android' ? spacing.lg : 0 },
  code: { fontSize: 22, fontWeight: '700', letterSpacing: 3 },
  head: { gap: spacing.xs },
  team: { gap: 2 },
  form: { gap: spacing.lg },
});
