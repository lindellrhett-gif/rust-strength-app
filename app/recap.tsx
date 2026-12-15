import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, LoadingView } from '@/components';
import { MiniStat, MiniStatRow } from '@/components/MiniStat';
import { SettingGroup, SettingRow } from '@/components/SettingRow';
import { useMonthlyRecap, useRecapMonths } from '@/data/monthlyRecap';
import { useProfile } from '@/data/profile';
import { GROUP_LABEL } from '@/domain/bodyChart';
import { formatDurationShort } from '@/domain/duration';
import {
  adjacentMonths,
  isMonthKey,
  monthName,
  monthShort,
  monthTitle,
  previousMonth,
  shiftMonth,
  signedCount,
  signedPercent,
  type MonthKey,
} from '@/domain/monthlyRecap';
import { formatDistance, runUnitFor } from '@/domain/running/units';
import { buildRecapCard } from '@/domain/shareCard';
import { MUSCLE_GROUPS } from '@/domain/stats';
import { todayLocal } from '@/lib/dates';
import { trimWeight } from '@/lib/format';
import { usePullToRefresh } from '@/lib/pullRefresh';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/**
 * A month of training (src/domain/monthlyRecap.ts): opened from Today in the
 * first week of a month, and from Progress. `month` is `YYYY-MM`, the month
 * before this one by default; the arrows step to the nearest month with
 * anything logged.
 */
export default function Recap() {
  const params = useLocalSearchParams<{ month?: string }>();
  const thisMonth = todayLocal().slice(0, 7);
  const month: MonthKey =
    isMonthKey(params.month) && params.month <= thisMonth ? params.month : previousMonth(todayLocal());
  return <RecapMonth month={month} thisMonth={thisMonth} />;
}

function RecapMonth({ month, thisMonth }: { month: MonthKey; thisMonth: MonthKey }) {
  const router = useRouter();
  const profile = useProfile();
  const unit = profile.data?.unit ?? 'lb';
  const { recap, change, isLoading, refetch } = useMonthlyRecap(month);
  const { months } = useRecapMonths();
  const pull = usePullToRefresh(refetch);

  const { older, newer } = adjacentMonths(months ?? [], month);
  const goTo = (m: MonthKey) => router.setParams({ month: m });
  const before = monthName(shiftMonth(month, -1));

  const nav = (
    <View style={styles.nav}>
      <MonthArrow direction="back" month={older} onPress={goTo} />
      <View style={styles.navTitle}>
        <Text style={text.title} accessibilityRole="header">
          {monthTitle(month)}
        </Text>
        {month === thisMonth ? <Text style={text.caption}>So far this month</Text> : null}
      </View>
      <MonthArrow direction="forward" month={newer} onPress={goTo} />
    </View>
  );

  let body;
  if (!recap) {
    // Failed, or waiting for a signal with nothing saved on the phone.
    body = isLoading ? (
      <LoadingView />
    ) : (
      <View style={styles.empty}>
        <Text style={text.bodyMuted}>Couldn’t load this month. Pull down to try again.</Text>
      </View>
    );
  } else if (recap.empty) {
    body = (
      <View style={styles.empty}>
        <Text style={text.heading}>Nothing logged in {monthName(month)}</Text>
        <Text style={text.bodyMuted}>
          {older || newer
            ? 'Use the arrows to see a month you trained in.'
            : 'Your recap fills in as you log workouts and runs.'}
        </Text>
      </View>
    );
  } else {
    const runUnit = runUnitFor(unit);
    // Volume, all of it: this screen is yours. Without any, the card's own
    // big number (the distance run, or the time).
    const hero =
      recap.volume > 0
        ? { hero: recap.volume.toLocaleString(), heroLabel: `${unit} lifted` }
        : buildRecapCard({ recap, change, unit });
    const muscles = MUSCLE_GROUPS.filter((g) => (recap.setsByMuscle[g] ?? 0) > 0)
      .sort((a, b) => (recap.setsByMuscle[b] ?? 0) - (recap.setsByMuscle[a] ?? 0))
      .slice(0, 3);

    body = (
      <>
        <View style={styles.hero} accessible accessibilityLabel={`${hero.hero} ${hero.heroLabel}`}>
          <Text style={styles.heroValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
            {hero.hero}
          </Text>
          <Text style={text.bodyMuted}>{hero.heroLabel}</Text>
          {change.volume != null && recap.volume > 0 ? (
            <Text style={styles.change}>
              {signedPercent(change.volume)} vs {before}
            </Text>
          ) : null}
        </View>

        <MiniStatRow>
          <MiniStat
            value={String(recap.workouts)}
            label={change.workouts != null ? `workouts · ${signedCount(change.workouts)}` : 'workouts'}
            spoken={`${recap.workouts} workouts${
              change.workouts != null ? `, ${signedCount(change.workouts)} on ${before}` : ''
            }`}
          />
          <MiniStat value={formatDurationShort(recap.trainingSeconds)} label="training" />
          <MiniStat value={String(recap.daysTrained)} label={recap.daysTrained === 1 ? 'day trained' : 'days trained'} />
        </MiniStatRow>
        <MiniStatRow>
          <MiniStat value={recap.sets.toLocaleString()} label="working sets" />
          <MiniStat value={recap.reps.toLocaleString()} label="reps" />
          <MiniStat value={String(recap.exerciseCount)} label="exercises" />
        </MiniStatRow>

        {recap.records.length > 0 ? (
          <SettingGroup
            title={`${recap.records.length} personal record${recap.records.length === 1 ? '' : 's'}`}
            help={{
              title: 'Records this month',
              body: 'A lift counts once if its heaviest set or its estimated one-rep max beat everything you had logged before the month began, imported history included. A lift done for the first time counts too.',
            }}
          >
            {recap.records.map((r) => (
              <SettingRow
                key={r.exerciseId}
                label={r.exerciseName}
                value={`${trimWeight(r.value)} ${unit}${r.kind === 'e1rm' ? ' est. 1RM' : ''}`}
                onPress={() => router.push(`/exercise/${r.exerciseId}`)}
              />
            ))}
          </SettingGroup>
        ) : null}

        <SettingGroup title="Highlights">
          {recap.bestLift ? (
            <SettingRow
              label={`Best lift: ${recap.bestLift.exerciseName}`}
              value={`${trimWeight(recap.bestLift.weight)} × ${recap.bestLift.reps}`}
              onPress={() => router.push(`/exercise/${recap.bestLift!.exerciseId}`)}
            />
          ) : null}
          {muscles.length > 0 ? (
            <SettingRow
              label="Most trained"
              value={muscles.map((g) => `${GROUP_LABEL[g]} ${recap.setsByMuscle[g]}`).join(' · ')}
            />
          ) : null}
          {recap.runs > 0 ? (
            <SettingRow
              label={`${recap.runs} run${recap.runs === 1 ? '' : 's'}`}
              value={formatDistance(recap.runDistanceM, runUnit, 1)}
              onPress={() => router.push('/run')}
            />
          ) : null}
          {recap.otherActivities > 0 ? (
            <SettingRow label="Other activities" value={String(recap.otherActivities)} />
          ) : null}
        </SettingGroup>

        <Text style={text.caption}>
          Counts workouts logged in the app. Records are measured against all your history, imported
          workouts included.
        </Text>

        <Button label="Share recap card" onPress={() => router.push(`/share/recap/${month}`)} size="lg" />
      </>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl tintColor={colors.textMuted} refreshing={pull.refreshing} onRefresh={pull.onRefresh} />
        }
      >
        {nav}
        {body}
      </ScrollView>
    </SafeAreaView>
  );
}

function MonthArrow({
  direction,
  month,
  onPress,
}: {
  direction: 'back' | 'forward';
  month: MonthKey | null;
  onPress: (month: MonthKey) => void;
}) {
  const label = month ? monthShort(month) : '';
  return (
    <Pressable
      onPress={month ? () => onPress(month) : undefined}
      disabled={!month}
      hitSlop={10}
      style={({ pressed }) => [styles.arrow, pressed && styles.arrowPressed, !month && styles.arrowHidden]}
      accessibilityRole="button"
      accessibilityLabel={month ? `${direction === 'back' ? 'Earlier' : 'Later'}: ${monthTitle(month)}` : undefined}
      accessibilityElementsHidden={!month}
      importantForAccessibility={month ? 'auto' : 'no-hide-descendants'}
    >
      {direction === 'back' ? <Ionicons name="chevron-back" size={18} color={colors.primary} /> : null}
      <Text style={styles.arrowText}>{label}</Text>
      {direction === 'forward' ? <Ionicons name="chevron-forward" size={18} color={colors.primary} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg, flexGrow: 1 },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  navTitle: { flex: 1, alignItems: 'center' },
  arrow: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 64,
    minHeight: 40,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    gap: 2,
  },
  arrowPressed: { backgroundColor: colors.surfaceRaised },
  arrowHidden: { opacity: 0 },
  arrowText: { color: colors.primary, fontSize: 15, fontWeight: '700' },
  hero: {
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 2,
  },
  heroValue: { ...text.hero, fontSize: 44, fontVariant: ['tabular-nums'] },
  change: { color: colors.primary, fontSize: 14, fontWeight: '700', marginTop: spacing.xs },
  empty: { paddingVertical: spacing.xl, gap: spacing.sm, alignItems: 'center' },
});
