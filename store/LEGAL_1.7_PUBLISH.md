# Legal 1.7.0 and the App Store answers for 1.3

Legal 1.7.0 is written into the app (`src/legal/`, version 1.7.0, dated
December 2, 2026) from `store/LEGAL_1.7_DRAFT.md`. Not legal advice; the
wording and whether it's enough are still Rhett's call.

What changed:
- **Privacy Policy** (English and French): the coach in Sections 1, 2, 3, 5
  (Anthropic row), 7, 8, 10 and 13; a COPPA sentence and an under-18
  paragraph in Children.
- **Terms** (English and French): the coach in Sections 1 (AI, not a person,
  crisis lines), 4 (acceptable use) and 9 (the 20 a day and 150 a month limits).
- **Consumer Health Data Policy**: a coach row in section 1, Anthropic as a
  recipient in section 3 (with privacy@anthropic.com), turning the coach off
  under Stop it, and what happens if someone mentions a condition in the chat.
- **New page, `coach-safety.html`**: how the coach handles self-harm and
  crisis messages (the protocol California's SB 243 asks to be published), the
  under-18 notice, and Report. Source: `src/legal/coachSafety.ts`. English
  only.
- **Coach consent screen**: choosing "No, I'm under 18" now also shows "AI
  chatbots may not be right for everyone under 18. A parent or guardian can
  help you decide."
- **Document URLs** in `src/legal/config.ts` now point at
  bluestemsoftware.com/rust-strength (the github.io pages already redirect
  there). `emailConfirmedUrl` stays on github.io until Supabase's Redirect
  URLs list the new address.
- Kept as decided: 13+ minimum (14 in Canada, 16 in the EEA), the self-declared
  "Are you 18 or older?" question and teen mode. No 3-hour reminder.

## 1. Before publishing: two things to confirm in the Anthropic Console

**Both done December 2, 2026.** Retention: 30 days (`anthropicRetentionDays: 30`),
with the exceptions Anthropic's privacy center lists (up to 2 years for content
flagged under its usage policy, or as the law requires). DPA: incorporated
automatically into the Commercial Terms, which cover API keys; it includes the
EU SCCs (Modules 2 and 3), the UK Addendum and a Swiss addendum. The Commercial
Terms say Anthropic may not train models on customer content.

1. **Retention and training.** Console → Settings → Privacy (or the data
   retention terms for the organization): how many days API inputs and outputs
   are kept, and that they aren't used for training. Put the number in
   `src/legal/config.ts`:

   ```ts
   anthropicRetentionDays: 30,
   ```

   Until it's set, the Privacy Policy prints "[Anthropic retention: to be
   confirmed in the Anthropic Console.]" in Sections 5 and 7 (English and
   French), and `npm run legal` refuses to sync the site.

2. **Data processing addendum.** The Privacy Policy now says Anthropic's DPA,
   part of its Commercial Terms, includes the standard contractual clauses and
   the UK addendum (Section 13, "Transfers to the United States"). Check that
   it applies to this account. If it doesn't, delete that sentence from
   `src/legal/privacy.ts` and `src/legal/fr/privacy.ts`.

Both changes need a new build: the app shows these documents when people
accept 1.7.0 on their first launch of 1.3. A production EAS build now fails
while `anthropicRetentionDays` is 0, so the placeholder can't ship by mistake
(development and preview builds still go through).

## 2. Publish the pages on bluestemsoftware.com by hand

Publish when 1.3 goes to App Review (the reviewer reads the policy), not before.

`npm run legal` no longer syncs anywhere unless `SITE_DIR` is set, so the
old github.io redirect pages are safe. Build into a temporary folder, then
copy only the pages below. Since the Android branch was merged in, this
branch also builds `delete-account.html`, which now lists the coach's data
among what gets deleted, so copy it too. Leave `support.html` and
`email-confirmed.html` on the site alone.

```bash
cd ~/Projects/"Rust Strength"/gym-app-nutrition
```

```bash
rm -rf /tmp/rs-legal && mkdir /tmp/rs-legal && SITE_DIR=/tmp/rs-legal npm run legal
```

```bash
cd ~/Projects/"Lindell Labs"/website/rust-strength && for f in privacy terms health-data conditions confidentialite coach-safety index delete-account; do cp /tmp/rs-legal/$f.html ./$f.html; done
```

```bash
cd ~/Projects/"Lindell Labs"/website && git status --short && git diff --stat
```

Expect six changed pages, a new `coach-safety.html`, and one new link on
`index.html`. Then commit and push the website repo as usual:

```bash
git add rust-strength/privacy.html rust-strength/terms.html rust-strength/health-data.html rust-strength/conditions.html rust-strength/confidentialite.html rust-strength/coach-safety.html rust-strength/index.html rust-strength/delete-account.html && git commit -m "Publish legal 1.7.0: the AI coach and the coach-safety page" && git push
```

Check afterwards that these load:
- https://bluestemsoftware.com/rust-strength/privacy.html (Last updated: December 2, 2026, and no square brackets)
- https://bluestemsoftware.com/rust-strength/coach-safety.html

## 3. App Store Connect for 1.3

Checked against App Store Connect on December 2, 2026.

### App Privacy

**No new data types.** The label already lists Email Address, Health,
Fitness, Precise Location, Other User Content, User ID and Purchase History,
all App Functionality, linked, not tracking. The coach's data fits inside them:

| Coach data | Label entry it's under |
|---|---|
| The 8-week training, runs, food and weigh-in summary | Fitness and Health (already declared) |
| Chat messages, answers, notes, check-ins, reports | Other User Content (already declared) |
| "Are you 18 or older?" | Health, like the goal calculator's birth year (the existing judgement call) |

Apple's label doesn't ask which service providers receive data. Anthropic
processes it on our behalf for app functionality, which is still not
tracking, so the answers stay: **App Functionality, Linked: Yes, Tracking:
No**. The privacy manifest in `app.json` already matches.

One judgement call: the `coach_usage` record (when each answer was, its token
count and cost) is a server-side metering record used for the limits. It's
left off, like server logs, since it isn't a record of how someone uses the
app's screens. If you'd rather declare it, add **Other Usage Data** (App
Functionality, linked, not tracking) here and in `app.json` together.

**Privacy Policy URL:** when the 1.3 version exists in App Store Connect,
change it to `https://bluestemsoftware.com/rust-strength/privacy.html`
(App Store Connect only lets the URL change with a new version).

### Age rating

There is no question about AI or chatbots in the current questionnaire. The
current answers stay, with one to reconsider:

| Step | Question | Now | For 1.3 |
|---|---|---|---|
| 1 | Parental Controls / Age Assurance | No / No | No / No. The 18+ question is self-declared, not age assurance |
| 1 | User-Generated Content, Social Media, Shared Location | Yes | Yes |
| 1 | Messaging and Chat | No | **No**: it covers people messaging each other; the coach is not another user |
| 2 | Dating and Relationships (includes "a virtual companion" with sexual or romantic content) | No | No |
| 3 | Medical or Treatment Information | None | **Infrequent** (recommended). The coach doesn't diagnose and sends medical questions to a doctor, but Apple's wording includes "guidance around the management of ... health and wellness", and it does give pain-free exercise swaps |
| 3 | Health or Wellness Topics | Yes | Yes |
| 6 | Contests | Frequent | Frequent |

Step 7 shows the calculated rating. Expect it to stay **13+** (16+ Brazil,
15+ Korea), which matches the 13+ minimum age in the Terms. If it comes out
higher, keep the higher rating rather than changing the answers.

Optional: put `https://bluestemsoftware.com/rust-strength/coach-safety.html`
in **Age Suitability URL**.

### App Review notes: add for 1.3

```
NEW IN 1.3: AI COACH (RUST STRENGTH PRO)
- The coach is in the Today, Food and Progress headers (the chat bubble) and the "Ask your coach" row on Today. The demo account has Pro.
- Before anything is sent, a consent screen names Anthropic, lists what the coach reads (the user's own last 8 weeks of workouts, runs, food diary averages and weigh-ins; never friends' data or Apple Health steps) and asks "Are you 18 or older?". Under 18 turns on a limited mode with no calorie or weight-loss advice. Nothing is sent until "Turn on coach" (guideline 5.1.2(i)).
- Answers are labelled AI. Each chat answer has a Report link. Messages about self-harm always get crisis contacts (988, Samaritans), added by the server if the answer left them out. Protocol: https://bluestemsoftware.com/rust-strength/coach-safety.html
- Turning the coach off on its screen deletes the chat, notes and check-ins.
- Limits: 20 messages a day, 150 a month.
- On first opening 1.3, accounts are asked to accept the updated Terms and Privacy Policy (1.7.0).
```
