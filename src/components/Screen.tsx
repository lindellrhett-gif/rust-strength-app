import type { ReactNode } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { keyboardAware } from './keyboard';
import { colors } from '@/theme/colors';
import { spacing } from '@/theme/typography';

interface ScreenProps {
  children: ReactNode;
  scroll?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
}

type Edge = NonNullable<ScreenProps['edges']>[number];

/**
 * On iOS a scroll view keeps its content clear of the home indicator by
 * itself. On Android the app draws edge to edge, under the navigation bar,
 * and nothing does that, so the screen keeps clear of it with the bottom edge.
 * The safe area only pads where the screen actually reaches the bar, so a
 * screen above the tab bar gets no extra space.
 */
function withAndroidBottom(edges: Edge[]): Edge[] {
  return Platform.OS === 'android' && !edges.includes('bottom') ? [...edges, 'bottom'] : edges;
}

export function Screen({
  children,
  scroll = false,
  contentStyle,
  edges = ['top', 'left', 'right'],
}: ScreenProps) {
  return (
    <SafeAreaView style={styles.safe} edges={withAndroidBottom(edges)}>
      {scroll ? (
        <ScrollView contentContainerStyle={[styles.content, contentStyle]} {...keyboardAware}>
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, contentStyle]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg, flexGrow: 1 },
});
