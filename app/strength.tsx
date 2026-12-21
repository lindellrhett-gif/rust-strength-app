import { useRouter } from 'expo-router';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, LoadingView } from '@/components';
import { Chips } from '@/components/nutrition/Chips';
import { LEVEL_COLOR, liftBadge } from '@/components/progress/StrengthScoreCard';
import { SettingGroup, SettingRow } from '@/components/SettingRow';
import { useStrengthScore } from '@/data/strengthScore';
import {
  FAMILY_LABEL,
  LEVEL_LABEL,
  LIFT_FAMILIES,
  LEVELS,
  blockerMessage,
  explainScore,
  formatMultiple,
  formatScore,
  levelThresholds,
  liftFamilyOf,
  scoreLabel,
  wasLeftOut,
  type TableChoice,
} from '@/domain/strengthScore';
import { trimWeight } from '@/lib/format';
import { usePullToRefresh } from '@/lib/pullRefresh';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

const TABLE_OPTIONS: { key: TableChoice; label: string }[] = [
  { key: 'men', label: 'Men’s' },
  { key: 'women', label: 'Women’s' },
  { key: 'none', label: 'Leave out' },
];

/** Typo sets listed at most per lift; the count says how many more. */
const EXCLUDED_SHOWN = 3;

/**
 * The Strength Score in full (src/domain/strengthScore.ts): the number, the
 * DOTS table choice, each main lift's best and level, any set left out as a
 * typo, and how it was all worked out. Opened from Progress.
 */
export default function Strength() {
  const router = useRouter();
  const { score, isLoading, choice, choiceLoaded, setChoice, refetch } = useStrengthScore();
  const pull = usePullToRefresh(refetch);

  if (!score) {
    if (isLoading) return <LoadingView label="Working out your score…" />;
    return (
      <View style={styles.empty}>
        <Text style={text.bodyMuted}>Couldn’t load your lifts. Check your connection and try again.</Text>
        <Button label="Try again" variant="secondary" onPress={() => void refetch()} />
      </View>
    );
  }

  const { unit } = score;
  const value = score.score;
  const { excluded } = score;
  // Per lift, the ones left with no best first: their sets are what to fix.
  const excludedByLift = LIFT_FAMILIES.map((family) => ({
    family,
    sets: excluded.filter((s) => liftFamilyOf(s.exerciseName) === family),
  }))
    .filter((g) => g.sets.length > 0)
    .sort((a, b) => Number(wasLeftOut(score, b.family)) - Number(wasLeftOut(score, a.family)));
  const canShare = score.bodyweight != null && score.lifts.length > 0;

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl tintColor={colors.textMuted} refreshing={pull.refreshing} onRefresh={pull.onRefresh} />
        }
      >
        {/* Grouped for VoiceOver only with a score: the blocker's button must stay reachable. */}
        <View
          style={styles.hero}
          accessible={value != null}
          accessibilityLabel={value ? `${formatScore(value)} ${scoreLabel(value)}` : undefined}
        >
          {value ? (
            <>
              <Text style={styles.heroValue}>{formatScore(value)}</Text>
              <Text style={text.bodyMuted}>{scoreLabel(value)}</Text>
            </>
          ) : (
            <Text style={[text.body, styles.center]}>{blockerMessage(score)}</Text>
          )}
          {score.blocker === 'bodyweight' ? (
            <Button label="Open Profile" variant="secondary" onPress={() => router.push('/profile')} />
          ) : null}
        </View>

        {choiceLoaded ? (
          <Card title="DOTS table">
            <Chips
              options={TABLE_OPTIONS}
              selected={choice}
              onSelect={setChoice}
              accessibilityLabel="DOTS table for your score"
            />
            <Text style={text.caption}>
              DOTS, the formula the score uses, has one table for men and one for women. Your choice
              stays on this phone: it isn’t sent to Rust Strength or shown on the card. Left out, the
              score is your total divided by your bodyweight, and lifts show bodyweight multiples
              without levels.
            </Text>
          </Card>
        ) : null}

        <SettingGroup
          title="Your lifts"
          help={{
            title: 'Your lifts',
            body: [
              'Each lift is your best estimated one-rep max, from all your history, imported workouts included. Only barbell versions count, and pull-ups count your bodyweight plus anything added.',
              'Levels are rough guides from bodyweight multiples, not a standard or a test result. Build, age, how long you have trained and technique all matter more.',
            ],
          }}
        >
          {LIFT_FAMILIES.map((family) => {
            const lift = score.lifts.find((l) => l.family === family);
            if (!lift) {
              return (
                <SettingRow
                  key={family}
                  label={FAMILY_LABEL[family]}
                  value={wasLeftOut(score, family) ? 'Left out, see below' : 'Not logged yet'}
                />
              );
            }
            const badge = liftBadge(lift);
            return (
              <SettingRow
                key={family}
                label={FAMILY_LABEL[family]}
                value={[
                  `${trimWeight(lift.e1rm)} ${unit}`,
                  lift.level && lift.multiple != null ? formatMultiple(lift.multiple) : null,
                  badge?.label ?? null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                onPress={() => router.push(`/exercise/${lift.set.exerciseId}`)}
              />
            );
          })}
        </SettingGroup>

        {score.lifts.some((l) => l.level?.next) ? (
          <View style={styles.lines}>
            {score.lifts.map((l) =>
              l.level?.next && score.bodyweight ? (
                <Text key={l.family} style={text.caption}>
                  {FAMILY_LABEL[l.family]}: <Text style={{ color: LEVEL_COLOR[l.level.next.level] }}>
                    {LEVEL_LABEL[l.level.next.level]}
                  </Text>{' '}
                  from {formatMultiple(l.level.next.multiple)} bodyweight
                </Text>
              ) : null,
            )}
          </View>
        ) : null}

        {excluded.length > 0 ? (
          <SettingGroup
            title="Left out as likely typos"
            footer="A set far above everything else you’ve logged for a lift, or beyond any lift on record for your bodyweight, isn’t counted. Fix or delete it in its workout and it’s checked again."
          >
            {excludedByLift.flatMap(({ family, sets }) => [
              ...sets.slice(0, EXCLUDED_SHOWN).map((s) => (
                <SettingRow
                  key={s.id}
                  label={`${s.exerciseName}, ${new Date(s.performedAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}`}
                  value={`${trimWeight(s.weight)} × ${s.reps}`}
                  onPress={() => router.push(`/workout/${s.workoutId}`)}
                />
              )),
              sets.length > EXCLUDED_SHOWN ? (
                <SettingRow
                  key={`${family}-more`}
                  label={`And ${sets.length - EXCLUDED_SHOWN} more ${FAMILY_LABEL[family].toLowerCase()} sets`}
                />
              ) : null,
            ])}
          </SettingGroup>
        ) : null}

        <Card title="How it’s worked out">
          {explainScore(score).map((line) => (
            <Text key={line} style={text.body}>
              {line}
            </Text>
          ))}
        </Card>

        {score.table && score.bodyweight ? (
          <Card title="Rough guides">
            <Text style={text.caption}>
              Where each level starts, as a multiple of your bodyweight. Round numbers in line with
              common gym rules of thumb, {score.table === 'women' ? 'scaled for the women’s table by DOTS, ' : ''}
              not a published standard.
            </Text>
            {LIFT_FAMILIES.map((family) => {
              const thresholds = levelThresholds(family, score.table!, score.bodyweight!.kg);
              return (
                <Text key={family} style={text.caption}>
                  <Text style={styles.guideLift}>{FAMILY_LABEL[family]}</Text>
                  {'  '}
                  {thresholds.map((t, i) => `${LEVEL_LABEL[LEVELS[i + 1]]} ${formatMultiple(t)}`).join(' · ')}
                </Text>
              );
            })}
          </Card>
        ) : null}

        <Button
          label="Share Strength Score card"
          size="lg"
          onPress={() => router.push('/share/strength')}
          disabled={!canShare}
        />
        {!canShare ? (
          <Text style={[text.caption, styles.center]}>Add your bodyweight to make a card.</Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, gap: spacing.md },
  hero: {
    alignItems: 'center',
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: spacing.xs,
  },
  heroValue: { ...text.hero, fontSize: 48, fontVariant: ['tabular-nums'] },
  center: { textAlign: 'center' },
  lines: { gap: 2, paddingHorizontal: spacing.xs },
  guideLift: { color: colors.text, fontWeight: '700' },
});
