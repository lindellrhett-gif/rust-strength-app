import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, LoadingView } from '@/components';
import { keyboardAware } from '@/components/keyboard';
import { Chips } from '@/components/nutrition/Chips';
import { ProgressChart } from '@/components/ProgressChart';
import { useDeleteMeasurement, useHasProgressPhotos, useMeasurements, useSaveMeasurements } from '@/data/body';
import { useProfile } from '@/data/profile';
import { useAccess } from '@/data/subscription';
import {
  MEASUREMENTS,
  formatMeasurement,
  formatMeasurementChange,
  latestByKind,
  lengthUnitFor,
  measurementIn,
  measurementInfo,
  measurementSeries,
  measurementUnit,
  parseMeasurement,
  type Measurement,
  type MeasurementKind,
} from '@/domain/bodyMeasurements';
import { hasFeature } from '@/domain/entitlements';
import type { WeightUnit } from '@/domain/nutrition/body';
import { dayLabel } from '@/domain/nutrition/diary';
import { shortDate } from '@/domain/progress';
import { addDays } from '@/domain/stats';
import { todayLocal } from '@/lib/dates';
import { usePhotosOfferedHere } from '@/lib/photosHere';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

const HISTORY_SHOWN = 12;

/**
 * Body: log measurements for any day up to today, see each one over time,
 * and get to weigh-ins and private progress photos. Measurements are free.
 */
export default function BodyScreen() {
  const router = useRouter();
  const today = todayLocal();
  const profile = useProfile();
  const measurements = useMeasurements();
  const { save, error: saveError } = useSaveMeasurements();
  const { remove, error: deleteError } = useDeleteMeasurement();
  const access = useAccess();
  const photosOffered = usePhotosOfferedHere();
  const hasPhotos = useHasProgressPhotos(!photosOffered);
  const [day, setDay] = useState(today);
  const [typed, setTyped] = useState<Partial<Record<MeasurementKind, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [chosen, setChosen] = useState<MeasurementKind | null>(null);

  if (measurements.isLoading || profile.isLoading) return <LoadingView />;
  const unit: WeightUnit = profile.data?.unit ?? 'lb';
  const list = measurements.data ?? [];
  const latest = latestByKind(list);
  const onDay = new Map(list.filter((m) => m.measuredOn === day).map((m) => [m.kind, m]));
  const measured = MEASUREMENTS.filter((m) => latest.has(m.kind));
  const kind = chosen && latest.has(chosen) ? chosen : (measured[0]?.kind ?? null);
  const entered = Object.values(typed).some((v) => v && v.trim() !== '');

  const submit = () => {
    const values: { kind: MeasurementKind; value: number }[] = [];
    const wrong: string[] = [];
    for (const m of MEASUREMENTS) {
      const t = typed[m.kind]?.trim();
      if (!t) continue;
      const value = parseMeasurement(m.kind, t, unit);
      if (value == null) wrong.push(m.label);
      else values.push({ kind: m.kind, value });
    }
    if (wrong.length > 0) {
      setProblem(`Check ${wrong.join(', ')}. Lengths are in ${lengthUnitFor(unit)}, body fat in %.`);
      return;
    }
    setProblem(null);
    save(day, values);
    setTyped({});
  };

  const moveDay = (to: string) => {
    setDay(to);
    setTyped({});
    setProblem(null);
  };

  const confirmDelete = (m: Measurement) =>
    Alert.alert(
      `Delete ${measurementInfo(m.kind).label.toLowerCase()} for ${dayLabel(m.measuredOn, today)}?`,
      formatMeasurement(m.kind, m.value, unit),
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => remove(m) },
      ],
    );

  const series = kind ? measurementSeries(list, kind, unit) : null;
  const history = kind ? list.filter((m) => m.kind === kind) : [];
  const first = history[history.length - 1];
  const newest = history[0];

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content} {...keyboardAware} keyboardShouldPersistTaps="handled">
        <Card title="Measurements">
          <View style={styles.dayNav}>
            <Pressable onPress={() => moveDay(addDays(day, -1))} hitSlop={12} accessibilityRole="button" accessibilityLabel="Previous day">
              <Text style={styles.arrow}>‹</Text>
            </Pressable>
            <Text style={text.heading}>{dayLabel(day, today)}</Text>
            <Pressable
              onPress={() => moveDay(addDays(day, 1))}
              disabled={day >= today}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Next day"
              accessibilityState={{ disabled: day >= today }}
            >
              <Text style={[styles.arrow, day >= today && styles.dim]}>›</Text>
            </Pressable>
          </View>
          <View style={styles.grid}>
            {MEASUREMENTS.map((m) => {
              const saved = onDay.get(m.kind);
              const hint = saved ?? latest.get(m.kind)?.latest;
              const u = measurementUnit(m.kind, unit);
              return (
                <View key={m.kind} style={styles.cell}>
                  <Text style={text.caption} numberOfLines={1}>
                    {m.label} ({u})
                  </Text>
                  <TextInput
                    value={typed[m.kind] ?? ''}
                    onChangeText={(v) => setTyped((t) => ({ ...t, [m.kind]: v }))}
                    placeholder={hint ? String(measurementIn(m.kind, hint.value, unit)) : ''}
                    placeholderTextColor={saved ? colors.textMuted : colors.textFaint}
                    keyboardType="decimal-pad"
                    style={[styles.input, saved && styles.inputSaved]}
                    accessibilityLabel={`${m.label} in ${u === '%' ? 'percent' : u}`}
                    accessibilityHint={saved ? `Saved for this day: ${formatMeasurement(m.kind, saved.value, unit)}` : undefined}
                  />
                </View>
              );
            })}
          </View>
          {problem ? <Text style={styles.error}>{problem}</Text> : null}
          {!problem && (saveError || deleteError) ? (
            <Text style={styles.error}>
              {saveError ? 'Couldn’t save your last measurements.' : 'Couldn’t delete that measurement.'}{' '}
              {(saveError ?? deleteError)?.message || 'Please try again.'}
            </Text>
          ) : null}
          <Button label="Save" onPress={submit} disabled={!entered} />
          <Text style={text.caption}>
            Fill in only what you measured. The grey numbers are your latest; a new one for the same day replaces it. Only you can
            see your measurements.
          </Text>
        </Card>

        {kind && series ? (
          <Card title="Over time">
            <Chips
              options={measured.map((m) => ({ key: m.kind, label: m.label }))}
              selected={kind}
              onSelect={setChosen}
              accessibilityLabel="Measurement"
            />
            <ProgressChart
              series={series}
              unit={measurementUnit(kind, unit)}
              label={measurementInfo(kind).label}
              emptyText="Nothing logged yet."
              markBest={false}
              pointName="measurement"
            />
            {first && newest && first !== newest ? (
              <Text style={text.bodyMuted}>
                {formatMeasurementChange(kind, newest.value - first.value, unit)} since {shortDate(first.measuredOn)}.
              </Text>
            ) : null}
            {history.slice(0, HISTORY_SHOWN).map((m, i) => {
              const before = history[i + 1];
              return (
                <Pressable
                  key={m.measuredOn}
                  onPress={() => confirmDelete(m)}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityHint="Asks whether to delete it"
                >
                  <Text style={[text.body, styles.flex]}>{dayLabel(m.measuredOn, today)}</Text>
                  {before ? <Text style={text.caption}>{formatMeasurementChange(kind, m.value - before.value, unit)}</Text> : null}
                  <Text style={styles.value}>{formatMeasurement(kind, m.value, unit)}</Text>
                </Pressable>
              );
            })}
            {history.length > HISTORY_SHOWN ? (
              <Text style={text.caption}>
                Showing the latest {HISTORY_SHOWN} of {history.length}. Tap one to delete it.
              </Text>
            ) : (
              <Text style={text.caption}>Tap one to delete it.</Text>
            )}
          </Card>
        ) : (
          <Text style={text.bodyMuted}>
            Measure at the same time of day, relaxed, with the tape snug but not tight. Your first entries start the charts.
          </Text>
        )}

        <Pressable
          style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}
          onPress={() => router.push('/nutrition/weight')}
          accessibilityRole="button"
        >
          <View style={styles.flex}>
            <Text style={styles.linkText}>Weigh-ins</Text>
            <Text style={text.caption}>
              {hasFeature('nutrition', access) ? 'Your weight trend, in the food diary.' : 'Part of Pro, with the food diary.'}
            </Text>
          </View>
          <Text style={styles.chev}>›</Text>
        </Pressable>
        {photosOffered || hasPhotos.data ? (
          <Pressable
            style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}
            onPress={() => router.push('/body/photos')}
            accessibilityRole="button"
          >
            <View style={styles.flex}>
              <Text style={styles.linkText}>Progress photos</Text>
              <Text style={text.caption}>Private: only you can see them.</Text>
            </View>
            <Text style={styles.chev}>›</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  dayNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { fontSize: 32, color: colors.primary, paddingHorizontal: spacing.md, lineHeight: 34 },
  dim: { color: colors.textFaint },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.sm, columnGap: spacing.md },
  cell: { width: '47%', gap: 2 },
  input: {
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontSize: 16,
  },
  inputSaved: { fontWeight: '700' },
  error: { color: colors.danger, fontSize: 13 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  pressed: { opacity: 0.6 },
  flex: { flex: 1 },
  value: { fontSize: 16, fontWeight: '600', color: colors.text, fontVariant: ['tabular-nums'], minWidth: 80, textAlign: 'right' },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  linkPressed: { backgroundColor: colors.border },
  linkText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  chev: { color: colors.textMuted, fontSize: 22, fontWeight: '700' },
});
