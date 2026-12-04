# Workout photos (next update after 1.3)

Decided December 4, 2026 (Rhett): one photo per finished workout, shown on
the friends feed. You can add it on the summary screen after a workout or
later from the workout's page, and change or remove it at any time.

## What it does

- **Adding:** take a photo or pick one. Library photos come through the
  system picker (PHPicker on iOS, Android's photo picker), so the app never
  gets access to the library. The phone shrinks the photo to 1600 px at 80%
  JPEG before sending it, and re-encoding it removes the location and camera
  details.
- **Who sees it:** exactly who sees the workout on the feed: you, plus
  friends while you share workouts, if neither of you has blocked the other
  (`feed_subject_owner`, 0043). The file sits in a private bucket
  (`workout-photos`, JPEG only, 2 MB a file) whose read policy asks the
  same question, so a link to the file doesn't get around it. The app reads
  photos through signed links that last an hour.
- **Report photo:** the ••• on a friend's post that has a photo. It files a
  user report (reason `inappropriate_photo`, with `photo_path` and
  `workout_id`) and hides photos on that workout from the reporter straight
  away. One report per person per photo. Block is still on the profile.
- **Removing:** the row goes at once, so the photo leaves the feed. The app
  deletes the file through Storage. A file with an open report on it can't
  be deleted, so it's kept for review.
- **Account deletion** removes the person's photo files (delete-account
  function). **Download my data** lists their photos and the ones they've
  hidden.
- **Teens:** they can add photos like everyone else (the feed is
  friends-only). Rhett didn't answer this one; it was the default.

## Before it ships

1. **Apply migration 0054** to the live project (SQL editor), with Rhett's OK.
   It creates the bucket and its policies. The app needs it before the
   photo card does anything. Nothing in 1.3 uses it.
2. **Deploy the delete-account function**, so a deleted account takes its
   photos with it.
3. **Privacy Policy** (bluestemsoftware.com, by hand). It currently says
   "We do not collect your real name, phone number, photos, videos, … camera
   data", and that Photos is "add only … cannot see, read or upload any of
   your photos". Both stop being true. Suggested wording:
   - In what we collect: "**Workout photos**, if you add one: the photo you
     pick or take, shrunk and with its location and camera details removed.
     It is stored with your account and shown only to friends who can see
     that workout. Remove it, or delete the workout or your account, and it is
     deleted."
   - In permissions: "**Camera**, to scan a food barcode or to take a workout
     photo when you choose to." and "**Photos**: the app can add share cards
     to your library. When you add a workout photo you pick it in the system
     picker, which gives the app only that photo."
   - In reports: a reported photo is kept until the report is reviewed.
   - Bump the legal version and rebuild the in-app copy (`npm run legal`).
4. **App Store privacy label:** add *Photos or Videos*: App Functionality,
   linked to the user, not used for tracking. The app's privacy manifest
   (app.json) already lists it.
5. **Play Data safety:** add *Photos and videos > Photos*: collected, not
   shared (people see it only because the user posted it to friends),
   optional, for app functionality, encrypted in transit, can be deleted.
6. **Apple guideline 1.2 (user-generated content):** this update has
   reporting, blocking, a way to remove content, and friends-only
   visibility. Apple also asks for "a method for filtering objectionable
   material". Report plus hide-on-report is the usual answer for a
   friends-only feed. An automatic image scan is the stronger answer if review
   pushes back.
7. **Moderation:** reports show in `v_open_reports` with `photo_path`. Open
   the file in Storage > workout-photos. Apple expects a report to be acted
   on within 24 hours. If the owner already removed the photo, the file is
   still there. Delete it from Storage when you close the report, because
   the app only sweeps it the next time the owner changes that workout's
   photo or deletes the workout.

## Permission text (app.json)

- Camera: "Rust Strength uses the camera to scan food barcodes, and to take
  a photo for a finished workout when you choose to. Only friends who can see
  that workout see its photo."
- Photos: "Rust Strength adds your workout and run cards to Photos when you
  tap Save to Photos. When you add a photo to a workout, only the photo you
  pick is uploaded, and only friends who can see that workout see it."
- Android permissions are unchanged: CAMERA was already there, and reading
  the library stays blocked.

## New native modules

expo-image-picker, expo-image-manipulator and expo-image, so this needs new
builds on both stores (no over-the-air update).
