import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, EmptyState, NumberStepper } from '@/components';
import { keyboardAware } from '@/components/keyboard';
import { WeekdayPicker } from '@/components/programs/ProgramParts';
import { useProfile } from '@/data/profile';
import { useExercises } from '@/data/exercises';
import { useDeletePlannedSessions, usePlannedSessions } from '@/data/planned';
import { useProgram, useProgramHistory, useSaveProgram } from '@/data/programs';
import { presetPlansFrom } from '@/domain/planning';
import { programById, programExercises } from '@/domain/programs/library';
import {
  cleanTrainingDays,
  daysFit,
  defaultTrainingDays,
  startingWeights,
  startProgram,
  weightStep,
} from '@/domain/programs/plan';
import type { Weekday } from '@/domain/reminders';
import { todayLocal } from '@/lib/dates';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/**
 * Starting a program: the training days, and a starting weight for each
 * lift, from the user's own recent sets where there are some and a light
 * start where there aren't. Every weight can be changed here. Saving works
 * with no signal (src/data/programs.ts); with no signal the history can't
 * load, so the light starts are offered.
 */
export default function StartProgram() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const profile = useProfile();
  const followed = useProgram();
  const save = useSaveProgram();
  const program = programById(id);
  const history = useProgramHistory(program);
  const exercises = useExercises();
  const planned = usePlannedSessions();
  const removePlans = useDeletePlannedSessions();
  const unit = profile.data?.unit ?? 'lb';

  // The days answered in the first-run questions, where the program runs on that many.
  const firstDays = useMemo(() => {
    if (!program) return [] as Weekday[];
    const answered = profile.data?.training_days;
    const n = answered != null && program.dayOptions.includes(answered) ? answered : program.dayOptions[0];
    return defaultTrainingDays(n);
  }, [program, profile.data?.training_days]);
  const [pickedDays, setPickedDays] = useState<Weekday[] | null>(null);
  const days = pickedDays ?? firstDays;
  const [weights, setWeights] = useState<Record<string, number>>({});

  // Fixed for this screen, so the weights don't move while being edited.
  const now = useMemo(() => new Date(), []);
  const suggested = useMemo(
    () => (program ? startingWeights({ program, historyByKey: history.data ?? {}, unit, now }) : []),
    [program, history.data, unit, now],
  );

  if (!program) return <EmptyState title="Program not found" />;

  const lifts = programExercises(program);
  const fits = daysFit(program, days);
  const step = weightStep(unit);
  // The history waits on the catalog (to match the lifts to it), so both count.
  const loadingHistory = (!exercises.data && exercises.isLoading) || history.isLoading;
  // Failed, or waiting on a signal that isn't there: the light starts are what's shown.
  const noHistory = !history.data && !loadingHistory;

  const start = () => {
    const today = todayLocal();
    const state = startProgram({
      program,
      trainingDays: cleanTrainingDays(days),
      today,
      unit,
      suggested,
      weights,
    });
    save(state);
    // A preset planned on a day (the first week from the first-run
    // questions, say) loads ahead of the program on that day, and the
    // program waits (src/domain/planning.ts todayStart). Offer to clear them.
    const inTheWay = presetPlansFrom(planned.data ?? [], today);
    if (inTheWay.length === 0) {
      router.dismissTo('/programs');
      return;
    }
    const n = inTheWay.length;
    Alert.alert(
      `Take ${n === 1 ? 'your planned preset' : `your ${n} planned presets`} off the calendar?`,
      `On ${n === 1 ? 'its day' : 'their days'}, Start workout loads the preset instead of ${program.name}, and the program waits a day. The presets themselves stay.`,
      [
        { text: 'Keep', style: 'cancel', onPress: () => router.dismissTo('/programs') },
        {
          text: 'Take off',
          onPress: () => {
            removePlans.mutate(inTheWay.map((p) => p.id));
            router.dismissTo('/programs');
          },
        },
      ],
      { cancelable: false },
    );
  };

  const confirm = () => {
    if (!followed.state || !followed.program) {
      start();
      return;
    }
    Alert.alert(
      `Switch to ${program.name}?`,
      `This stops ${followed.program.name}. Your workouts stay in your history.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Switch', onPress: start },
      ],
    );
  };

  const n = program.dayOptions;
  const dayHint =
    n.length === 1 ? `Pick ${n[0]} days.` : `Pick ${n.slice(0, -1).join(', ')} or ${n[n.length - 1]} days.`;

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: `Start ${program.name}` }} />
      <ScrollView contentContainerStyle={styles.content} {...keyboardAware}>
        <Card title="Training days">
          <WeekdayPicker days={days} onChange={setPickedDays} />
          <Text style={fits ? text.caption : styles.warning}>
            {fits
              ? 'Start workout on Today loads the next session on these days. Miss one and it waits for the next day you train.'
              : dayHint}
          </Text>
        </Card>

        <Card title="Starting weights">
          <Text style={text.caption}>
            {noHistory
              ? 'Your history couldn’t load, so these are light starts. Change any of them.'
              : 'From your sets in the last six months, a little under what they say, so the first weeks build. A light start where you have none. Change any of them.'}
          </Text>
          {loadingHistory ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            lifts.map((e) => {
              const s = suggested.find((x) => x.key === e.key)!;
              const value = weights[e.key] ?? s.weight;
              const wave = e.rule.kind === 'wave';
              return (
                <View key={e.key} style={styles.lift}>
                  <NumberStepper
                    label={wave ? `${e.name} training max` : e.name}
                    value={value}
                    onChange={(v) => setWeights((w) => ({ ...w, [e.key]: v }))}
                    step={step}
                    min={0}
                    max={2000}
                    precision={1}
                    suffix={unit}
                  />
                  <Text style={text.caption}>
                    {s.reason === 'startHistory'
                      ? `From your recent sets (estimated 1RM ${s.e1rm} ${unit}).`
                      : 'A light start: you have no recent sets of this.'}
                  </Text>
                </View>
              );
            })
          )}
        </Card>
      </ScrollView>
      <View style={styles.footer}>
        <Button
          label={followed.state ? 'Switch program' : 'Start program'}
          size="lg"
          onPress={confirm}
          disabled={!fits || loadingHistory}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md },
  lift: { gap: spacing.xs, marginTop: spacing.sm },
  warning: { ...text.caption, color: colors.warning },
  footer: { padding: spacing.lg, borderTopWidth: 1, borderTopColor: colors.border },
});
