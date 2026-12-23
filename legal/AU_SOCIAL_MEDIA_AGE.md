# Australia: social media minimum age self-assessment

Bluestem Software LLC's assessment of whether Rust Strength is an
"age-restricted social media platform" under Australia's Online Safety Act 2021.
Written November 6, 2026, against the Act, the Online Safety (Age-Restricted
Social Media Platforms) Rules 2025 as amended on March 26, 2026, and the Rules'
explanatory statement. **Not reviewed by a lawyer.** eSafety and the courts
decide this, not us; this file records our reasoning in good faith.

**Workout photos (December 5, 2026):** see "Workout photos: reassessment"
near the end. On balance the health exclusion still applies, with less margin.
**Rhett chose option A on December 5, 2026: photos are held for phones in
Australia at launch.**

**Leagues (December 23, 2026):** see "Leagues: reassessment" near the end. On
balance the health exclusion still applies. Whether leagues are on for
Australia at launch is a decision for Rhett.

**Reassess** whenever the social features change, if eSafety gets in touch, and
at least once a year.

## The rule

Since December 10, 2025, age-restricted social media platforms must take
reasonable steps to stop Australians under 16 from having accounts (s 63D).
Rust Strength's minimum age is 13, so the question matters.

A service is one if (s 63C(1)(a) and Rules s 4A):

1. its sole purpose, or a significant purpose, is to enable online social
   interaction between two or more end-users;
2. it lets end-users link to, or interact with, other end-users;
3. it lets end-users post material on it; and
4. it has a recommender feature, or a feature available only with an account:
   an endless feed, a feedback feature (showing a user how others engaged with
   what they posted), or a time-limited feature (posts that disappear).

It is **not** one if it falls in a class the Rules exclude. The one that fits is
s 5(1)(f): "services that have the sole or primary purpose of supporting the
health of end-users".

## How Rust Strength measures up

| Condition | Rust Strength | Met? |
|---|---|---|
| 1. Social interaction a significant purpose | Friends, a feed of friends' session summaries, reactions, a friends-only leaderboard. All optional: nobody is visible until they choose a username and accept a friend, and every other feature works without friends. | Arguable. Treated as met, to be safe. |
| 2. Link to or interact with others | Friend requests, reactions. | Yes |
| 3. Post material | Session summaries go to accepted friends' feeds and, from 1.2, the person's profile, which only those friends can open. People also type usernames, display names and names of workouts, activities, runs and custom exercises that friends can see. | Yes |
| 4. Recommender or account-only feature | **Feedback feature: yes.** A user sees how many reactions each post got. **Endless feed: no.** The feed loads one page of friends' posts and stops; nothing loads as you scroll. The grid on a friend's profile does the same. **Time-limited posts: no.** A blue ring for training today, or a gold one for a record today, around the circle with someone's initial goes at midnight, but it isn't a post, and the session itself stays. **Recommender: treated as yes since December 5, 2026.** The feed shows accepted friends' posts newest first, and nothing is picked by interest or engagement. But eSafety's guidance (March 30, 2026) counts selecting material by "any information associated with their account", including a "contact list", and a friends feed does exactly that. | Yes, through the feedback feature and the recommender |

So conditions 1 to 4 may all be met, and the answer rests on the health
exclusion.

## The health exclusion

The explanatory statement for the Rules says the exclusion "is intended to
capture access to both physical and mental health support". It says the
purpose "should be determined by considering the experience of end-users of the
service, rather than how its purpose might be characterised by the service
provider". Among its examples of such features: letting users "track personal
goals using activity trackers and in-app journals".

What a person actually does in Rust Strength:

- Logs strength training (exercises, sets, reps, weights) and follows the
  suggested next weight.
- Records runs and other activities, and tracks steps and bodyweight.
- From version 1.2, keeps a food diary against calorie and nutrient goals.
- Sees their own progress: personal records, streaks, a body chart of muscles
  trained, trophies.

Every tab except Friends is about one person's own training. The social layer
is small and private:
- friends only, and only people you accept;
- summaries only;
- no public profiles or posts;
- no content from strangers;
- no comments or direct messages;
- no photos or videos;
- no follower counts;
- no recommendations.

**Conclusion.** Rust Strength's primary purpose, as its users experience it, is
supporting their physical health through training and activity tracking. It
falls within s 5(1)(f), so it is not an age-restricted social media platform,
and its minimum age in Australia stays 13.

## Weak points in this view

- **Our own wording.** The Terms say the app is not a medical device or a
  healthcare service. "Supporting health" is broader than healthcare, and the
  explanatory statement's examples (activity trackers, journals) match what the
  app does. Still, someone could read the exclusion more narrowly.
- **The friends feed is on by default for now.** That makes the social layer
  more prominent than it needs to be. Version 1.2 turns sharing off for new
  accounts and asks once when someone accepts their first friend.
- **Not tested.** eSafety's November 2025 lists don't include any fitness app
  either way.
- **The Friends tab now looks more like a photo-sharing app.** See the
  reassessment below.

## Reassessed November 8, 2026, for the 1.2 Friends redesign

Version 1.2 redraws the Friends tab:
- a row of friends across the top, with a blue ring for who trained today and a
  gold one for a record today;
- large full-width posts with a graphic made from the session;
- double-tapping a post to react;
- a grid of a friend's sessions on their profile, one page of 30 and no more;
- a count of accepted friends on that profile, visible only to those friends;
- a podium on the leaderboard.

Most of this isn't on the "what would change the answer" list below. There are
still no public profiles or posts, comments, direct messages, photos or video,
recommendations or endless feed, and no new kind of data is posted or collected:
every number on a post was already in the session summary.

Three things are close enough to record:
- **The friend count.** It isn't a follower count as the list means it: friending
  takes both people's agreement, nobody can follow anyone, and only accepted
  friends can see it. It is still a visible number of connections, which it wasn't
  before.
- **The order of the row.** It puts people with a ring first and records before
  the rest. That is sorted by what they did today, not by interest or engagement,
  and it only reorders people the viewer already accepted, so it doesn't change
  the recommender answer above. A broad reading of "recommender" is still possible.
- **The grid.** It gathers one person's sessions in one place. A friend could
  already fetch them, but the app now makes it easy to look back through someone's
  training.

The honest weak point is the look. The explanatory statement asks about the
experience of end-users, and a feed designed to be more engaging moves that
experience toward the social side, even though it shares no data it didn't share
before. The primary purpose is still each person's own training, so the conclusion
above stands, but with less margin than it had.

## What would change the answer

Adding any of these would make the social layer a bigger part of the app:
- public profiles or posts;
- comments or direct messages;
- photos or video;
- follower counts;
- recommending people or posts from non-friends;
- an endless feed.

Reassess before shipping any of them.

If the answer ever flips, the minimum age for Australian accounts has to become
16, with reasonable steps to enforce it across the whole service, not just one
feature. Version 1.2 sets the minimum age by the phone's region, so part of the
code change is adding `AU` to the 16-and-over list, but the region is
self-chosen and wouldn't count as reasonable steps by itself. The "reasonable
steps" (age assurance) would be the larger piece of work.

## Workout photos: reassessment (December 5, 2026)

**Done in good faith by Bluestem Software; not reviewed by a lawyer.** This
replaces the note of December 4. It assesses the update after 1.3, in which
adults who say they are 18 or older can add one photo to a finished workout.
Accepted friends who can see that workout see the photo on the feed, with the
same reactions as any post. Under-18s can see friends' photos but can't add
them (Rhett, December 4). Every photo is checked automatically before anyone
sees it, and there is a Report photo action.

### What was re-checked

- **The Rules.** The current compilation of the Online Safety (Age-Restricted
  Social Media Platforms) Rules 2025 is dated March 26, 2026. It includes one
  amendment, the s 4A condition, and nothing later.
- **eSafety's "How to assess" page,** last updated March 30, 2026. It now gives
  eSafety's reading of s 4A and of the exclusions. It was read in full.
- **eSafety's list.** It is unchanged at the 10 platforms assessed as
  age-restricted. When the March 2026 amendment was made, the minister said it
  changes nothing for services already assessed as out of scope.
- **Enforcement so far.** eSafety's March 2026 compliance update, as summarised
  by Clayton Utz in May 2026: 23 information notices to the 10 platforms, five
  investigations, and its expectations for "reasonable steps".
- **What could not be read.** eSafety's own PDFs refuse automated downloads, so
  the compliance update and the regulatory guidance were read through
  summaries, not directly.

### The four conditions, with photos

1. **Social interaction as a significant purpose: treated as met.**
   - eSafety reads "significant" as "important and meaningful rather than
     merely incidental or subsidiary". There is no numeric threshold, and "if
     unsure, the service should presume it is significant".
   - Photos make the Friends tab more prominent.
   - Usage on December 5, 2026: of 62 accounts, 22 have at least one accepted
     friend. 25 accounts logged a workout in the last 30 days, and 16 of those
     have a friend.
   - That is far too few accounts, many of them testers, to show anything. It
     certainly doesn't show the social side is incidental.
2. **Users can link to or interact with each other:** yes, as before.
3. **Users can post material:** yes, and now that includes images.
4. **A recommender or a logged-in feature: met, in two ways.**
   - **Recommender: now treated as met** (it was "probably not"). eSafety
     reads a recommender as anything that can "select and display material to
     end-users based on any information associated with their account". It
     gives "contact list" as an example of that information. The friends feed
     picks posts by the viewer's accepted friends, which is a contact list.
     This applies to the app without photos too.
   - **Feedback feature: met,** as before. eSafety's wording is showing "how
     many end-users have viewed or engaged with" a user's posts. A post shows
     its reaction counts to its author.
   - **Endless feed and time-limited posts:** no, as before.
   - eSafety counts a feature even when it is off by default. Removing
     reaction counts alone would not take the app out of s 4A, because of the
     recommender reading.

So all four conditions are met, and the answer rests entirely on the health
exclusion, s 5(1)(f).

### The health exclusion, with photos

**eSafety's tests:**
- Health must be the service's "sole or primary" purpose, and primary means
  "predominant".
- To decide that, ask whether end-users would keep using the service if its
  social features were removed. If "very little change is likely to occur in
  the number of end-users", social interaction is unlikely to be the primary
  purpose.
- Purpose is judged by end-users' experience and by the features. What the
  provider says about itself carries less weight.
- Health services have an "explicit focus on physical and mental health".
  Typical features are activity trackers, in-app journals, evidence-based
  health information and connecting with peers "through moderated forums".

**For Rust Strength:**
- Every photo belongs to a logged workout. There are no photo-only posts and
  no posting without training.
- Photos go to accepted friends only: nothing from strangers, no comments, no
  messages, no public posts.
- Photos are checked before anyone sees them and can be reported, so they are
  closer to a moderated forum than to an open feed.
- Every tab except Friends is about one person's own training. 9 of the 25
  people who trained in the last 30 days have no friends on the app at all, and
  they use everything else.
- We think a typical user would keep using the app without the Friends tab.

**Conclusion:** on balance the primary purpose is still supporting users'
physical health, so the app stays within s 5(1)(f) and is not an
age-restricted social media platform. **The margin is narrower than after
1.2.** Two things cut against us:
- the recommender reading above, which leaves nothing but the exclusion;
- photos, which move the experience toward the social side, and that
  experience is what eSafety looks at.

### Adults-only posting doesn't help with classification

eSafety's guidance says outright that if a service limits social features by
age, this "is not to be given any meaningful weight". Services "should consider
how they are used by all end-users and not just a particular cohort". The
18+ rule still matters for safety, but not for this question.

### If eSafety disagrees

- **The duty:** if the app is covered, Bluestem must take reasonable steps to
  stop Australians under 16 having accounts at all. Turning photos off for
  under-16s wouldn't meet it.
- **What eSafety expects:** age assurance that is layered and documented.
  Self-declared age at sign-up isn't enough. Someone who said they were under
  16 mustn't be able to change their answer, and parents need a way to report
  an underage account.
- **Penalties:** up to A$49.5 million for a company.
- **How eSafety starts:** with information notices. So far all its notices
  have gone to the 10 large platforms.

### Options for Rhett

**A. Hold photos for Australian phones at launch (recommended).**
- When the phone's region is Australia, there is no Add photo button, and
  friends' photos aren't shown. Posts look as they do today.
- What Australians get then stays exactly what this file already assessed
  without photos.
- Turn photos on in Australia later, once an Australian lawyer agrees with the
  health-exclusion reading, or once eSafety says how it treats fitness apps.
- **Cost:** a small change in the app, made the same way in both iOS and
  Android. It loses nothing in Australia that exists today.
- **Limit:** the phone region is chosen by the user. This decides which
  version people in Australia get. It is not an age check, and it isn't one of
  the "reasonable steps". Someone in Australia whose phone is set to another
  region would see photos. eSafety's test is what people physically in Australia
  can access, so we think this is a fair way to offer a different version
  there, but it hasn't been tested.

**B. Ship photos in Australia on this assessment.**
- Rely on the conclusion above.
- Add a server switch that can turn photos off for Australian phones within
  a day if eSafety gets in touch.
- Cheaper than A at launch, but it carries the risk that eSafety reads
  "primary purpose" differently.

**C. Make Australia 16+, with real age assurance.**
- This is the larger piece of work described above. It also removes 13 to 15
  year olds in Australia from the whole app.
- Only worth it if A and B both fail.

### Decision: option A (Rhett, December 5, 2026)

Photos are held for phones in Australia at launch, as built on PR #23:
- `src/domain/photoRegions.ts` holds photos when either the region code or
  the time zone is Australian. The region codes are AU and the external
  territories (CX, CC, NF, HM). The time zones are every `Australia/` zone,
  plus Macquarie Island, Christmas Island, Cocos and Norfolk Island.
- **Why two signals:** on Android the region code usually comes from the
  phone's language. A phone in Sydney set to English (United States) reports
  US. The time zone is normally set from the network, so it follows where the
  phone actually is, which is eSafety's test.
- **On a held phone:**
  - there is no Add photo;
  - the feed fetches no photos and shows none, even ones already in a saved
    feed;
  - an Android photo that was mid-pick when the app closed is dropped;
  - someone with an earlier photo can still see and remove it.
- The answer is read again whenever the app comes back to the front.

**Limits, recorded on purpose:**
- **The hold is in the app only.** The server doesn't know where a phone is.
  An older build, a phone set to another region and time zone, or a direct
  call to the API could still add or fetch photos. A photo added that way goes
  only to the poster's accepted friends, and phones in Australia don't show it.
- **Both signals can be changed by the user.** This decides which version
  people in Australia get. It isn't an age check, and it isn't a "reasonable
  step" under s 63D.

**To turn photos on in Australia:** an Australian lawyer agrees with the
health-exclusion reading, or eSafety says how it treats fitness apps. Then
empty `PHOTOS_HELD_REGIONS` and `PHOTOS_HELD_TIME_ZONES`, stop matching
`Australia/` zones, and check the related duties below first.

### Related Australian duties, not assessed here

Photos make two other parts of the Online Safety Act 2021 more relevant. Both
apply whether or not the app is an age-restricted platform:
- the industry codes and standards for class 1A and 1B material (child sexual
  abuse and pro-terror material), probably the Designated Internet Services
  standard for an app like this one;
- the age-restricted material codes, which cover pornography and other
  material unsuitable for children.

The photo check and the CSAM procedure in `legal/MODERATION.md` are built for
the same harms, but neither framework has been checked against them. Do that
before photos are turned on in Australia.

## Leagues: reassessment (December 23, 2026)

**Done in good faith by Bluestem Software; not reviewed by a lawyer.** It
covers leagues as built (migration 0067, `store/LEAGUES.md`): up to 12 people
draft exercises, set weekly goals and score points from their own training.
The law and eSafety's guidance were last read for the photos reassessment on
December 5, 2026; they were **not read again** for this one.

### What changes

- **People who aren't friends.** Until now nothing came from, or went to,
  anyone a person hadn't accepted. In a league, up to 11 other people see a
  username, a team name, drafted exercises, which goals someone picked, how
  close they got and their points. The list under "The health exclusion"
  above says "friends only" and "no content from strangers"; with leagues,
  neither is true any more.
- **More interaction.** Weekly matchups, standings and cheers from a list of
  six fixed phrases.
- **Not on the "what would change the answer" list:** no public profiles or
  posts, comments, messages, photos, follower counts, recommendations or
  endless feed. Leagues can't be browsed or searched. They are off until
  someone joins one, by invite or with a code.

### The four conditions

They were already treated as met, so leagues don't change them. Leagues make
the first one (social interaction as a significant purpose) harder to argue
against.

### The health exclusion

**For it:**
- Everything in a league comes from logged training. Points measure someone
  against their own usual week, rest days count, and points stop at the goal.
- Among the explanatory statement's examples is letting users "track personal
  goals using activity trackers". A league is weekly personal goals, with
  other people.
- Every other part of the app works without one. eSafety's test is whether
  people would keep using the app if its social features were removed, and we
  think a typical user still would.

**Against it:**
- A league can't exist without other people, and what makes it fun (the draft,
  the matchups, the playoffs) is social.
- It opens the app to people who aren't friends.

**Another exclusion exists for services whose sole or primary purpose is
playing online games,** as we understand the Rules. We don't rely on it: a
league is part of a training app, not what the app is for.

**Conclusion:** on balance the primary purpose is still supporting users'
physical health, so the app stays within s 5(1)(f). The margin is narrower
again, and it is easier to keep if photos stay held in Australia. If usage ever
showed people coming mostly for leagues, this would need to be redone.

### Options for Rhett

- **A. Ship leagues in Australia on this assessment.** It keeps one version of
  the app. The risk is that eSafety reads "primary purpose" differently.
- **B. Hold them for phones in Australia at launch,** the way photos are held
  (`src/domain/photoRegions.ts`), until an Australian lawyer agrees with this
  reading. It needs a change in the app, and a friend in another country
  couldn't play with someone in Australia.

**Leaning to A.** Unlike photos, leagues carry no images and no free text
beyond two short names. **Decision:** ______________________ (Rhett, date).

## Sources

- Online Safety Act 2021, ss 63C and 63D:
  https://www.legislation.gov.au/C2021A00076/latest/text
- Online Safety (Age-Restricted Social Media Platforms) Rules 2025, s 5:
  https://www.legislation.gov.au/F2025L00889/asmade/2025-07-30/text/original/epub/OEBPS/document_1/document_1.html
- Amendment Rules 2026, s 4A (in force March 26, 2026):
  https://www.legislation.gov.au/F2026L00370/asmade/text
- Explanatory statement to the 2025 Rules, paragraph 5(1)(f):
  https://www.legislation.gov.au/F2025L00889/asmade/2025-07-30/es/original/epub/OEBPS/document_1/document_1.html
- eSafety, "How to assess if a service is an age-restricted social media
  platform" (updated March 30, 2026; read December 5, 2026):
  https://www.esafety.gov.au/about-us/industry-regulation/social-media-age-restrictions/assessment
- Minister for Communications, "Social media minimum age update targets harmful
  tools" (March 2026):
  https://minister.infrastructure.gov.au/wells/media-release/social-media-minimum-age-update-targets-harmful-tools
- Clayton Utz, "Social media minimum age restrictions: the net widens,
  enforcement begins and gaming platforms in the frame" (May 2026), summarising
  eSafety's March 2026 compliance update:
  https://www.claytonutz.com/insights/2026/may/social-media-minimum-age-restrictions-the-net-widens-enforcement-begins-and-gaming-platforms-in-the-frame
- eSafety, Social Media Minimum Age compliance update (March 2026; not read
  directly):
  https://www.esafety.gov.au/sites/default/files/2026-03/SocialMediaMinimumAgeComplianceUpdateMarch2026.pdf
- eSafety, "Which platforms are age-restricted?":
  https://www.esafety.gov.au/about-us/industry-regulation/social-media-age-restrictions/which-platforms-are-age-restricted
