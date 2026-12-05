# Workout photos (next update after 1.3)

Decided December 4, 2026 (Rhett): one photo per finished workout, shown on
the friends feed. You can add it on the summary screen after a workout or
later from the workout's page, and change or remove it at any time. Each
photo is checked automatically by Claude before friends can see it.

**Adults only can post (Rhett, December 4, replacing "Let teens post").**
Only people who say they are 18 or older can add a photo. Friends of any
age the app allows (13 and up, older in some countries) still see photos on
the feed (Rhett chose "Adults post, everyone sees"). The server enforces the
age answer, not just the app.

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
   are turned on. A refusal by Claude alone is inconclusive. When credible
   information suggests a photo is abuse material, escalate it and report
   as soon as reasonably possible; the lawyer should confirm when the duty
   to report starts.
2. **Apply migration 0054** to the live project (SQL editor), with Rhett's
   OK. It creates the three buckets and their policies (the evidence bucket
   has none), `workout_photos`, `photo_hides`, `photo_files`,
   `photo_checks`, `photo_intents`, `photo_holds`, `photo_cases`, the
   profile columns `photo_check_agreed_at`, `photo_check_notice` and
   `photo_adult_at`, and the staff views `v_photo_holds`,
   `v_photo_checks_unresolved` and `v_photo_cases`. Nothing in 1.3 uses
   it. It stops with "0054 stopped: ..." if an earlier draft left data it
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
5. **Privacy Policy** (bluestemsoftware.com by hand, then `PRIVACY.md`,
   `PRIVACY_FR.md` and `npm run legal`). It currently says "We do not
   collect your real name, phone number, photos, videos, … camera data",
   that Photos is "add only … cannot see, read or upload any of your
   photos", and that deleting your account deletes your data "immediately".
   All three stop being fully true. Suggested wording below (6). Bump the
   legal version. Publish both languages and rebuild the app's legal copy
   before the update can collect consent.
6. **Suggested Privacy wording.** English and French say the same thing;
   have a French speaker check the French.
   - Section 1, in what we collect:
     - "**Workout photos**, if you're 18 or older and add one to a finished
       workout: the photo you take or pick, shrunk and saved again as a new
       image without its location or camera details. We store it with your
       account and show it only to friends who can see that workout. Before
       it's shown, it's checked automatically (see Section 5). We also note
       when you confirmed you're 18 or older and agreed to the check."
     - « **Photos d'entraînement**, si vous avez 18 ans ou plus et en
       ajoutez une à un entraînement terminé : la photo que vous prenez ou
       choisissez, réduite et enregistrée de nouveau comme une nouvelle
       image, sans sa position ni les détails de l'appareil. Nous la
       conservons avec votre compte et ne la montrons qu'aux amis qui
       peuvent voir cet entraînement. Avant d'être montrée, elle est
       vérifiée automatiquement (voir la section 5). Nous notons aussi
       quand vous avez confirmé avoir 18 ans ou plus et accepté la
       vérification. »
     - Take "photos" and "camera data" out of the "We do not collect" list
       in both languages, and say instead that the camera picture is used
       only for a barcode or for a workout photo you choose to take.
   - Section 5, the Anthropic row:
     - "Checks each workout photo before friends see it, if you add photos.
       We send the photo without adding your account details."
     - « Vérifie chaque photo d'entraînement avant que vos amis ne la
       voient, si vous ajoutez des photos. Nous envoyons la photo à
       Anthropic sans y ajouter les renseignements de votre compte. »
     - In the paragraph under the table, reuse the existing qualified
       sentence so it covers both: "Anthropic does not use it to train its
       models and deletes it within 30 days, unless it has to keep it longer
       to enforce its usage policy (up to 2 years for content flagged as
       breaking it) or the law requires it." Check the Anthropic DPA and
       retention terms again before publishing, as for the coach. In the
       EU/UK transfers paragraph, "for what the AI coach sends it" becomes
       "for what the AI coach and the photo check send it" (« pour ce que
       le coach IA et la vérification des photos lui envoient »).
   - Section 7, how long we keep it (replaces the earlier draft, which
     promised a fixed hour and a fixed 30 days):
     - "Removing a photo takes it off your workout. We normally delete the
       file within a few hours. Temporary uploads, interrupted checks and
       failed deletions can take longer. We may keep photos and related
       account or report information for review or legal preservation,
       including after account deletion. Previously issued links and cached
       copies may remain available for a time. We keep check records while
       the file is tracked. Once that record is removed, routine cleanup
       deletes checks that are more than 30 days old. When we've reviewed a
       reported or held photo, we delete our notes about it, including who
       posted and who reported it, within 180 days. A photo kept as
       evidence of a serious case is kept until the case is closed and the
       law allows its deletion."
     - « Lorsque vous retirez une photo, elle disparaît de votre
       entraînement. Nous supprimons généralement le fichier dans les
       heures qui suivent. Ce délai peut être plus long pour les fichiers
       temporaires, les vérifications interrompues ou les suppressions qui
       ont échoué. Nous pouvons conserver la photo et les renseignements
       liés au compte ou au signalement pour examiner un incident ou
       respecter une obligation légale, même après la suppression du
       compte. Les liens déjà créés et les copies en cache peuvent rester
       accessibles pendant un certain temps. Nous conservons le résultat de
       la vérification tant que le fichier figure dans notre registre. Une
       fois le fichier retiré du registre, le nettoyage périodique supprime
       les résultats de vérification datant de plus de 30 jours. Une fois
       une photo signalée ou retenue examinée, nous supprimons nos notes à
       son sujet, y compris l'identité de la personne qui l'a publiée et de
       celle qui l'a signalée, dans un délai de 180 jours. Une photo
       conservée comme preuve dans un cas grave est gardée jusqu'à la
       clôture du dossier et tant que la loi l'exige. »
     - In the account-deletion paragraph, change "your data is deleted
       immediately" to say photo files normally go within a few hours, and
       reported, held or escalated photos are kept as above (« les fichiers
       photo sont généralement supprimés en quelques heures ; les photos
       signalées, retenues ou conservées comme preuve sont gardées comme
       indiqué ci-dessus »).
   - Permissions:
     - "**Camera**, to scan a food barcode or to take a workout photo when
       you choose to." / « **Appareil photo**, pour lire le code-barres d'un
       aliment ou prendre une photo d'entraînement quand vous le
       choisissez. »
     - "**Photos**: the app can add share cards to your library. When you
       add a workout photo, you pick it in the system picker, which gives
       the app only that photo." / « **Photos** : l'app peut ajouter des
       cartes de partage à votre photothèque. Quand vous ajoutez une photo
       d'entraînement, vous la choisissez dans le sélecteur du système, qui
       ne donne à l'app que cette photo. »
   - Section 10 (Children), a new paragraph after the coach one:
     "**Workout photos and under-18s.** You must say you're 18 or older to
     add a workout photo. People under 18 can see photos their friends post,
     but can't add photos. We keep that answer, not your date of birth." /
     « **Photos d'entraînement et moins de 18 ans.** Vous devez déclarer
     avoir 18 ans ou plus pour ajouter une photo d'entraînement. Les
     personnes de moins de 18 ans peuvent voir les photos publiées par leurs
     amis, mais ne peuvent pas en ajouter. Nous conservons cette réponse, et
     non votre date de naissance. »
7. **Terms of Service** (same; `TERMS.md` and `TERMS_FR.md`).
   - **Remove** the sentence in section 6 "A person reviews every report; we
     do not use automated tools to moderate content." Replace it with: "A
     person reviews every report. Workout photos are also checked
     automatically before they're shown, and a photo that fails the check
     isn't posted." (French: « Une personne examine chaque signalement. Les
     photos d'entraînement sont aussi vérifiées automatiquement avant d'être
     montrées, et une photo refusée n'est pas publiée. »)
   - Section 4 (acceptable use) needs photos named, which Apple and Google
     both expect before people can post. Violence has the same scope in
     both languages ("violence or graphic injury" / « violence ou blessures
     graphiques »):
     - "**Photos.** You must be 18 or older to add photos. Only post photos
       you took or have the right to share. Don't post nudity or sexual
       content, anything sexualising someone under 18, violence or graphic
       injury, self-harm, hate symbols, illegal drug use, threatening
       weapons, or anyone's private documents. Photos are checked
       automatically before they're shown, and we remove photos and suspend
       accounts that break these rules. We report child sexual abuse
       material to the authorities."
     - « **Photos.** Vous devez avoir 18 ans ou plus pour ajouter des
       photos. Ne publiez que des photos que vous avez prises ou que vous
       avez le droit de partager. Ne publiez ni nudité ni contenu sexuel,
       rien qui sexualise une personne de moins de 18 ans, ni violence ou
       blessures graphiques, ni automutilation, ni symboles haineux, ni
       consommation de drogues illégales, ni armes brandies de façon
       menaçante, ni documents privés de qui que ce soit. Les photos sont
       vérifiées automatiquement avant d'être montrées, et nous retirons les
       photos et suspendons les comptes qui enfreignent ces règles. Nous
       signalons tout contenu d'abus sexuel sur mineur aux autorités. »
   - In section 6, mention Report photo next to reporting a profile. The
     version bump makes everyone accept the new Terms before they can open
     the app, so they've accepted them before they can post.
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
11. **UK Online Safety Act:** `legal/UK_ONLINE_SAFETY.md` section 11 is the
    reassessment for photos (December 5). Every kind stays low, on its
    conditions. Before the UK storefront shows photos (its 11.9):
    - NCMEC registration and legal review (step 1);
    - register on the NCA's CSEA reporting portal and add the NCA route to
      `legal/MODERATION.md`, for UK-linked content that NCMEC wouldn't take
      (s 66, in force since April 7, 2026);
    - update `legal/RECORDS_OF_PROCESSING.md` (risks R1 and R5 and the list
      near the end still say there are no photos);
    - reassess when the UK's under-16 social media regulations are laid
      (expected by the end of 2026);
    - Rhett signs the row in section 9.
    No product change is required for the UK.
12. **Australia (social media minimum age):** `legal/AU_SOCIAL_MEDIA_AGE.md`
    has the reassessment (December 5). eSafety now reads a friends feed as a
    recommender, so the app meets all four conditions. The answer rests on
    the health exclusion, which on balance still applies, with less margin.
    Adults-only posting carries no weight for the classification. The
    recommended option is to hold photos for phones set to Australia at
    launch and turn them on after an Australian lawyer agrees. The other
    options are to ship there with a kill switch, or make Australia 16+
    with age assurance. Rhett's call.
13. **Test on hosted staging and both phones** before submitting: the age
    question both ways, an approved photo, a refused one, a replaced and
    removed one (including during a check), a report, an escalation with
    harmless test files, account deletion at each stage, the Android
    restart recovery, a cold start with saved reports, and a cleanup run.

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
