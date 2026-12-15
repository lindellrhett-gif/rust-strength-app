# First-run questions (app 1.5)

New accounts answer five questions before the welcome cards: what they're training for, why it
matters to them, how long they've lifted, how many days a week they can train and their usual
equipment. A plan page follows (their goal and reason, the rep range the goal set, and for anyone
without Pro the coach and the trial), then the existing cards. Skip is in the corner throughout.
Only new accounts (made in the last 14 days) are asked; older accounts, including one signed in on a new
phone, can set it under Profile > Your goal.

- Answers are picked from lists only (`src/domain/trainingGoal.ts`), never typed. No weight-loss
  goal: the app doesn't know yet whether someone is an adult.
- On first run a goal sets the rep range, only over the starting 6 to 8: strength 3 to 6, muscle and
  fit-and-healthy 8 to 12, sport 4 to 8, getting back into lifting leaves it.
- The coach reads the four answers (`trainingLine` in `supabase/functions/_shared/coach.ts`) and
  the system prompt asks it to aim advice at the goal, but only with permission
  (`coach_goal_consented_at`): the 1.5 consent screen lists the answers and gives it; someone whose
  coach was already on gets "Let the AI coach read these" (off by default) on the last question. A
  trigger in 0060 clears it whenever the coach consent changes without it (turned off, or turned on
  from an older app), and sets a suggested rep range only over a stored 6 to 8.

## Going live, in this order

1. Apply `supabase/migrations/0060_training_goal.sql` (adds columns and one profile trigger; safe to re-run). Until it's
   applied, the app shows the cards only and hides Profile > Your goal.
2. Deploy the `coach` function. It reads the columns but carries on without them, so it can go
   before or after step 1.
3. Apply `supabase/migrations/0061_coach_free_note.sql` (replaces coach_reserve and adds
   `coach_usage.delivered_at`; safe to re-run). Without Pro, one workout note per account goes
   through; chat and check-ins still need Pro. The step 2 coach function stamps `delivered_at` once a
   note reaches the person, so a billed call that failed doesn't use the free note up; before 0061 that
   stamp just fails quietly. Older apps never ask for a note without Pro, so it can go in any time
   before 1.5 ships.
4. Publish legal 1.9.2 (Privacy, Health Data, Terms and Coach safety, English and French: the one
   free coach note without Pro; Privacy, English and French: workout and streak reminders under
   Notifications). 1.9.1 (the starting questions) went live on December 14. A patch, so nobody is
   asked to accept again.
5. Build 1.5.

## Also in 1.5 (UX review, December 13, 2026)

- **Your first week.** The plan page builds starter presets from the days, experience and equipment
  answers (`src/domain/firstWeek.ts`: full body up to 3 days or for newer lifters, upper/lower at 4,
  push/pull/legs at 5 and 6) and "Add to my calendar" saves them and plans the next seven days. With
  1.4.1's Today change, Start workout then loads the day's preset.
- **Welcome cards.** A card for the coach (Pro, first note free); presets, runs, friends and trophies
  share the last card.
- **One free coach note.** Without Pro, the summary after a workout offers "Get my free note" while the
  account has never had a workout note. Coach off: it opens the coach's consent screen first, then
  comes back. No Pro button on that card: the summary's own Pro card stays the one pitch.

## Reminders and Getting started (December 14, 2026)

From the product-psychology reel Rhett sent: give people a reason to come back, and a head start.

- **Reminders** (Profile > Training > Reminders, and a card on the plan page): training-day reminders on
  the weekdays and time picked (half-hour steps), and a streak reminder at 8 PM only on a day a streak of
  2+ would end. Local notifications, like the rest alert: planned two weeks ahead on the phone and
  planned again whenever the app opens or something is logged. A day already logged gets none; the text
  names that day's plan. On the plan page, switching them on picks the first week's days. Android puts
  them in their own "Workout reminders" channel. Privacy 1.9.1 says so (Notifications, EN and FR).
- **Getting started** on Today for accounts under 14 days old: Create your account (done), Set your
  goal (done after the questions), Log your first workout, Turn on reminders, Add a friend, with a bar
  that starts part-filled. Hide puts it away for that account on that phone.

## Test on a phone

- [ ] A new account gets the questions, then the plan page, then the cards. Continue stays off until
      an answer is picked; equipment can be left empty.
- [ ] Skip on the questions goes to the cards; nothing is saved; Profile > Your goal says Not set.
- [ ] With the default rep range, Build muscle sets 8 to 12 (Profile shows it). A range changed first
      is left alone.
- [ ] Without Pro, the plan page shows the coach line and "Try one month free"; the RevenueCat
      paywall opens over the onboarding screen and closing it returns there. With Pro, no trial.
- [ ] Profile > Your goal opens the questions with the saved answers; Save closes; Cancel saves
      nothing.
- [ ] Profile > How this app works shows the cards only.
- [ ] Ask the coach "what should I focus on?" with a goal set: the answer points at the goal.
- [ ] An account whose coach was on before 1.5: Profile > Your goal shows "Let the AI coach read these"
      on the last question, off. Left off, the coach doesn't mention the goal; turned on, it does.
- [ ] With days and equipment answered, the plan page shows Your first week (today first); Add to my
      calendar makes the presets (Today > Presets) and the plans (Progress > calendar). Offline, it
      says so. If the signal drops halfway, presets already saved stay and can be deleted in Presets.
- [ ] Without Pro, coach off: finish a workout, Get my free note opens the consent screen; Turn on
      coach comes back to the summary and the note is written. The next workout's summary doesn't
      offer it again. Coach on but no Pro (Pro ended): the note is written straight away.
- [ ] With Pro: the summary note is as before, no free-note wording.
- [ ] Android: same, and the back button closes the flow.
- [ ] Plan page > Reminders > Training-day reminders: the system prompt appears once; days match the
      first week; - and + move the time by 30 minutes. Set it 2 minutes ahead (Profile > Reminders) on
      today's weekday and lock the phone: "Time to train" arrives, naming today's plan if there is one.
      Log a workout first and it doesn't come.
- [ ] Streak reminder: with a 2+ day streak and nothing logged today, it arrives at 8 PM. Mark today
      as a rest day in Progress and it doesn't.
- [ ] Notifications refused in Settings: the switches show off with "Notifications are turned off";
      tapping opens Settings.
- [ ] Sign out: no reminders arrive afterwards.
- [ ] Today shows Getting started on a new account ("2 of 5 done" after the questions); each open step
      leads to its place; Hide removes it for good; it disappears once everything is done.
