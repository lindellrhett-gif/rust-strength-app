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
3. Publish legal 1.9.1 (Privacy Policy, Health Data, French privacy: the starting questions, and that
   the coach reads them). A patch, so nobody is asked to accept again.
4. Build 1.5.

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
- [ ] Android: same, and the back button closes the flow.
