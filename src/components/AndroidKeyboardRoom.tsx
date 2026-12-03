import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';

/**
 * Makes room for the keyboard on Android, around the whole app.
 *
 * The app draws edge to edge on Android, and an edge-to-edge window is no
 * longer resized for the keyboard (adjustResize stops working), so the
 * keyboard would cover fields in the lower half of a screen. This pads the
 * app by however much of it the keyboard covers, which is what adjustResize
 * used to do. KeyboardAvoidingView measures the overlap itself, so on a phone
 * where the window does still shrink it adds nothing.
 *
 * iOS insets each scroll view by the keyboard instead (keyboardAware in
 * ./keyboard.ts), so there this renders its children as they are.
 */
export function AndroidKeyboardRoom({ children }: { children: React.ReactNode }) {
  if (Platform.OS !== 'android') return <>{children}</>;
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.fill}>
      {children}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
