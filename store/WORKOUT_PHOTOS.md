# Workout photos (next update after 1.3)

Decided December 4, 2026 (Rhett): one photo per finished workout, shown on
the friends feed. You can add it on the summary screen after a workout or
later from the workout's page, and change or remove it at any time. Each
photo is checked automatically by Claude before friends can see it, and
teens (13 to 17) can post photos like everyone else.

## What it does

- **Adding:** take a photo or pick one. Library photos come through the
  system picker (PHPicker on iOS, Android's photo picker), so the app never
  gets access to the library. The phone shrinks the photo to 1600 px at 80%
  JPEG before sending it, and re-encoding it removes the location and camera
  details. It needs a connection; offline, the app says so at once.
- **The check:** the app uploads the file, then the `photo-check` function
  sends it to Claude (Haiku 5.5) with the photo rules in
  `supabase/functions/_shared/photoCheck.ts`. Only a photo that passes goes
  on the workout. One that fails is never shown; the person is told it can't
  be posted, with the support address, and the workout keeps any photo it
  had. Its file is deleted, except refusals that may show a child at risk,
  which are held for staff (`legal/MODERATION.md`). Every check is recorded
  in `photo_checks`, and each person gets at most 30 checks a day.
- **Who sees it:** exactly who sees the workout on the feed: you, plus
  friends while you share workouts, if neither of you has blocked the other
  (`feed_subject_owner`, 0043). The file sits in a private bucket
  (`workout-photos`, JPEG only, 2 MB a file) whose read policy asks the
  same question, so a link to the file doesn't get around it. The app reads
  photos through signed links that last an hour, and phones cache what
  they've shown.
- **Report photo:** the ••• on a friend's post that has a photo. It files a
  user report naming the exact file the reporter saw (reason
  `inappropriate_photo`, with `photo_path` and `workout_id`) and hides
  photos on that workout from the reporter straight away. One report per
  person per photo. Block is still on the profile.
- **Removing:** the photo comes off the workout and the feed at once, and
  the app deletes the file. A file with an open report on it is kept until
  the report is closed. Anything the app couldn't delete is deleted by the
  hourly `photo-cleanup` function once nothing has used it for a day.
- **Account deletion:** every deletion now goes through the delete-account
  function, which deletes the person's photo files; `photo-cleanup` catches
  anything left, including accounts deleted by older apps. **Download my
  data** lists their photos, their photo checks and the photos they've
  hidden.
- **Android:** if the system closes the app while the camera or picker is
  open, the app offers to add that photo when it's opened again.

## Before it ships

1. **Apply migration 0054** to the live project (SQL editor), with Rhett's OK.
   It creates the bucket, its policies, `photo_checks`, `photo_evidence`
   and the staff view `v_photo_checks_held`. Nothing in 1.3 uses it.
2. **Deploy the functions:**
   - `supabase functions deploy photo-check` (JWT verification on). It uses
     the coach's `ANTHROPIC_API_KEY`, already set.
   - `supabase functions deploy photo-cleanup --no-verify-jwt`, set the
     secret `PHOTO_CLEANUP_SECRET` to a long random string, and add an hourly
     cron job (Dashboard → Integrations → Cron) that POSTs to the function
     with the header `x-cleanup-secret: <that string>`.
   - `supabase functions deploy delete-account`, so a deleted account takes
     its photos with it.
3. **Privacy Policy** (bluestemsoftware.com by hand, English and French). It
   currently says "We do not collect your real name, phone number, photos,
   videos, … camera data", and that Photos is "add only … cannot see, read or
   upload any of your photos". Both stop being true. Suggested wording, close
   to what Codex proposed:
   - In what we collect: "**Workout photos**, if you add one to a finished
     workout: the photo you take or pick, shrunk and with its location and
     camera details removed. We store it with your account and show it only
     to friends who can see that workout. Before it's shown, it's checked
     automatically to keep the feed suitable for everyone (see below).
     Removing a photo takes it off the workout and we then delete the file,
     usually within a day. A photo someone has reported is kept until we've
     reviewed the report. Copies already shown on a friend's phone can stay in
     that phone's cache for a while."
   - In who we share with, next to the coach: "**Anthropic**, to check each
     workout photo before friends see it. Anthropic processes the photo for us
     and keeps it for up to 30 days under its API terms; it doesn't use it to
     train its models." (Check the Anthropic DPA and retention terms again
     before publishing, as for the coach.)
   - In what we keep: "the result of each photo check (passed or not, and
     why), so we can limit and review checks. It's deleted with your account."
   - In permissions: "**Camera**, to scan a food barcode or to take a workout
     photo when you choose to." and "**Photos**: the app can add share cards
     to your library. When you add a workout photo you pick it in the system
     picker, which gives the app only that photo."
   - Bump the legal version and rebuild the in-app copy (`npm run legal`).
4. **Terms of Service** (same; English and French). Section 4 (acceptable
   use) needs photos named, which Apple and Google both expect before people
   can post. Suggested addition: "**Photos.** Only post photos you took or
   have the right to share. Don't post nudity or sexual content, anything
   sexualising someone under 18, violence or gore, self-harm, hate symbols,
   illegal drug use, threatening weapons, or anyone's private documents.
   Photos are checked automatically before they're shown, and we remove
   photos and suspend accounts that break these rules." In section 6,
   mention Report photo next to reporting a profile. The version bump makes
   everyone accept the new Terms before they can open the app, so they've
   accepted them before they can post.
5. **App Store privacy label:** add *Photos or Videos*: App Functionality,
   linked to the user, not used for tracking. The app's privacy manifest
   (app.json) already lists it.
6. **Play Data safety:** add *Photos and videos > Photos*: collected, not
   shared (a service provider acting for us doesn't count as sharing, and
   friends see it only because the user posted it), optional, for app
   functionality, encrypted in transit, can be deleted.
7. **Apple guideline 1.2 (user-generated content):** this update has the
   automatic check before posting (the "method for filtering objectionable
   material"), Report photo, blocking, removal, the Terms clause above, and
   the photo procedures in `legal/MODERATION.md`. If review asks, use the
   answer in that file's "What to tell App Review". Google's UGC policy asks
   for the same, plus accepted terms (step 4).
8. **UK Online Safety Act:** `legal/UK_ONLINE_SAFETY.md` assumes text only.
   Photos, with teens allowed, change the illegal-content and children's
   risk assessments. Update them before release in the UK.
9. **Child safety:** read the "A held photo" steps in `legal/MODERATION.md`
   and get a lawyer's view on reporting to NCMEC. A held or reported photo
   is kept even if its owner deletes their account (`photo_evidence`), so
   the Privacy Policy should say "a photo under review is kept until we've
   reviewed it, even if you delete your account".

## Permission text (app.json)

- Camera: "Rust Strength uses the camera to scan food barcodes, and to take
  a photo for a finished workout when you choose to. Only friends who can see
  that workout see its photo."
- Photos: "Rust Strength adds your workout and run cards to Photos when you
  tap Save to Photos. When you add a photo to a workout, only the photo you
  pick is uploaded, and only friends who can see that workout see it."
- Add to Photos: "Rust Strength saves your workout and run cards to Photos
  when you tap Save to Photos."
- Android permissions are unchanged: CAMERA was already there, and reading
  the library stays blocked.

## Cost

The check uses Claude Haiku 5.5. A 1600 px photo is about 2,500 to 3,000
input tokens, about 0.03 cents a photo, so 1,000 photos cost about 30 cents.
The 30-a-day cap keeps one person from running it up.

## New native modules

expo-image-picker, expo-image-manipulator and expo-image, so this needs new
builds on both stores (no over-the-air update).
