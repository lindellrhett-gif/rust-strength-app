import { onlineManager } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Platform } from 'react-native';

import {
  PHOTO_CHECK_NOTICE,
  PHOTO_OFFLINE,
  PHOTO_UPLOAD_FAILED,
  usePhotoCheckConsent,
  useSetWorkoutPhoto,
} from '@/data/workoutPhotos';
import { useAccess, useProStatus } from '@/data/subscription';
import { hasFeature } from '@/domain/entitlements';
import { forgetPendingPick, keepRecoveredPhoto, peekPendingPick, type PendingPick } from '@/lib/pendingPhotoPick';
import { photosOfferedHere } from '@/lib/photosHere';
import { useAuth } from '@/providers/AuthProvider';
import { useConsentGate } from '@/providers/ConsentGateProvider';

/**
 * Android only: if the app was closed while the camera or photo picker was
 * open, offers to add the photo that was taken or picked to the workout it
 * was for (src/lib/pendingPhotoPick.ts). Waits until the app is open past
 * the consent screen. The recovered photo is kept with the note until the
 * person decides: Not now forgets it, and so do saying they're under 18,
 * cancelling the consent, and handing it to the check. Anything else (the
 * app closing, reading the Privacy Policy, being offline) offers it again
 * when the app next comes to the front, while the note is under an hour
 * old. Renders nothing.
 */
const OFFLINE_LATER = 'The photo wasn’t sent. We’ll offer it again next time you open the app with a connection.';

export function PendingPhotoRecovery() {
  const { userId } = useAuth();
  const { gate } = useConsentGate();
  const setPhoto = useSetWorkoutPhoto();
  const askConsent = usePhotoCheckConsent();
  const access = useAccess();
  const proStatus = useProStatus();
  // Known only once the status has loaded and isn't being refreshed (a
  // cached "not Pro" from before a purchase); until then, wait.
  const proKnown = !access.subscriptionsOn || access.pro || (proStatus.isSuccess && !proStatus.isFetching);
  const pro = hasFeature('photos', access);
  const { mutate } = setPhoto;
  const busy = useRef(false);
  // A look skipped while another was running, to run once that one ends.
  const missed = useRef(false);
  const currentUser = useRef(userId);
  useEffect(() => {
    currentUser.current = userId;
  }, [userId]);
  // Bumped when the app comes back to the front, to look again.
  const [wake, setWake] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') setWake((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android' || !userId || gate !== 'open' || !proKnown) return;
    // Photos held back here (src/domain/photoRegions.ts), or no longer Pro:
    // drop any note.
    if (!photosOfferedHere() || !pro) {
      void forgetPendingPick();
      return;
    }
    if (busy.current) {
      missed.current = true;
      return;
    }
    busy.current = true;
    const stillHere = () => currentUser.current === userId;
    void (async () => {
      try {
        const pick = await peekPendingPick();
        if (!pick || !stillHere()) return;
        if (pick.userId !== userId) {
          await forgetPendingPick();
          return;
        }
        let asset: PendingPick['asset'] = pick.asset;
        if (!asset) {
          const result = await ImagePicker.getPendingResultAsync().catch(() => undefined);
          // Couldn't ask: keep the note and look again next time the app
          // comes to the front (it lapses after an hour).
          if (result === undefined || !stillHere()) return;
          if (!result || 'code' in result || result.canceled || !result.assets?.[0]) {
            await forgetPendingPick();
            return;
          }
          const first = result.assets[0];
          asset = { uri: first.uri, width: first.width, height: first.height };
          await keepRecoveredPhoto(pick, asset);
        }
        const photo = asset;
        const choice = await new Promise<'add' | 'not_now' | 'later'>((resolve) =>
          Alert.alert(
            'Add the photo you chose?',
            `The app closed while you were adding a photo to a workout. ${PHOTO_CHECK_NOTICE}`,
            [
              { text: 'Not now', style: 'cancel', onPress: () => resolve('not_now') },
              { text: 'Add photo', onPress: () => resolve('add') },
            ],
            { cancelable: true, onDismiss: () => resolve('later') },
          ),
        );
        if (choice === 'not_now') {
          await forgetPendingPick();
          return;
        }
        if (choice !== 'add' || !stillHere()) return;
        // Agreed before the picker opened; asked again if not. Under 18 or
        // Cancel forgets the photo; the Privacy Policy or an error keeps it
        // for next time.
        const answer = await askConsent().catch(() => 'error' as const);
        if (answer === 'under_18' || answer === 'declined') {
          await forgetPendingPick();
          return;
        }
        if (answer !== 'agreed' || !stillHere()) return;
        // Offline: keep the photo and offer it again when the app next comes
        // to the front, instead of losing it to a send that can't start.
        if (!onlineManager.isOnline()) {
          Alert.alert('You’re offline', OFFLINE_LATER);
          return;
        }
        // Forgotten once it's handed to the check, so it's never sent twice;
        // kept again if it never got as far as the server.
        await forgetPendingPick();
        mutate(
          { workoutId: pick.workoutId, photo },
          {
            onSuccess: () => Alert.alert('Photo added', 'It’s on your workout now.'),
            onError: (e) => {
              const notSent = e instanceof Error && (e.message === PHOTO_OFFLINE || e.message === PHOTO_UPLOAD_FAILED);
              if (notSent) void keepRecoveredPhoto(pick, photo);
              Alert.alert(
                'Couldn’t add the photo',
                notSent ? OFFLINE_LATER : e instanceof Error ? e.message : 'Please try again.',
              );
            },
          },
        );
      } finally {
        busy.current = false;
        if (missed.current) {
          missed.current = false;
          setWake((n) => n + 1);
        }
      }
    })();
  }, [userId, gate, mutate, askConsent, wake, pro, proKnown]);

  return null;
}
