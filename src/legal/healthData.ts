import { LEGAL } from './config';

/**
 * Consumer Health Data Privacy Policy.
 *
 * Washington's My Health My Data Act (RCW 19.373.020) asks for a policy about
 * health data on its own, linked from the website's homepage, the App Store
 * page and the app's settings. This is that policy, kept to health data only.
 * Like the Privacy Policy it is written against what the code does: if the app
 * starts collecting, using or sharing health data in a new way, change this
 * first.
 *
 * URLs are written out because the app's MarkdownView doesn't render links;
 * the website turns them into links.
 */
export const HEALTH_DATA_POLICY = `# Consumer Health Data Privacy Policy

**Last updated: ${LEGAL.lastUpdated}**

This policy covers the health information ${LEGAL.appName} handles: what it is, where it comes from, why we have it, who else receives it, and how to see it, delete it or stop it. It is written for Washington's My Health My Data Act and similar state laws, and it applies to everyone who uses the app. Our Privacy Policy covers everything else: ${LEGAL.privacyPolicyUrl}

${LEGAL.appName} is operated by ${LEGAL.entity} ("we", "us"). We do not sell health data, we do not use it for advertising, and we do not share it with any affiliate.

## 1. The health data we collect, and why

We treat all of the following as consumer health data. We collect each kind only when you use the feature it belongs to, and use it only to run that feature. Before you can use the app, we ask for your consent to this, separately from the Terms of Service.

| What | What it includes | What we use it for |
|---|---|---|
| Training | Exercises, weights, reps, timed holds, effort ratings (RPE), sets, workouts, presets, planned sessions and rest days, including workouts you import from a file; the program you follow, with its training days, your place in it and the weight each of its lifts is on now; and, if you answer the questions the app asks when you start, your goal, why it matters to you, your experience and how many days a week you can train, each picked from a list | Your history, one-rep max estimates, next-weight suggestions, the program's sessions and weights, stats, streaks, trophies, the weekly body chart and your monthly recaps. Imported workouts count for your history, records and suggestions, not for streaks, levels or trophies |
| Activities | Activities you log, how long they lasted and, if you enter them, distance, steps and calories | Your history and stats, and, if you turn it on, adding exercise calories to your food diary |
| Runs | While a run records: the route from your phone's precise location, distance, times, splits, steps, best efforts, estimated calories and your effort rating | Recording and showing your runs, routes and records |
| Bodyweight | Your bodyweight and weigh-ins, including ones the app adds from Apple Health or Health Connect if you turn that on | Working out the load on bodyweight and assisted exercises, estimating the calories a run burns, and your weight trend |
| Steps | Daily step counts from your iPhone's motion sensors, or on Android from Health Connect if you turn that on | Showing today's steps on your phone. Uploaded only if you turn on Share daily steps, for the steps leaderboard, the Steps trophy and, if you set one, a steps goal in a league |
| Body measurements | Waist, chest, hips, arms, thighs, calf, neck and shoulders, and body fat as a percentage, with the day of each | Showing them to you, and nobody else |
| Progress photos (Pro, 18 or older, added only in the United States for now) | Front, side and back photos of your body that you add, with the day and pose of each, kept in private storage | Showing them to you, and nobody else. They aren't checked automatically or sent to anyone |
| Food diary (Pro) | What you eat and drink, with amounts, meals, times, calories and nutrients; your own foods, recipes and saved meals; day notes; water; nutrition goals and diary settings | Keeping your diary, its totals, goals and reports |
| Adaptive calorie goal (Pro, if you turn it on) | For each weekly check-in you answer: the estimated calories you burn and eat a day, your weight trend, the goal you had and the one suggested, the limits that applied, the lines shown to you, and whether you accepted it | Suggesting a calorie goal each week from your own logs and your goal calculator answers. Under 18, or without a birth year, it never suggests weight loss |
| Goal calculator | Height, birth year, sex for the equation (optional), activity level, goal weight and weekly change | Estimating a calorie goal, and deciding which goals are offered: weight-loss goals are offered only to adults |
| Leagues (only if you join one) | The exercises and activities you draft and start, your weekly goals with your target, your usual week and what you did toward each, your points, whether you beat your own record, and a week off if you take one | Keeping goals close to what's usual for you, working out points, and showing the people in the league how you did, as described in section 3 |
| AI coach (Pro, or one free workout note without it; only if you turn it on) | Your messages to the coach and its answers, the notes it writes after workouts, its weekly check-ins, and whether you said you are 18 or older | Answering your questions about your own training and writing the notes and check-ins. Under 18, the coach gives no calorie or weight-loss advice |
| What the app works out | Estimated one-rep maxes, calories burned, calorie goals, adaptive goal estimates, body chart coverage, streaks, consistency, levels and badges | Showing them to you, and to friends as described in section 3 |

Your Strength Score and lift levels are worked out on your phone from your lifts and bodyweight, and we don't store them. The men's or women's table you pick for the score stays on your phone and is never sent to us. Progress photos are pictures you add for yourself: we don't analyse them or work anything out from them.

We do not collect medical records, diagnoses, medications, reproductive or sexual health information, gender-affirming care information, biometric data or genetic data, and nothing in the app is used to tell whether you are seeking health care. The AI coach doesn't ask about them, but if you mention a condition, an injury or a medicine in a message to it, that message is kept with your coach chat and sent to Anthropic as described in section 3. We use your location only while you are recording a run, and we do not use geofencing.

## 2. Where it comes from

- **You,** when you log it or type it in.
- **Files you import,** if you choose to: a CSV file exported from Strong, Hevy or ${LEGAL.appName}, which the app reads on your phone. Only the workouts and sets you import are sent to us, not the file.
- **Your phone's sensors,** only with your permission: Motion & Fitness for steps (iPhone only), and precise location while a run is recording.
- **Apple Health or Health Connect,** only if you turn it on and allow it: your body weight, added to your food diary's weigh-ins, and on Android your step counts. Nothing else is read.
- **Food databases,** for the nutrition of the foods you choose to log: the USDA FoodData Central catalog we hold, and Open Food Facts for packaged foods.
- **The app itself,** which works out the estimates and totals above from what you log.

## 3. Who else receives it

| Who | What they receive | When |
|---|---|---|
| Other people who use the app, that you accept as friends | Summaries of your sessions (name, time, length, total weight, sets, reps, exercise names and how many records you set); your totals, streak, consistency, level, trophies and badges; your personal best for each exercise and the dates you trained; for runs, distance, time and pace, and a trimmed outline of the route only if you turn on the map; your daily step totals only if you turn on Share daily steps. Workouts you import are left out of all of this | Only after you choose a username and accept a friend. Session summaries only once you turn on sharing, which starts off for new accounts; the app asks when you accept your first friend. You can turn off the feed, step sharing and run maps in the app at any time |
| The other people in a league you join, who may not be your friends | With your username and team name: the exercises and activities you drafted and start; which goals you pick, how hard each is next to your usual week, and how close you get, as a percentage; your points, and whether an exercise earned extra ones for beating your own record or for a second day; your results, and a week off if you take one. Never your weights, distances or steps, or your targets and usual week. An exercise's points can show how many sets of it you did, up to three | Only after you start or join a league, which asks for your consent to this on its own. Leaving the league, or deleting your account, stops it at once and leaves only "Former member" with the final points |
| Apple Health (iPhone) or Health Connect (Android), on your phone | Each workout you finish in the app, as strength training with its start and end, and each run, with its start and end, distance and estimated active calories. On Android, its name too. Each is tagged with the app's own id for it, so the app can update or remove it. Never sets, routes or imported workouts | Only after you turn on "Workouts and runs" for it. What is saved stays there under Apple's or Google's terms, even after you delete your account, until you delete it there |
| Supabase, our hosting and database provider, working on our behalf | All of the health data above, stored for us | Whenever you use the app |
| Open Food Facts, a non-profit food database | The barcode or search words for a packaged food, sent from your phone, with your IP address. Not your account or your diary | When you scan, type or search for a packaged food |
| Anthropic, the company whose AI writes the coach's answers, working on our behalf | A summary of your training: workouts and sets from the last 8 weeks (imported ones included), weekly totals, strength trends and your best estimated lift ever for each exercise in them (with its date, from any time), runs and other activities from the last 8 weeks, food diary averages and goals, weigh-ins (including ones added from Apple Health or Health Connect) and bodyweight, your answers to the app's starting questions (your goal, why it matters to you, your experience and days a week) if you let the coach read them, and whether you said you are 18 or older, with your message and your recent chat with the coach. Names you give workouts, exercises and activities are sent as you typed them, and names from a file you imported as the file wrote them. Not your step counts, your routes, your program's settings and weights (its sessions are sent like any workout), body measurements, progress photos, Strength Score, leagues or adaptive goal check-ins, your email address, your account name or username, or anyone else's data | With ${LEGAL.appName} Pro, after you turn the coach on and consent: each time you ask it something, after a workout and at the start of a week. Without Pro, once: for the one free workout note, if you turn the coach on for it |

Nobody else is shown anything in your food diary, your bodyweight, your body measurements, your progress photos, your goal calculator inputs, the full route of any run or the sets inside a workout. RevenueCat (our subscription provider), Apple and Google receive no health data from us, apart from what the app saves to Apple Health or Health Connect on your phone if you turn that on. We never sell or use what the app reads from Apple Health or Health Connect for advertising, and the app keeps none of it in iCloud storage of its own (an iCloud Backup of your phone, if you use one, can include the app's storage). The use of information received from Health Connect will adhere to the Health Connect Permissions policy, including the Limited Use requirements. We may disclose health data if the law requires it, or to prevent or respond to security incidents, fraud or harassment.

To contact them: Supabase at privacy@supabase.com, Open Food Facts at contact@openfoodfacts.org, and Anthropic at privacy@anthropic.com. Friends can be removed or blocked in the app, and people in a league can be reported, and then blocked, from its League settings, under People.

## 4. Your rights, and how to use them

- **See it.** Profile → Privacy & legal → Download my data gives you a copy of everything we hold about you, straight away. Profile → Your data → Export workouts (CSV) gives you your workouts and sets as a spreadsheet file. This policy lists everyone who receives health data. Ask us and we will confirm what we hold and who has received it.
- **Delete it.** Delete single entries in the app (the adaptive goal's check-ins can't be deleted there one by one: email us and we will delete them), or delete your account under Profile → Privacy & legal → Delete account, which deletes all of it immediately (progress photo files within a few hours). Turning off Share daily steps deletes the totals already uploaded. Leaving a league deletes your goals, lineups, picks and score details there at once, including the week's steps behind a steps goal, and leaves only "Former member" with the final points. Deleting a progress photo deletes it from your account at once, and its file at the same time, or within about a day if that fails. What the app saved to Apple Health or Health Connect stays there until you delete it in the Health app or Health Connect. Copies in our provider's backups and logs are overwritten on the provider's own schedule.
- **Stop it.** You can withdraw your consent at any time: stop using a feature and delete what it holds, turn off the feed, step sharing or run maps, leave a league, turn off Apple Health or Health Connect sync, turn off the AI coach (which deletes its chat, notes and check-ins and stops anything more going to Anthropic), remove friends, or delete your account. You can also ask us.
- **Ask us.** Email ${LEGAL.contactEmail} from your account's email address, so we can confirm the request is yours. We will answer within 45 days. If we need longer, up to 45 more days, we will tell you why within the first 45. Requests are free, up to twice a year.
- **Appeal.** If we turn down a request, email ${LEGAL.contactEmail} with "Appeal" in the subject. We will answer in writing within 45 days, with our reasons. If we still turn it down, you can complain to the Washington State Attorney General at https://www.atg.wa.gov/file-complaint

We will not treat you differently for using any of these rights.

## 5. How we protect it

Health data travels over encrypted connections (HTTPS/TLS). The database lets each account read and write only its own records, apart from what you share with friends and the people in your leagues as described above. Only we and our hosting provider can reach the database, and only to run and support the app.

## 6. Changes and contact

If we change this policy materially, we will update the date above and tell you in the app. We will ask for your separate consent before we collect, use or share health data in a way this policy doesn't describe.

${LEGAL.entity}
${LEGAL.postalAddress}
${LEGAL.contactEmail}
`;
