# Apple Health and Health Connect sync

Roadmap item 7, branch `q2-health-sync`. iOS and Android land together. Off by
default for everyone: Profile > Your data > **Apple Health** (iPhone) or
**Health Connect** (Android) opens a screen with the switches.

## What it does

| | iPhone (Apple Health) | Android (Health Connect) |
| --- | --- | --- |
| **Writes** each finished workout | Traditional Strength Training workout: start and end only | Exercise session, Strength training: start and end only |
| **Writes** each run (recorded or typed in) | Running workout, distance and active energy added as samples; treadmill marked indoor | Exercise session (Running or Running treadmill), plus a Distance record and an Active calories record over the same span |
| **Never writes** | Imported workouts (`workouts.import_source`, 0062), other activities, routes | the same |
| **Reads** body weight | into the food diary's weigh-ins | the same |
| **Reads** steps | no: the iPhone's motion chip already counts them (Core Motion, unchanged) | yes, when "Count steps with Health Connect" is on: Today's steps and shared daily steps. Not a run's steps: other apps fill Health Connect in batches, often minutes late, so a total read as the run ends would be short and saved for good |

- **Calories.** Lifting has no calorie estimate in the app, so none is written
  (guideline 5.1.3(ii): no inaccurate data). A run's estimate is the ACSM
  figure, which includes resting energy; Health keeps resting energy apart, so
  only the active share (VO2 minus 3.5 ml/kg/min, worked out from speed and
  grade) is written. A run with no estimate (no bodyweight) gets none.
- **Weigh-ins.** The last reading of each local day, for the last 30 days, on
  days with no weigh-in yet. Never overwrites one (the insert is
  `on conflict do nothing`). One added from Health and then deleted in the
  diary is not added again. A new weigh-in also updates the profile's
  bodyweight, as any weigh-in does (0027 trigger). Weigh-ins are part of the
  food diary, so once subscriptions are on this switch needs Pro like the
  diary (the server refuses the insert otherwise, 0039); without it the
  switch is greyed out with a word about Pro.
- **Edits and deletes.** Each pass reads the account's finished workouts and
  runs from the last 30 days (and at most a week before sync was turned on)
  and compares them with what this phone wrote. A changed session (a new end
  time on the review screen, a renamed or trimmed run) is taken out of Health
  and written again; a deleted one is taken out, once the server confirms by
  id that it is gone (an edit can move a start out of the window). One an
  edit made unwritable (under a minute, over a day) is taken out at once. Older than 30 days, an edit or
  delete is not followed, and what was written stays.
- **When.** At launch, when the app comes back, and a few seconds after the
  workout or activity lists refresh (every save, edit and delete). Never in the
  background (no HealthKit background delivery entitlement, no Health Connect
  background read).
- **Steps on Android**: Health Connect's own total, which counts a walk once
  even when the phone and a watch both wrote it. The 7-day upload for shared
  steps works as on iPhone. Runs on Android still have no step count.

### What is stored, and where

On the phone only, per account, in AsyncStorage
(`src/lib/healthSettings.ts`): the three switches, and a ledger of what was
written: for each session its id, start time, a fingerprint of what was
written, and the ids Health returned; and the days a weigh-in was added.
No health values. **No migration**: the ids a phone's Health store returns
mean nothing on another phone or on the server, and the server gains no new
health data except the weigh-ins the person asked for.

A reinstall forgets the ledger. Nothing is written twice anyway: every
session is cleared from Health before it is written, found by the session id
it carries (HealthKit metadata key `RustStrengthSessionId`; Health Connect
client record ids `rust-strength:<session id>:session|distance|energy`).

### Failure handling

- The libraries are only loaded once their native code is known to be in the
  build (`TurboModuleRegistry.get('NitroModules')` and Nitro's
  `hasHybridObject` on iOS, `TurboModuleRegistry.get('HealthConnect')` on
  Android), as `src/lib/steps.ts` does for expo-sensors. An older build or a
  dev client without them hides the Profile row; nothing crashes.
- Health missing (iPad), Health Connect missing or out of date (Android 9-13,
  with a Google Play button), a refused permission: the switch stays off or
  shows "Not allowed at the moment"; nothing is synced.
- A failed write is not recorded and is tried again next pass; a failed
  removal stays in the ledger and is tried again. A server that can't answer
  changes nothing. A cut-short list (1,000 rows) never removes anything.
- Another account signing in stops a pass in the middle.

## Libraries (checked December 21, 2026)

| | Package | Why |
| --- | --- | --- |
| iOS | `@kingstinct/react-native-healthkit` **16.2.0** + `react-native-nitro-modules` 0.37.2 | The maintained HealthKit binding (releases every few weeks through October 2026), a Nitro module so New Architecture only, which SDK 57 is. Its Expo config plugin sets the two usage strings and the HealthKit entitlement. Workouts, quantity samples, delete by metadata predicate, all typed. `react-native-health` (Agency Enterprise) is old-architecture and barely maintained. |
| Android | `react-native-health-connect` **5.2.0** | The maintained Health Connect binding (matinzd). 5.x is New Architecture only; **6.0 needs React Native 0.89**, so 5.2 is the line for SDK 57 (RN 0.86). Since v4 the Expo integration ships inside it (registers the permission delegate itself, no MainActivity edit); `expo-health-connect` is deprecated and must not be installed (duplicate class). Uses `androidx.health.connect:connect-client` 1.1.0 (compileSdk 36, which SDK 57 uses). |

Sources:
[kingstinct/react-native-healthkit](https://github.com/kingstinct/react-native-healthkit),
[npm](https://www.npmjs.com/package/@kingstinct/react-native-healthkit),
[matinzd/react-native-health-connect releases](https://github.com/matinzd/react-native-health-connect/releases),
[its docs](https://matinzd.github.io/react-native-health-connect/docs/get-started),
[Health Connect: get started](https://developer.android.com/health-and-fitness/health-connect/get-started),
[Health Connect: publish](https://developer.android.com/health-and-fitness/health-connect/publish),
[Health Connect policy FAQ](https://support.google.com/googleplay/android-developer/answer/12991134),
[App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/).

## Config changes

- **app.json**: `@kingstinct/react-native-healthkit` plugin with
  `NSHealthShareUsageDescription` ("Rust Strength reads your body weight from
  Health, if you turn this on, to add it to your food diary's weigh-ins."),
  `NSHealthUpdateUsageDescription` ("Rust Strength saves the workouts and runs
  you finish in the app to Health, if you turn this on, with each run's
  distance and active calories.") and `background: false`, so the only
  entitlement is `com.apple.developer.healthkit`.
- **Android permissions**: `health.WRITE_EXERCISE`, `health.WRITE_DISTANCE`,
  `health.WRITE_ACTIVE_CALORIES_BURNED`, `health.READ_WEIGHT`,
  `health.READ_STEPS`. Nothing else (no route, no history, no background).
  `ACTIVITY_RECOGNITION` stays blocked.
- **`plugins/withHealthConnectRationale.js`**: Health Connect's permission
  screen links to the privacy policy through an activity that handles
  `ACTION_SHOW_PERMISSIONS_RATIONALE` (Android 13 and below) and an
  activity-alias for `VIEW_PERMISSION_USAGE` / `HEALTH_PERMISSIONS` (Android
  14+). The library's own plugin points both at MainActivity, which only opens
  the app, so it is not used; this one writes a 20-line Kotlin activity that
  opens `https://bluestemsoftware.com/rust-strength/privacy.html` (the same
  URL as in Play Console; a test keeps it equal to `LEGAL.privacyPolicyUrl`)
  and closes.
- **minSdkVersion 26** (Android 8), via expo-build-properties: the Health
  Connect SDK needs it (the Health Connect app itself needs Android 9). Expo's
  default is 24. Only internal testers have the Android app, so nobody loses
  updates.
- **Autolinking**: HealthKit, its core and Nitro are left out of Android;
  Health Connect out of iOS.

## What Rhett does on the Mac

1. **Capability.** developer.apple.com > Identifiers > `com.ruststrength.app`
   and `com.ruststrength.app.dev`: tick **HealthKit** (no Clinical Health
   Records, no background delivery). As with Push Notifications, an API key
   can't do it.
2. **Lockfile and install.** `npx npm@10.9.8 ci --include=dev` (the lockfile
   was written with npm 10.9.9 and checks out with `npm ci`).
3. **Compile check.** `eas build --platform ios --profile ios-check` and
   `eas build --platform android --profile android-check`. These are the
   first real compiles of the new native code (Nitro, the HealthKit pod, the
   Health Connect AAR, the rationale activity, minSdk 26).
4. **Device test, iPhone** (development build): Profile > Your data > Apple
   Health. Turn on Workouts and runs (Health's sheet: workouts, walking + running
   distance, active energy), finish a short workout, open Health > Browse >
   Activity > Workouts: a Traditional Strength Training with no energy. Record or
   type a run: Running with distance and active energy. Change the workout's end
   on the review screen: the Health workout follows within a few seconds of
   coming back. Delete it: it goes. Import a Strong file: nothing new in Health.
   Turn on Body weight, add a weight in Health for yesterday: it appears in the
   food diary's weigh-ins. Delete it there; reopen the app: it stays deleted.
   Turn everything off and on in Health's own settings and check the screen's
   "Not allowed" line.
5. **Device test, Android 14+ phone** (and one Android 9-13 phone or emulator
   with and without the Health Connect app): the same, in Health Connect >
   Data and access. Also: tap the privacy policy link on Health Connect's
   permission screen (must open the policy in the browser), "Count steps with
   Health Connect" (Today's tile, shared steps), and a release build (R8) to
   check nothing is stripped.
6. **Acknowledgements**: `npm run notices` before the release, then take the
   three packages out of `AWAITING_NOTICES` in `__tests__/notices.test.ts`. The
   Android pass also needs `androidx.health.connect:connect-client` (Apache 2.0)
   credited with the other Gradle libraries.

## App Store Connect

- **App Privacy (nutrition label)**: Health and Fitness are already declared
  (collected, linked, app functionality, not tracking), and weigh-ins already
  go to the account. Weigh-ins read from Health are the same "Health" type, so
  no new type; check that **Health** (body weight) and **Fitness** (workouts,
  runs, steps) are both on, used for App Functionality only, and not used for
  tracking. Nothing read from HealthKit is used for advertising or analytics.
- **Description** (guideline 2.5.1: "indicate that integration in their app
  description"): add a line such as "Save your workouts and runs to Apple
  Health, and bring your body weight into the food diary."
- **Review notes**: where the switches are (Profile > Your data > Apple
  Health), that it is off by default, and that the demo account can turn it on.

### Guideline 5.1.3 and 2.5.1

- 5.1.3(i): HealthKit data may not be used or disclosed to third parties for
  advertising, marketing or data mining; disclose the specific health data
  collected. The app has no ads or analytics. **Open question for Rhett**: a
  weigh-in added from Health is then an ordinary weigh-in, which the AI coach
  sends to Anthropic as part of its context (0040/0054, `weigh_ins_kg`) when the
  person uses the coach. That is a use for the person's own health management,
  with the coach consent, but it must be disclosed; or the coach could leave
  out weigh-ins that came from Health (would need a `source` column on
  `body_weights`, migration 0068). Not done in v1.
- 5.1.3(ii): no false or inaccurate data (hence no lifting calories, active
  energy only), and **no personal health information in iCloud**: the app
  uses no iCloud storage or CloudKit; the ledger holds ids and dates, no health
  values.
- 2.5.1: HealthKit used for health and fitness and integrated with the Health
  app; say so in the description (above).

## Google Play Console

1. **App content > Health apps declaration**: tick Activity and fitness (and
   Nutrition, already). Then the **Health Connect** data types, each with a
   justification (submitted for review; the access is allow-listed for the
   package, so later versions don't need a new request unless the types change):
   - Exercise (write): "Saves each strength workout and run the user finishes
     in Rust Strength to Health Connect, when they turn this on, so it appears
     with their other activity."
   - Distance (write): "Saves the distance of each run the user records or
     enters in Rust Strength, with the run."
   - Active calories burned (write): "Saves the app's estimate of the active
     calories of each run, with the run. Not written for strength workouts."
   - Weight (read): "When the user turns it on, adds their body weight from
     Health Connect to the food diary's weigh-ins, which track their weight
     trend and set their calorie goal."
   - Steps (read): "When the user turns it on, shows today's steps against
     their step goal and, if they choose, shares daily step totals with their
     friends for the steps leaderboard."
   Expect Google's review to ask for a video of each; record the Health screen,
   a finished workout appearing in Health Connect, and the privacy policy link.
2. **Data safety**: Health and fitness > Health info (weight: collected, from
   Health Connect too) and Fitness info (exercise, steps: collected; steps
   shared with other users only if the person shares them). Processed
   ephemerally: no. Optional (the person turns it on). Purpose: App
   functionality. Not shared with third parties (Supabase and Anthropic are
   service providers). Already-declared items stay as they are.
3. **Privacy policy on the listing** must be the same page the rationale
   activity opens.
4. **Limited Use**: Health Connect data may only be used for the declared
   user-facing features, never for ads, never sold, and only transferred as
   needed for them. Steps shared with friends and weigh-ins reaching the coach
   are both user-facing and user-initiated; both must be in the privacy policy.

## Legal wording needed (src/legal, not changed on this branch)

Privacy Policy and the French version:
- A section "Apple Health and Health Connect": off unless turned on; what is
  written (workouts: start and end; runs: start, end, distance, active
  calories; never imported workouts); what is read (body weight, and on
  Android steps); that body weight read is saved to the account as a weigh-in
  (and so is in the data export and deleted with the account, and is part of
  the coach's context when the coach is used); that steps read on Android are
  uploaded as daily totals only if the person shares steps; that nothing else read from Health leaves the phone; that Health
  data is never used for advertising, marketing or sold, and is not stored in
  iCloud; that what was written to Health stays there until the person deletes
  it in Health (deleting the account doesn't remove it from the phone's Health).
- The "Steps: counted on iPhone only for now" line: Android steps can now come
  from Health Connect.
- Google's Limited Use statement for Health Connect data.

Consumer Health Data Privacy Policy: add Apple Health / Health Connect as a
source of consumer health data (body weight, steps on Android), and the
categories written out to them.

## Not verified here (no device, no native build in this container)

The native compile of everything above; Health's and Health Connect's
permission sheets; that HealthKit accepts the custom metadata key and deletes
by it (documented API, not tried); Health Connect's upsert and delete by
client record id; whether HealthKit's delete with nothing matching returns
0 or its "no data" error (both are handled); the rationale activity opening from Health Connect's screen
on Android 13 and 14+; R8 keeping it; steps aggregation against a real phone;
what the Health app shows for a workout written without energy.
