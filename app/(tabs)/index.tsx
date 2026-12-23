import { useRouter } from 'expo-router';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card } from '@/components';
import { TodaySkeleton } from '@/components/StartupSkeleton';
import { WorkoutTimer } from '@/components/WorkoutTimer';
import { BodyChart } from '@/components/BodyChart';
import { GettingStartedCard } from '@/components/GettingStartedCard';
import { RecapPromptCard } from '@/components/RecapPromptCard';
import { TodayCoach } from '@/components/coach/CoachCards';
import { TodayTiles } from '@/components/TodayTiles';
import { SessionItems } from '@/components/programs/ProgramParts';
import { usePlannedSessions } from '@/data/planned';
import { useProgram, useProgramExerciseIds, useStartProgramSession } from '@/data/programs';
import { useRestDays } from '@/data/restDays';
import { useProfile } from '@/data/profile';
import { useWeeklyCoverage, useTrainedDates, useWorkoutDates } from '@/data/stats';
import { useStartWorkoutFromTemplate } from '@/data/templates';
import { useOpenWorkout, useStartWorkout } from '@/data/workouts';
import { consistency } from '@/domain/achievements';
import { hasFeature } from '@/domain/entitlements';
import { presetPlanForToday, todayStart } from '@/domain/planning';
import { nextDueDay, nextSessionPlan, planHeading, programSessionDue } from '@/domain/programs/plan';
import { currentStreak, weekStart } from '@/domain/stats';
import { todayLocal } from '@/lib/dates';
import { useIsOnline } from '@/lib/network';
import { usePullToRefresh } from '@/lib/pullRefresh';
import { useRunInProgress } from '@/lib/useActiveRun';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

export default function Today() {
  const router = useRouter();
  const profile = useProfile();
  const open = useOpenWorkout();
  const dates = useTrainedDates();
  const restDays = useRestDays();
  const thisWeek = weekStart(todayLocal());
  const coverage = useWeeklyCoverage(thisWeek);
  const planned = usePlannedSessions();
  const startWorkout = useStartWorkout();
  const startFromTemplate = useStartWorkoutFromTemplate();
  const liftingDates = useWorkoutDates();
  const online = useIsOnline();
  const runInProgress = useRunInProgress();
  const followed = useProgram();
  const programIds = useProgramExerciseIds(followed.program);
  const { startSession } = useStartProgramSession();

  const todayStr = todayLocal();
  const restDates = (restDays.data ?? []).map((r) => r.rest_date);
  const streak = currentStreak(dates.data ?? [], todayStr, restDates);
  // The same 30-day figure friends see on a profile: rest days count.
  const consistent = consistency(dates.data ?? [], todayStr, 30, restDates);
  const pull = usePullToRefresh(dates.refetch, restDays.refetch, open.refetch, planned.refetch);

  const todaysPlans = (planned.data ?? []).filter((p) => p.scheduled_for === todayStr);

  // A preset planned for today loads with Start workout: no extra button
  // (Rhett, December 13, 2026). src/domain/planning.ts.
  // While today's plans, or whether a workout was already done today, are
  // still loading, Start waits: a cold start can't skip the preset or load it
  // a second time. With no answer coming (no signal, or a failed read), Start
  // goes ahead on what's known.
  const checkingToday =
    (!liftingDates.data && liftingDates.isLoading) || (!planned.data && planned.isLoading) || followed.isLoading;
  const presetPlan = checkingToday
    ? null
    : presetPlanForToday(planned.data ?? [], todayStr, (liftingDates.data ?? []).includes(todayStr));
  // Plans still loading count as maybe a preset; a failed or paused read
  // (no signal) lets an empty workout start.
  const waitingForPreset =
    (!planned.data && planned.isLoading) ||
    followed.isLoading ||
    (checkingToday && presetPlanForToday(planned.data ?? [], todayStr, false) != null);

  // The program's next session, when one is followed (src/domain/programs).
  // A preset planned for today wins over it; otherwise a session that's due
  // loads with the same Start workout, as a preset does.
  const liftedToday = (liftingDates.data ?? []).includes(todayStr);
  const programPlan = followed.state && followed.program ? nextSessionPlan(followed.program, followed.state) : null;
  const programDue = !checkingToday && programSessionDue(followed.state, todayStr, liftedToday);
  const startKind = todayStart(presetPlan, programDue);
  const programDay = nextDueDay(followed.state, todayStr, startKind.kind === 'program');

  const startEmpty = () => {
    const workout = open.data ?? startWorkout.start();
    router.push(`/workout/${workout.id}`);
  };

  /** Offline, or the preset couldn't load: offer the empty workout instead. */
  const offerEmpty = (title: string, why: string) =>
    Alert.alert(`Couldn’t load ${title}`, why, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Start empty workout', onPress: startEmpty },
    ]);

  const go = () => {
    if (!open.data && startKind.kind === 'program' && followed.state && followed.program && programPlan) {
      const title = programPlan.session.name;
      const workoutId = programIds
        ? startSession({ state: followed.state, program: followed.program, exerciseIds: programIds })
        : null;
      if (workoutId) router.push(`/workout/${workoutId}`);
      else offerEmpty(title, 'Its exercises haven’t loaded yet. You can start an empty workout and add exercises as you go.');
      return;
    }
    if (open.data || !presetPlan) {
      startEmpty();
      return;
    }
    // Loading a preset is done on the server (rpc_start_workout_from_template).
    if (!online) {
      offerEmpty(presetPlan.title, 'Loading a preset needs a connection. You can start an empty workout and add exercises as you go.');
      return;
    }
    startFromTemplate.mutate(presetPlan.template_id, {
      onSuccess: (workoutId) => router.push(`/workout/${workoutId}`),
      onError: (e) => offerEmpty(presetPlan.title, e instanceof Error ? e.message : 'Please try again.'),
    });
  };

  if (profile.isLoading && open.isLoading) return <TodaySkeleton />;

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl tintColor={colors.textMuted} refreshing={pull.refreshing} onRefresh={pull.onRefresh} />
        }
      >
        <TodayTiles consistency={consistent} streak={streak} />
        <GettingStartedCard />
        <RecapPromptCard />

        {followed.state && followed.program && programPlan ? (
          <Pressable
            onPress={() => router.push('/programs')}
            accessibilityRole="button"
            accessibilityLabel={`Next workout: ${followed.program.name}, ${planHeading(programPlan)}. Open the program.`}
          >
            <Card title="Next workout">
              <Text style={styles.programLine}>
                {followed.program.name} · {planHeading(programPlan)}
              </Text>
              <Text style={text.caption}>
                {followed.state.status === 'paused'
                  ? 'Paused'
                  : programDay === todayStr
                    ? 'Today: Start workout loads it'
                    : programDay
                      ? `Next on ${weekdayName(programDay)}`
                      : ''}
              </Text>
              <SessionItems items={programPlan.items} unit={profile.data?.unit ?? 'lb'} />
            </Card>
          </Pressable>
        ) : null}

        {todaysPlans.length > 0 ? (
          <Card title="Planned for today">
            {todaysPlans.map((p) => (
              <Text key={p.id} style={text.body}>
                {p.title}
              </Text>
            ))}
          </Card>
        ) : null}

        <Card>
          {open.data ? (
            <>
              <Text style={text.heading}>Workout in progress</Text>
              <WorkoutTimer startedAt={open.data.started_at} label="elapsed" />
              <Button label="Resume workout" onPress={go} size="lg" />
            </>
          ) : (
            <>
              <Button
                label={
                  startKind.kind === 'preset'
                    ? `Start ${startKind.plan.title}`
                    : startKind.kind === 'program' && programPlan
                      ? `Start ${programPlan.session.name}`
                      : 'Start workout'
                }
                onPress={go}
                size="lg"
                loading={startWorkout.isPending || startFromTemplate.isPending || waitingForPreset}
              />
              {/* The other ways in, two to a row. */}
              <View style={styles.grid}>
                <View style={styles.gridRow}>
                  <Button
                    label="Generate"
                    variant="secondary"
                    onPress={() => router.push('/generate')}
                    style={styles.gridButton}
                  />
                  <Button
                    label="Presets"
                    variant="secondary"
                    onPress={() => router.push('/templates')}
                    style={styles.gridButton}
                  />
                </View>
                <View style={styles.gridRow}>
                  {hasFeature('running') ? (
                    <Button
                      label={runInProgress ? 'Resume run' : 'Start a run'}
                      variant="secondary"
                      onPress={() => router.push('/run/record')}
                      style={styles.gridButton}
                    />
                  ) : null}
                  <Button
                    label="Log activity"
                    variant="secondary"
                    onPress={() => router.push('/activity/new')}
                    style={styles.gridButton}
                  />
                </View>
              </View>
            </>
          )}
        </Card>

        <TodayCoach />

        {/* Takes the rest of the screen, so Today fits without scrolling. */}
        <Card style={styles.chartCard}>
          <BodyChart weekCoverage={coverage.data ?? {}} fill />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

/** "Wednesday", from a YYYY-MM-DD date. */
function weekdayName(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' });
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  // flexGrow lets the body chart stretch to the bottom of the screen.
  content: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.md, flexGrow: 1 },
  grid: { gap: spacing.sm },
  gridRow: { flexDirection: 'row', gap: spacing.sm },
  gridButton: { flex: 1 },
  chartCard: { flexGrow: 1 },
  programLine: { color: colors.text, fontSize: 15, fontWeight: '700', marginBottom: 2 },
});
