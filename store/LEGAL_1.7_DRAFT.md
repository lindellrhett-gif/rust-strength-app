# Privacy Policy and Terms 1.7.0: draft for the AI coach

**Status, December 2, 2026:** written into `src/legal/` as 1.7.0. What's
left before publishing, and the App Store answers, are in
`store/LEGAL_1.7_PUBLISH.md`.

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

`npm run legal` only syncs the site when `SITE_DIR` is set (since 1.7.0), so it
can't overwrite the old site's redirect pages any more.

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

---

## AI coach: chatbot laws and Anthropic's rules (researched December 1, 2026)

Found from law-firm summaries and Anthropic's own pages, not the statutes
themselves. Every line marked **[check]** needs the enacted text, or a
lawyer, before it's relied on. Not legal advice.

### Does the coach count as a "companion chatbot"?

Most new US chatbot laws cover *companion* chatbots: ones built for an
ongoing, human-like relationship. The coach is a task tool (questions about
your own training), which is the best argument that they don't apply. It isn't
clear-cut, so the cheap course is to meet their core duties anyway, which the
coach mostly already does.

| Law | Covers | In force | What it asks | Coach today |
|---|---|---|---|---|
| California SB 243 | AI that gives "adaptive, human-like responses" and can meet a user's "social needs". Customer-service and business-operations bots are excluded. Arguable for the coach **[check]** | Jan 1, 2026; reports to the Office of Suicide Prevention from July 1, 2027 | Clear notice it's AI; a notice that companion chatbots may not suit some minors; a suicide and self-harm protocol with crisis referrals, **published on the website**; for known minors, a reminder every 3 hours and no sexual content. Private right of action ($1,000 per violation) | AI notice: yes (consent screen, AI tag, the line under the chat). Crisis protocol: yes, since this change. Not yet: the protocol published on the website, and the minors notice |
| New York GBL Article 47 | An "AI companion": keeps prior chats to personalise, **asks unprompted emotional questions**, and sustains dialogue on personal matters (all three) | Nov 5, 2025 | AI notice at the start and every 3 hours; a self-harm protocol. Attorney General, up to $15,000 a day | The instructions now tell the coach not to ask about feelings or personal life beyond training, which keeps it outside the second test. Crisis protocol: yes |
| Oregon SB 1546 | Companion chatbots **[check]** definition | Jan 1, 2027 | AI notices, suicide detection with 988 referrals, annual filings, more for minors. Private right of action | Mostly met; filings would be new if it applies |
| Washington HB 2225 | Companion chatbots **[check]** definition | Jan 1, 2027 | AI notice at the start and every 3 hours (hourly for minors), self-harm protocol | Repeated notices would be new if it applies |
| Nebraska LB 525, Idaho SB 1297, Georgia SB 540 and others | Conversational AI **[check]** | Mostly July 2027 | Similar disclosure and safety duties | Recheck in spring 2027 |
| Tennessee SB 1580 | AI presenting itself as a licensed mental health professional | July 1, 2026 | Don't | The instructions forbid claiming to be a professional |
| EU AI Act, Article 50 | Any AI that talks with people | Aug 2, 2026 (not delayed by the Digital Omnibus) | Tell people they're talking to an AI unless it's obvious | Yes: consent screen and AI tag |

Suggested additions, cheap whatever the answer on coverage:
- A short "How the coach handles self-harm and crisis messages" page on the
  website (the protocol SB 243 asks to be published): the coach stops
  coaching, responds with care, and gives 988, Samaritans 116 123 or a local
  crisis line; the app adds the contacts itself if a message mentions
  self-harm; and someone can report any answer.
- On the consent screen, for under-18s: "AI chatbots may not be right for
  everyone under 18. A parent or guardian can help you decide."
- **[check]** Whether "coach" in a fitness app is a companion chatbot under
  SB 243 and New York's law. If yes, add the 3-hour AI reminder in long chats.

### Anthropic's rules (Usage Policy effective Nov 12, 2026)

- **Consumer chatbots** must tell people they're talking to an AI, at least at
  the start of each chat or in the interface. Met (the AI tag and the line under
  the chat).
- **Products minors use** (Anthropic counts anyone under 18) must follow its
  Guidelines for Organizations Serving Minors (March 16, 2026):
  - safeguards suited to the product: age checks, content moderation and
    filtering, monitoring and reporting, guidance for young users. The coach
    has the 18+ question, teen mode, the code checks on answers, usage records
    and "Report this answer". **[check]** Whether a self-declared age is enough
    "age verification"; the guidelines give no standard;
  - **a public statement of compliance with child-safety and privacy laws**
    such as COPPA. Add a sentence to the Privacy Policy's Children section, for
    example: "The app is not for children under 13 and we don't knowingly
    collect their data (COPPA). Under-18s get a limited coach with no weight-loss
    or calorie targets." **[check]** the app's minimum age and that it matches
    the age rating;
  - Anthropic may supply a child-safety system prompt. None is published;
    use it if Anthropic sends one.
- **High-risk medical use** (diagnosing, treatment plans, medicine or doses)
  needs a qualified person to review each answer before it's shown. "Wellness
  content" (exercise, nutrition, sleep) is excluded. The coach stays on the
  wellness side: it won't diagnose, gives no doses (also checked in code), and
  sends medical conditions to a doctor. **[check]** that a personal training
  or diet plan for a healthy adult counts as wellness content.
- **No pro-eating-disorder content**, restriction or compensatory-exercise
  advice, and no idealising or ranking bodies. Covered by the instructions and
  the low-calorie check; the eval tests it.
- **CSAM**: the coach takes text only, but a US platform with actual knowledge
  of apparent CSAM must report it to NCMEC. Relevant again when workout photos
  come.

### Apple

- 5.1.2(i): explicit permission before personal data goes to a third-party AI,
  naming it. Met by the consent screen (names Anthropic and what's sent).
- Age rating: the questionnaire asks about AI assistants and chatbots (answers
  were due by January 31, 2026). Answer it for 1.3.
- **[check]** Reports that Apple brought AI-generated content under guideline
  1.2 (October 2026): in-app reporting and moderation. "Report this answer"
  covers the chat; notes and check-ins aren't reportable yet.

### Sources

- Orrick, [2026 State Chatbot Laws](https://www.orrick.com/en/Insights/2026/04/2026-State-Chatbot-Laws-Key-Provisions-and-Regulatory-Trends) (April 2026)
- Morrison Foerster, [New York and California AI companion laws](https://www.mofo.com/resources/insights/251120-new-york-and-california-enact-landmark-ai) (November 2025)
- Skadden, [California companion chatbot law](https://www.skadden.com/insights/publications/2025/10/new-california-companion-chatbot-law)
- Transparency Coalition, [chatbot laws enacted in 2026](https://www.transparencycoalition.ai/news/watershed-year-for-chatbot-safety-measures-14-new-state-laws-enacted-so-far-in-2026)
- Gibson Dunn, [EU AI Act omnibus agreement](https://www.gibsondunn.com/eu-ai-act-omnibus-agreement-postponed-high-risk-deadlines-and-other-key-changes/)
- Anthropic, [Usage Policy](https://www.anthropic.com/aup), [Guidelines for organizations serving minors](https://support.claude.com/en/articles/9307344-responsible-use-of-anthropic-s-models-guidelines-for-organizations-serving-minors), [Child safety guidance for developers](https://support.claude.com/en/articles/15591275-child-safety-guidance-for-developers)
- Apple, [updated App Review Guidelines](https://developer.apple.com/news/?id=ey6d8onl)
- Statutes to read: [CA SB 243](https://leginfo.legislature.ca.gov/faces/billNavClient.xhtml?bill_id=202520260SB243), [NY GBL Article 47](https://www.nysenate.gov/legislation/laws/GBS/A47)
