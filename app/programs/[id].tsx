import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, EmptyState, LoadingView } from '@/components';
import { daysText, SessionItems, SessionOutline } from '@/components/programs/ProgramParts';
import { useProfile } from '@/data/profile';
import { useProgram } from '@/data/programs';
import { programById } from '@/domain/programs/library';
import { weekView } from '@/domain/programs/plan';
import { weekdayShort } from '@/domain/reminders';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/**
 * One program: what it is, how its weights move, and its week. For the one
 * followed, the week shows the days chosen, what's done and what's next,
 * with today's weights; for another, each workout's exercises.
 */
export default function ProgramDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const profile = useProfile();
  const followed = useProgram();
  const program = programById(id);

  if (followed.isLoading) return <LoadingView />;
  if (!program) return <EmptyState title="Program not found" message="It may be from a newer version of the app." />;

  const unit = profile.data?.unit ?? 'lb';
  const mine = followed.state && followed.program?.id === program.id ? followed.state : null;
  const switching = followed.state != null && mine == null;

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: program.name }} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.head}>
          <Text style={text.title}>{program.name}</Text>
          <Text style={text.caption}>
            {daysText(program)} · about {program.weeks} weeks, then it keeps going
          </Text>
        </View>
        {program.about.map((p) => (
          <Text key={p} style={text.body}>
            {p}
          </Text>
        ))}

        <Card title="How the weights move">
          <Text style={text.bodyMuted}>{program.progressionNote}</Text>
          {program.wave ? (
            <View style={styles.wave}>
              {program.wave.map((w) => (
                <View key={w.label} style={styles.waveRow}>
                  <Text style={text.body}>{w.label}</Text>
                  <Text style={styles.detail}>
                    {w.sets}×{w.reps} at {Math.round(w.pct * 1000) / 10}%
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </Card>

        {mine ? (
          weekView(program, mine).map((d, i) => (
            <Card key={i} title={`${d.day != null ? weekdayShort(d.day) : `Day ${i + 1}`} · ${d.plan.session.name}`}>
              <Text style={[styles.dayState, d.next && styles.dayNext]}>
                {d.done ? 'Done' : d.next ? `Next · week ${d.plan.week}` : `Week ${d.plan.week}`}
                {d.plan.waveWeek ? ` · ${d.plan.waveWeek.label.toLowerCase()} of the wave` : ''}
              </Text>
              <SessionItems items={d.plan.items} unit={unit} />
            </Card>
          ))
        ) : (
          program.sessions.map((s, i) => (
            <Card key={s.key} title={s.name}>
              <SessionOutline program={program} sessionIndex={i} />
            </Card>
          ))
        )}
        {mine ? (
          <Text style={text.caption}>
            Weights for later sessions show as they stand today. Each one moves on when you finish a session.
          </Text>
        ) : null}
      </ScrollView>
      {mine ? null : (
        <View style={styles.footer}>
          <Button
            label={switching ? 'Switch to this program' : 'Start this program'}
            size="lg"
            onPress={() => router.push({ pathname: '/programs/start', params: { id: program.id } })}
          />
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md },
  head: { gap: spacing.xs },
  wave: { gap: spacing.xs, marginTop: spacing.sm },
  waveRow: { flexDirection: 'row', justifyContent: 'space-between' },
  detail: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
  dayState: { ...text.caption, marginBottom: spacing.xs },
  dayNext: { color: colors.primary, fontWeight: '700' },
  footer: { padding: spacing.lg, borderTopWidth: 1, borderTopColor: colors.border },
});
