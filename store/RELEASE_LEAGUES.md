# Releasing leagues

What Rhett has to do himself when a build with leagues ships. **Nothing here has been submitted, and
nobody but Rhett submits it.** The Apple and Google pages linked below were read on December 23,
2026; check them again if this ships much later. Not legal advice. The rules of the feature are in
LEAGUES.md.

## Order

1. **Migration 0067 is live**, and its cleanup job runs. Check in the Supabase SQL editor:

   ```sql
   select jobname, schedule, active from cron.job where jobname = 'leagues-tick';
   ```

   One row, `*/5 * * * *`, active. The Privacy Policy's 60 days for a league that never starts and
   about an hour for a wrong join code both depend on it. No row means Supabase Cron was off when
   the migration ran: turn it on, then run

   ```sql
   select cron.schedule('leagues-tick', '*/5 * * * *', 'select private.leagues_tick()');
   ```

2. **Set up the demo league** (below), at least a week before you submit.
3. **Publish legal 1.10.1** (`SITE_DIR=... npm run legal`) with or just before the build with leagues.
   It contains all of 1.10.0, so not before those features ship either. Nobody is asked to accept
   again for 1.10.1 itself.
4. Answer the store forms below.
5. Submit with the notes below, then release.

## The demo league

One account can start a league, see its join code, settings and rules, rename it and delete it. The
draft needs two teams, so **a reviewer with one account can't reach the draft, a lineup or a
matchup** unless the demo account is already in a league that has started.

- On the demo account: Friends > Leagues (the icon at the top) > Start a league. 8 weeks, Automatic
  draft. Tick the consent.
- On the demo friend's account: join with the code, and tick the consent.
- On the demo account: Start the draft. Week 1 starts the following Monday. Submit once that week has
  begun and both accounts have logged a workout, so there are points to see.
- The season lasts 8 weeks plus one week of playoffs. Before any later submission, check it is still
  running, or start another.
- Give the second account's sign-in in the review notes too, if you're happy to. It lets the reviewer
  see an invite, the join screen and both sides of a matchup.
- After the review, look for a report the reviewer filed or a block that ended the friendship.

## App Store Connect

### Age rating: check it, nothing should change

App Information > Age Ratings > Edit. The answers recorded for 1.3 already cover leagues:

| Question | Answer | Why |
|---|---|---|
| Contests | **Frequent** (already) | Apple counts events where people compete "for rankings, rewards, or the achievement of personal goals", fitness contests included. Leagues play every week. Frequent is a 13+ answer |
| User-Generated Content | Yes (already) | Team and league names, on top of the names people type today |
| Social Media | Yes (already) | Keep it |
| Messaging and Chat | **No** (already) | Nobody can write to anyone. A cheer is one of six fixed phrases |
| Gambling, Simulated Gambling, Loot Boxes | No | No entry fee, stakes, prizes, odds or anything to buy |

Expect it to stay 13+. If the form works out something higher, keep the higher rating. Apple rejects
or removes apps with a wrong rating (guideline 2.3.6).

- https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/
- https://developer.apple.com/help/app-store-connect/manage-app-information/set-an-app-age-rating/
- https://developer.apple.com/news/?id=tlur8uvi (the social media questions, required since September
  2026)

### App Privacy: add one type

| Type | Change | Answer |
|---|---|---|
| **Gameplay Content** | **Add** | Linked to the user, App Functionality, not tracking. Apple's examples are "saved games, multiplayer matching or gameplay logic, or user-generated content in-game". It covers the draft, lineups, points and results |
| Other User Content | None | Team and league names fit here |
| Fitness | None | Goals and points come from workouts and steps already declared |
| User ID | None | The username, shown to the league |
| Health | None | Body weight and food are never used in a league |

**Judgement call:** the app isn't a game, and goals and points could be called Fitness data only.
Adding Gameplay Content is the safe reading. You can change these answers at any time without an app
update. The app's own privacy manifest in `app.json` should list the same type, which has to be in the
code before the build. The value should be `NSPrivacyCollectedDataTypeGameplayContent`. **Not
confirmed:** Apple's page didn't show its list of values when read, so check it there or in Xcode.

- https://developer.apple.com/app-store/app-privacy-details/
- https://developer.apple.com/documentation/bundleresources/describing-data-use-in-privacy-manifests

### The guidelines a reviewer may check

https://developer.apple.com/app-store/review/guidelines/

| Guideline | Where the app meets it |
|---|---|
| 1.2: filter | Every team and league name is checked on the server when it's typed (`private.league_name`) |
| 1.2: report | League > gear > People > ••• > Report, for anyone in the league, friend or not. A person reviews reports daily (`legal/MODERATION.md`) |
| 1.2: block | Offered once the report is sent, and on any friend's profile. Names and cheers are hidden both ways |
| 1.2: contact | Profile > Privacy & legal, and the support page |
| 2.1(a): demo account | The demo league, above |
| 5.1.3: health data | Joining has its own unticked consent. Others see percentages and points only. Nothing read from Apple Health is used in a league |
| 5.3.1: the developer sponsors the contest | Bluestem Software runs it. No other sponsor |
| 5.3.2: official rules in the app, and Apple not a sponsor | Leagues > How leagues work ("There are no entry fees and no prizes. Apple and Google aren't sponsors and aren't involved."), and Terms section 4 |

If you ever add a prize, stop: 5.3, contest law and Google's gambling policy all need a fresh look.

### App Review notes

Add this block. The whole field takes 4,000 characters, so drop older "NEW IN" blocks to fit:

```
NEW: LEAGUES (FREE, JUST FOR FUN)
- Friends tab > Leagues (the icon at the top). 2 to 12 people each run a team: they draft exercises, set weekly goals and play one other team a week. Points come only from each person's own logged training, measured against their own usual week.
- No entry fee, no prizes, no purchases, no wagering. The rules are in the app under Leagues > How leagues work, which says Apple is not a sponsor and is not involved (5.3.2).
- The demo account is already in a league in season with a second account, so the matchup, lineup, standings and league settings are all visible. A draft needs two people; a single account can start a league and see its code, settings and rules.
- Invite only, by a friend or with a code. Leagues can't be searched or browsed. Joining asks for its own consent (an unticked box) to what the league will see. People in a league see usernames, team names, drafted exercises, which goals, how close as a percentage, and points. Never weights, distances or steps.
- No messaging. People can send a cheer from a list of six fixed phrases.
- Team and league names are filtered on our server. To report someone: open the league > gear > People > ••• > Report; the app then offers to block them. Leave league is on the same screen. A person reviews reports daily.
- Nothing from Apple Health is used in leagues.
```

In the existing USER-GENERATED CONTENT paragraph, "No commenting or messaging" stays true. After
"Accepted friends see each other's profiles, ... four fixed reactions." add: "People in the same
league, who may not be friends, see each other's username, team name and points."

## What's New

One line for the release's own list. Both stores can use it; the Spanish also suits Play's es-US
listing.

en-US:

```
- Leagues: draft exercises with up to 11 other people, set weekly goals and play a season on your own training. Free, and just for fun.
```

es-MX:

```
- Ligas: elige ejercicios en un draft con hasta 11 personas más, ponte metas cada semana y juega una temporada con tu propio entrenamiento. Gratis y solo por diversión.
```

## Play Console

### Content rating: same answers

App content > Content rating. Google asks for a new questionnaire when a change in the app would
change an answer. Leagues shouldn't change any, but it's quick to answer again and safer, because
people who aren't friends now see each other's names:

- Category: All other app types (not a game).
- Users can interact or exchange content: **Yes** (already).
- Gambling, simulated gambling, real money or prizes: **No**.

Pages:
- https://support.google.com/googleplay/android-developer/answer/9859655?hl=en
- https://support.google.com/googleplay/android-developer/answer/9898843?hl=en

### Data safety: add one row

| Data type | Change | Answer |
|---|---|---|
| **App activity > Other actions** | **Add** | Collected, not shared, not ephemeral, optional, App functionality. Google's examples include gameplay and likes. It covers goals, lineups, picks, points and cheers |
| App activity > Other user-generated content | None on the form | Now also team and league names |
| Fitness info, User IDs | None | Already declared |

**Judgement call:** "Shared" stays **No**. The form is about transfers to third parties, and it
exempts one the user starts and reasonably expects. The page doesn't say how to treat other users of
the same app. Here the person joins, and ticks a box that says what the league sees.

- https://support.google.com/googleplay/android-developer/answer/10787469?hl=en

### Health Connect: update one sentence

Only if the build has "Count steps with Health Connect". A league can use shared daily steps as a
goal, and Google wants every use declared and no health data shown to others without explicit
consent. In App content > Health apps, change the reason for **Steps (read)** to:

```
When the user turns it on, shows today's steps against their step goal and, if they choose to share daily steps, shares daily step totals with their friends for the steps leaderboard and counts them toward a weekly steps goal in a league they joined. Other people in the league see only the percentage of the goal reached, never the steps, and only after the user agrees to that when joining.
```

- https://support.google.com/googleplay/android-developer/answer/12991134?hl=en
- https://support.google.com/googleplay/android-developer/answer/16558241?hl=en

### User-generated content policy

https://support.google.com/googleplay/android-developer/answer/9876937?hl=en

| Google asks for | Where the app has it |
|---|---|
| Terms accepted before creating content | Sign-up and the consent screen |
| Rules on what isn't allowed | Terms section 4, including league and team names |
| Moderation that fits the app | The name filter, and a person reviewing reports daily |
| Reporting users and content in the app | League > gear > People > ••• > Report, and on profiles |
| Blocking users | After a report, and on profiles |

A gap to know about: someone looking at an invite can decline it, but can't report an abusive name
from that screen. They would have to email.

### Nothing to do

- **Real-money gambling and contests policy:** it covers real money and prizes. Leagues have neither.
  https://support.google.com/googleplay/android-developer/answer/9877032?hl=en
- **Child safety standards:** they apply to apps in the Social and Dating categories. Keep the app in
  Health & Fitness. https://support.google.com/googleplay/android-developer/answer/14747720?hl=en
- **App access:** the same demo account. Paste the first four lines of the review notes above.

## Decide before you submit

- [ ] **Australia:** ship leagues there, or hold them like photos (`legal/AU_SOCIAL_MEDIA_AGE.md`,
      "Leagues: reassessment").
- [ ] **Sign the leagues rows** in `legal/UK_ONLINE_SAFETY.md` (section 9) and
      `legal/RECORDS_OF_PROCESSING.md` (2.10).
- [ ] **Under-18s:** they can be in a league with adults they don't know. Keep it, or limit it
      (`legal/RECORDS_OF_PROCESSING.md`, A25).
