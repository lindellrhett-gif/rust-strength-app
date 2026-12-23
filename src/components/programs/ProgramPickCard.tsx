import { StyleSheet, Text } from 'react-native';

import { Button } from '../Button';
import { Card } from '../Card';
import { recommendedProgram } from '@/domain/programs/plan';
import type { TrainingAnswers } from '@/domain/trainingGoal';
import { colors } from '@/theme/colors';
import { text } from '@/theme/typography';

import { daysText } from './ProgramParts';

/**
 * On the plan page after the first-run questions: the program the answers
 * point to (src/domain/programs/plan.ts rankPrograms), for someone who'd
 * rather follow one than plan their own week. Free for everyone.
 */
export function ProgramPickCard({
  answers,
  onOpen,
}: {
  answers: TrainingAnswers;
  onOpen: (programId: string) => void;
}) {
  const pick = recommendedProgram(answers);
  if (!pick) return null;
  return (
    <Card title="Or follow a program">
      <Text style={styles.name}>{pick.program.name}</Text>
      <Text style={text.caption}>{daysText(pick.program)}</Text>
      <Text style={text.bodyMuted}>{pick.program.summary}</Text>
      <Text style={text.caption}>
        Its weights go up as you get the reps. You can find every program later under Profile.
      </Text>
      <Button label="See this program" variant="secondary" onPress={() => onOpen(pick.program.id)} />
    </Card>
  );
}

const styles = StyleSheet.create({
  name: { color: colors.text, fontSize: 17, fontWeight: '700' },
});
