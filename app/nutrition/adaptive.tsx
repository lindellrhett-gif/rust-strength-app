import { useRouter } from 'expo-router';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, LoadingView } from '@/components';
import { Chips } from '@/components/nutrition/Chips';
import { NutritionLocked } from '@/components/nutrition/NutritionLocked';
import { useAdaptiveCheckin, useCalorieCheckins } from '@/data/calorieCheckins';
import { useNutritionSettings, useSaveNutritionSettings } from '@/data/nutrition';
import { useProfile } from '@/data/profile';
import { useAccess } from '@/data/subscription';
import { hasFeature } from '@/domain/entitlements';
import {
  checkinDayFor,
  checkinHistoryLine,
  MIN_LOGGED_DAYS,
  MIN_WEIGH_INS,
  noDeficitReason,
  WINDOW_DAYS,
  type CheckinWeekday,
} from '@/domain/nutrition/adaptive';
import { dayLabel, energyUnitLabel, formatEnergy } from '@/domain/nutrition/diary';
import { CALORIE_FLOOR } from '@/domain/nutrition/goals';
import { RATE_OPTIONS, type GoalDirection } from '@/domain/nutrition/goalForm';
import type { NutritionSettings } from '@/domain/nutrition/settings';
import { WEEKDAY_ORDER, weekdayShort } from '@/domain/reminders';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/**
 * Adaptive goals: on or off, the check-in day, the rate to aim for, this
 * week's estimate as it stands, and every check-in so far.
 */
export default function AdaptiveGoalScreen() {
  const access = useAccess();
  const settings = useNutritionSettings();
  const profile = useProfile();
  if (!hasFeature('nutrition', access)) {
    return (
      <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
        <ScrollView contentContainerStyle={styles.content}>
          <NutritionLocked />
        </ScrollView>
      </SafeAreaView>
    );
  }
  if (!settings.data || profile.isLoading) return <LoadingView />;
  return <AdaptiveForm settings={settings.data} unit={profile.data?.unit ?? 'lb'} />;
}

function AdaptiveForm({ settings, unit }: { settings: NutritionSettings; unit: 'lb' | 'kg' }) {
  const router = useRouter();
  const save = useSaveNutritionSettings();
  const checkin = useAdaptiveCheckin();
  const history = useCalorieCheckins();
  const on = settings.goalMode === 'adaptive';
  const energy = (kcal: number) => `${formatEnergy(kcal, settings.energyUnit)} ${energyUnitLabel(settings.energyUnit)}`;

  const saveNow = (changes: Partial<NutritionSettings>) =>
    save.mutate(changes, {
      onError: (e) => Alert.alert('Couldn’t save', e instanceof Error ? e.message : 'Check your connection and try again.'),
    });

  // The same rule as the goal screen: no weight-loss goal under 18, or without a birth year to tell.
  const noLoss = noDeficitReason(settings.birthYear, checkin.today);
  const change = settings.weeklyChangeKg ?? 0;
  const direction: GoalDirection = change === 0 ? 'maintain' : change < 0 ? 'lose' : 'gain';
  const directions: { key: GoalDirection; label: string }[] = [
    ...(noLoss && direction !== 'lose' ? [] : [{ key: 'lose' as const, label: 'Lose' }]),
    { key: 'maintain', label: 'Maintain' },
    { key: 'gain', label: 'Gain' },
  ];
  const rates = RATE_OPTIONS[unit];
  const nearest = rates.reduce((best, o) => (Math.abs(o.kg - Math.abs(change)) < Math.abs(best.kg - Math.abs(change)) ? o : best));
  const setDirection = (d: GoalDirection) =>
    saveNow({ weeklyChangeKg: d === 'maintain' ? 0 : (d === 'lose' ? -1 : 1) * (change !== 0 ? nearest.kg : rates[1].kg) });
  const setRate = (kg: number) => saveNow({ weeklyChangeKg: (direction === 'lose' ? -1 : 1) * kg });

  const weekday = settings.checkinWeekday as CheckinWeekday;
  const thisWeeksDay = checkinDayFor(checkin.today, weekday);

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Card>
          <View style={styles.switchRow}>
            <View style={styles.flex}>
              <Text style={text.body}>Adaptive goal</Text>
              <Text style={text.caption}>
                Once a week, suggests a calorie goal from what you logged and how your weight moved. Your goal only
                changes if you accept.
              </Text>
            </View>
            <Switch
              value={on}
              onValueChange={(v) => saveNow({ goalMode: v ? 'adaptive' : 'fixed' })}
              accessibilityLabel="Adaptive goal"
            />
          </View>
        </Card>

        <Card title="Check-in day">
          <Chips
            options={WEEKDAY_ORDER.map((d) => ({ key: d, label: weekdayShort(d) }))}
            selected={weekday}
            onSelect={(d) => saveNow({ checkinWeekday: d })}
            accessibilityLabel="Check-in day"
          />
          <Text style={text.caption}>The check-in shows at the top of the diary on this day, until you answer it.</Text>
        </Card>

        <Card title="Aim">
          <Chips options={directions} selected={direction} onSelect={setDirection} accessibilityLabel="Goal" />
          {direction !== 'maintain' ? (
            <Chips
              options={rates.map((r) => ({ key: r.kg, label: `${r.label} a week` }))}
              selected={nearest.kg}
              onSelect={setRate}
              accessibilityLabel="Weekly change"
            />
          ) : null}
          {noLoss === 'under_18' ? (
            <Text style={text.caption}>Weight-loss goals are for adults, so they aren’t offered under 18.</Text>
          ) : noLoss === 'age_unknown' ? (
            <Text style={text.caption}>
              Weight-loss goals are for adults. Add your birth year on the Goals screen for a weight-loss target.
            </Text>
          ) : (
            <Text style={text.caption}>
              Suggestions aim for at most 1% of your weight a week when losing and 0.5% when gaining, and never go
              below {energy(CALORIE_FLOOR[settings.sex ?? 'unspecified'])} a day.
            </Text>
          )}
          {direction === 'lose' && noLoss ? (
            <Text style={styles.warning}>Suggestions will aim to keep your weight steady.</Text>
          ) : null}
        </Card>

        <Card title={on ? 'This week' : 'If it were on today'}>
          {on ? (
            <Text style={text.caption}>
              {checkin.due
                ? `Check-in due (${dayLabel(thisWeeksDay, checkin.today)}). Answer it at the top of the diary.`
                : `Answered this week. The next one is on ${weekdayShort(weekday)}.`}
            </Text>
          ) : null}
          {!checkin.ready ? (
            <Text style={text.bodyMuted}>Working it out…</Text>
          ) : (
            checkin.lines.map((line, i) => (
              <Text key={i} style={text.bodyMuted}>
                {line}
              </Text>
            ))
          )}
        </Card>

        <Card title="How it works">
          <Text style={text.caption}>
            Over the last {WINDOW_DAYS / 7} weeks, the food you logged minus the change in your weight (about 7,700 kcal
            per kilogram, or 3,500 per pound) is roughly what you burned. Your weight is read as a trend line through
            your weigh-ins, so a single heavy or light morning barely moves it.
          </Text>
          <Text style={text.caption}>
            It needs food logged on at least {MIN_LOGGED_DAYS} days and {MIN_WEIGH_INS} weigh-ins spread over 10 days or
            more. With less than three weeks of both, it leans on the previous estimate, and it moves at most 250 kcal
            a week. Days with very little logged count only when you mark them complete.
          </Text>
          <Text style={text.caption}>
            It’s an estimate from your own logs, not a measurement or medical advice. If you have a health condition,
            are pregnant, or have a history of disordered eating, check with a doctor or dietitian before changing how
            you eat.
          </Text>
          <Pressable onPress={() => router.push('/nutrition/goals')} hitSlop={8} accessibilityRole="button">
            <Text style={styles.link}>Goals and targets</Text>
          </Pressable>
        </Card>

        <Card title="Check-ins">
          {(history.data ?? []).length === 0 ? (
            <Text style={text.bodyMuted}>None yet.</Text>
          ) : (
            (history.data ?? []).map((c, i) => (
              <View key={c.checkinOn} style={[styles.row, i > 0 && styles.rowBorder]}>
                <Text style={text.body}>{dayLabel(c.checkinOn, checkin.today)}</Text>
                <Text style={text.caption}>{checkinHistoryLine(c, energy)}</Text>
              </View>
            ))
          )}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1 },
  row: { paddingVertical: spacing.sm, gap: 2, borderRadius: radius.sm },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  warning: { color: colors.warning },
  link: { color: colors.primary, fontWeight: '700' },
});
