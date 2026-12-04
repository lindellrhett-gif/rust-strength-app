import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';

import { Button } from './Button';
import { Card } from './Card';
import { useProfile } from '@/data/profile';
import {
  useRemoveWorkoutPhoto,
  useSetWorkoutPhoto,
  useWorkoutPhoto,
  type PickedPhoto,
} from '@/data/workoutPhotos';
import { photoAspect } from '@/domain/workoutPhoto';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

type Source = 'camera' | 'library';

/** Camera or the system photo picker. The picker needs no access to Photos. */
async function pickPhoto(source: Source): Promise<PickedPhoto | null> {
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
    result = await ImagePicker.launchCameraAsync(options);
  } else {
    result = await ImagePicker.launchImageLibraryAsync(options);
  }
  const asset = result.canceled ? null : result.assets[0];
  return asset ? { uri: asset.uri, width: asset.width, height: asset.height } : null;
}

interface Props {
  workoutId: string;
}

/**
 * The photo on a finished workout: add one, change it or remove it. It shows
 * on the friends feed to whoever can see the workout there (0054).
 */
export function WorkoutPhotoCard({ workoutId }: Props) {
  const photo = useWorkoutPhoto(workoutId);
  const setPhoto = useSetWorkoutPhoto();
  const removePhoto = useRemoveWorkoutPhoto();
  const profile = useProfile();
  const sharing = profile.data?.share_workouts ?? true;
  const busy = setPhoto.isPending || removePhoto.isPending;
  const current = photo.data ?? null;

  const choose = async (source: Source) => {
    try {
      const picked = await pickPhoto(source);
      if (!picked) return;
      await setPhoto.mutateAsync({ workoutId, photo: picked });
    } catch (e) {
      Alert.alert('Couldn’t add the photo', e instanceof Error ? e.message : 'Please try again.');
    }
  };

  const askSource = () =>
    Alert.alert(
      current ? 'Change photo' : 'Add a photo',
      sharing
        ? 'Friends who can see this workout on the feed will see it too.'
        : 'Only you will see it while workout sharing is off.',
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
      'It comes off this workout and the feed, and is deleted.',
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
      ) : (
        <Text style={text.bodyMuted}>
          {sharing
            ? 'Add a photo from today. Friends see it with this workout on the feed.'
            : 'Add a photo from today. Only you see it while workout sharing is off.'}
        </Text>
      )}
      <View style={styles.actions}>
        <Button
          label={current ? 'Change' : 'Add a photo'}
          variant="secondary"
          onPress={askSource}
          loading={setPhoto.isPending}
          disabled={busy || photo.isLoading}
          style={styles.action}
        />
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
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  action: { flex: 1 },
});
