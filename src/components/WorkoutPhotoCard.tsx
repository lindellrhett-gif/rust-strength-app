import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Linking, Platform, StyleSheet, Text, View } from 'react-native';

import { Button } from './Button';
import { Card } from './Card';
import { useProfile } from '@/data/profile';
import { useAccess, useShowPaywall } from '@/data/subscription';
import {
  usePhotoCheckConsent,
  useRemoveWorkoutPhoto,
  useSetWorkoutPhoto,
  useWorkoutPhoto,
  type PickedPhoto,
} from '@/data/workoutPhotos';
import { hasFeature } from '@/domain/entitlements';
import { promoFeatures, proPitch } from '@/domain/proPromo';
import { PRO_FEATURE_LIST } from '@/domain/subscription';
import { photoAspect } from '@/domain/workoutPhoto';
import { forgetPendingPick, rememberPendingPick } from '@/lib/pendingPhotoPick';
import { usePhotosOfferedHere } from '@/lib/photosHere';
import { useAuth } from '@/providers/AuthProvider';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

type Source = 'camera' | 'library';

/**
 * Camera or the system photo picker. The picker needs no access to Photos.
 * On Android the workout is noted while the picker is open, in case the
 * system closes the app meanwhile (PendingPhotoRecovery).
 */
async function pickPhoto(source: Source, userId: string, workoutId: string): Promise<PickedPhoto | null> {
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 1,
    exif: false,
  };
  let result: ImagePicker.ImagePickerResult;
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
  await rememberPendingPick({ userId, workoutId });
  try {
    result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
  } finally {
    await forgetPendingPick();
  }
  const asset = result.canceled ? null : result.assets[0];
  return asset ? { uri: asset.uri, width: asset.width, height: asset.height } : null;
}

interface Props {
  workoutId: string;
  /**
   * Whether this card may pitch Pro to a free account. False while another
   * Pro pitch is on the screen, or may still appear (the summary's trial
   * banner), so there's one at a time.
   */
  pitch?: boolean;
}

/**
 * The photo on a finished workout: add one, change it or remove it. It shows
 * on the friends feed to whoever can see the workout there (0055).
 *
 * Where photos are held back (src/domain/photoRegions.ts) there's no card
 * once we know the workout has no photo. A photo from before can still be
 * removed, and if the check fails the card stays, so a photo can't be left
 * stranded without its Remove button.
 */
export function WorkoutPhotoCard({ workoutId, pitch = true }: Props) {
  const { userId } = useAuth();
  const photo = useWorkoutPhoto(workoutId);
  const setPhoto = useSetWorkoutPhoto();
  const removePhoto = useRemoveWorkoutPhoto();
  const askConsent = usePhotoCheckConsent();
  const profile = useProfile();
  const sharing = profile.data?.share_workouts ?? true;
  const busy = setPhoto.isPending || removePhoto.isPending;
  const current = photo.data ?? null;
  const offered = usePhotosOfferedHere();
  // Posting photos is part of Pro (Rhett, December 8, 2026); seeing them isn't.
  const access = useAccess();
  const pro = hasFeature('photos', access);
  const paywall = useShowPaywall();

  const choose = async (source: Source) => {
    try {
      if (!userId) throw new Error('Sign in again to add a photo.');
      const picked = await pickPhoto(source, userId, workoutId);
      if (!picked) return;
      await setPhoto.mutateAsync({ workoutId, photo: picked });
    } catch (e) {
      Alert.alert('Couldn’t add the photo', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  /** Free accounts: what Pro adds, and the paywall if they want it. */
  const upgrade = () =>
    new Promise<boolean>((resolve) =>
      Alert.alert(
        'Workout photos are part of Pro',
        `${proPitch(promoFeatures(PRO_FEATURE_LIST, offered))} Seeing your friends’ photos stays free.`,
        [
          { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
          {
            text: 'See Pro',
            onPress: () =>
              paywall.mutate(undefined, {
                onSuccess: (outcome) =>
                  resolve(outcome === 'purchased' || outcome === 'restored' || outcome === 'not-needed'),
                onError: () => resolve(false),
              }),
          },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      ),
    );

  // Pro first, then, the first time, they agree to the photo going to
  // Anthropic for the check.
  const start = async () => {
    try {
      if (!pro && !(await upgrade())) return;
      if ((await askConsent()) === 'agreed') askSource();
    } catch (e) {
      Alert.alert('Couldn’t add the photo', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  const askSource = () =>
    Alert.alert(
      current ? 'Change photo' : 'Add a photo',
      sharing
        ? 'Friends who can see this workout on the feed will see it too. It’s checked automatically by Anthropic first.'
        : 'Only you will see it while workout sharing is off. It’s still checked automatically by Anthropic first.',
      [
        { text: 'Take photo', onPress: () => void choose('camera') },
        { text: 'Choose from library', onPress: () => void choose('library') },
        { text: 'Cancel', style: 'cancel' },
      ],
      { cancelable: true },
    );

  const confirmRemove = () =>
    Alert.alert(
      'Remove photo?',
      'It comes off this workout and the feed now, and is deleted within a few hours. If someone has reported it, we keep it until we’ve reviewed the report.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () =>
            removePhoto.mutate(workoutId, {
              onError: (e) =>
                Alert.alert('Couldn’t remove the photo', e instanceof Error ? e.message : 'Please try again.'),
            }),
        },
      ],
      { cancelable: true },
    );

  if (!offered && !current && !photo.isError) return null;
  // A free account with no photo known: the card is only a Pro pitch, and
  // another one is showing. (Its own workout page still shows the card.)
  if (!pro && !pitch && !current) return null;

  return (
    <Card title="Photo">
      {current ? (
        <Image
          source={{ uri: current.url, cacheKey: current.path }}
          style={[styles.photo, { aspectRatio: photoAspect(current.width, current.height) }]}
          contentFit="cover"
          transition={150}
          accessibilityLabel="Your workout photo"
        />
      ) : offered ? (
        <Text style={text.bodyMuted}>
          {!pro
            ? sharing
              ? 'Workout photos are part of Pro. Add one from today for friends to see with this workout on the feed.'
              : 'Workout photos are part of Pro. Only you see one while workout sharing is off.'
            : sharing
              ? 'Add a photo from today. Friends see it with this workout on the feed.'
              : 'Add a photo from today. Only you see it while workout sharing is off.'}
        </Text>
      ) : (
        <Text style={text.bodyMuted}>Couldn’t check this workout for a photo.</Text>
      )}
      {!offered && current ? (
        <Text style={[text.bodyMuted, styles.note]}>
          {Platform.OS === 'web'
            ? 'Add, change or remove workout photos in the phone app.'
            : sharing
            ? 'Photos aren’t available where you are yet. Friends in the US who can see this workout still see this one, and you can remove it.'
            : 'Photos aren’t available where you are yet. Only you see this one while workout sharing is off, and you can remove it.'}
        </Text>
      ) : null}
      {setPhoto.isPending ? (
        <Text style={[text.bodyMuted, styles.note]}>Adding your photo. It’s checked automatically first, which takes a few seconds.</Text>
      ) : null}
      <View style={styles.actions}>
        {offered ? (
          <Button
            label={current ? 'Change' : 'Add a photo'}
            variant="secondary"
            onPress={() => void start()}
            loading={setPhoto.isPending || paywall.isPending}
            disabled={busy || photo.isLoading || paywall.isPending}
            style={styles.action}
          />
        ) : null}
        {!offered && !current ? (
          <Button
            label="Try again"
            variant="secondary"
            onPress={() => void photo.refetch()}
            loading={photo.isFetching}
            style={styles.action}
          />
        ) : null}
        {current ? (
          <Button
            label="Remove"
            variant="ghost"
            onPress={confirmRemove}
            loading={removePhoto.isPending}
            disabled={busy}
            style={styles.action}
          />
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  photo: {
    width: '100%',
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
  },
  note: { marginTop: spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  action: { flex: 1 },
});
