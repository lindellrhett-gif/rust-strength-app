import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { GlyphIcon } from './TrophyIcon';
import type { TrophyGlyph } from '@/domain/achievements';
import { REACTIONS, type FeedPost, type PosterTone } from '@/domain/feed';
import { outlinePath } from '@/domain/running/display';
import { photoAspect, type FeedPhoto } from '@/domain/workoutPhoto';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/typography';

/** A dark tint and its bright ink for each kind of session. */
export const POSTER_TONE: Record<PosterTone, { background: string; ink: string; glyph: TrophyGlyph }> = {
  record: { background: colors.posterRecord, ink: colors.posterRecordInk, glyph: 'crown' },
  lift: { background: colors.posterLift, ink: colors.posterLiftInk, glyph: 'deadlift' },
  run: { background: colors.posterRun, ink: colors.posterRunInk, glyph: 'shoe' },
  activity: { background: colors.posterActivity, ink: colors.posterActivityInk, glyph: 'bolt' },
};

/** The poster is a fixed shape, so its words can't grow as far as elsewhere. */
export const POSTER_TEXT_SCALE = 1.3;

const DOUBLE_TAP_MS = 300;
/** The poster's own shape, width over height. A wider photo is cropped to it, so the words still fit. */
const POSTER_ASPECT = 1.45;
const ROUTE_SHARE = 0.62;

const FIRE = REACTIONS.find((r) => r.id === 'fire')!;

/**
 * The big graphic at the heart of a post, made from the session's own summary.
 * Nothing here goes beyond what friends could already see, and a shared run's
 * outline has already been trimmed on the server.
 *
 * With a workout photo (0055) the photo is the poster's background, in its
 * own shape (photoAspect), and the words sit on it on dark backings, over a
 * dark fade at the top and bottom, so they stay readable on a bright photo.
 *
 * Double-tapping it reacts, when `onDoubleTap` is given. VoiceOver users have
 * the reaction buttons under it, since a double tap there means something else.
 *
 * A lifting session's exercises sit as chips down the right-hand side, with
 * the numbers kept to the left half. The chips are a dark wash over whatever
 * is behind them, so they also read over a photo.
 */
export function PostPoster({
  post,
  onDoubleTap,
  photo,
  photoLabel,
}: {
  post: FeedPost;
  onDoubleTap?: () => void;
  /** The workout's photo, already cleared to show here (FeedCard). */
  photo?: FeedPhoto | null;
  /** What the photo is, for screen readers: "Sam's workout photo". */
  photoLabel?: string;
}) {
  const { tone, eyebrow, title, hero, details } = post.poster;
  const { background, ink, glyph } = POSTER_TONE[tone];

  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setBox((was) => (was?.width === width && was.height === height ? was : { width, height }));
  };

  const route =
    post.route && box ? outlinePath(post.route, box.width, box.height * ROUTE_SHARE, 24) : null;

  // Unique per poster: on web every card's gradient shares one page.
  const fadeId = `photoFade-${post.key.replace(/[^A-Za-z0-9_-]/g, '')}`;

  const lastTap = useRef(0);
  const [burst] = useState(() => new Animated.Value(0));
  const onPress = () => {
    if (!onDoubleTap) return;
    const now = Date.now();
    if (now - lastTap.current > DOUBLE_TAP_MS) {
      lastTap.current = now;
      return;
    }
    lastTap.current = 0;
    onDoubleTap();
    burst.setValue(0);
    Animated.timing(burst, { toValue: 1, duration: 650, useNativeDriver: true }).start();
  };

  // A run's route takes the width; only sessions without one carry chips.
  const chips = route ? [] : post.exercises;
  const more = route ? 0 : post.moreExercises;
  const half = chips.length > 0 ? styles.leftHalf : null;

  const label = [
    photo ? photoLabel : null,
    eyebrow,
    title,
    hero,
    ...details,
    chips.length > 0 ? `${chips.join(', ')}${more > 0 ? ` and ${more} more` : ''}` : null,
    route ? 'with the outline of the route' : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Pressable
      onPress={onPress}
      onLayout={onLayout}
      style={[
        styles.poster,
        { backgroundColor: background },
        photo ? { aspectRatio: Math.min(POSTER_ASPECT, photoAspect(photo.width, photo.height)) } : null,
      ]}
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      {photo ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Image
            // Links change each time the feed loads; the file's path doesn't.
            source={{ uri: photo.url, cacheKey: photo.path }}
            recyclingKey={post.key}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={150}
            accessible={false}
          />
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id={fadeId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#000" stopOpacity={0.55} />
                <Stop offset="0.28" stopColor="#000" stopOpacity={0} />
                <Stop offset="0.45" stopColor="#000" stopOpacity={0} />
                <Stop offset="1" stopColor="#000" stopOpacity={0.8} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${fadeId})`} />
          </Svg>
        </View>
      ) : null}

      {route ? (
        <View style={styles.route} pointerEvents="none">
          <Svg width={box!.width} height={box!.height * ROUTE_SHARE}>
            <Path
              d={route}
              stroke={ink}
              strokeWidth={4}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </View>
      ) : chips.length > 0 ? (
        // On a photo the chips sit low, over the fade, leaving its middle clear.
        <View style={[styles.chips, photo && styles.chipsLow]} pointerEvents="none">
          {chips.map((name, i) => (
            <View key={`${i}-${name}`} style={[styles.chip, { borderColor: `${ink}59` }]}>
              <Text style={styles.chipText} numberOfLines={1} maxFontSizeMultiplier={POSTER_TEXT_SCALE}>
                {name}
              </Text>
            </View>
          ))}
          {more > 0 ? (
            <View style={[styles.chip, { borderColor: `${ink}59` }]}>
              <Text style={[styles.chipText, { color: ink }]} numberOfLines={1} maxFontSizeMultiplier={POSTER_TEXT_SCALE}>
                +{more} more
              </Text>
            </View>
          ) : null}
        </View>
      ) : photo ? null : (
        <View style={styles.watermark} pointerEvents="none">
          <GlyphIcon glyph={glyph} color={`${ink}40`} size={72} />
        </View>
      )}

      <View style={[styles.top, half, photo && eyebrow ? styles.hugText : null]}>
        {photo && eyebrow ? <View style={styles.backing} pointerEvents="none" /> : null}
        {eyebrow ? (
          <>
            {tone === 'record' ? <Ionicons name="trophy" size={16} color={ink} style={photo ? styles.onPhoto : undefined} /> : null}
            <Text style={[styles.eyebrow, { color: ink }, photo && styles.onPhoto]} numberOfLines={1} maxFontSizeMultiplier={POSTER_TEXT_SCALE}>
              {eyebrow}
            </Text>
          </>
        ) : null}
      </View>

      <View style={[styles.bottom, half, photo ? styles.hugText : null]}>
        {photo ? <View style={styles.backing} pointerEvents="none" /> : null}
        <Text style={[styles.title, photo && styles.onPhoto]} numberOfLines={1} maxFontSizeMultiplier={POSTER_TEXT_SCALE}>
          {title}
        </Text>
        <Text
          style={[styles.hero, { color: ink }, photo && styles.onPhoto]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          maxFontSizeMultiplier={POSTER_TEXT_SCALE}
        >
          {hero}
        </Text>
        {details.length > 0 ? (
          <View style={styles.details}>
            {details.map((d) => (
              <Text key={d} style={[styles.detail, photo && styles.onPhoto]} numberOfLines={1} maxFontSizeMultiplier={POSTER_TEXT_SCALE}>
                {d}
              </Text>
            ))}
          </View>
        ) : null}
      </View>

      <Animated.View
        pointerEvents="none"
        style={[
          styles.burst,
          {
            opacity: burst.interpolate({ inputRange: [0, 0.15, 0.7, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { scale: burst.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.5, 1.15, 1] }) },
            ],
          },
        ]}
      >
        <GlyphIcon glyph={FIRE.glyph} color={FIRE.color} size={96} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  poster: {
    width: '100%',
    aspectRatio: POSTER_ASPECT,
    padding: spacing.lg,
    justifyContent: 'space-between',
    overflow: 'hidden',
    borderRadius: radius.md,
  },
  route: { position: 'absolute', top: 0, left: 0, right: 0 },
  watermark: { position: 'absolute', top: spacing.lg, right: spacing.lg },
  // The chips take the right of the poster, the words and numbers the left.
  leftHalf: { maxWidth: '52%' },
  chips: {
    position: 'absolute',
    top: spacing.lg,
    right: spacing.lg,
    bottom: spacing.lg,
    maxWidth: '46%',
    justifyContent: 'center',
    alignItems: 'flex-end',
    gap: 6,
  },
  // Drawn above the words' backings, which can reach under a long chip.
  chipsLow: { justifyContent: 'flex-end', zIndex: 1 },
  chip: {
    maxWidth: '100%',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(11, 13, 16, 0.55)',
  },
  chipText: { color: colors.posterTitle, fontSize: 12, fontWeight: '600' },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 20 },
  eyebrow: { fontSize: 15, fontWeight: '800', flexShrink: 1 },
  bottom: { gap: 2 },
  title: { color: colors.posterTitle, fontSize: 16, fontWeight: '700' },
  hero: { fontSize: 42, fontWeight: '800', lineHeight: 48 },
  details: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, marginTop: 2 },
  detail: { color: colors.posterTitle, fontSize: 13, fontWeight: '600' },
  // On a photo each block of words has its own dark backing, so it stays
  // readable wherever it lands on the photo, whatever the poster's height
  // or the text size. The block hugs its words and the backing reaches out
  // into the poster's padding, so the words keep all the width they had.
  hugText: { alignSelf: 'flex-start' },
  backing: {
    position: 'absolute',
    top: -spacing.xs,
    bottom: -spacing.xs,
    left: -spacing.sm,
    right: -spacing.sm,
    backgroundColor: 'rgba(11, 13, 16, 0.6)',
    borderRadius: radius.sm,
  },
  // A soft shadow under words on a photo, for the bright patches the fade misses.
  onPhoto: {
    textShadowColor: 'rgba(0, 0, 0, 0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  burst: {
    ...StyleSheet.absoluteFill,
    zIndex: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
