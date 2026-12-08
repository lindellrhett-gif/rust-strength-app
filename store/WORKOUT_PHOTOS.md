# Workout photos (1.4.0)

Decided December 4, 2026 (Rhett): one photo per finished workout, shown on
the friends feed. You can add it on the summary screen after a workout or
later from the workout's page, and change or remove it at any time. Each
photo is checked automatically by Claude before friends can see it.

**Adults only can post (Rhett, December 4, replacing "Let teens post").**
Only people who say they are 18 or older can add a photo. Friends of any
age the app allows (13 and up, older in some countries) still see photos on
the feed (Rhett chose "Adults post, everyone sees"). The server enforces the
age answer, not just the app.

**Pro only to post, US only (Rhett, December 7 and 8).** Adding a photo
needs Rust Strength Pro. The server checks it (`has_pro` in the upload
policy and in `photo-check`), and the app offers Pro to free accounts when
they tap Add a photo. Seeing friends' photos stays free, and a photo already
posted stays up if Pro lapses. Photos are offered only where the phone's
region and time zone both say the United States or its territories
(`src/domain/photoRegions.ts`). Everywhere else the app has no Add photo and
no photos on the feed, as before photos. The check runs on the phone, so it
decides which version people get; it isn't proof of where they are. Other
countries wait for their own legal review.

## What it does

- **Adding:** take a photo or pick one. Library photos come through the
  system picker (PHPicker on iOS, Android's photo picker), so the app never
  gets access to the library. The phone shrinks the photo to 1600 px at 80%
  JPEG. It needs a connection; offline, the app says so at once.
- **The first time:** the app asks "Workout photos are for adults" (I'm under
  18 / I'm 18 or older). Under 18 ends there with "Photos are for 18 and
  over". Like the coach's age question, it's a self-declaration. 18 or older
  goes on to the check notice (Cancel, Privacy Policy, Agree and continue):

  > Rust Strength sends each workout photo you add to Anthropic, an AI
  > company, for an automatic safety check before it's added to your
  > workout. This happens even when workout sharing is off. We send the
  > photo without your account details, and Anthropic processes it for us as
  > our Privacy Policy describes. You can choose not to add photos.

  Agreeing records the time, the notice version (1) and the 18+ answer on
  the profile. Only the server can set those columns, and it refuses an
  upload or a check without them, or if the notice version has moved on.
- **The check:** the app uploads the file to a private staging bucket
  (`workout-photo-uploads`), which only the server reads. At most 10
  uploads per person can wait there at once, and an upload the server
  refuses is deleted straight away; leftovers go after a day. The
  `photo-check` function decodes the picture and encodes a fresh JPEG from
  its pixels alone (turned upright first), so nothing else in the original
  file survives: no location, camera details, hidden thumbnails or colour
  profiles. It writes that to the published bucket (`workout-photos`),
  which only the server can write, and sends the same bytes to Claude
  (Haiku 5.5) with the photo rules in
  `supabase/functions/_shared/photoCheck.ts`. Only a photo that passes goes
  on the workout, so friends always see exactly what Claude saw. One that
  fails is never shown; the person is told it can't be posted, with the
  support address, and the workout keeps any photo it had. Its file is
  deleted within a few hours, except refusals that may show a child at
  risk, which are held for staff (`legal/MODERATION.md`). Each person gets
  at most 30 checks a day.
- **Newest wins:** if someone adds a second photo, or removes the photo,
  while an earlier one is still being checked, the earlier one never goes
  on, however late its answer arrives.
- **If the answer is lost:** the app asks the server how the check came out
  for up to about 20 seconds, then says the check is still running and
  refreshes later. A check that never finished is listed for staff.
- **Who sees it:** exactly who sees the workout on the feed: you, plus
  friends while you share workouts, if neither of you has blocked the other
  (`feed_subject_owner`, 0043). The published bucket is private, and its
  read policy asks the same question each time a link is made. The app
  asks for links that last an hour, and a link already made keeps working
  until it expires even if the friendship ends; phones also cache what
  they've shown. Don't promise an exact cut-off.
- **Report photo:** the ••• on a friend's post that has a photo. It files a
  user report naming the exact file the reporter saw (reason
  `inappropriate_photo`, with `photo_path` and `workout_id`), holds that
  file, and hides photos on that workout from the reporter straight away.
  The phone keeps its own list of the photos you reported (the last 500)
  and hides feed photos until that list has loaded, so a cached copy can't
  flash up at launch. One report per person per photo. Block is still on
  the profile.
- **Serious photos:** staff can escalate a photo (`photo-escalate`, staff
  only). It comes off the feed at once, a restricted evidence copy is made
  in a third bucket (`workout-photo-evidence`) that no app user can reach,
  the original is deleted so links already handed out stop working, and a
  case keeps a snapshot of what's known. The case is kept until staff
  release it, never before its preservation date
  (`legal/MODERATION.md`, "A serious case").
- **Removing:** the photo comes off the workout and the feed at once, and
  `photo-cleanup` (hourly) normally deletes the file within a few hours. A
  file with an open report, a child-safety hold or a case is kept until
  staff release it.
- **Account deletion:** the account's photos come off at once and cleanup
  normally deletes the files within a few hours. Reported, held or
  escalated files are kept, with a note of whose they were, until staff
  have reviewed them. **Download my data** lists the person's photos, their
  photo checks, when they agreed to the check and the photos they've
  hidden.
- **How long records last:** a check record is kept while its file is
  tracked; once the file is gone, cleanup deletes checks more than 30 days
  old (counted from when the check started). Reviewed holds, with the
  owner's and reporter's details noted on them, are deleted 180 days after
  staff release them. A case's snapshot is emptied once its evidence copy
  is deleted after release.
- **Android:** if the system closes the app while the camera or picker is
  open, the app offers to add that photo when it's opened again. Not now
  forgets it; Add asks the same age and consent questions first.

## Before it ships

1. **Legal review of the child-safety procedure** (the "Child sexual abuse
   material" and "A serious case" sections of `legal/MODERATION.md`), and
   **register with NCMEC** as an electronic service provider, before photos
   are turned on (Rhett emailed ESPteam@ncmec.org on December 7; the store
   submission waits for it). A refusal by Claude alone is inconclusive. When credible
   information suggests a photo is abuse material, escalate it and report
   as soon as reasonably possible; the lawyer should confirm when the duty
   to report starts.
2. **Apply migration 0055** to the live project (SQL editor), with Rhett's
   OK. It creates the three buckets and their policies (the evidence bucket
   has none), `workout_photos`, `photo_hides`, `photo_files`,
   `photo_checks`, `photo_intents`, `photo_holds`, `photo_cases`, the
   profile columns `photo_check_agreed_at`, `photo_check_notice` and
   `photo_adult_at`, and the staff views `v_photo_holds`,
   `v_photo_checks_unresolved` and `v_photo_cases`. Nothing in 1.3 uses
   it. It stops with "0055 stopped: ..." if an earlier draft left data it
   can't account for; tell Claude if that happens.
3. **Deploy the functions:**
   - `supabase functions deploy photo-check` (JWT verification on). It uses
     the coach's `ANTHROPIC_API_KEY`, already set.
   - `supabase functions deploy photo-cleanup --no-verify-jwt`, set the
     secret `PHOTO_CLEANUP_SECRET` to a long random string, and add an hourly
     cron job (Dashboard → Integrations → Cron) that POSTs to the function
     with the header `x-cleanup-secret: <that string>`.
   - `supabase functions deploy photo-escalate --no-verify-jwt`, and set the
     secret `PHOTO_STAFF_SECRET` to a different long random string, kept in
     the password manager. It isn't called by the app or by cron.
   - `delete-account` only has a comment change; redeploying it is optional.
4. **Smart CDN:** check whether the project has it on (Storage settings).
   With it on, a deleted file can stay in the CDN for a while for links
   already made; the wording below doesn't promise an exact time.
5. **Privacy Policy and Terms:** legal 1.8.0 (December 5) is live and
   covers photos. Draft **1.8.1** (December 8, in this branch) adds "for now
   only in the United States", the upload address kept with each photo, and
   that an account's other photos can be kept with a serious case. It needs
   Rhett's OK to publish on bluestemsoftware.com, and the 1.4.0 build must
   bundle it, so everyone accepts it before they can post.
6. **Smart CDN** (above) and the staging test (13) before the store.
7. **Runbook:** `legal/MODERATION.md` has the photo procedures, the
   CyberTipline steps (abuse material, trafficking, enticement), no
   tip-off, the UK NCA route, and the SQL for a police destruction request.
8. **App Store privacy label:** add *Photos or Videos*: App Functionality,
   linked to the user, not used for tracking. The app's privacy manifest
   (app.json) already lists it. The age rating questionnaire may also ask
   about user-generated content; answer that people can share photos with
   friends and that posting is limited to 18+.
9. **Play Data safety:** add *Photos and videos > Photos*: collected, not
   shared (a service provider acting for us doesn't count as sharing, and
   friends see it only because the user posted it), optional, for app
   functionality, encrypted in transit, can be deleted. In the content
   rating questionnaire, say users can share images with friends.
10. **Apple guideline 1.2 (user-generated content):** this update has the
    automatic check before posting (the "method for filtering objectionable
    material"), Report photo, blocking, removal, the Terms clause above,
    adults-only posting, and the photo procedures in `legal/MODERATION.md`.
    If review asks, use the answer in that file's "What to tell App Review".
    Google's UGC policy asks for the same, plus accepted terms (step 7).
    Apple 5.1.2 is covered by the consent prompt before the first photo.
11. **UK Online Safety Act:** `legal/UK_ONLINE_SAFETY.md` section 11 (all
    kinds low). With photos US only, nothing here blocks 1.4.0. Before the
    UK gets photos: Rhett signs the row in section 9, registers on the NCA's
    CSEA portal (the route is already in `legal/MODERATION.md`), and the
    assessment is redone once the UK's under-16 rules are laid.
    `legal/RECORDS_OF_PROCESSING.md` now has photos (P11, R17).
12. **Australia:** `legal/AU_SOCIAL_MEDIA_AGE.md`. The December 5 hold for
    Australia is replaced by the US-only rule. Photos go on there only
    after an Australian lawyer agrees.
13. **Test on hosted staging and both phones** before submitting: a free
    account (Pro offer, upload refused by the server), a Pro account, a
    phone set to another country (no Add photo, no friends' photos), the age
    question both ways, an approved photo, a refused one, a replaced and
    removed one (including during a check), a report, an escalation with
    harmless test files, account deletion at each stage, the Android
    restart recovery, a cold start with saved reports, and a cleanup run.

## Store text for 1.4.0 (drafts)

**What's New, App Store (en-US) and Play release notes (en-US, under 500
characters):**

> Workout photos: add a photo to a finished workout, and friends who can
> see that workout see it on the feed. Adding photos is part of Rust
> Strength Pro and is for people 18 and over; seeing your friends' photos is
> free. Each photo is checked automatically before friends see it, and you
> can report any photo from the ••• on the post. Available in the United
> States. Also: an updated Privacy Policy and Terms, and fixes.

**Other storefronts and languages** (photos don't show there):

> Updated Privacy Policy and Terms, and fixes and improvements.
>
> Mise à jour de la politique de confidentialité et des conditions, et
> corrections.

**App Review notes, add for 1.4** (keep the whole field under 4,000
characters; condense the 1.3 block if needed):

```
NEW IN 1.4: WORKOUT PHOTOS (RUST STRENGTH PRO, 18+, US ONLY)
- Open a finished workout (Progress > a session, or the summary after Finish). The Photo card has Add a photo. The demo account has Pro.
- Photos are offered only on devices whose Region is United States and whose time zone is a US one. Elsewhere the card and friends' photos don't appear.
- First time: an 18+ question, then a notice that the photo is sent to Anthropic for an automatic safety check. Under 18 cannot post; teens still see friends' photos.
- Each photo is re-encoded on our server (location and camera data removed) and checked by an AI model before anyone else sees it. A refused photo is never shown.
- Friends only: a photo is seen by exactly who can see that workout. Report from the ••• on a friend's post hides it for the reporter at once and sends it for review. Block is on the profile.
- A person reviews reports daily. Abuse material is preserved and reported to NCMEC.
```

Before submitting, post a harmless photo on the demo account's friend, so
the reviewer sees one on the feed, and confirm the demo account still has
Pro on the server (it posts through the same check as everyone).

**App Store Connect:**
- App Privacy: add *Photos or Videos*: App Functionality, linked to the
  user, not used for tracking.
- Age rating: answer the user-generated content question yes (friends
  only, posting 18+, automatic check, report and block). Expect 13+ to stay.

**Play Console:**
- Data safety: add *Photos and videos > Photos*: collected, not shared,
  optional, App functionality, encrypted in transit, can be deleted. The
  check goes to a service provider for us, which isn't sharing.
- Content rating: redo the questionnaire, answering that users can share
  images with each other (friends only).
- The UGC policy: Terms accepted before posting, report and block, removal,
  and the automatic check are all in place.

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
The 30-a-day cap keeps one person from running it up. Re-encoding each photo
takes about half a second of function time.

## New native modules

expo-image-picker, expo-image-manipulator and expo-image, so this needs new
builds on both stores (no over-the-air update). The server uses jpeg-js
0.4.4 (pinned) to re-encode photos.
