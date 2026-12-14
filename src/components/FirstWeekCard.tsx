import { useMemo } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from './Button';
import { Card } from './Card';
import { useExercises } from '@/data/exercises';
import { useSetUpFirstWeek } from '@/data/firstWeek';
import { useProfile } from '@/data/profile';
import { buildStarterPresets, firstWeekDates, firstWeekSplit } from '@/domain/firstWeek';
import type { Equipment, GeneratorExercise } from '@/domain/generator';
import { asLoadType } from '@/domain/loadType';
import { repRangeOrDefault } from '@/domain/recommender';
import type { TrainingAnswers } from '@/domain/trainingGoal';
import { todayLocal } from '@/lib/dates';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** "Today", or the short weekday of a YYYY-MM-DD date. */
function dayLabel(date: string, today: string): string {
  if (date === today) return 'Today';
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' });
}

/**
 * On the plan page after the first-run questions: starter presets for the
 * days and equipment picked, and a button that saves them and plans the next
 * seven days (src/domain/firstWeek.ts). Start workout on Today then loads
 * the day's preset.
 */
export function FirstWeekCard({
  answers,
  repRange,
}: {
  answers: TrainingAnswers;
  /** The rep range the goal just set, or null to keep the profile's. */
  repRange: [number, number] | null;
}) {
  const exercises = useExercises();
  const profile = useProfile();
  const setUp = useSetUpFirstWeek();
  // Fixed for this page, so the days shown are the days saved.
  const today = useMemo(() => todayLocal(), []);

  const split = firstWeekSplit(answers.days, answers.experience);
  const range = repRange ?? repRangeOrDefault(profile.data?.target_rep_low ?? 6, profile.data?.target_rep_high ?? 8);

  const presets = useMemo(() => {
    if (!split || !exercises.data) return null;
    const catalogue: GeneratorExercise[] = exercises.data.map((e) => ({
      id: e.id,
      name: e.name,
      muscleGroup: e.muscle_group,
      loadType: asLoadType(e.load_type),
      equipment: (e.equipment ?? null) as Equipment | null,
    }));
    return buildStarterPresets({
      split,
      exercises: catalogue,
      equipment: answers.equipment as Equipment[],
      repRange: range,
      experience: answers.experience,
    });
    // split and range are rebuilt each render from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercises.data, answers.days, answers.experience, answers.equipment, range[0], range[1]]);

  if (!split) return null;
  if (!presets) {
    return exercises.isLoading ? <ActivityIndicator color={colors.primary} /> : null;
  }
  const sessions = firstWeekDates(split, today).filter((s) => presets[s.preset].items.length > 0);
  if (sessions.length === 0) return null;

  const save = () =>
    setUp.mutate(
      { presets, sessions },
      {
        onError: () =>
          Alert.alert(
            'Couldn’t set up your week',
            'Check your connection and try again. You can also build presets any time from Today.',
          ),
      },
    );

  return (
    <Card title="Your first week">
      {sessions.map((s) => (
        <View key={s.date} style={styles.day}>
          <Text style={styles.dayName}>{dayLabel(s.date, today)}</Text>
          <View style={styles.dayMain}>
            <Text style={text.body}>{presets[s.preset].name}</Text>
            <Text style={text.caption} numberOfLines={2}>
              {presets[s.preset].items.map((i) => i.exerciseName).join(', ')}
            </Text>
          </View>
        </View>
      ))}
      {setUp.isSuccess ? (
        <Text style={styles.done} accessibilityLiveRegion="polite">
          Added to your calendar. Start workout on Today loads each day’s session, and you can change the presets
          any time.
        </Text>
      ) : (
        <>
          <Button label="Add to my calendar" onPress={save} loading={setUp.isPending} />
          <Text style={text.caption}>Saved as presets you can edit. Weights are suggested once you log your first sets.</Text>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  day: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  dayName: { width: 48, color: colors.primary, fontWeight: '700', fontSize: 15 },
  dayMain: { flex: 1, gap: 2 },
  done: { color: colors.text, fontSize: 15, lineHeight: 21 },
});
