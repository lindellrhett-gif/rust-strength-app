import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, type TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Field } from '@/components';
import { keyboardAware } from '@/components/keyboard';
import { ChoiceChips } from '@/components/leagues/ChoiceChips';
import { ConsentCheck } from '@/components/leagues/ConsentCheck';
import { saying, useLeagueNav } from '@/components/leagues/leagueScreen';
import { CLOCK_CHOICES, ROUND_CHOICES, roundsHelp, WEEK_CHOICES, weeksHelp } from '@/components/leagues/seasonChoices';
import { useCreateLeague } from '@/data/leagues';
import { useProfile } from '@/data/profile';
import { leagueNameProblem, NAME_MAX, pickClockHelp, suggestTeamName, teamNameProblem } from '@/domain/leagues/names';
import { DEFAULT_DRAFT_ROUNDS, DEFAULT_PICK_SECONDS, DEFAULT_SEASON_WEEKS } from '@/domain/leagues/types';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** Starting a league: its name, how long it runs, how the draft goes, and your team in it. */
export default function NewLeagueScreen() {
  const { openLeague } = useLeagueNav();
  const profile = useProfile();
  const create = useCreateLeague();
  const [name, setName] = useState('');
  // Null until it's been typed in, so the suggestion can arrive with the profile.
  const [typedTeam, setTypedTeam] = useState<string | null>(null);
  const teamName = typedTeam ?? suggestTeamName(profile.data?.username);
  const [seasonWeeks, setSeasonWeeks] = useState<number>(DEFAULT_SEASON_WEEKS);
  const [draftRounds, setDraftRounds] = useState<number>(DEFAULT_DRAFT_ROUNDS);
  const [pickSeconds, setPickSeconds] = useState<number>(DEFAULT_PICK_SECONDS);
  const [agreed, setAgreed] = useState(false);
  // Said after a first try rather than while someone is still typing.
  const [tried, setTried] = useState(false);
  const page = useRef<ScrollView>(null);
  const nameField = useRef<TextInput>(null);
  const teamField = useRef<TextInput>(null);

  const nameProblem = leagueNameProblem(name);
  const teamProblem = teamNameProblem(teamName);

  const submit = () => {
    setTried(true);
    if (!agreed) return;
    if (nameProblem || teamProblem) {
      // The names are at the top and the button is at the bottom, so go to the one that needs changing.
      page.current?.scrollTo({ y: 0, animated: true });
      (nameProblem ? nameField : teamField).current?.focus();
      return;
    }
    create.mutate(
      { name: name.trim(), teamName: teamName.trim(), seasonWeeks, draftRounds, pickSeconds },
      { onSuccess: openLeague, ...saying('Couldn’t start the league') },
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView ref={page} contentContainerStyle={styles.content} {...keyboardAware}>
        <Field
          ref={nameField}
          label="League name"
          value={name}
          onChangeText={setName}
          maxLength={NAME_MAX}
          placeholder="Sunday lifters"
          returnKeyType="done"
          accessibilityLabel="League name"
          error={(tried && nameProblem) || undefined}
        />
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
        <ChoiceChips
          label="Regular season"
          value={seasonWeeks}
          choices={WEEK_CHOICES}
          onChange={setSeasonWeeks}
          help={weeksHelp()}
        />
        <ChoiceChips
          label="Exercises each"
          value={draftRounds}
          choices={ROUND_CHOICES}
          onChange={setDraftRounds}
          help={roundsHelp()}
        />
        <ChoiceChips
          label="Draft clock"
          value={pickSeconds}
          choices={CLOCK_CHOICES}
          onChange={setPickSeconds}
          help={pickClockHelp(pickSeconds)}
        />
        <Text style={text.caption}>You can change these until the draft starts.</Text>

        <View style={styles.consent}>
          <ConsentCheck checked={agreed} onToggle={() => setAgreed((on) => !on)} />
          <Button label="Create league" size="lg" onPress={submit} disabled={!agreed} loading={create.isPending} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.xl },
  consent: { gap: spacing.lg },
});
