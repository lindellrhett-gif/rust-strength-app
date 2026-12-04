# Moderation runbook

Rust Strength lets people write usernames, display names, and names for their
own exercises, machines, gyms, presets, workouts and activities. Accepted
friends see that text. That makes this an app with user-generated content, and
App Store Review Guideline 1.2 expects three things of one:

1. A way to report objectionable content or users. **Built** — any profile has a
   Report action.
2. A way to block an abusive user. **Built** — blocking also tears down the
   friendship in both directions.
3. **Acting on reports promptly.** That is this document. Apple's wording is
   "ejecting the offending user", and reviewers have been known to ask what the
   process is.

From the update after 1.3, people can also add one photo to a finished
workout, which their friends see on the feed. Photos have their own steps:
an automatic check before they post, a Report photo action, and the
procedures in **Workout photos** below.

There is no moderation screen inside the app. With one operator and a queue in
single digits, the Supabase SQL editor is the tool, and an admin surface inside
the consumer app would be new attack surface for no benefit. Revisit that if the
queue ever stops fitting on one screen.

---

## The routine

**Check the queue once a day while the app is live.** It takes ten seconds when
it is empty, which it usually will be. Put it next to something you already do
daily.

Open the Supabase dashboard for the project, go to **SQL Editor**, and run:

```sql
select * from v_open_reports where status = 'open';
```

Empty result, you are done.

---

## Working a report

**1. Read what the reported account has actually written.**

```sql
select * from rpc_admin_user_text('<reported_id from the queue>');
```

That returns every piece of free text that account has put in front of another
person, in one list. Most reports are about a username or a display name.

**2. Look at whether this is a pattern.** The queue's `reports_against` column
counts every report ever filed against that account. One report from one person
is a different situation from four reports from four people.

**3. Decide, and act.**

*Offensive username or display name* — clear it and force them to pick again:

```sql
update profiles
set username = 'lifter_' || substr(md5(random()::text), 1, 6),
    display_name = null,
    username_chosen = false
where user_id = '<reported_id>';
```

Setting `username_chosen` back to false means they stop appearing in search
until they choose a new handle, and the app prompts them to.

*Harassment, or a repeat offender* — ban the account. Supabase has this built
in: **Authentication → Users → find the user → Ban user**. Pick a duration.
A banned user cannot sign in; their data is untouched, so a ban is reversible
in a way that deletion is not.

*Serious or repeated abuse* — delete the account outright. In the same
Authentication → Users screen, delete the user. Everything cascades. This cannot
be undone.

*Nothing wrong* — dismiss it. Do not leave it open.

**4. Close the report. Always.** An open queue that is really all handled is
worse than no queue.

```sql
update user_reports
set status = 'actioned',        -- or 'dismissed'
    reviewed_at = now(),
    reviewer_note = 'Reset username; first offence.'
where id = '<report id>';
```

The note is for the next report about the same person, which is the one where
history matters.

---

## If you want to be told instead of remembering

Supabase can fire a **Database Webhook** on insert into `user_reports` and call
an email service. Two things to weigh before you do it:

- An email provider that receives report contents becomes a **subprocessor**,
  and the privacy policy's "who we share with" section would need to say so.
- The report row contains the reporter's id, the reported id, and whatever the
  reporter typed. Send as little of that as you can — a "there is a new report"
  ping with no content is enough to make you go and look.

With no users yet, the daily check is the proportionate answer. Set up the
webhook when the queue starts arriving faster than you check it.

---

## What to tell App Review

If they ask about content moderation, the honest answer is short:

> Users can report any friend's profile from its ... button, report any
> workout photo from the ... on the feed card, and block any user, which also
> removes the friendship. A reported photo is hidden from the reporter at
> once. Every workout photo is checked automatically before friends can see
> it, and one that fails is never posted. Reports go to a queue the developer
> reviews daily. Depending on severity the response is removing the photo,
> resetting an offensive username, banning the account, or deleting it. There
> is no public content and no free-text messaging between users. Other people
> see only friends' usernames, display names, the names someone gives their
> own exercises and sessions, and workout photos.

Keep that last sentence true. Adding comments or direct messages would change
the moderation burden completely.

---

## Workout photos

Migration 0054. One photo per finished workout, seen only by friends who can
see that workout. Two Storage buckets:
- **workout-photo-uploads**: what phones upload. Only the server reads it,
  and leftovers go after a day.
- **workout-photos**: what friends see. Only the server writes it, so each
  file is exactly the bytes Claude checked, with their metadata taken out.
  Files are named `<user id>/<random>.jpg`.

`photo_files` tracks every published file and its state: `checking` while
Claude looks at it, `live` while it's a workout's photo, `retired` once
nothing shows it, and `deleting` while cleanup removes it. `photo_holds`
says why a file must be kept, one row per reason.

### What happens without you

- **Before it posts**, the person agrees once to photos being sent to
  Anthropic for the check. Then the photo-check function has Claude look at
  the photo (`supabase/functions/_shared/photoCheck.ts` has the rules). One
  that fails is never shown to anyone, and the person is told it can't be
  posted, with the support address. Its file is retired and deleted within a
  few hours. The exception is a refusal for `minor_at_risk`, or one Claude's
  own safety system declined (`declined`): it gets a **child_safety hold**,
  in the same step as the verdict, and is kept until you release it. Every
  check is in `photo_checks`.
- **Report photo** files a report naming the exact file the reporter saw,
  puts a **report hold** on that file, and hides that workout's photos from
  the reporter at once. Only photos that passed their check can be reported.
  The owner can still take the photo off the workout, but the file is kept.
- **Closing a report** (setting its status to anything but `open`) releases
  its hold, and reopening it holds the file again (unless cleanup had
  already started deleting it). Deleting a report doesn't release it, so a
  reporter deleting their account leaves the hold, with a note of what they
  reported.
- **Deleted accounts:** the account's photos come off and their files are
  retired, but holds stay, each with the owner's username, display name and
  email as they were when the hold was made.
- **photo-cleanup** runs hourly. It deletes published files retired more
  than an hour ago that have no active hold, and uploads more than a day old.
  A report and a deletion can't cross: a file is either reported and kept,
  or already being deleted and can't be reported.

### The daily check

```sql
select * from v_open_reports where status = 'open' and photo_path is not null;
select * from v_photo_holds;              -- child_safety first
select * from v_photo_checks_unresolved;  -- checks that never finished
```

To look at a photo, open **Storage → workout-photos**, go to the folder named
by the first part of the path, and open the file. Don't download it.

### A reported photo

1. Look at the photo, and at `reports_against` for a pattern.
2. Decide:
   - **Nothing wrong:** dismiss the report (step 3). Don't touch the file.
     If it's still on the workout it stays there; if the owner had removed
     it, cleanup deletes it once no hold is left.
   - **It breaks the rules:** take it off the workout, then close the report
     as actioned. Taking it off retires the file. If the owner had already
     removed or replaced it, this does nothing, which is fine.

     ```sql
     delete from workout_photos where object_path = '<photo_path>';
     ```

     Then decide about the account as for any report (ban for repeats or
     anything serious), and email the person (template above), naming the
     photo and the rule. If the owner's account is gone (`owner_exists` is
     false in `v_photo_holds`), there's nobody to act against or tell.
   - **Possible child sexual abuse material:** stop, and follow **Child
     sexual abuse material** below. Don't close the report or delete
     anything.
3. **Close every open report on that file at once.** Each one holds the
   file, and closing it releases its hold:

   ```sql
   update user_reports
   set status = 'actioned',        -- or 'dismissed'
       reviewed_at = now(),
       reviewer_note = 'Photo removed; first offence.'
   where photo_path = '<photo_path>' and status = 'open';
   ```

4. **A report hold with no report** (`report_status` is null in
   `v_photo_holds`): the reporter deleted their account. Its `context` says
   what they reported. Decide the same way, then release the hold by hand:

   ```sql
   update photo_holds
   set released_at = now(), release_note = 'Reviewed: <what you decided>'
   where id = <hold id>;
   ```

The reporter keeps not seeing photos on that workout either way. Cleanup
deletes a retired file within a couple of hours of its last hold going.

### A child-safety hold

`v_photo_holds` lists these first (`reason = 'child_safety'`): photos Claude
refused because they may show a child at risk, or that Claude's safety system
wouldn't look at. Nobody but you can see them. Look at each one the same
day. Most will be false alarms: a kid at a gym in ordinary clothes, or
something the safety system was over-cautious about. A refusal by Claude
isn't by itself knowledge that a photo is abuse material; your review is.

- **Not abuse material:** release the hold. The file was never shown, so
  cleanup deletes it within a couple of hours.

  ```sql
  update photo_holds
  set released_at = now(), release_note = 'Reviewed <date>: not CSAM (<why>)'
  where id = <hold id>;
  ```

- **Apparent child sexual abuse material:** follow the next section.

### Child sexual abuse material

This is a legal duty, not a moderation choice. **This section is not legal
advice.** Get a lawyer to review this procedure before photos are turned on,
and again the first time it's used.

Before release:
- Register Bluestem Software as an electronic service provider with NCMEC,
  so you can file CyberTipline reports as a provider (their ESP team gives
  access to the provider reporting form or API).
- Decide who may look at held photos. For now that's Rhett only, signed in
  to the Supabase dashboard with two-factor authentication.

When you find apparent CSAM, in a held photo, a reported one or anywhere
else:
- **Report it to the NCMEC CyberTipline as soon as reasonably possible**
  (18 U.S.C. 2258A). Use the provider reporting route, not the public form.
  Include what the law and NCMEC ask for: the account's identifiers (the
  hold's `context` has the username, display name and email even if the
  account is gone), the date and time of the upload, and the file.
- **Don't download, copy, forward or show it to anyone**, except as the
  report or law enforcement requires.
- **Keep everything.** The law requires preserving what you reported for a
  year after the report, stored securely with access limited to the people
  who need it. Don't release the hold, close the report or delete the
  account's records. Note the report on the hold:

  ```sql
  update photo_holds
  set release_note = 'CyberTipline <number> filed <date>; keep until <date + 1 year>'
  where id = <hold id>;
  ```

- **Ban the account; don't delete it**, so its other records stay. If the
  person deletes it anyway, the hold, the file and the hold's note survive.
- **Record** in your private log: when you first saw it, when you reported,
  the CyberTipline number, what you preserved, and the date preservation
  ends.
- **Release only after the year is up**, or later if law enforcement asks
  you to keep it longer, and write who decided that in `release_note`.

### A check that never finished

`v_photo_checks_unresolved` lists files whose check started more than an
hour ago and never got a verdict (the function stopped part way). The file
isn't on any workout and nobody but you can see it. If `file_exists` is
true, look at it:
- **Fine, or no file:** retire it, and cleanup deletes it. The person can
  add the photo again.

  ```sql
  update photo_files set state = 'retired', retired_at = now()
  where object_path = '<path>' and state = 'checking';
  ```

- **May be CSAM:** add a child-safety hold first, then retire it as above,
  and follow the section above.

  ```sql
  insert into photo_holds (object_path, reason, owner_id, release_note)
  values ('<path>', 'child_safety', '<owner_id>', 'Found in an unfinished check');
  ```

There's no way to approve a photo by hand.

### A complaint about an automatic refusal

The person sees the support address when a photo is refused. Reply as for any
complaint. The check's verdict and category are in `photo_checks`
(`select * from photo_checks where user_id = '<id>' order by created_at desc`).
There's no way to approve a refused photo by hand. If the check was wrong,
say so and suggest another shot of the same thing. If it keeps refusing
ordinary photos, note which, so the rules in `photoCheck.ts` can be adjusted.

---

## Users outside the United States (added November 7, 2026)

Version 1.2 is meant for Canada, the UK and the EU as well. Their rules add a
few steps to the routine above. They're small at this size, but they apply
from the first user there. Not reviewed by a lawyer.

### Reports can come from anyone

The Terms (section 6) say anyone, with or without an account, can report
illegal content by email. Treat an email to the support address that points at
something in the app the same as an in-app report:
- log it (see "Keep a record" below);
- find the account with `rpc_admin_user_text`;
- decide.

If they gave a name and address, tell them what you decided.

This is the EU Digital Services Act's notice-and-action duty (Article 16),
which applies to hosting services of every size.

### Always tell the person why

Whenever you reset a name, ban or delete an account, email the account's
address. The Terms promise it, and Article 17 of the Act requires it for EU
users. Do it for everyone; it's the same email. Skip it only if the law
forbids telling them, or telling them would put someone at risk.

Template:

> Subject: About your Rust Strength account
>
> We have [reset your username / suspended your account until DATE /
> deleted your account] on DATE.
>
> Why: [what was written, or what happened, in a sentence].
> This breaks section 4 of our Terms of Service ([the rule]) [and/or: is
> illegal under [the law], as far as we can tell].
>
> How we decided: a person reviewed it. (Workout photos are also checked
> automatically before they're posted; a photo that fails is never shown
> and the app says why.)
>
> If you think we got it wrong, reply to this email and a person will look at
> it again.

Reply in French to someone who writes in French.

### Threats to someone's life or safety

If a report or anything you read gives you reason to suspect a crime that
threatens someone's life or safety:
- **In the US:** call 911, or the local police where the person is, when it's
  urgent.
- **For an EU user:** the Act (Article 18) also requires telling the police or
  judicial authorities of the EU country concerned, with what you know.

Keep a copy of what you saw. Don't delete the account first, unless it is
actively being used to cause harm: the evidence goes with it.

### Complaints about moderation

People can email to complain:
- about a decision;
- about how a report was handled;
- about how the app meets its UK Online Safety Act duties (Terms, section 6).

Answer every complaint, normally within 14 days, saying what you looked at and
what you decided. For the UK Act's assessments and the measures they rely on,
see `legal/UK_ONLINE_SAFETY.md`.

### Keep a record outside the database

A report row is deleted when either account is deleted, so the database isn't
a record. Keep a private log (the same kind of spreadsheet as for privacy
requests, outside this repo), one row per report, notice or complaint:
- the date;
- who reported it, if known;
- what it was about;
- what you decided and why;
- when you told the person.

Keep rows for two years, and avoid copying in more of anyone's text than you
need. The UK Act expects records of moderation and of the risk assessments.
Under the EU Act, the record is the evidence the reasons were given.

### What doesn't apply at this size

Under the Digital Services Act, micro and small enterprises don't have to:
- publish transparency reports (Article 15);
- meet the extra duties of online platforms (Articles 19 to 28).

Bluestem Software LLC is a micro enterprise. Every hosting service must still
have:
- the contact point (Articles 11 and 12, in the Terms);
- the legal representative (Article 13, still to be appointed);
- clear moderation rules (Article 14, Terms sections 4 and 6);
- the duties above (Articles 16 to 18).

### Answer in French

Quebec users have the right to be served in French. When a report, complaint
or reply arrives in French, answer in French. A translation tool is fine.
