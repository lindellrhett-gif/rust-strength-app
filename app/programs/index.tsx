import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, LoadingView } from '@/components';
import { FilterChips, ProgramRow, SessionItems } from '@/components/programs/ProgramParts';
import { useProfile } from '@/data/profile';
import {
  useProgram,
  useProgramExerciseIds,
  useSaveProgram,
  useStartProgramSession,
  useStopProgram,
} from '@/data/programs';
import { useWorkoutDates } from '@/data/stats';
import { useOpenWorkout } from '@/data/workouts';
import { PROGRAMS } from '@/domain/programs/library';
import {
  filterPrograms,
  nextSessionPlan,
  nextDueDay,
  planHeading,
  programSessionDue,
  recommendedProgram,
} from '@/domain/programs/plan';
import { EXPERIENCE, GOALS, initialAnswers, type TrainingExperience, type TrainingGoal } from '@/domain/trainingGoal';
import { todayLocal } from '@/lib/dates';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

const DAY_FILTERS = [2, 3, 4, 6].map((d) => ({ id: d, label: String(d) }));

/** "Today", "Wednesday". */
function dayName(date: string, today: string): string {
  if (date === today) return 'today';
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' });
}

/**
 * Programs: the one followed (its next session, pause, stop), the one the
 * first-run answers point to, and the library, filterable by days a week,
 * experience and goal. Free for everyone.
 */
export default function ProgramsScreen() {
  const router = useRouter();
  const profile = useProfile();
  const { state, program, isLoading } = useProgram();
  const ids = useProgramExerciseIds(program);
  const save = useSaveProgram();
  const stop = useStopProgram();
  const open = useOpenWorkout();
  const liftingDates = useWorkoutDates();
  const { startSession } = useStartProgramSession();

  const answers = initialAnswers(profile.data);
  const [days, setDays] = useState<number | null>(null);
  const [experience, setExperience] = useState<TrainingExperience | null>(null);
  const [goal, setGoal] = useState<TrainingGoal | null>(null);

  if (isLoading) return <LoadingView />;

  const unit = profile.data?.unit ?? 'lb';
  const today = todayLocal();
  const pick = recommendedProgram(answers);
  const list = filterPrograms({ days, experience, goal });

  const confirmStop = () =>
    Alert.alert(
      `Stop ${program!.name}?`,
      'Your workouts stay in your history. Starting it again later begins from week 1.',
      [
        { text: 'Keep it', style: 'cancel' },
        { text: 'Stop program', style: 'destructive', onPress: stop },
      ],
    );

  const startNext = () => {
    if (!state || !program || !ids) return;
    if (open.data) {
      router.push(`/workout/${open.data.id}`);
      return;
    }
    const workoutId = startSession({ state, program, exerciseIds: ids });
    if (workoutId) router.replace(`/workout/${workoutId}`);
    else Alert.alert('Couldn’t load the session', 'The exercises haven’t loaded yet. Check your connection and try again.');
  };

  const plan = state && program ? nextSessionPlan(program, state) : null;
  const liftedToday = (liftingDates.data ?? []).includes(today);
  const next = nextDueDay(state, today, programSessionDue(state, today, liftedToday));

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: 'Programs' }} />
      <ScrollView contentContainerStyle={styles.content}>
        {state && program && plan ? (
          <Card title={program.name}>
            <Text style={styles.status}>
              {state.status === 'paused'
                ? 'Paused. Start workout on Today won’t load it until you resume.'
                : `Next: ${planHeading(plan)}${next ? `, ${dayName(next, today)}` : ''}`}
            </Text>
            <SessionItems items={plan.items} unit={unit} />
            {state.status === 'active' ? (
              <Text style={text.caption}>
                On a training day, Start workout on Today loads this session. Its weights move on when you
                finish it.
              </Text>
            ) : null}
            <View style={styles.actions}>
              {state.status === 'active' ? (
                <Button
                  label={open.data ? 'Resume workout' : 'Start this session now'}
                  onPress={startNext}
                  disabled={!ids}
                />
              ) : null}
              <View style={styles.row}>
                <Button
                  label="Details"
                  variant="secondary"
                  onPress={() => router.push(`/programs/${program.id}`)}
                  style={styles.flex}
                />
                <Button
                  label={state.status === 'paused' ? 'Resume' : 'Pause'}
                  variant="secondary"
                  onPress={() => save({ ...state, status: state.status === 'paused' ? 'active' : 'paused' })}
                  style={styles.flex}
                />
              </View>
              <Button label="Stop program" variant="ghost" onPress={confirmStop} />
            </View>
          </Card>
        ) : (
          <Text style={text.bodyMuted}>
            A program plans your training week by week. Pick one, and Start workout on Today loads each
            session with its weights, which go up as you get the reps.
          </Text>
        )}

        {pick && pick.program.id !== program?.id ? (
          <View style={styles.section}>
            <Text style={text.label}>RECOMMENDED FOR YOU</Text>
            <ProgramRow
              program={pick.program}
              note={pick.reasons.length > 0 ? capitalise(pick.reasons.join(', ')) : undefined}
              onPress={() => router.push(`/programs/${pick.program.id}`)}
            />
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={text.label}>ALL PROGRAMS</Text>
          <FilterChips label="Days a week" value={days} options={DAY_FILTERS} onChange={setDays} />
          <FilterChips label="Experience" value={experience} options={EXPERIENCE} onChange={setExperience} />
          <FilterChips label="Goal" value={goal} options={GOALS} onChange={setGoal} />
          {list.length === 0 ? (
            <Text style={text.bodyMuted}>No program fits all of those. Try “Any” for one of them.</Text>
          ) : (
            list.map((p) => (
              <ProgramRow
                key={p.id}
                program={p}
                note={p.id === program?.id ? 'Following' : undefined}
                onPress={() => router.push(`/programs/${p.id}`)}
              />
            ))
          )}
          <Text style={text.caption}>
            {PROGRAMS.length} programs, free for everyone.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg },
  status: { color: colors.text, fontSize: 15, fontWeight: '600' },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
  section: { gap: spacing.md },
});
