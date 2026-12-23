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

From the update after 1.3, adults (people who say they are 18 or older)
can also add one photo to a finished workout, which their friends see on
the feed. Friends of any age the app allows (13 and up, older in some
countries) can see those photos, but nobody under 18 can add one. Photos
have their own steps: an automatic check before they post, a Report photo
action, a staff escalation path for serious photos, and the procedures in
**Workout photos** below.

From the version with leagues (migration 0067), people also pick a team name,
and whoever starts a league names it. Everyone in the league sees those names
and each other's usernames, friends or not. See **League and team names**
below.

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
`league team` rows are the team names they use now, and `league` rows are the
names of the leagues they run.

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
> once. Only adults (18 and over) can add a photo, and every workout photo is
> checked automatically before friends can see it; one that fails is never
> posted. A photo that may be illegal is taken down at once, kept securely as
> evidence and reported to the authorities. Reports go to a queue the developer
> reviews daily. Depending on severity the response is removing the photo,
> resetting an offensive username, banning the account, or deleting it. There
> is no public content and no free-text messaging between users. Other people
> see only friends' usernames, display names, the names someone gives their
> own exercises and sessions, and workout photos. In a league, which people
> join by invite or with a code, the people in it also see each other's
> username, team name and the league's name, and can send each other a cheer
> picked from a fixed list. League and team names are filtered when they're
> typed, and anyone in a league can be reported, and then blocked, from its
> settings.

Keep that description of what people see true. Until leagues ship, leave out
everything from "In a league". Adding comments or direct messages would change
the moderation burden completely.

---

## Workout photos

Migration 0055. One photo per finished workout, seen only by friends who can
see that workout. Only people who say they're 18 or older can add photos
(Rhett, December 4, 2026); friends of any age see them. Three Storage
buckets:
- **workout-photo-uploads**: what phones upload. Only the server reads it,
  and leftovers go after a day. At most 10 per person wait at once.
- **workout-photos**: what friends see. Only the server writes it. Each file
  is the picture decoded and encoded afresh by the server, so nothing but the
  pixels survive, and it's exactly the bytes Claude checked. Files are named
  `<user id>/<workout id>_<random>.jpg`.
- **workout-photo-evidence**: copies kept for serious cases. Nobody signed in
  to the app can reach it.

`photo_files` tracks every published file and its state: `checking` while
Claude looks at it, `live` while it's a workout's photo, `retired` once
nothing shows it, and `deleting` while cleanup removes it. `photo_holds`
says why a file must be kept, one row per reason. `photo_cases` is for
serious cases (below).

### What happens without you

- **Before the first photo**, the person says they're 18 or older and agrees
  to photos being sent to Anthropic for the check. Then the photo-check
  function has Claude look at each photo (`supabase/functions/_shared/photoCheck.ts`
  has the rules). One that fails is never shown to anyone, and the person is
  told it can't be posted, with the support address (not the category).
  Its file is retired and deleted within a few hours. The exception is a
  refusal for `minor_at_risk`, or one Claude's own safety system declined
  (`declined`): it gets a **child_safety hold**, in the same step as the
  verdict, and is kept until you release it. Every check is in
  `photo_checks`, with who it was from and when it was uploaded, noted when
  it started.
- **Report photo** files a report naming the exact file the reporter saw,
  puts a **report hold** on that file, and hides that workout's photos from
  the reporter at once. Only photos that passed their check can be reported.
  The owner can still take the photo off the workout, but the file is kept.
- **Closing a report** (setting its status to anything but `open`) releases
  its hold. Reopening it holds the file again; if cleanup has already started
  deleting the file, the reopen is refused with a message, and you add a
  note instead. Deleting a report doesn't release its hold. A report goes
  when either the reporter's or the owner's account is deleted, so a hold
  whose report is gone doesn't tell you which.
- **Deleted accounts:** the account's photos come off and their files are
  retired, but holds stay, each with the owner's (and, for a report, the
  reporter's) username, display name and email as they were when the hold
  was made.
- **photo-cleanup** runs hourly. It deletes published files retired more
  than an hour ago that have no active hold, uploads more than a day old,
  and the evidence copies of released cases. A hold and a deletion can't
  cross: a file is either held and kept, or already being deleted and can't
  be held. Released holds, and what they noted, are deleted 180 days after
  release. Checks are deleted once their file has gone and they're 30 days
  old.

### The daily check

```sql
select * from v_open_reports where status = 'open' and photo_path is not null;
select * from v_photo_holds;              -- child_safety first, then cases, then reports
select * from v_photo_checks_unresolved;  -- checks that never finished
select * from v_photo_cases where released_at is null;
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
   - **Possible child sexual abuse material, or anything else that may need
     reporting to the police:** escalate it now (**A serious case** below).
     That takes it off the feed straight away. Don't close the report first.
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
   `v_photo_holds`): the reporter's or the owner's account was deleted. Its
   `context` says who reported it and what they said. Decide the same way,
   then release the hold by hand:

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
wouldn't look at. They were never shown to anyone. Look at each one the same
day. Most will be false alarms: a kid at a gym in ordinary clothes, or
something the safety system was over-cautious about. A refusal by Claude
alone is inconclusive; what you see, and anything else you know about the
account, decides.

- **Not abuse material:** release the hold. Cleanup deletes the file within
  a couple of hours.

  ```sql
  update photo_holds
  set released_at = now(), release_note = 'Reviewed <date>: not CSAM (<why>)'
  where id = <hold id>;
  ```

- **Apparent child sexual abuse material, or you can't tell:** escalate it
  (next section) and get advice.

### A serious case

One step takes a photo off the feed, makes a restricted evidence copy, kills
links already handed out, and opens a case with everything known about it.
Run it from a terminal (the secret is in your password manager):

```sh
curl -X POST https://<project>.supabase.co/functions/v1/photo-escalate \
  -H "x-staff-secret: $PHOTO_STAFF_SECRET" -H "Content-Type: application/json" \
  -d '{"objectPath":"<photo_path>","note":"<why, in a sentence>"}'
```

It answers with the case number. If it reports a failed step, run the same
command again: the photo is already off the feed and held, and it carries on
where it stopped. Then:

- The case (`v_photo_cases`) holds the evidence path and a snapshot of the
  owner, the check, every report on the photo (with each reporter's
  details) and every hold's note. It isn't touched by closing reports or by
  either account being deleted.
- The original is deleted from workout-photos, so a link a friend already
  had stops working within about a minute. Copies already on a friend's
  phone can't be recalled.
- Ban the account (don't delete it) if it's abuse material, and close the
  reports as actioned.

### Child sexual abuse material

This is a legal duty, not a moderation choice. **This section is not legal
advice.** Get a lawyer to review this procedure before photos are turned on,
and again the first time it's used.

Before release:
- Register Bluestem Software as an electronic service provider with NCMEC,
  so you can file CyberTipline reports as a provider.
- Decide who may look at held photos and cases. For now that's Rhett only,
  signed in to the Supabase dashboard with two-factor authentication. The
  evidence bucket and the staff secret are for that person only.
- Ask the lawyer what context needs keeping for a case, how long, and what
  to do if law enforcement asks for more.

The same duty covers more than images. Report to the CyberTipline any
apparent child sex trafficking or enticement of a child (for example, an
adult using a photo, a username or a report to arrange meeting a child), as
well as abuse material.

When you have apparent CSAM, from a held photo, a report, or anything else
you learn:
- **Escalate it first** (above), so it's off the feed and preserved.
- **Report it to the NCMEC CyberTipline as soon as reasonably possible**
  (18 U.S.C. 2258A). Use the provider route, not the public form. Include
  what NCMEC asks for: the account's identifiers (from the case's
  `context`, even if the account is gone), the date and time of the upload
  (`upload_created_at`), the internet addresses of the request that sent
  the photo for checking (`context->'file'->>'upload_ip'`: the
  X-Forwarded-For list; the last entries are the ones Supabase added, and
  the person's own address is normally the first), and the file.
- **Don't tip anyone off.** Don't tell the person, the reporter or anyone
  else that a report was made to NCMEC or the police. Ban or delete the
  account only after the report, and say only that it broke the Terms. A
  statement of reasons is not owed where giving one would get in the way
  of an investigation.
- **The owner's other photos** are held by the escalation too (holds with
  the note `case <id>: same owner`, listed in the case's
  `owner_other_files`). They stay on the feed. Look at them; escalate any
  that also need it, and release the rest:

  ```sql
  update photo_holds set released_at = now(), release_note = 'case <id>: reviewed, nothing to report'
  where release_note = 'case <id>: same owner' and released_at is null;
  ```

- **UK users:** a report about a UK user or a UK child also goes to the
  National Crime Agency, through its CSEA reporting portal (register the
  service there before launch in the UK). NCMEC shares with UK police too,
  but the Online Safety Act duty is to the NCA.
- **Don't download, copy, forward or show it to anyone**, except as the
  report or law enforcement requires.
- **Record the report on the case.** The law requires preserving what you
  reported for a year from the completed submission, stored securely with
  access limited to the people who need it. The case can't be released
  before `preserve_until`:

  ```sql
  update photo_cases
  set cybertip_report = '<number>', reported_at = '<when submitted>',
      preserve_until = '<submitted date + 1 year>'
  where id = <case id>;
  ```

  If law enforcement asks you to keep it longer, move `preserve_until` and
  say why in `release_note`. If law enforcement asks you to destroy it
  (18 U.S.C. 2258B(c)), record who asked and release it straight away,
  even before `preserve_until`:

  ```sql
  update photo_cases
  set destruction_requested_by = '<agency, officer, reference>',
      released_at = now(), release_authorized_by = '<name>'
  where id = <case id>;
  ```
- **Record** in your private log: when you first saw it, when you reported,
  the CyberTipline number, what's preserved, and when preservation ends.
- **Release only after `preserve_until`**, naming who authorised it.
  Cleanup then deletes the evidence copy and empties the case's snapshot;
  the dates and the report number stay.

  ```sql
  update photo_cases
  set released_at = now(), release_authorized_by = '<name>', release_note = '<why>'
  where id = <case id>;
  ```

A case opened for something that turns out not to need reporting can be
released straight away (no `preserve_until`), with a note.

### A check that never finished

`v_photo_checks_unresolved` lists files whose check started more than an
hour ago and never got a verdict (the function stopped part way), with who
it was from. The file isn't on any workout and nobody but you can see it. If
`file_exists` is true, look at it:
- **Fine, or no file:** close it in one step. The check is marked closed,
  can't finish later, and cleanup deletes the file. The person can add the
  photo again.

  ```sql
  select private.staff_close_unfinished_check('<path>', '<what you saw>');
  ```

- **May be CSAM:** escalate it (**A serious case**), which closes the check
  too.

There's no way to approve a photo by hand.

### A complaint about an automatic refusal

The person sees the support address when a photo is refused, but not which
rule the check thought it broke. Reply as for any complaint. The check's
outcome and category are in `photo_checks`
(`select * from photo_checks where user_id = '<id>' order by created_at desc`).
There's no way to approve a refused photo by hand. If the check was wrong,
say so and suggest another shot of the same thing. If it keeps refusing
ordinary photos, note which, so the rules in `photoCheck.ts` can be adjusted.

---

## League and team names

Migration 0067. A league is 2 to 12 people with a team each. Everyone in it
sees every username, every team name and the league's name, whether or not
they're friends. Until the draft starts, so does anyone who is invited or has
the join code. Nobody can write to anyone: the cheers are six fixed phrases
(`src/domain/leagues/cheers.ts`).

### What happens without you

- **The filter.** Every league name and team name goes through
  `private.league_name` on the server when it's typed or changed. It:
  - takes out control characters, and the invisible ones that hide or reverse
    text, and closes up extra spaces;
  - asks for 2 to 30 characters, with at least one letter or number;
  - reads common swaps as the letters they stand for (0 as o, 1 as i, 3 as e,
    @ as a, $ as s and a few more), so "adm1n" is treated as "admin";
  - refuses names that could pass for us: anything with "Rust Strength" or
    "Bluestem" in it, and the words admin, administrator, moderator, official
    and support;
  - refuses a short list of slurs and abuse terms, and a few of them even
    when they're run together or spaced out.
- **What the filter misses.** The list is short on purpose, so ordinary names
  aren't refused, and it's in English only. Some bad names will get through;
  reports cover the rest. To add a word, change the list in a new migration.
  It then applies to names typed after that, not to ones already saved.
- **Blocking.** Two people who have blocked each other see "Hidden team"
  instead of each other's names, and get no cheers from each other. Neither
  can join a league the other is already in.
- **Report** is behind ••• next to a person, in League settings under People.
  It files an ordinary report about that person, in the same queue. The row
  doesn't say which league it came from, unless the reporter wrote it. There
  is no Report on the screen people see before joining, so a bad name seen
  there comes by email.

### Working a report about a league or a team name

1. Read the account's text as usual (`rpc_admin_user_text`). It shows a
   league's name only for the person who runs it now. If the reported name
   isn't there, look at the leagues the person is in:

   ```sql
   select l.id as league_id, l.name as league, l.status,
          m.id as member_id, m.team_name, m.is_commissioner
   from league_members m
   join leagues l on l.id = m.league_id
   where m.user_id = '<reported_id>';
   ```

2. **Rename the team:**

   ```sql
   update league_members
   set team_name = 'Team ' || substr(md5(random()::text), 1, 6)
   where id = '<member_id>';
   ```

   **Rename the league:**

   ```sql
   update leagues
   set name = 'League ' || substr(md5(random()::text), 1, 6)
   where id = '<league_id>';
   ```

   Run these in the SQL editor, which has the service role's full rights:
   nobody signed in to the app can write to these tables. The filter doesn't
   run on a direct update, only the 2 to 30 character limit, so if you type a
   name yourself, keep it neutral. People see the new name the next time their
   league refreshes. The person can rename it again in the app, through the
   filter.

3. Check the username too. Resetting it (above) changes it in every league at
   once. A ban doesn't take someone's team out of a league, so rename the team
   as well if its name was the problem.
4. **To take someone out of a league** (they're using it to harass someone in
   it), do for them what Leave league does. Their goals, lineups and picks in
   that league are deleted, and their team becomes "Former member":

   ```sql
   select private.league_member_leaves('<member_id>');
   ```

5. **To remove a league altogether,** only when the league itself is the abuse.
   It goes for everyone in it, with every team and score, and can't be undone:

   ```sql
   delete from leagues where id = '<league_id>';
   ```

6. Close the report, and tell the person why (the template is under "Always
   tell the person why" below).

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
> We have [reset your username / renamed your team or league / suspended
> your account until DATE / deleted your account] on DATE.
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
