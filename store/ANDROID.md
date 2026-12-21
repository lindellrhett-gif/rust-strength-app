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
| Health Connect | Workouts and runs written, body weight and steps read, all opt-in (Profile > Health Connect); steps come only from Health Connect. See [HEALTH_SYNC.md](HEALTH_SYNC.md). Needs minSdk 26. | the switches |

Android permissions (app.json, checked by `__tests__/androidPermissions.test.ts`):
INTERNET, VIBRATE, RECEIVE_BOOT_COMPLETED (expo-task-manager schedules the
run's location updates as a persisted job, which Android refuses without it:
blocking it crashed every run), ACCESS_FINE/COARSE_LOCATION, FOREGROUND_SERVICE,
FOREGROUND_SERVICE_LOCATION, CAMERA, POST_NOTIFICATIONS, MODIFY_AUDIO_SETTINGS,
WRITE_EXTERNAL_STORAGE (Android 12 and older only, to save share cards).
Health Connect (HEALTH_SYNC.md): health.WRITE_EXERCISE, WRITE_DISTANCE,
WRITE_ACTIVE_CALORIES_BURNED, READ_WEIGHT, READ_STEPS.
Blocked: background location, all photo/media reading, microphone, activity
recognition, overlays, media-playback and microphone foreground services.

The merged manifest (checked in a local debug build on November 23, 2026)
also carries what the libraries the app uses need: `com.android.vending.BILLING`
(RevenueCat), ACCESS_NETWORK_STATE and ACCESS_WIFI_STATE (network status),
WAKE_LOCK, launcher badge permissions and Firebase messaging's
`c2dm.permission.RECEIVE` (expo-notifications; the app never asks for a push
token). SYSTEM_ALERT_WINDOW appears in debug builds only.

## Accounts and keys (set up November 24-25, 2026)

Done:
1. **Google Play Console** (Bluestem Software LLC): app `com.ruststrength.app`
   with Play App Signing. Internal testing is live with versionCode 3 (1.2.1,
   the first build with the keys below) for the "Rust Strength testers" list.
   A merchant account is set up.
2. **Signing.** The upload keystore is on EAS. Both SHA-1s (upload key, and
   Play's app signing key from Play Console > Test and release > App
   integrity) are on the Maps key and the Android OAuth clients.
3. **Google Maps key** in the Google Cloud project `rust-strength`: Maps SDK
   for Android only, restricted to `com.ruststrength.app` with both SHA-1s.
   `GOOGLE_MAPS_ANDROID_API_KEY` is set (sensitive) for EAS `preview` and
   `production`.
4. **Google sign-in.** A Web OAuth client plus Android clients for the upload
   and Play signing keys. The web client id is in Supabase > Auth > Google >
   Client IDs, next to the iOS ones. `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` is set
   for `preview` and `production`.
5. **Play products.** Subscription `com.ruststrength.app.pro` with base plans
   `monthly` ($5.99, backwards compatible) and `yearly` ($44.99). Each has a
   one-month free trial offer (`monthly-free-trial`, `yearly-free-trial`) for
   new customers who never had this subscription. One-time product
   `com.ruststrength.app.pro.lifetime` ($89.99, purchase option `lifetime`).
   All are active in every region.
6. **RevenueCat.** The Play app is connected through the `revenuecat-play`
   service account and shows valid credentials. The three products are
   imported, attached to `rust_strength_pro`, and in the `default` offering's
   `$rc_monthly`, `$rc_annual` and `$rc_lifetime` packages.
   `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` is set, plaintext, for `production`
   only, the same as the iOS key, so preview builds have no Pro.

Still to do:
- Check maps, Google sign-in and Pro on a phone with versionCode 3 (the AAB
  was checked: it has the RevenueCat key, the web client id and the Maps key).
- Check RevenueCat's paywall and Customer Center on Android with a license
  tester (Play Console > Settings > License testing), including the trial.
- Optional: RevenueCat > the Play app > Google developer notifications (a
  Pub/Sub topic) so renewals and cancellations arrive in real time.
- A payout bank account in Play Console's payments profile.
- `eas.json` `submit.production.android` (service account key, track), if
  uploads should go through `eas submit`. Not added.
- A dev-app (`com.ruststrength.app.dev`) Maps key restriction and OAuth
  client, if Android dev builds need maps or Google sign-in.

## Code shrinking (R8)

From versionCode 4, release builds shrink and obfuscate the Java and Kotlin
code with R8 (app.json, `expo-build-properties`: `enableMinifyInReleaseBuilds`).
Play Console flagged versionCode 3 for it: an "Obfuscation" score of 1%, and
anything under 25% may limit the app's visibility and publishing from
February 2027. Resources are not shrunk (React Native looks some up by name).

- **Keep rule:** expo-modules-core finds its headless app loader by a class
  name written in the manifest, which R8 can't see, so it removed the class
  and every background run update failed ("ClassNotFoundException:
  RNHeadlessAppLoader"). `extraProguardRules` in app.json keeps it. The
  libraries' own consumer rules cover the rest.
- **Memory:** R8 ran out of Gradle's default 2 GB heap; app.config.js
  (`withGradleHeapForR8`) gives Gradle 4 GB.
- **Mapping file:** Gradle puts it inside the app bundle
  (`BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map`), and
  Play reads it from there, so crash reports stay readable with nothing to
  upload by hand.
- **Checked on December 1, 2026** with a local release build on the Android
  16 emulator using the production EAS variables: launch and sign-in kept,
  starting a run (location permission, the run's foreground service and
  notification, background location updates, Google Maps loading), discarding
  it, Rust Strength Pro showing Active through RevenueCat, RevenueCat's
  Customer Center, and the barcode scanner opening. Not checked: buying, the
  paywall (the test account already has Pro) and Sign in with Google, which
  need a Play-installed build on a phone.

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

## Legal documents

Legal 1.7.0 (December 3, 2026, published with 1.3) covers Android in the
Privacy Policy, the Terms and their French versions:
- Payments, renewals, cancellation and refunds through **Google Play** as
  well as Apple, and Google Play order ids in what RevenueCat learns.
- **Google Maps** on Android, with what its SDK collects, next to Apple Maps.
- How to cancel Pro on Android before deleting the account.
- Steps: counted on iPhone only for now.
- Sign in with Google was already described for both platforms.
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

- Google sign-in, Pro and real maps: in versionCode 3, not yet tried on a
  phone.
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
