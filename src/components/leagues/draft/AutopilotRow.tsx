import { StyleSheet, Switch, Text, View } from 'react-native';

import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

export function AutopilotRow({
  on,
  busy,
  onChange,
}: {
  on: boolean;
  busy: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.words}>
        <Text style={text.body}>Autopilot</Text>
        <Text style={text.caption}>
          Picks for you as soon as your turn comes, from your queue first. Turn it off or make a pick to take over.
        </Text>
      </View>
      <Switch
        value={on}
        onValueChange={onChange}
        disabled={busy}
        trackColor={{ true: colors.primary, false: colors.border }}
        accessibilityLabel="Autopilot"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  words: { flex: 1, gap: 2 },
});
