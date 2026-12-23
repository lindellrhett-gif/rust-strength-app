import { useMemo, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { EmptyState, LoadingView } from '@/components';
import { SharePreview } from '@/components/share/SharePreview';
import { StrengthShareCard } from '@/components/share/StrengthShareCard';
import { useStrengthScore } from '@/data/strengthScore';
import { buildStrengthCard } from '@/domain/shareCard';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/** The shareable card for the Strength Score (app/strength.tsx). */
export default function ShareStrength() {
  const { score, isLoading } = useStrengthScore();
  // Off until chosen: the score and levels alone don't give the bodyweight
  // away, the lifts beside them would (as with a run's route, the most
  // private setting by default).
  const [showLifts, setShowLifts] = useState(false);

  const card = useMemo(
    () => (score && score.bodyweight && score.lifts.length > 0 ? buildStrengthCard({ score, showLifts }) : null),
    [score, showLifts],
  );

  if (!score && isLoading) return <LoadingView label="Working out your score…" />;
  if (!score) return <EmptyState title="Couldn’t load your lifts" message="Check your connection and try again." />;
  if (!card) {
    return (
      <EmptyState
        title="Nothing to share yet"
        message={
          score.bodyweight
            ? 'Log a squat, bench press, deadlift, overhead press, pull-up or barbell row first.'
            : 'Add your bodyweight in Profile first.'
        }
      />
    );
  }

  return (
    <SharePreview
      renderCard={(ref) => <StrengthShareCard card={card} ref={ref} />}
      options={
        <View style={styles.option}>
          <View style={styles.optionText}>
            <Text style={text.body}>Show my lifts</Text>
            <Text style={text.caption}>
              Adds each lift’s estimated max and your total. Together with the score, they let someone
              work out your bodyweight. Your bodyweight itself is never on the card.
            </Text>
          </View>
          <Switch
            value={showLifts}
            onValueChange={setShowLifts}
            trackColor={{ true: colors.primary, false: colors.border }}
            accessibilityLabel="Show my lifts on the card"
          />
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  optionText: { flex: 1, gap: 2 },
});
