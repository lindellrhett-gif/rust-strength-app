import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef } from 'react';
import { Alert, Platform } from 'react-native';

import { PHOTO_CHECK_NOTICE, usePhotoCheckConsent, useSetWorkoutPhoto } from '@/data/workoutPhotos';
import { forgetPendingPick, peekPendingPick } from '@/lib/pendingPhotoPick';
import { useAuth } from '@/providers/AuthProvider';
import { useConsentGate } from '@/providers/ConsentGateProvider';

/**
 * Android only: if the app was closed while the camera or photo picker was
 * open, offers to add the photo that was taken or picked to the workout it
 * was for (src/lib/pendingPhotoPick.ts). Waits until the app is open past
 * the consent screen. Renders nothing.
 */
export function PendingPhotoRecovery() {
  const { userId } = useAuth();
  const { gate } = useConsentGate();
  const setPhoto = useSetWorkoutPhoto();
  const askConsent = usePhotoCheckConsent();
  const { mutate } = setPhoto;
  const checked = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'android' || !userId || gate !== 'open' || checked.current === userId) return;
    checked.current = userId;
    void (async () => {
      const pick = await peekPendingPick();
      if (!pick) return;
      if (pick.userId !== userId) {
        await forgetPendingPick();
        return;
      }
      const result = await ImagePicker.getPendingResultAsync().catch(() => undefined);
      // Couldn't ask: keep the note for the next launch (it lapses after an hour).
      if (result === undefined) return;
      await forgetPendingPick();
      if (!result || 'code' in result || result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset) return;
      Alert.alert(
        'Add the photo you chose?',
        `The app closed while you were adding a photo to a workout. ${PHOTO_CHECK_NOTICE}`,
        [
          { text: 'Not now', style: 'cancel' },
          {
            text: 'Add photo',
            onPress: () =>
              void (async () => {
                // Agreed before the picker opened; asked again if not.
                const agreed = await askConsent().catch(() => false);
                if (!agreed) return;
                mutate(
                  {
                    workoutId: pick.workoutId,
                    photo: { uri: asset.uri, width: asset.width, height: asset.height },
                  },
                  {
                    onSuccess: () => Alert.alert('Photo added', 'It’s on your workout now.'),
                    onError: (e) =>
                      Alert.alert('Couldn’t add the photo', e instanceof Error ? e.message : 'Please try again.'),
                  },
                );
              })(),
          },
        ],
        { cancelable: true },
      );
    })();
  }, [userId, gate, mutate, askConsent]);

  return null;
}
