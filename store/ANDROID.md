# Rust Strength on Android

The code groundwork is on `feature/android-groundwork`. Everything that needs
a Google account or key reads it from the build environment and stays off
without it, so an Android build works today with: no Pro, no Google sign-in,
and placeholders where run maps would be. iOS is unchanged (same native
modules, same Info.plist).

## What the code does now

| Area | Android behaviour | Turned on by |
| --- | --- | --- |
| Pro | RevenueCat with the Google Play key; off without it. A Test Store key is refused outside development builds, as on iOS. Manage-subscription fallback opens Google Play's subscriptions page. | `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` (`goog_…`) |
| Run maps | Google Maps in the app's dark style; a placeholder without a key (decided from the config built into the installed app, so a dev client can't disagree with your local `.env`). Privacy zones then use "Use my location" only. | `GOOGLE_MAPS_ANDROID_API_KEY` (plain EAS variable, not EXPO_PUBLIC) |
| Sign in with Google | Google's library with the web client id, so the ID token is for the web client. Hidden without it. Sign in with Apple stays iOS only. | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` |
| Invites and share cards | Play Store link and "Available on Google Play" when sent from Android. | always |
| Dark theme | `expo-system-ui`, linked on Android only, makes system dialogs, pickers and the nav bar follow the dark theme. | always |
| Keyboard, safe areas, back button | Room for the keyboard edge to edge (the tab bar hides while typing); scroll content clear of the nav bar; back does nothing mid-run or on a finished workout's review, and acts as Done on the summary. | always |
| Name prompts | Save as a meal, Save as a route and Rename route use a sheet (Alert.prompt is iOS only). It and the other small sheets with a text field sit near the top on Android, clear of the keyboard. | always |
| Run recording | expo-location foreground service (`FOREGROUND_SERVICE_LOCATION`) with a "Recording your run" notification. No background location. | always |
| iOS only, off on Android | Live Activities (Lock Screen card hidden in Running settings), the widget, steps (the tile shows a dash; sharing steps says the phone can't count them). | n/a |

Android permissions (app.json, checked by `__tests__/androidPermissions.test.ts`):
INTERNET, VIBRATE, RECEIVE_BOOT_COMPLETED (expo-task-manager schedules the
run's location updates as a persisted job, which Android refuses without it:
blocking it crashed every run), ACCESS_FINE/COARSE_LOCATION, FOREGROUND_SERVICE,
FOREGROUND_SERVICE_LOCATION, CAMERA, POST_NOTIFICATIONS, MODIFY_AUDIO_SETTINGS,
WRITE_EXTERNAL_STORAGE (Android 12 and older only, to save share cards).
Blocked: background location, all photo/media reading, microphone, activity
recognition, overlays, media-playback and microphone foreground services.

The merged manifest (checked in a local debug build on November 23, 2026)
also carries what the libraries the app uses need: `com.android.vending.BILLING`
(RevenueCat), ACCESS_NETWORK_STATE and ACCESS_WIFI_STATE (network status),
WAKE_LOCK, launcher badge permissions and Firebase messaging's
`c2dm.permission.RECEIVE` (expo-notifications; the app never asks for a push
token). SYSTEM_ALERT_WINDOW appears in debug builds only.

## Accounts and keys still needed

1. **Google Play Console** for Bluestem Software LLC (organisation account:
   D-U-N-S number, the one-time fee, identity verification). Create the app
   `com.ruststrength.app`. Turn on Play App Signing.
2. **Signing.** The first EAS Android build offers to create an upload
   keystore on EAS. Note both SHA-1s afterwards: the upload key (from EAS) and
   the app signing key (from Play Console > App integrity). The dev app
   (`com.ruststrength.app.dev`) has its own.
3. **Google Maps key.** Google Cloud project > enable "Maps SDK for Android" >
   API key restricted to Android apps: `com.ruststrength.app` and
   `com.ruststrength.app.dev`, each with its SHA-1s. Set
   `GOOGLE_MAPS_ANDROID_API_KEY` in the EAS `preview` and `production`
   environments.
4. **Google sign-in.** In the Google Cloud project Supabase's Google provider
   uses: an OAuth client of type **Web** (reuse one if it exists) and an
   **Android** client per package and SHA-1 (upload, Play signing, dev). Add
   the web client id to Supabase > Auth > Google > Client IDs (keep the iOS
   ones). Set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` on EAS.
5. **RevenueCat Android.** Add a Google Play app in RevenueCat, connect it
   with a Play service account (JSON key, given financial and order access in
   Play Console), create the monthly, yearly and Lifetime products in Play
   Console (subscriptions with a one-month free trial base plan offer;
   Lifetime as an in-app product), attach them to `rust_strength_pro` and the
   offering, then set `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` (`goog_…`) on EAS.
   RevenueCat's paywall and Customer Center need checking on Android.
6. **eas.json.** `submit.production.android` (service account key path,
   track) once the Play Console app exists. Not added yet.

## Google Play declarations

- **Data safety form:** account email (and name from Google sign-in, which
  the app deletes before saving), precise location (runs, privacy zones),
  fitness and health info (workouts, runs, food diary, body weight, steps
  where shared), photos are not read, purchase history (via RevenueCat), app
  interactions and crash data only if collected, data encrypted in transit,
  deletion available in the app and by request.
- **Health apps declaration:** required for fitness and nutrition features.
- **Foreground service (location):** declare `FOREGROUND_SERVICE_LOCATION` for
  recording a run the user started, with a short video of starting a run and
  the notification.
- **Account deletion:** Play needs a web link where someone can ask for their
  account to be deleted without the app.
- **Content rating and target audience:** the questionnaire (user-generated
  content: feed, friends, reports and blocking) and the minimum age.
- **Store listing:** 512 px icon, 1024 x 500 feature graphic, phone
  screenshots, short and full description.

## Legal documents (owner's decisions, not changed here)

The Privacy Policy, Terms, Health Data Policy and their French versions are
written for iOS. For Android they would need to cover:
- Payments, renewals, cancellation and refunds through **Google Play**, not
  only Apple (Terms: billing, auto-renew, refunds; Privacy: what RevenueCat
  learns from Google Play, the Play order ids).
- **Google Maps** on Android (map requests and IP go to Google), where the
  policy lists Apple Maps.
- **Sign in with Google on Android** through Google Play services.
- How to cancel Pro on Android before deleting the account (the in-app
  delete message already says Google Play on Android).
- Steps: counted on iPhone only for now.
- The Acknowledgements are built from the iOS bundle
  (`scripts/build-notices.js`); Android adds `src/legal/noticesAndroid.ts`
  for the npm packages only Android links (expo-system-ui today). An Android
  release still needs the libraries Gradle pulls in from outside npm (Google
  Play services, the Maps SDK, ML Kit, AndroidX) credited.

## Tested on the emulator (November 24, 2026)

A local release build (prebuild + Gradle, no EAS) on an Android 16 Pixel 8
emulator, signed in to a test account on the live backend; the test workout
and food entry were deleted afterwards.
- Works: sign-in and sign-up screens (no Google button without its client
  id), dark theme including system dialogs, keyboard room, back button on
  sheets, the finished-workout review (does nothing) and summary (Done), a
  workout with a set and the rest timer (vibrates), the food diary (add from
  recent, Save as a meal sheet, barcode scanner and camera permission),
  Running settings without the Lock Screen card, the Android
  Acknowledgements, and a run: foreground-only location permission, the
  location foreground service recording with the app in the background, the
  map placeholder, and back doing nothing mid-run.
- Found and fixed there: runs crashed (the boot permission), Android's
  dialogs were light, a declined Google Location Accuracy prompt left runs
  without GPS, and a task left from a killed app stopped a new run recording.
- Local builds from a `.env` with Windows line endings put a carriage
  return into the Supabase key, and every request fails; strip it
  (`tr -d '\r'`) or save the file with LF endings. EAS builds use the EAS
  environment instead.

## Not verified yet

- No EAS build yet; the first one creates the upload keystore on EAS.
- Google sign-in, Pro and real maps, which need the keys above.
- On a real phone: GPS while running (the emulator's fake track has no
  speed, so it auto-paused), spoken splits with the screen locked.
- Keyboard on full-screen sheets and screens on Android (the small sheets
  sit near the top, so the keyboard can't cover them).
- Rest alerts: without the exact-alarm permission (which Play restricts),
  Android may deliver the rest-done notification a little late.
- On Android 13+, the run's notification only shows once notifications are
  allowed (confirmed on the emulator: the run records, but nothing shows in
  the shade); the app asks for that permission from the rest alert setting, not
  at the start of a run.
