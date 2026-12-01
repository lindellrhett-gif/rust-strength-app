# Privacy Policy and Terms 1.7.0: draft for the AI coach

A draft for Rhett to review, not legal advice. The wording, and whether it's
enough, are his call (and a lawyer's, if he wants one). Nothing here is in the
app yet: once he's happy, the text goes into `src/legal/privacy.ts`,
`src/legal/terms.ts`, the Consumer Health Data Policy (`src/legal/healthData.ts`)
and the French translations (`src/legal/fr/`), and `LEGAL.version` in
`src/legal/config.ts` goes from 1.6.2 to 1.7.0. That's a minor bump, so
everyone is asked to accept again on their next launch (`src/domain/consent.ts`).

Things to check before publishing, marked **[check]** below:
- Anthropic's current terms for API data: how long inputs and outputs are
  kept, and that they aren't used to train models.
- Whether Anthropic's data processing addendum and its transfer terms (standard
  contractual clauses, the UK addendum) are in place for this account, like
  Supabase's.
- The Washington and other state health-data rules: sharing health data with
  a processor to provide the service the person asked for.

Don't run `npm run legal` on the release branch until the Android branch is
merged (it would overwrite the old site's redirect pages).

---

## Privacy Policy changes

### Section 1, "You give us directly": add

- **What you ask the AI coach (only if you have Pro and turn the coach on).**
  Your messages to the coach, its answers, the notes it writes after your
  workouts and its weekly check-ins, your answer to "Are you 18 or older?", and
  when you turned the coach on. We also keep a record of each time the coach
  answers (when, how long the answer was, and its estimated cost) to apply the
  coach's message limits.

### Section 2, "Health and fitness information": add after the second paragraph

**The AI coach.** If you have ${appName} Pro and turn the coach on, then each
time you ask it something, and after a workout or at the start of a week, we
send a summary of your last 8 weeks to Anthropic, the company whose AI writes
the coach's answers: your workouts and sets, weekly totals, strength trends,
runs and other activities, your food diary averages and goals, your weigh-ins,
your weight unit and rep range, and whether you said you are 18 or older,
along with your message and your recent chat with the coach. Never your email
address, your name or username, your friends' data, your step counts or your
routes. The coach is off until you turn it on, which asks for your consent
separately. Turning it off (on the coach screen) deletes your chat, notes and
check-ins, and nothing more is sent.

### Section 3, "How we use information": add

- To answer your questions in the AI coach and write its workout notes and
  weekly check-ins, if you turn it on

And in the paragraph after the list, change "such as weight suggestions, a
calorie goal, your level and trophies" to "such as weight suggestions, a
calorie goal, the coach's advice, your level and trophies".

### Section 5, "Who we share with": add a row

| Anthropic | Writes the AI coach's answers, notes and check-ins, if you have Pro and turn the coach on | The summary of your training, runs, food diary and weigh-ins described in Section 2, your message and your recent chat with the coach, and whether you said you are 18 or older. Not your email address, name, username or anyone else's data |

And add Anthropic to the sentence after the table: "Supabase, Google,
RevenueCat and Anthropic process this on our behalf under their own security
and privacy terms." **[check]** Then one sentence on Anthropic's retention and
training terms, once confirmed: for example, "Anthropic does not use it to
train its models and keeps it for no more than [N] days."

### Section 7, "How long we keep it": add

Your chat with the coach, its notes and check-ins stay until you delete them,
turn the coach off, or delete your account. The record of each coach answer
(used for the message limits) stays while your account exists.
**[check]** Anthropic keeps what it receives for [N] days.

### Section 8, "Deleting your account": add to the list

"...your food diary (...), your AI coach chat, notes, check-ins and their
usage record, and our record of your subscription."

### Section 10, "Children": add

The AI coach asks whether you are 18 or older. If you say you are not, it
won't give calorie-cutting or weight-loss advice. We keep that yes or no
answer, not your date of birth.

### Section 13, UK and EU table: add a row

| Send a summary of your health information to Anthropic for the AI coach (Section 2) | Your explicit consent, given when you turn the coach on (Article 9(2)(a)). You can withdraw it by turning the coach off |

And under "Transfers to the United States": **[check]** name Anthropic's
transfer terms if they're in place, as for Supabase.

Under "Automated decisions": add "The coach's advice is a suggestion you are
free to ignore."

---

## Terms of Service changes

### Section 1, "Not medical or fitness advice": add

**The AI coach.** The coach's answers, workout notes and check-ins are written
by artificial intelligence from the information you log. They can be wrong or
incomplete, and they are not medical, nutritional or professional advice.
Don't use the coach in place of a doctor, physiotherapist, dietitian or
qualified coach, and stop and get help if something hurts. You are responsible
for what you decide to do.

### Section 9, "${appName} Pro": add

Pro includes the AI coach, with limits on how many messages you can send: 20
in any 24 hours and 150 in any 30 days. Workout notes and weekly check-ins
don't count toward them. We may change these limits, or the AI provider, to
keep the coach working and affordable; if we lower the limits we'll say so in
the app first.

### Section 4, "Acceptable use": add

Don't try to make the coach produce harmful content, get around its limits or
safety rules, or use it for anything other than your own training.

---

## Consumer Health Data Policy changes

Add Anthropic as a recipient, for the AI coach, only if the person turns it
on; list the categories in Section 2 above, and say how to withdraw consent
(turn the coach off).

## App Store Connect

- **App Privacy:** health and fitness data is now also sent to a third-party
  service provider (Anthropic) for app functionality; still not used for
  tracking or advertising. Answer the questions again for "Health & Fitness"
  and "Other User Content" (the chat).
- **Age rating:** answer the questionnaire again; check whether there's a
  question about AI-generated content or chat.
- **App Review notes:** say where the coach is, that it needs Pro and the
  consent screen, and that the demo account can try it.
