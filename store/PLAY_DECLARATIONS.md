# Google Play declarations (draft for review)

Play Console > Rust Strength > Policy and programs > App content lists 11
declarations. These are proposed answers, worked out from the app's code, the
Privacy Policy and the iOS App Privacy answers in `store/APP_STORE_LISTING.md`.
**Nothing here has been entered in Play Console yet.** Each one is a statement
Bluestem Software LLC makes to Google; check it, then enter it (or say so and
it can be entered for you).

Where an answer depends on something not yet decided, it is marked **Decide**.

## 1. Privacy policy

- URL: `https://lindellrhett-gif.github.io/rust-strength/privacy.html`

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
RevenueCat and Open Food Facts).
**Do you provide a way for users to request that their data is deleted?** Yes,
in the app (Profile > Privacy & legal > Delete account). Play also requires a
**web link** where someone can ask for deletion without the app. **Decide:**
there isn't one yet; a short page on the GitHub Pages site saying how to
delete in the app, or to email support, would do.

Data types (for every one: **Collected: yes. Shared: no**, since Supabase and
RevenueCat process it for us as service providers. **Processed ephemerally:
no. Purpose: App functionality** only, plus Account management where noted):

| Play category | Data type | Required or optional | What it is |
|---|---|---|---|
| Location | Precise location | Optional | A recorded run's route, and privacy zones |
| Personal info | Email address | Required | Sign-in and password reset (Account management too) |
| Personal info | User IDs | Required | Account id and username (Account management too) |
| Health and fitness | Health info | Optional | Bodyweight, food diary, water, weigh-ins, nutrition goals, and the goal calculator's height, birth year, sex and activity level |
| Health and fitness | Fitness info | Required | Workouts, sets, activities, runs, distance, calories; steps only if shared |
| Financial info | Purchase history | Optional | Which Pro plan was bought, when, and whether it renews (via RevenueCat) |
| App activity | Other user-generated content | Optional | Usernames, display names, names of exercises, machines, presets, foods, recipes and meals, day notes, reactions, reports |

Leave unticked, with the reason:

- Name: Google sign-in sends a name and photo link, which the app deletes
  before they are saved (Privacy Policy, section 1). **Decide** whether that
  counts as "processed ephemerally" (then it can be left out, as on iOS).
- Device or other IDs: no advertising id (the merged manifest has no AD_ID
  permission), no push token.
- App info and performance (crash logs, diagnostics): none collected.
- Photos and videos: the barcode scanner reads the camera on the phone only.
- Search history, messages, contacts, calendar, files: none.

**SDKs to check before submitting:** Google Maps SDK (once the Maps key is on)
and Google Play services sign-in each have Google's own data-safety guidance;
RevenueCat publishes a Play data-safety page too. If either says it collects
something the table above leaves out (for example diagnostics), add it.

## 7. Advertising ID

- Does your app use advertising ID? **No.**

## 8. Government apps

- **No.**

## 9. Financial features

- **My app doesn't provide any financial features.**

## 10. Health apps

- Features: **Activity and fitness** (workouts, runs, steps) and **Nutrition
  and weight management** (food diary, calories, weigh-ins).
- Not a medical device, no medical or clinical features, not regulated health.
- The app is not Health Connect integrated (no Health Connect permissions).

## 11. App-level trader status and Terms of Service

- Trader status applies to this app: **Yes** (Bluestem Software LLC).
- Terms of Service link: `https://lindellrhett-gif.github.io/rust-strength/terms.html`

## After the first app bundle is uploaded

Play adds one more declaration once it sees the app's permissions:

- **Foreground service: location** (`FOREGROUND_SERVICE_LOCATION`). Use case:
  the user starts recording a run; location is tracked until they finish, with
  a notification showing. Needs a short video of starting a run and the
  notification (record it on a phone with notifications allowed).
