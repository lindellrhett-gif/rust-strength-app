import { useEffect, useRef } from 'react';
import { Modal, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/theme/colors';

interface ModalScreenProps {
  visible: boolean;
  onRequestClose: () => void;
  animationType?: 'none' | 'slide' | 'fade';
  onShow?: () => void;
  /**
   * After the modal has finished closing. React Native reports this on iOS
   * only; on Android it is called once the close animation has had time to
   * finish.
   */
  onDismiss?: () => void;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * A full-screen modal that keeps its content clear of the notch, the Dynamic
 * Island and the home indicator.
 *
 * Uses `useSafeAreaInsets` and real padding rather than putting a `SafeAreaView`
 * inside the modal. `SafeAreaView` is a *native* view in this library, and a
 * React Native `Modal` is its own native window, so a safe-area view inside one
 * does not reliably pick up the device insets — which is exactly how a title
 * ends up underneath the clock. The hook reads the insets the root provider
 * already measured, and React context reaches into the modal even though the
 * native hierarchy does not.
 *
 * `statusBarTranslucent` and `navigationBarTranslucent` make Android draw
 * under the status and navigation bars too, so the same padding is correct on
 * both platforms instead of double-counting on one.
 */
export function ModalScreen({
  visible,
  onRequestClose,
  animationType = 'slide',
  onShow,
  onDismiss,
  style,
  children,
}: ModalScreenProps) {
  const insets = useSafeAreaInsets();
  useAndroidDismiss(visible, animationType, onDismiss);

  return (
    <Modal
      visible={visible}
      animationType={animationType}
      onRequestClose={onRequestClose}
      onShow={onShow}
      onDismiss={onDismiss}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View
        style={[
          styles.root,
          {
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
            paddingLeft: insets.left,
            paddingRight: insets.right,
          },
          style,
        ]}
      >
        {children}
      </View>
    </Modal>
  );
}

/** About how long Android's slide or fade out takes. */
const ANDROID_CLOSE_MS = { none: 0, fade: 250, slide: 350 } as const;

/**
 * Android never calls Modal's onDismiss, so a caller waiting for the modal to
 * go (the Pro sheet, before RevenueCat's Customer Center opens) would wait
 * for its fallback. This calls it after the close animation instead.
 */
function useAndroidDismiss(
  visible: boolean,
  animationType: 'none' | 'slide' | 'fade',
  onDismiss: (() => void) | undefined,
): void {
  const latest = useRef(onDismiss);
  const wasVisible = useRef(visible);
  useEffect(() => {
    latest.current = onDismiss;
  });
  useEffect(() => {
    const closed = wasVisible.current && !visible;
    wasVisible.current = visible;
    if (Platform.OS !== 'android' || !closed) return undefined;
    const timer = setTimeout(() => latest.current?.(), ANDROID_CLOSE_MS[animationType]);
    return () => clearTimeout(timer);
  }, [visible, animationType]);
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
});
