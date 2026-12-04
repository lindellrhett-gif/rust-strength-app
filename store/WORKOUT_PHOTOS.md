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
  JPEG. It needs a connection; offline, the app says so at once. The first
  time, the app asks the person to agree to photos going to Anthropic for
  the check (Cancel, Privacy Policy, Agree and continue), and the server
  refuses a check without that agreement.
- **The check:** the app uploads the file to a private staging bucket
  (`workout-photo-uploads`), which only the server reads. The `photo-check`
  function takes the location, camera details and anything else that isn't
  the picture out of the file, reads its real size, and writes those bytes to
  the published bucket (`workout-photos`), which only the server can write.
  Then it sends those same bytes to Claude (Haiku 5.5) with the photo rules
  in `supabase/functions/_shared/photoCheck.ts`. Only a photo that passes
  goes on the workout, so friends always see exactly what Claude saw. One
  that fails is never shown; the person is told it can't be posted, with the
  support address, and the workout keeps any photo it had. Its file is
  deleted within a few hours, except refusals that may show a child at risk,
  which are held for staff (`legal/MODERATION.md`). Every check is recorded
  in `photo_checks` (kept 30 days after its file goes), and each person
  gets at most 30 checks a day.
- **Who sees it:** exactly who sees the workout on the feed: you, plus
  friends while you share workouts, if neither of you has blocked the other
  (`feed_subject_owner`, 0043). The published bucket is private, and its
  read policy asks the same question each time a link is made. A link
  already made keeps working until it expires, up to an hour, even if the
  friendship ends in the meantime, and phones cache what they've shown.
- **Report photo:** the ••• on a friend's post that has a photo. It files a
  user report naming the exact file the reporter saw (reason
  `inappropriate_photo`, with `photo_path` and `workout_id`), holds that
  file, and hides photos on that workout from the reporter straight away,
  on that phone even before the feed refreshes. One report per person per
  photo. Block is still on the profile.
- **Removing:** the photo comes off the workout and the feed at once, and
  `photo-cleanup` (hourly) deletes the file within a few hours. A file with
  an open report or a child-safety hold is kept until staff release it.
- **Account deletion:** the account's photos come off at once and cleanup
  deletes the files within a few hours. Reported or held files are kept,
  with a note of whose they were, until staff have reviewed them. **Download
  my data** lists the person's photos, their photo checks, when they agreed
  to the check and the photos they've hidden.
- **Android:** if the system closes the app while the camera or picker is
  open, the app offers to add that photo when it's opened again.

## Before it ships

1. **Legal review of the child-safety procedure** (the "Child sexual abuse
   material" section of `legal/MODERATION.md`), and **register with NCMEC**
   as an electronic service provider, before photos are turned on. A
   refusal by Claude isn't knowledge that a photo is abuse material; staff
   review is, and the report then has to be made as soon as reasonably
   possible.
2. **Apply migration 0054** to the live project (SQL editor), with Rhett's OK.
   It creates both buckets and their policies, `workout_photos`,
   `photo_hides`, `photo_files`, `photo_checks`, `photo_holds`,
   `profiles.photo_check_agreed_at`, and the staff views `v_photo_holds` and
   `v_photo_checks_unresolved`. Nothing in 1.3 uses it.
3. **Deploy the functions:**
   - `supabase functions deploy photo-check` (JWT verification on). It uses
     the coach's `ANTHROPIC_API_KEY`, already set.
   - `supabase functions deploy photo-cleanup --no-verify-jwt`, set the
     secret `PHOTO_CLEANUP_SECRET` to a long random string, and add an hourly
     cron job (Dashboard → Integrations → Cron) that POSTs to the function
     with the header `x-cleanup-secret: <that string>`.
   - `delete-account` only has a comment change; redeploying it is optional.
4. **Smart CDN:** check whether the project has it on (Storage settings).
   With it on, a deleted file can stay in the CDN for up to about a minute
   for links already made; the wording below allows for that.
5. **Privacy Policy** (bluestemsoftware.com by hand, then `PRIVACY.md`,
   `PRIVACY_FR.md` and `npm run legal`). It currently says "We do not
   collect your real name, phone number, photos, videos, … camera data",
   that Photos is "add only … cannot see, read or upload any of your
   photos", and that deleting your account deletes your data "immediately".
   All three stop being fully true. Suggested wording below (6). Bump the
   legal version.
6. **Suggested Privacy wording (English):**
   - Section 1, in what we collect: "**Workout photos**, if you add one to a
     finished workout: the photo you take or pick, shrunk, with its location
     and camera details removed. We store it with your account and show it
     only to friends who can see that workout. Before it's shown, it's
     checked automatically (see Section 5). Removing a photo takes it off the
     workout at once, and we delete the file within a few hours. A photo
     someone has reported, or that our check held for review, is kept until
     we've reviewed it, even if you delete your account. A friend who already
     had the photo open can keep seeing it for up to an hour, and copies
     shown on a friend's phone can stay in that phone's cache for a while."
     Take "photos" and "camera data" out of the "We do not collect" list,
     and say instead that the camera picture is used only for a barcode or
     for a workout photo you choose to take.
   - Section 5, the Anthropic row: add "Checks each workout photo before
     friends see it, if you add photos: the photo, with nothing else about
     you." Then, in the paragraph under the table, reuse the existing
     sentence so it covers both: "Anthropic does not use it to train its
     models and deletes it within 30 days, unless it has to keep it longer
     to enforce its usage policy (up to 2 years for content flagged as
     breaking it) or the law requires it." (Check the Anthropic DPA and
     retention terms again before publishing, as for the coach.) In the
     EU/UK transfers paragraph, "for what the AI coach sends it" becomes
     "for what the AI coach and the photo check send it".
   - Section 7, how long we keep it: "We keep the result of each photo check
     (passed or not, and why) while the photo is kept and for 30 days after,
     so we can limit and review checks." And change "your data is deleted immediately" to
     say the photo files go within a few hours, and reported or held photos
     are kept until reviewed.
   - Permissions: "**Camera**, to scan a food barcode or to take a workout
     photo when you choose to." and "**Photos**: the app can add share cards
     to your library. When you add a workout photo, you pick it in the
     system picker, which gives the app only that photo."
   - French versions of each, in `PRIVACY_FR.md` (drafts below, to be checked
     by a French speaker):
     - « **Photos d'entraînement**, si vous en ajoutez une à un entraînement
       terminé : la photo que vous prenez ou choisissez, réduite, sans sa
       position ni les détails de l'appareil. Nous la conservons avec votre
       compte et ne la montrons qu'aux amis qui peuvent voir cet
       entraînement. Avant d'être montrée, elle est vérifiée
       automatiquement (voir la section 5). Retirer une photo la retire
       aussitôt de l'entraînement, et nous supprimons le fichier en quelques
       heures. Une photo signalée, ou retenue par notre vérification pour
       examen, est conservée jusqu'à ce que nous l'ayons examinée, même si
       vous supprimez votre compte. Un ami qui avait déjà la photo ouverte
       peut encore la voir pendant une heure au plus, et les copies affichées
       sur son téléphone peuvent rester un moment dans son cache. »
     - Anthropic : « Vérifie chaque photo d'entraînement avant que vos amis
       ne la voient, si vous ajoutez des photos : la photo, et rien d'autre
       à votre sujet. »
     - « Nous conservons le résultat de chaque vérification de photo
       (acceptée ou non, et pourquoi) tant que la photo est conservée et
       30 jours de plus, afin de limiter et d'examiner les vérifications. »
7. **Terms of Service** (same; `TERMS.md` and `TERMS_FR.md`).
   - **Remove** the sentence in section 6 "A person reviews every report; we
     do not use automated tools to moderate content." Replace it with: "A
     person reviews every report. Workout photos are also checked
     automatically before they're shown, and a photo that fails the check
     isn't posted." (French: « Une personne examine chaque signalement. Les
     photos d'entraînement sont aussi vérifiées automatiquement avant d'être
     montrées, et une photo refusée n'est pas publiée. »)
   - Section 4 (acceptable use) needs photos named, which Apple and Google
     both expect before people can post: "**Photos.** Only post photos you
     took or have the right to share. Don't post nudity or sexual content,
     anything sexualising someone under 18, violence or gore, self-harm,
     hate symbols, illegal drug use, threatening weapons, or anyone's private
     documents. Photos are checked automatically before they're shown, and
     we remove photos and suspend accounts that break these rules. We report
     child sexual abuse material to the authorities." (French: « **Photos.**
     Ne publiez que des photos que vous avez prises ou que vous avez le droit
     de partager. Ne publiez ni nudité ni contenu sexuel, rien qui
     sexualise une personne de moins de 18 ans, ni violence, ni sang, ni
     automutilation, ni symboles haineux, ni consommation de drogues
     illégales, ni armes brandies de façon menaçante, ni documents privés de
     qui que ce soit. Les photos sont vérifiées automatiquement avant d'être
     montrées, et nous retirons les photos et suspendons les comptes qui
     enfreignent ces règles. Nous signalons tout contenu d'abus sexuel sur
     mineur aux autorités. »)
   - In section 6, mention Report photo next to reporting a profile. The
     version bump makes everyone accept the new Terms before they can open
     the app, so they've accepted them before they can post.
8. **App Store privacy label:** add *Photos or Videos*: App Functionality,
   linked to the user, not used for tracking. The app's privacy manifest
   (app.json) already lists it.
9. **Play Data safety:** add *Photos and videos > Photos*: collected, not
   shared (a service provider acting for us doesn't count as sharing, and
   friends see it only because the user posted it), optional, for app
   functionality, encrypted in transit, can be deleted.
10. **Apple guideline 1.2 (user-generated content):** this update has the
    automatic check before posting (the "method for filtering objectionable
    material"), Report photo, blocking, removal, the Terms clause above, and
    the photo procedures in `legal/MODERATION.md`. If review asks, use the
    answer in that file's "What to tell App Review". Google's UGC policy asks
    for the same, plus accepted terms (step 7). Apple 5.1.2 is covered by
    the consent prompt before the first photo.
11. **UK Online Safety Act:** `legal/UK_ONLINE_SAFETY.md` assumes text only.
    Photos, with teens allowed, change the illegal-content and children's
    risk assessments. Update them before release in the UK. The records of
    processing (`legal/RECORDS_OF_PROCESSING.md`, risks R1 and R5 and the
    list near the end) also say there are no photos; update them too.
12. **Australia (social media minimum age):** `legal/AU_SOCIAL_MEDIA_AGE.md`
    lists "photos or video" under "What would change the answer". Its
    conclusion (a health service, so 13 stays the minimum age) already had
    "less margin" after the 1.2 redesign. Reassess before release in
    Australia. If the answer flips, the choices are raising the Australian
    minimum age to 16 for the whole app, or keeping photos off for
    Australian accounts under 16 and arguing the rest of the app still falls
    in the health exclusion. Rhett's call, ideally with a lawyer.
13. **Test on hosted staging and both phones** before submitting: an
    approved photo, a refused one, a replaced and removed one, a report,
    account deletion, the Android restart recovery, and a cleanup run.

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
