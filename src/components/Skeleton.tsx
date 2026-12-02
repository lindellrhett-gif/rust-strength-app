import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { colors } from '@/theme/colors';
import { radius } from '@/theme/typography';

/** One full breath of the pulse, dim and back, in milliseconds. */
const PULSE_MS = 1600;
/** How far the pulse dims the blocks. */
const PULSE_LOW = 0.45;

/**
 * One pulse for every skeleton on screen. Launch hands from one skeleton to
 * the next (the session check, the consent check, then Today), and a pulse
 * per skeleton would restart at full brightness on each hand-off and flicker.
 * The shared one carries on from wherever it was.
 */
const pulse = new Animated.Value(1);
let pulseUsers = 0;
let pulseLoop: Animated.CompositeAnimation | null = null;

function holdPulse(): () => void {
  pulseUsers += 1;
  if (!pulseLoop) {
    const half = PULSE_MS / 2;
    pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: PULSE_LOW, duration: half, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: half, useNativeDriver: true }),
      ]),
    );
    pulseLoop.start();
  }
  return () => {
    pulseUsers -= 1;
    // Stopped a frame later: a hand-off unmounts one skeleton just before the
    // next one mounts, and stopping in between would restart the breath.
    setTimeout(() => {
      if (pulseUsers > 0 || !pulseLoop) return;
      pulseLoop.stop();
      pulseLoop = null;
      pulse.setValue(1);
    }, 0);
  };
}

/** Whether the blocks inside a SkeletonPulse should breathe. */
const PulseOn = createContext(false);

/**
 * Wraps a loading layout. The cards and bars inside stay put and only the
 * blocks breathe, all on one native animation however many there are. With
 * Reduce Motion on, the blocks hold still.
 */
export function SkeletonPulse({
  children,
  label = 'Loading',
  style,
}: {
  children: ReactNode;
  /** Read by VoiceOver in place of the blocks, which say nothing on their own. */
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const reduceMotion = useReduceMotion();
  const on = reduceMotion === false;

  useEffect(() => {
    if (!on) return;
    return holdPulse();
  }, [on]);

  return (
    <View
      style={style}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
    >
      <PulseOn.Provider value={on}>{children}</PulseOn.Provider>
    </View>
  );
}

/** A placeholder for one piece of content: a line of text, a number, a button. */
export function SkeletonBlock({
  width = '100%',
  height = 14,
  round = radius.sm,
  style,
}: {
  width?: DimensionValue;
  height?: DimensionValue;
  round?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const on = useContext(PulseOn);
  return (
    <Animated.View
      style={[styles.block, { width, height, borderRadius: round }, style, on ? { opacity: pulse } : null]}
    />
  );
}

/**
 * Whether Reduce Motion is on. Undefined until the phone first answers, and
 * the pulse waits for that so it never starts and then snaps still. The last
 * answer is kept, so the next skeleton in a hand-off starts from it rather
 * than from nothing.
 */
let knownReduceMotion: boolean | undefined;

function useReduceMotion(): boolean | undefined {
  const [reduce, setReduce] = useState(knownReduceMotion);
  useEffect(() => {
    let live = true;
    const update = (on: boolean) => {
      knownReduceMotion = on;
      if (live) setReduce(on);
    };
    // Asked every time: the setting can change while no skeleton is listening.
    AccessibilityInfo.isReduceMotionEnabled()
      .then(update)
      .catch(() => update(knownReduceMotion ?? false));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', update);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

const styles = StyleSheet.create({
  // Raised against the card it sits on, so it reads as "something goes here".
  block: { backgroundColor: colors.surfaceRaised },
});
