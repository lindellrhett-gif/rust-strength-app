import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card } from '@/components';
import { useAdaptiveCheckin, useAnswerCheckin } from '@/data/calorieCheckins';
import { checkinRecord, type CheckinDecision } from '@/domain/nutrition/adaptive';
import { energyUnitLabel, formatEnergy } from '@/domain/nutrition/diary';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/**
 * The weekly check-in on the food diary, for someone with adaptive goals on:
 * what the last four weeks say they burn, and a suggested goal to accept or
 * not. Shows from their check-in day until they answer, that week. Their
 * goal never changes unless they tap to accept.
 */
export function CheckinCard({ energyUnit }: { energyUnit: 'kcal' | 'kj' }) {
  const router = useRouter();
  const checkin = useAdaptiveCheckin();
  const answer = useAnswerCheckin();
  // Answered here: gone at once, whatever the refetch is doing, so it can't be answered twice.
  const [answeredOn, setAnsweredOn] = useState<string | null>(null);
  if (!checkin.ready || !checkin.due || !checkin.result || answeredOn === checkin.today) return null;

  const r = checkin.result;
  const energy = (kcal: number) => `${formatEnergy(kcal, energyUnit)} ${energyUnitLabel(energyUnit)}`;
  const respond = (decision: CheckinDecision) =>
    answer.mutate(
      { record: checkinRecord(r, decision, checkin.today, checkin.lines), goal: decision === 'accepted' ? r.goal : null },
      {
        onSuccess: () => setAnsweredOn(checkin.today),
        onError: (e) =>
          Alert.alert('Couldn’t save your answer', e instanceof Error ? e.message : 'Check your connection and try again.'),
      },
    );

  const suggestion = r.status === 'suggestion' && r.suggestedKcal != null;
  const change = suggestion && !r.unchanged;

  return (
    <Card title="Weekly check-in">
      <View style={styles.lines} accessible>
        {checkin.lines.map((line, i) => (
          <Text key={i} style={i === checkin.lines.length - 1 && suggestion ? text.body : text.bodyMuted}>
            {line}
          </Text>
        ))}
        {suggestion && r.unchanged ? (
          <Text style={text.body}>That’s your goal already, so nothing changes this week.</Text>
        ) : null}
      </View>
      {change ? (
        <View style={styles.buttons}>
          <Button
            label={`Use ${energy(r.suggestedKcal!)}`}
            onPress={() => respond('accepted')}
            loading={answer.isPending && answer.variables?.record.decision === 'accepted'}
            disabled={answer.isPending}
          />
          <Button
            label={r.currentKcal != null ? `Keep ${energy(r.currentKcal)}` : 'Not now'}
            variant="secondary"
            onPress={() => respond('kept')}
            disabled={answer.isPending}
          />
        </View>
      ) : (
        <Button label="Got it" variant="secondary" onPress={() => respond('kept')} loading={answer.isPending} />
      )}
      <View style={styles.footer}>
        <Text style={[text.caption, styles.flex]}>An estimate from your own logs, not a measurement or medical advice.</Text>
        <Pressable onPress={() => router.push('/nutrition/adaptive')} hitSlop={8} accessibilityRole="button">
          <Text style={styles.link}>Details</Text>
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  lines: { gap: spacing.xs },
  buttons: { gap: spacing.sm },
  footer: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1 },
  link: { color: colors.primary, fontWeight: '700' },
});
