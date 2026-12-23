import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, LoadingView } from '@/components';
import { Chips } from '@/components/nutrition/Chips';
import {
  forgetLocalPhoto,
  useAddProgressPhoto,
  useDeleteProgressPhoto,
  usePhotoAdultAnswer,
  useProgressPhotos,
} from '@/data/body';
import { useAccess, useShowPaywall } from '@/data/subscription';
import type { PickedPhoto } from '@/data/workoutPhotos';
import {
  POSES,
  daysWithPose,
  defaultComparison,
  photoDays,
  photoFor,
  type Pose,
  type ProgressPhoto,
} from '@/domain/bodyMeasurements';
import { hasFeature } from '@/domain/entitlements';
import { dayLabel } from '@/domain/nutrition/diary';
import { promoFeatures, proPitch } from '@/domain/proPromo';
import { shortDate } from '@/domain/progress';
import { addDays } from '@/domain/stats';
import { PRO_FEATURE_LIST } from '@/domain/subscription';
import { todayLocal } from '@/lib/dates';
import { usePhotosOfferedHere } from '@/lib/photosHere';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

type Source = 'camera' | 'library';

/** Camera or the system photo picker, which needs no access to Photos. */
async function pickPhoto(source: Source): Promise<PickedPhoto | null> {
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false };
  if (source === 'camera') {
    const current = await ImagePicker.getCameraPermissionsAsync();
    const granted =
      current.granted || (current.canAskAgain && (await ImagePicker.requestCameraPermissionsAsync()).granted);
    if (!granted) {
      Alert.alert(
        'Camera is off for Rust Strength',
        'Turn on the camera in Settings to take a photo, or choose one from your library instead.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open Settings', onPress: () => void Linking.openSettings() },
        ],
        { cancelable: true },
      );
      return null;
    }
  }
  const result =
    source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? null : result.assets[0];
  return asset ? { uri: asset.uri, width: asset.width, height: asset.height } : null;
}

const POSE_OPTIONS = POSES.map((p) => ({ key: p.pose, label: p.label }));
const poseLabel = (pose: Pose) => POSES.find((p) => p.pose === pose)?.label ?? pose;

/** A photo, kept in memory only: body photos aren't written to the phone's image cache. */
function Photo({ photo, style, label }: { photo: ProgressPhoto; style: object; label: string }) {
  if (!photo.url) {
    return (
      <View style={[style, styles.missing]}>
        <Text style={text.caption}>Couldn’t load</Text>
      </View>
    );
  }
  return (
    <Image
      source={{ uri: photo.url, cacheKey: photo.path }}
      cachePolicy="memory"
      style={style}
      contentFit="cover"
      transition={150}
      accessibilityLabel={label}
    />
  );
}

/**
 * Private progress photos: front, side and back, by day, and two days side
 * by side. Only you ever see them (0065): never on the feed, never shown to
 * friends, never sent to the coach.
 */
export default function ProgressPhotosScreen() {
  const today = todayLocal();
  const photos = useProgressPhotos();
  const add = useAddProgressPhoto();
  const del = useDeleteProgressPhoto();
  const askAdult = usePhotoAdultAnswer();
  const offered = usePhotosOfferedHere();
  const access = useAccess();
  const pro = hasFeature('photos', access);
  const paywall = useShowPaywall();
  const [day, setDay] = useState(today);
  const [pose, setPose] = useState<Pose>('front');
  const [comparePose, setComparePose] = useState<Pose | null>(null);
  const [before, setBefore] = useState<string | null>(null);
  const [after, setAfter] = useState<string | null>(null);

  if (photos.isLoading) return <LoadingView />;
  const list = photos.data ?? [];
  const existing = photoFor(list, day, pose);

  const upgrade = () =>
    new Promise<boolean>((resolve) =>
      Alert.alert(
        'Progress photos are part of Pro',
        `Adding private progress photos needs Pro. ${proPitch(promoFeatures(PRO_FEATURE_LIST, offered))} Photos you’ve already added stay yours to see and delete.`,
        [
          { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
          {
            text: 'See Pro',
            onPress: () =>
              paywall.mutate(undefined, {
                onSuccess: (outcome) => resolve(outcome === 'purchased' || outcome === 'restored' || outcome === 'not-needed'),
                onError: () => resolve(false),
              }),
          },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      ),
    );

  const choose = async (source: Source) => {
    let picked: PickedPhoto | null = null;
    try {
      picked = await pickPhoto(source);
      if (!picked) return;
      await add.mutateAsync({ takenOn: day, pose, photo: picked });
    } catch (e) {
      Alert.alert('Couldn’t add the photo', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      // The camera's shot, or the picker's copy, in the app's own folders.
      forgetLocalPhoto(picked?.uri);
    }
  };

  const start = async () => {
    try {
      if (!pro && !(await upgrade())) return;
      if (!(await askAdult())) return;
      Alert.alert(
        existing ? `Replace the ${poseLabel(pose).toLowerCase()} photo?` : `${poseLabel(pose)} photo`,
        `For ${dayLabel(day, today)}. Only you can see it.`,
        [
          { text: 'Take photo', onPress: () => void choose('camera') },
          { text: 'Choose from library', onPress: () => void choose('library') },
          { text: 'Cancel', style: 'cancel' },
        ],
        { cancelable: true },
      );
    } catch (e) {
      Alert.alert('Couldn’t add the photo', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  const confirmDelete = (photo: ProgressPhoto) =>
    Alert.alert(
      `Delete the ${poseLabel(photo.pose).toLowerCase()} photo for ${dayLabel(photo.takenOn, today)}?`,
      'It’s deleted from your account for good.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            del.mutate(photo, {
              onError: (e) => Alert.alert('Couldn’t delete the photo', e instanceof Error ? e.message : 'Please try again.'),
            }),
        },
      ],
      { cancelable: true },
    );

  // Compare: the first pose with two days, unless one was picked.
  const comparable = POSES.filter((p) => daysWithPose(list, p.pose).length >= 2).map((p) => p.pose);
  const cPose = comparePose && comparable.includes(comparePose) ? comparePose : (comparable[0] ?? null);
  const cDays = cPose ? daysWithPose(list, cPose) : [];
  const fallback = cPose ? defaultComparison(list, cPose) : null;
  const beforeDay = before && cDays.includes(before) ? before : fallback?.before;
  const afterDay = after && cDays.includes(after) ? after : fallback?.after;
  const beforePhoto = cPose && beforeDay ? photoFor(list, beforeDay, cPose) : null;
  const afterPhoto = cPose && afterDay ? photoFor(list, afterDay, cPose) : null;
  const dayOptions = cDays
    .slice()
    .reverse()
    .map((d) => ({ key: d, label: shortDate(d) }));

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={text.bodyMuted}>
          Only you can see these. They’re never on the feed, never shown to friends and never sent to the coach.
        </Text>

        {offered ? (
          <Card title="Add a photo">
            <View style={styles.dayNav}>
              <Pressable onPress={() => setDay(addDays(day, -1))} hitSlop={12} accessibilityRole="button" accessibilityLabel="Previous day">
                <Text style={styles.arrow}>‹</Text>
              </Pressable>
              <Text style={text.heading}>{dayLabel(day, today)}</Text>
              <Pressable
                onPress={() => setDay(addDays(day, 1))}
                disabled={day >= today}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Next day"
                accessibilityState={{ disabled: day >= today }}
              >
                <Text style={[styles.arrow, day >= today && styles.dim]}>›</Text>
              </Pressable>
            </View>
            <Chips options={POSE_OPTIONS} selected={pose} onSelect={setPose} accessibilityLabel="Pose" />
            <Button
              label={existing ? 'Replace photo' : 'Add photo'}
              variant="secondary"
              onPress={() => void start()}
              loading={add.isPending || paywall.isPending}
              disabled={add.isPending || paywall.isPending}
            />
            <Text style={text.caption}>
              {pro
                ? 'Same light, same spot and the same distance each time make the comparison fair. Photos are for people 18 and over.'
                : 'Progress photos are part of Pro and for people 18 and over.'}
            </Text>
          </Card>
        ) : (
          <Text style={text.bodyMuted}>
            {Platform.OS === 'web'
              ? 'Add progress photos in the phone app.'
              : 'Adding progress photos isn’t available where you are yet. You can still see and delete the ones you have.'}
          </Text>
        )}

        {cPose && beforeDay && afterDay ? (
          <Card title="Compare">
            <Chips
              options={POSE_OPTIONS.filter((o) => comparable.includes(o.key))}
              selected={cPose}
              onSelect={setComparePose}
              accessibilityLabel="Pose to compare"
            />
            <View style={styles.compare}>
              <View style={styles.compareSide}>
                {beforePhoto ? (
                  <Photo photo={beforePhoto} style={styles.compareImage} label={`${poseLabel(cPose)} photo, ${shortDate(beforeDay)}`} />
                ) : null}
                <Text style={styles.compareDate}>{shortDate(beforeDay)}</Text>
              </View>
              <View style={styles.compareSide}>
                {afterPhoto ? (
                  <Photo photo={afterPhoto} style={styles.compareImage} label={`${poseLabel(cPose)} photo, ${shortDate(afterDay)}`} />
                ) : null}
                <Text style={styles.compareDate}>{shortDate(afterDay)}</Text>
              </View>
            </View>
            <Text style={text.label}>BEFORE</Text>
            <Chips options={dayOptions} selected={beforeDay} onSelect={setBefore} accessibilityLabel="Before" />
            <Text style={text.label}>AFTER</Text>
            <Chips options={dayOptions} selected={afterDay} onSelect={setAfter} accessibilityLabel="After" />
          </Card>
        ) : null}

        {list.length > 0 ? (
          <Card title="All photos">
            {photoDays(list).map((d) => (
              <View key={d} style={styles.dayRow}>
                <Text style={text.body}>{dayLabel(d, today)}</Text>
                <View style={styles.thumbs}>
                  {POSES.map(({ pose: p, label }) => {
                    const photo = photoFor(list, d, p);
                    return photo ? (
                      <Pressable
                        key={p}
                        onPress={() => confirmDelete(photo)}
                        accessibilityRole="button"
                        accessibilityLabel={`${label} photo, ${dayLabel(d, today)}`}
                        accessibilityHint="Asks whether to delete it"
                        style={styles.thumbWrap}
                      >
                        <Photo photo={photo} style={styles.thumb} label={`${label} photo`} />
                        <Text style={text.caption}>{label}</Text>
                      </Pressable>
                    ) : (
                      <View key={p} style={styles.thumbWrap}>
                        <View style={[styles.thumb, styles.missing]} />
                        <Text style={[text.caption, styles.dim]}>{label}</Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
            <Text style={text.caption}>Tap a photo to delete it.</Text>
          </Card>
        ) : photos.isError ? (
          <Button label="Try again" variant="secondary" onPress={() => void photos.refetch()} loading={photos.isFetching} />
        ) : (
          <Text style={text.bodyMuted}>No progress photos yet.</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  dayNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { fontSize: 32, color: colors.primary, paddingHorizontal: spacing.md, lineHeight: 34 },
  dim: { color: colors.textFaint },
  compare: { flexDirection: 'row', gap: spacing.sm },
  compareSide: { flex: 1, gap: spacing.xs, alignItems: 'center' },
  compareImage: { width: '100%', aspectRatio: 3 / 4, borderRadius: radius.md, backgroundColor: colors.surfaceRaised },
  compareDate: { color: colors.text, fontWeight: '700' },
  dayRow: { gap: spacing.xs, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  thumbs: { flexDirection: 'row', gap: spacing.sm },
  thumbWrap: { flex: 1, alignItems: 'center', gap: 2 },
  thumb: { width: '100%', aspectRatio: 3 / 4, borderRadius: radius.sm, backgroundColor: colors.surfaceRaised },
  missing: { alignItems: 'center', justifyContent: 'center' },
});
