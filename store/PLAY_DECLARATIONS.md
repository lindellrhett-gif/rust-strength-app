# Google Play declarations (draft for review)

Play Console > Rust Strength > Policy and programs > App content lists 11
declarations. These are proposed answers, worked out from the app's code, the
Privacy Policy and the iOS App Privacy answers in `store/APP_STORE_LISTING.md`.
**Nothing here has been entered in Play Console yet.** Each one is a statement
Bluestem Software LLC makes to Google; check it, then enter it (or say so and
it can be entered for you).

Where an answer depends on something not yet decided, it is marked **Decide**.

## 1. Privacy policy

- URL: `https://bluestemsoftware.com/rust-strength/privacy.html`

## 2. Ads

- Does your app contain ads? **No.**

## 3. App access (sign-in details)

- **All or some functionality is restricted.** Everything is behind an account.
- Instructions: the same demo account App Review uses (it has workouts, runs,
  food diary days, presets, trophies and a friend). **Decide:** enter its email
  and password yourself; they are not written down anywhere in the repo.

## 4. Content rating (IARC questionnaire)

- Category: **All other app types** (not a game).
- Violence, sexuality, language, controlled substances, gambling: **No** to all.
- Users can interact or exchange content: **Yes** (friends, a feed of sessions,
  reactions, usernames). Moderation: users can block and report; reports are
  reviewed (`legal/MODERATION.md`).
- Shares the user's location with other users: **Yes**, only when the user
  shares a run's map with friends, with the start and end hidden. **Decide:**
  some versions of the questionnaire only mean real-time location; a shared
  run route is after the fact. Answering Yes is the safe reading.
- Digital purchases: **Yes** (Rust Strength Pro).
- Expect a teen-or-similar rating; check what the questionnaire returns.

## 5. Target audience and content

- Target age groups: **13-15, 16-17, 18 and over.** Not under 13 (the app's
  minimum age is 13, higher where local law says so).
- Could the app appeal to children? **No.**
- Is it a Families/Designed for Families app? **No.**

## 6. Data safety

**Does your app collect or share any of the required user data types?** Yes.
**Is all collected data encrypted in transit?** Yes (HTTPS to Supabase,
RevenueCat, Open Food Facts, and Anthropic through the coach server function).
**Account creation:** Username and password, and OAuth (Sign in with Google).
Accounts created outside the app: No.
**Account deletion link:**
`https://bluestemsoftware.com/rust-strength/delete-account.html` (how to delete
in the app, or by emailing support, and what is deleted and kept).
**Can users ask for some of their data to be deleted?** Yes: single workouts,
sets, runs, routes, activities and food entries can be deleted in the app.

A filled-in copy of Play's CSV export with these answers was made on November
26, 2026 (Data safety > Import).

Data types (for every one: **Collected: yes. Shared: no**, since Supabase,
RevenueCat, Google and, for the AI coach from 1.3, Anthropic process it as
service providers. **Processed
ephemerally: no**):

| Play category | Data type | Required or optional | Purposes | What it is |
|---|---|---|---|---|
| Personal info | Name | Optional | App functionality | Display names (Play counts a nickname as a name). The name Google sign-in sends is deleted before it is saved |
| Personal info | Email address | Required | App functionality, Account management | Sign-in and password reset |
| Personal info | User IDs | Required | App functionality, Account management | Account id and username; RevenueCat gets the account id |
| Financial info | Purchase history | Required | App functionality, Analytics | Which Pro plan was bought, when, and whether it renews. RevenueCat's guidance says Required, App functionality and Analytics |
| Location | Precise location | Optional | App functionality | A recorded run's route, and privacy zones |
| Health and fitness | Health info | Optional | App functionality | Bodyweight, food diary, water, weigh-ins, nutrition goals, and the goal calculator's height, birth year, sex and activity level |
| Health and fitness | Fitness info | Required | App functionality | Workouts, sets, activities, runs, distance, calories |
| App activity | Other user-generated content | Optional | App functionality | Names of exercises, machines, presets, foods, recipes and meals, day notes, reactions, reports. From 1.3: the coach's workout notes and weekly check-ins, and reports on coach answers with their reason |
| Messages | Other in-app messages | Optional | App functionality | From 1.3: chats with the AI coach (Pro, off until turned on). Sent with a summary of the last 8 weeks of training, runs, food diary and weigh-ins to Anthropic, which writes the answers as a service provider |
| Personal info | Other info | Optional | App functionality | From 1.3: the coach's "Are you 18 or older?" answer, kept to set the coach's limits for teens |
| App activity | App interactions | Required | App functionality, Analytics | Google Maps SDK: map pan and zoom events |
| App info and performance | Crash logs | Required | App functionality, Analytics | Google Maps SDK: crashes inside the SDK |
| App info and performance | Diagnostics | Required | App functionality, Analytics | Google Maps SDK: device model, OS and SDK version |
| Device or other IDs | Device or other IDs | Required | App functionality, Analytics | Google Maps SDK: its own pseudonymous id for counting daily users |

The last four come from Google's Maps SDK for Android data disclosure page
(checked November 26, 2026), not from the app's own code, which has no
analytics or crash reporting. They are Android only. **Judgement call:**
Google uses this data to improve its own services, so "Shared" could be argued
too; Collected matches how most apps answer for Google's SDKs.

Leave unticked:
- Approximate location: the Maps SDK collects IP addresses for usage counts,
  not to locate anyone.
- Photos and videos: the barcode scanner reads the camera on the phone only.
- Search history: friend and food searches are not saved. Barcode lookups
  (Open Food Facts) and recipe imports are fetched from the phone when the
  user asks, which Play exempts from sharing.
- Messages other than the coach chat (no emails, SMS or messages between
  users), contacts, calendar, files, audio, web browsing: none.

**Privacy Policy:** from 1.7.0 it lists Google Maps on Android with the data
above, and Google Play billing.

**When to update the form:** the three "From 1.3" rows describe the coach,
which reaches Android with 1.3. Add them in Play Console (App content > Data
safety) with the Android 1.3 release, and send them for review with it.

## 7. Advertising ID

- Does your app use advertising ID? **No.** Checked in the versionCode 3 AAB
  (November 26, 2026): the manifest has no `com.google.android.gms.permission.AD_ID`.
  RevenueCat's SDK includes Google's AdvertisingIdClient, but only reads it
  when the app calls `collectDeviceIdentifiers()`, which it never does. Without
  the permission Android 13+ returns zeros anyway. If an ads or attribution
  SDK is ever added, this answer changes.

## 8. Government apps

- **No.**

## 9. Financial features

- **My app doesn't provide any financial features.**

## 10. Health apps

- Features: **Activity and fitness** (workouts and runs; Android doesn't count steps) and **Nutrition
  and weight management** (food diary, calories, weigh-ins).
- Not a medical device, no medical or clinical features, not regulated health.
- The app is not Health Connect integrated (no Health Connect permissions).

## 11. App-level trader status and Terms of Service

- Trader status applies to this app: **Yes** (Bluestem Software LLC).
- Terms of Service link: `https://bluestemsoftware.com/rust-strength/terms.html`

## After the first app bundle is uploaded

Play adds one more declaration once it sees the app's permissions:

- **Foreground service: location** (`FOREGROUND_SERVICE_LOCATION`). Use case:
  the user starts recording a run; location is tracked until they finish, with
  a notification showing. Needs a short video of starting a run and the
  notification (record it on a phone with notifications allowed).
