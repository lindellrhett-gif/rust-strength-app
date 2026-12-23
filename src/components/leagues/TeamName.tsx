import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';

import { colors } from '@/theme/colors';
import { text } from '@/theme/typography';

/**
 * A team's name, with "you" after your own so it can be found without relying
 * on colour. "Former member" and "League average" are plain names too.
 */
export function TeamName({
  name,
  isMe = false,
  numberOfLines = 2,
  style,
}: {
  name: string;
  isMe?: boolean;
  numberOfLines?: number;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <Text style={[text.body, styles.name, isMe && styles.mine, style]} numberOfLines={numberOfLines}>
      {name}
      {isMe ? <Text style={styles.you}> (you)</Text> : null}
    </Text>
  );
}

const styles = StyleSheet.create({
  name: { flexShrink: 1 },
  mine: { fontWeight: '700' },
  you: { color: colors.textMuted, fontWeight: '400' },
});
