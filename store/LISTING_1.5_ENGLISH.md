# App Store, English localizations for 1.5.0 (drafts)

December 15, 2026. Drafts only: nothing has been entered in App Store Connect.
Read `LOCALIZATION_PLAN.md` first for why these and in what order. Name,
subtitle and keywords can only change with a new version, so all of this goes
in with the 1.5.0 version page. Every count below was checked by script.

What's already decided and stays as is: en-US (name `Rust Strength: Gym Workout Log`,
subtitle `AI Coach & Weight Lifting Log`, the 1.4.0 keywords and description) and es-MX.

---

## 1. English (Australia): Australia and New Zealand's main listing

Australia's App Store reads English (Australia) first and English (U.K.)
second; New Zealand reads the same pair. Today neither exists, so both
countries fall back to en-US. Once en-AU exists, Apple stops using en-US
there, so en-AU repeats the U.S. words (the core set) and en-GB adds new ones.

In App Store Connect: App Information > Localizable Information > add English
(Australia): name, subtitle, Privacy Policy URL. Then on the 1.5.0 version page:

**Name** (30 max)

```
Rust Strength: Gym Workout Log
```

`30 characters`. Same as U.S.

**Subtitle** (30 max)

```
AI Coach & Weight Lifting Log
```

`29 characters`. Same as U.S.

**Keywords** (100 max)

```
running,tracker,calorie,counter,macro,food,barcode,protein,rpe,1rm,gps,5k,routine,powerlifting,pr
```

`97 characters`. Same as U.S.

**Promotional text** (170 max)

```
Meet your AI coach: answers built from your own workouts, runs and food diary. New in 1.5: try a coach note free, no Pro needed, and set workout reminders.
```

`155 characters`. The 1.5 version; or keep the live U.S. one (148 characters). Can change any time without review.

**Description** (4,000 max)

```
Rust Strength answers the question every lifter has mid-workout: how much should I put on the bar for the next set? It records your runs too, and with Rust Strength Pro you get an AI coach that knows your training, and a food diary.

Log a set with the weight, the reps and how hard it felt (RPE). Rust Strength estimates your one-rep max and suggests a weight for your next set, rounded to what the machine in front of you can actually be set to.

AI COACH (RUST STRENGTH PRO)

Ask about your lifting, running or eating, and get answers built from your own last 8 weeks: workouts and sets, best lifts and trends, runs, food diary and weigh-ins.
A short coach note on your summary after each workout.
A check-in every Monday on last week, with one thing to focus on this week.
Try the coach free: one coach note on a workout, no Pro needed.
Turn the coach off or delete its history whenever you like.

LIFTING

Weight suggestions after every set, with a plain-English reason for each one.
Every set from last time shown while you log, top set in bold.
Over 200 exercises built in, or add your own.
A rest timer on your Lock Screen and in the Dynamic Island, with your next set.

RUNNING

Record runs with GPS, with your phone locked: live map, distance, pace, splits and steps.
Auto-pause at lights, and optional spoken updates every mile or kilometre.
Pace and elevation charts, weekly distance, and records from the mile to the marathon.

FOOD DIARY (RUST STRENGTH PRO)

Search thousands of everyday foods, or scan a barcode to look up a packaged food.
Calories, macros, fibre, sodium, sugars, vitamins and minerals for each meal and the day.
A calorie goal from a calculator or your own number, water, and weigh-ins with a smoothed trend.
Your food diary is private. Friends never see it.

PROGRESS AND FRIENDS

Streaks, volume, personal records, a weekly body chart and a progress chart for every exercise.
Trophies from Wood to Legend, plus XP, levels and badges.
A feed of friends' sessions and runs, and leaderboards for streaks, weight lifted and distance.
Invite friends and earn free months of Pro as they start training, up to 6 a year.

DESIGNED TO ASK FOR LITTLE

No ads. No tracking. An account keeps your training synced. Location is used only for runs you record and privacy zones you set, and the camera only to scan barcodes, on your phone. Coach questions are processed for us by Anthropic, as the Privacy Policy explains. Export everything, or delete your account and all its data, from inside the app.

RUST STRENGTH PRO

Lifting, running, friends and trophies are free. The AI coach and the food diary are part of Rust Strength Pro, sold as a monthly or yearly subscription (each with a one-month free trial) or a one-time Lifetime purchase. Payment is charged to your Apple ID. A subscription renews automatically unless you cancel it at least 24 hours before the end of the period. Manage or cancel it in your Apple ID's subscription settings.

IMPORTANT

Rust Strength is a training log, not medical advice, and it isn't for children under 13. The coach is an AI: its answers can be wrong, it doesn't diagnose pain or injuries, and under-18s get training advice without calorie or weight-loss targets. Warm up, use your own judgement, and stop if something hurts. Talk to a doctor before starting a new training programme.

Calories and nutrients come from labels, databases and what you type in, and can be wrong. The calorie goal is an estimate, not a diet plan.

Privacy Policy: https://bluestemsoftware.com/rust-strength/privacy.html
Terms of Use: https://bluestemsoftware.com/rust-strength/terms.html
Consumer Health Data Privacy Policy: https://bluestemsoftware.com/rust-strength/health-data.html
```

`3,727 characters`. The 1.4.0 U.K./Australia/Canada description from LISTING_1.4.md (no workout photos, since photos are U.S. only), with "fibre" and one new 1.5 line: "Try the coach free..." under the coach section.

**What's New in 1.5.0** (4,000 max)

```
New in 1.5:

- Tell the app what you're training for and it builds your first week: starter workouts and a plan for the next seven days.
- Try the AI coach free: get one coach note on a workout without Pro.
- Workout and streak reminders, on the days and time you pick.
- Ask the coach in the middle of a workout: it sees the sets you've just done.
- Faster logging: RPE carries over, tap a set to fix it, recent exercises at the top, and Start loads today's planned workout.
- Updated Privacy Policy and fixes.
```

`511 characters`. Same as en-US (RELEASE_1.5.md). Every 1.5 feature works outside the U.S.

**Privacy Policy URL:** https://bluestemsoftware.com/rust-strength/privacy.html

Screenshots: with none added, Apple shows the en-US set, and #4 and #5 show
the U.S.-only Photo card and photo feed. The 1.4.0 prep made
`store/screenshots/appstore-intl/5-friends.png` (no photo) for exactly this:
upload the U.S. set minus #4, with that #5. Optional; worth it if it's quick.

---

## 2. English (U.K.): second field in Australia and New Zealand

Read in Australia and New Zealand as their second localization, and it becomes
the U.K. listing if the U.K. storefront is ever turned on (Ireland and
Singapore read it too). Every word here is new: none repeats the core set, so
Australia and New Zealand get twice the search words they have today.

**Name** (30 max)

```
Rust Strength: Workout Planner
```

`30 characters`. "Workout planner" is a phrase people search; the brand stays first.

**Subtitle** (30 max)

```
Bodybuilding & Fitness Log
```

`26 characters`

**Keywords** (100 max)

```
dumbbell,barbell,split,program,timer,steps,cardio,10k,marathon,progress,weights,exercise,muscle
```

`95 characters`

Promotional text, description, What's New and Privacy Policy URL: the same as
English (Australia) above.

---

## 3. English (Canada): Canada's main listing

Canada reads English (Canada) and French (Canada). Today it falls back to
en-US. Same core set as the U.S., and the description says **14**, not 13,
because the minimum age is 14 when the phone's region is Canada
(`src/domain/age.ts`, Privacy Policy). The live en-US text says 13, which is
wrong for Canadians; this fixes that for them.

**Name** (30 max)

```
Rust Strength: Gym Workout Log
```

`30 characters`

**Subtitle** (30 max)

```
AI Coach & Weight Lifting Log
```

`29 characters`

**Keywords** (100 max)

```
running,tracker,calorie,counter,macro,food,barcode,protein,rpe,1rm,gps,5k,routine,powerlifting,pr
```

`97 characters`

**Promotional text** (170 max)

```
Meet your AI coach: answers built from your own workouts, runs and food diary. New in 1.5: try a coach note free, no Pro needed, and set workout reminders.
```

`155 characters`

**Description** (4,000 max)

```
Rust Strength answers the question every lifter has mid-workout: how much should I put on the bar for the next set? It records your runs too, and with Rust Strength Pro you get an AI coach that knows your training, and a food diary.

Log a set with the weight, the reps and how hard it felt (RPE). Rust Strength estimates your one-rep max and suggests a weight for your next set, rounded to what the machine in front of you can actually be set to.

AI COACH (RUST STRENGTH PRO)

Ask about your lifting, running or eating, and get answers built from your own last 8 weeks: workouts and sets, best lifts and trends, runs, food diary and weigh-ins.
A short coach note on your summary after each workout.
A check-in every Monday on last week, with one thing to focus on this week.
Try the coach free: one coach note on a workout, no Pro needed.
Turn the coach off or delete its history whenever you like.

LIFTING

Weight suggestions after every set, with a plain-English reason for each one.
Every set from last time shown while you log, top set in bold.
Over 200 exercises built in, or add your own.
A rest timer on your Lock Screen and in the Dynamic Island, with your next set.

RUNNING

Record runs with GPS, with your phone locked: live map, distance, pace, splits and steps.
Auto-pause at lights, and optional spoken updates every mile or kilometre.
Pace and elevation charts, weekly distance, and records from the mile to the marathon.

FOOD DIARY (RUST STRENGTH PRO)

Search thousands of everyday foods, or scan a barcode to look up a packaged food.
Calories, macros, fibre, sodium, sugars, vitamins and minerals for each meal and the day.
A calorie goal from a calculator or your own number, water, and weigh-ins with a smoothed trend.
Your food diary is private. Friends never see it.

PROGRESS AND FRIENDS

Streaks, volume, personal records, a weekly body chart and a progress chart for every exercise.
Trophies from Wood to Legend, plus XP, levels and badges.
A feed of friends' sessions and runs, and leaderboards for streaks, weight lifted and distance.
Invite friends and earn free months of Pro as they start training, up to 6 a year.

DESIGNED TO ASK FOR LITTLE

No ads. No tracking. An account keeps your training synced. Location is used only for runs you record and privacy zones you set, and the camera only to scan barcodes, on your phone. Coach questions are processed for us by Anthropic, as the Privacy Policy explains. Export everything, or delete your account and all its data, from inside the app.

RUST STRENGTH PRO

Lifting, running, friends and trophies are free. The AI coach and the food diary are part of Rust Strength Pro, sold as a monthly or yearly subscription (each with a one-month free trial) or a one-time Lifetime purchase. Payment is charged to your Apple ID. A subscription renews automatically unless you cancel it at least 24 hours before the end of the period. Manage or cancel it in your Apple ID's subscription settings.

IMPORTANT

Rust Strength is a training log, not medical advice, and it isn't for children under 14 in Canada. The coach is an AI: its answers can be wrong, it doesn't diagnose pain or injuries, and under-18s get training advice without calorie or weight-loss targets. Warm up, use your own judgement, and stop if something hurts. Talk to a doctor before starting a new training programme.

Calories and nutrients come from labels, databases and what you type in, and can be wrong. The calorie goal is an estimate, not a diet plan.

Privacy Policy: https://bluestemsoftware.com/rust-strength/privacy.html
Terms of Use: https://bluestemsoftware.com/rust-strength/terms.html
Consumer Health Data Privacy Policy: https://bluestemsoftware.com/rust-strength/health-data.html
```

`3,737 characters`. The English (Australia) text with "under 14 in Canada".

**What's New in 1.5.0** (4,000 max)

```
New in 1.5:

- Tell the app what you're training for and it builds your first week: starter workouts and a plan for the next seven days.
- Try the AI coach free: get one coach note on a workout without Pro.
- Workout and streak reminders, on the days and time you pick.
- Ask the coach in the middle of a workout: it sees the sets you've just done.
- Faster logging: RPE carries over, tap a set to fix it, recent exercises at the top, and Start loads today's planned workout.
- Updated Privacy Policy and fixes.
```

`511 characters`

**Privacy Policy URL:** https://bluestemsoftware.com/rust-strength/privacy.html

French (Canada) is in `APP_STORE_FR_CA.md`.

---

## 4. Optional: two more English keyword sets in the U.S. store

The U.S. store reads ten localizations: en-US plus Arabic, Chinese (both),
French, Korean, Portuguese (Brazil), Russian, Spanish (Mexico) and
Vietnamese. es-MX is used. The app isn't sold in Brazil or France, so a real
Portuguese or French page reaches only U.S. iPhones set to those languages,
which is few people for an English-only app.

The common ASO move is to use one or two of those spare slots for more
**English** words in the U.S. Industry sources (AppTweak) say Apple frowns on
it but no rejections have been made public. The risk is a 2.3 metadata
rejection on that version, fixed by deleting the localization; nothing else
is at stake. People whose iPhone is set to French or Portuguese would see the
English name and description, which matches the English app. **Your call;
it's not in the main plan.**

**French (France): reuse the English (U.K.) fields exactly**

**Name** (30 max)

```
Rust Strength: Workout Planner
```

`30 characters`

**Subtitle** (30 max)

```
Bodybuilding & Fitness Log
```

`26 characters`

**Keywords** (100 max)

```
dumbbell,barbell,split,program,timer,steps,cardio,10k,marathon,progress,weights,exercise,muscle
```

`95 characters`

**Portuguese (Brazil): a third set**

**Name** (30 max)

```
Rust Strength: Weightlifting
```

`28 characters`

**Subtitle** (30 max)

```
Lift Journal & Run Tracker
```

`26 characters`

**Keywords** (100 max)

```
squat,bench,deadlift,hypertrophy,overload,nutrition,water,weigh,streak,friends,leaderboard,plan
```

`95 characters`

For both: description, promotional text and What's New = the en-US ones
(the U.S. description with photos, since these only show in the U.S.).
No word in sections 1, 2 and 4 repeats another set's words, apart from the
brand and "log"/"workout"/"tracker" in names (checked by script).

---

## 5. Optional: the 1.5 line in en-US too

So every English page says the same thing, the en-US description can take
the same "Try the coach free" line. It needs 26 characters cut to fit; this
drops "An account keeps your training synced." (still true; it's in the
Privacy Policy and nobody searches for it).

**Description, English (U.S.), 1.5.0** (4,000 max)

```
Rust Strength answers the question every lifter has mid-workout: how much should I put on the bar for the next set? It records your runs too, and with Rust Strength Pro you get an AI coach that knows your training, and a food diary.

Log a set with the weight, the reps and how hard it felt (RPE). Rust Strength estimates your one-rep max and suggests a weight for your next set, rounded to what the machine in front of you can actually be set to.

AI COACH (RUST STRENGTH PRO)

Ask about your lifting, running or eating, and get answers built from your own last 8 weeks: workouts and sets, best lifts and trends, runs, food diary and weigh-ins.
A short coach note on your summary after each workout.
A check-in every Monday on last week, with one thing to focus on this week.
Try the coach free: one coach note on a workout, no Pro needed.
Turn the coach off or delete its history whenever you like.

LIFTING

Weight suggestions after every set, with a plain-English reason for each one.
Every set from last time shown while you log, top set in bold.
Over 200 exercises built in, or add your own.
A rest timer on your Lock Screen and in the Dynamic Island, with your next set.

RUNNING

Record runs with GPS, with your phone locked: live map, distance, pace, splits and steps.
Auto-pause at lights, and optional spoken updates every mile or kilometre.
Pace and elevation charts, weekly distance, and records from the mile to the marathon.

FOOD DIARY (RUST STRENGTH PRO)

Search thousands of everyday foods, or scan a barcode to look up a packaged food.
Calories, macros, fiber, sodium, sugars, vitamins and minerals for each meal and the day.
A calorie goal from a calculator or your own number, water, and weigh-ins with a smoothed trend.
Your food diary is private. Friends never see it.

PROGRESS AND FRIENDS

Streaks, volume, personal records, a weekly body chart and a progress chart for every exercise.
Trophies from Wood to Legend, plus XP, levels and badges.
A feed of friends' sessions and runs, and leaderboards for streaks, weight lifted and distance.
Workout photos, in the United States: Pro members 18 and over can add a photo to a finished workout for friends to see. Each photo is checked automatically first, and any photo can be reported.
Invite friends and earn free months of Pro as they start training, up to 6 a year.

DESIGNED TO ASK FOR LITTLE

No ads. No tracking. Location is used only for runs you record and privacy zones you set, and the camera only to scan barcodes or take a workout photo when you choose to. Coach questions and workout photos are processed for us by Anthropic, as the Privacy Policy explains. Export everything, or delete your account and all its data, from inside the app.

RUST STRENGTH PRO

Lifting, running, friends and trophies are free, and so is seeing friends' photos. The AI coach, the food diary and posting workout photos are part of Rust Strength Pro, sold as a monthly or yearly subscription (each with a one-month free trial) or a one-time Lifetime purchase. Payment is charged to your Apple ID. A subscription renews automatically unless you cancel it at least 24 hours before the end of the period. Manage or cancel it in your Apple ID's subscription settings.

IMPORTANT

Rust Strength is a training log, not medical advice, and it isn't for children under 13. The coach is an AI: its answers can be wrong, it doesn't diagnose pain or injuries, and under-18s get training advice without calorie or weight-loss targets. Warm up, use your own judgement, and stop if something hurts. Talk to a doctor before starting a new training programme.

Calories and nutrients come from labels, databases and what you type in, and can be wrong. The calorie goal is an estimate, not a diet plan.

Privacy Policy: https://bluestemsoftware.com/rust-strength/privacy.html
Terms of Use: https://bluestemsoftware.com/rust-strength/terms.html
Consumer Health Data Privacy Policy: https://bluestemsoftware.com/rust-strength/health-data.html
```

`3,987 characters`

