import { getDefaultHeaderHeight } from 'expo-router/react-navigation';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';

import { SkeletonBlock, SkeletonPulse } from './Skeleton';
import { hasFeature } from '@/domain/entitlements';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/typography';

/**
 * Today's layout in grey while its data loads: the four tiles, the workout
 * card, the coach row and the body chart, at the sizes the real ones take, so
 * nothing jumps when they arrive. Keep it in step with app/(tabs)/index.tsx.
 */
export function TodaySkeleton({ label = 'Loading Today' }: { label?: string }) {
  return (
    <SkeletonPulse label={label} style={styles.today}>
      <TodayBody />
    </SkeletonPulse>
  );
}

/**
 * The whole app at launch, before the tabs exist: Today's skeleton between a
 * header and a tab bar the size of the real ones. Shown while the session and
 * then the consent are checked, so the first frames already look like the app
 * and Today's own skeleton takes over without a jump.
 */
export function StartupSkeleton({ label = 'Loading your account' }: { label?: string }) {
  const insets = useSafeAreaInsets();
  const frame = useSafeAreaFrame();
  // The height the tabs' header will take, Dynamic Island included.
  const headerHeight = getDefaultHeaderHeight(frame, false, insets.top);
  return (
    <SkeletonPulse label={label} style={styles.shell}>
      <View style={[styles.header, { paddingTop: headerHeight - HEADER_BAR, height: headerHeight }]}>
        <SkeletonBlock width={48} height={16} style={styles.headerTitle} />
        <SkeletonBlock width={20} height={20} round={radius.pill} style={styles.headerButton} />
      </View>
      <View style={styles.today}>
        <TodayBody />
      </View>
      <View style={[styles.tabBar, { paddingBottom: insets.bottom, height: TAB_BAR_HEIGHT + insets.bottom }]}>
        {TABS.map((tab) => (
          <View key={tab} style={styles.tab}>
            <SkeletonBlock width={24} height={24} round={radius.sm} />
            <SkeletonBlock width={34} height={8} round={4} />
          </View>
        ))}
      </View>
    </SkeletonPulse>
  );
}

// The iPhone bar heights React Navigation draws, before the safe area is added.
const HEADER_BAR = 44;
const TAB_BAR_HEIGHT = 49;
// One per tab in app/(tabs)/_layout.tsx.
const TABS = ['today', 'food', 'progress', 'friends', 'profile'] as const;

function TodayBody() {
  return (
    <View style={styles.content}>
      <View style={styles.tiles}>
        {TILE_WIDTHS.map((w, i) => (
          <View key={i} style={styles.tile}>
            <SkeletonBlock width={w} height={28} round={6} />
            <SkeletonBlock width="80%" height={14} round={4} />
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <SkeletonBlock height={BUTTON_LG} round={radius.md} />
        <View style={styles.grid}>
          <View style={styles.gridRow}>
            <SkeletonBlock height={BUTTON_MD} round={radius.md} style={styles.gridButton} />
            <SkeletonBlock height={BUTTON_MD} round={radius.md} style={styles.gridButton} />
          </View>
          {/* "Start a run" sits beside "Log activity" only when running is on. */}
          <View style={styles.gridRow}>
            {hasFeature('running') ? (
              <SkeletonBlock height={BUTTON_MD} round={radius.md} style={styles.gridButton} />
            ) : null}
            <SkeletonBlock height={BUTTON_MD} round={radius.md} style={styles.gridButton} />
          </View>
        </View>
      </View>

      <View style={styles.askRow}>
        <SkeletonBlock width={20} height={20} round={radius.pill} />
        <View style={styles.askMain}>
          <SkeletonBlock width="45%" height={17} round={4} />
          <SkeletonBlock width="70%" height={14} round={4} />
        </View>
      </View>

      <View style={[styles.card, styles.chartCard]}>
        <SkeletonBlock height="100%" round={radius.md} style={styles.chart} />
      </View>
    </View>
  );
}

// Uneven, like real numbers: "87%", "4,210", "1,450", "6".
const TILE_WIDTHS = ['45%', '65%', '60%', '30%'] as const;
// Button heights from src/components/Button.tsx: padding on both sides of a 16pt
// label, and the secondary buttons' 1pt border, measured in the simulator.
const BUTTON_LG = spacing.lg * 2 + 20;
const BUTTON_MD = spacing.md * 2 + 21;

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  // Nudged to where the real title and coach icon sit, measured in the simulator.
  headerTitle: { marginTop: 8 },
  headerButton: { position: 'absolute', right: spacing.lg + 6, bottom: 9 },
  today: { flex: 1, backgroundColor: colors.background },
  // The padding and gaps of Today's ScrollView.
  content: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.md },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  // A compact StatTile.
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: 6,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  grid: { gap: spacing.sm },
  gridRow: { flexDirection: 'row', gap: spacing.sm },
  gridButton: { flex: 1 },
  askRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  askMain: { flex: 1, gap: 6 },
  chartCard: { flexGrow: 1 },
  chart: { flex: 1 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
});
