# Leagues: fantasy-style seasons between friends

Decided with Rhett on December 23, 2026: a draft plus a weekly goal lineup, free for everyone, no
money and no prizes. Two to twelve friends draft exercises, set weekly goals of their own, and play
one other team a week for a season with standings and playoffs. Points come from each person's own
training against their own usual, so a beginner can beat a strong lifter.

The feature is called **Leagues** everywhere people can see it. Don't call it "Fantasy Fitness"
(a live US trademark for fitness apps, reg. 7219633) and don't use NFL names or marks.

## Approaches considered

1. **Goal lineup plus a draft (chosen).** The draft gives each team exercises only they score a bonus
   on; the lineup is their own goals. Keeps the part people love about fantasy without making anyone's
   week depend on somebody else's training.
2. Goal lineup with no draft. Simpler, but it reads as another leaderboard.
3. Drafting friends and scoring off their workouts. Needs eight or more people, and your own goals
   stop mattering.

## Why it's scored this way

- Competition between friends works (STEP UP trial: +920 steps a day over control), but uneven groups
  don't: in 2,432 step contests the last-placed person fell 4% below their own baseline. So every
  goal is measured against the person's **usual**, never against raw weight, distance or steps.
- Credit stops at the goal. There is nothing to gain from training past it, a rest day is a goal like
  any other, and nobody sees points drain away.
- Never scored or shown: body weight, measurements, calories, food, exact loads.
- Low targets can't win: a goal can't be set much below the person's usual, and a harder goal is worth
  more only if it's met.

## Rules

### The season

| | |
|---|---|
| Teams | 2 to 12, one per person |
| Regular season | 4, 6 or 8 weeks (6 to start with), Monday to Sunday |
| Playoffs | 2 or 3 teams: top 2, one week. 4 or more: top 4, two weeks, 1 v 4 and 2 v 3, then a final and a third-place game |
| Week 1 | the Monday after the draft ends, one nobody in the league has reached yet |
| Lineups lock | at the end of Monday, in each person's own time zone |
| Scores are final | Tuesday 12:00 UTC after the week ends, so offline workouts have a day to arrive |

Days are the person's own calendar days (`profiles.time_zone`, UTC without one). A week keeps the
time zone its lineup was made in, and the next one begins where it ended, so travelling (or changing
the phone's clock) never reopens a locked lineup, counts a workout twice or loses one.

Everyone plays one other team a week, round robin, repeating if the season is longer than one round.
With an odd number of teams the spare one plays **the league average**: the average of the other
teams' points that week. Never a free win or a bye.

Standings go by win percentage (a tie is half a win), then points, then who joined first. The higher
seed wins a tied playoff game. In playoff weeks everyone else plays a consolation game that doesn't
change the standings.

### The draft

- Snake order, drawn at random when the commissioner starts it. 3 to 6 rounds, 5 to start with.
- What's drafted: exercises from the shared library and activity kinds. One team per exercise in a
  league.
- The pick clock: **8 hours**, which stops from 11 PM to 7 AM in the picker's time zone (they can
  still pick), **60 seconds** for drafting together, or **automatic**, where the server drafts for
  everyone at once.
- When a clock runs out the server picks: first from the person's queue, then what they've trained
  most in the last 12 weeks, then a standard list. Two missed picks in a row turn on autopilot, which
  picks at once until they turn it off or pick for themselves.
- The commissioner can pause the draft (it carries on by itself after three days) and can make the
  pick for whoever is on the clock.

### The lineup: up to 134 points a week

**Four goals, up to 26 points each.** Four different kinds, each with a target:

| Kind | Counts | Limits on the target |
|---|---|---|
| `workouts` | days with a finished workout (one working set or more) | 1 to 6 |
| `sets` | working sets | 5 to 150 |
| `muscles` | muscle groups with 3 or more working sets | 2 to 10 |
| `cardio` | minutes of activities | 20 to 420 |
| `distance` | metres run | 1,000 to 100,000 |
| `steps` | shared daily steps over the week | 14,000 to 140,000 (2,000 to 20,000 a day); only for people who share daily steps |
| `rest` | planned rest days with nothing logged | 1 to 2 |

Points for one goal = progress (15 × the share of the target done, at most 15) + a bonus for meeting it:

| Level | Target compared with your usual | Bonus | Most |
|---|---|---|---|
| Steady | under 110% | 5 | 20 |
| Push | 110% to under 125% | 8 | 23 |
| Stretch | 125% and over | 11 | 26 |

`rest` is always Steady.

**Your usual** is the average of the last 6 full weeks, leaving out weeks with nothing, and never less
than 90% of what it was when the season started. With no history it starts at: workouts 2, sets 20,
muscles 4, cardio 60, distance 5,000, steps 35,000, rest 1. Targets run from 90% of the usual to 150%
of it (130% for distance), within the limits above, and always allow at least one step up. Someone
already at a limit (6 days a week, say) can only play that goal as Steady: there's no bonus for
training more than that. A usual counts as at least workouts 1, sets 12, muscles 3, cardio 40,
distance 3,000, steps 21,000, rest 1, so nobody can earn Stretch points on almost nothing. A saved
goal keeps the usual and level it was set with until its kind or target is changed.

Numbers no person could reach (a run over 1,000 km, a lift over 5,000) count as 0, and if someone's
week still can't be worked out they get 0 for it: one person's data never holds up the league.

**Three starters, up to 10 points each**, out of the exercises they drafted:

- an exercise: 2 points a working set, up to 3 sets, and 4 for beating their own record on it (heaviest
  weight or best estimated max; longest hold for a timed one). A first time isn't a record.
- an activity kind: 3 points per 10 minutes up to 20 minutes, and 4 for doing it on a second day, 10
  minutes or more each time.

A lineup nobody touches carries over from the week before, moved inside this week's limits. With none
to carry, the server sets one from their history at their usual.

Imported workouts don't count for points (they do count toward the usual and toward records).

### Changes during the season

- One swap a week: drop a drafted exercise, add one nobody has. Not one that's a starter in a locked
  lineup this week.
- One **week off** per season, for illness, injury or travel, no reason asked. Taken by the end of
  Thursday, regular season only. They get no result and their opponent plays the league average.
- Cheers: three a week, from a fixed list. No free text, so there is nothing to moderate.

### Leaving

Anyone can leave at any time. Before the draft their team is just gone. After it, the team stays in
the schedule as "Former member" with nothing but its final points, future opponents play the league
average, and their goals, lineups and breakdowns are deleted. Deleting an account does the same.
The commissioner's job passes to whoever joined first. Under two teams, the league ends; in the
playoffs, whoever is left has won.

Before the draft the commissioner can remove someone. That also changes the league's code and takes
back the invites that person sent.

## Privacy and safety

- Invite only: friends by name, or a code that works until the draft starts. No directory.
- Joining asks for its own consent, unticked, separate from the Terms (`consented_at`,
  `consent_version`), because members don't have to be friends with each other.
- What members see of each other: username, team name, drafted exercises, which kinds of goals, how
  far along each is as a percentage, whether a record was set, and points. Never raw numbers, though
  someone who knows the rules can estimate them from the points, and a pick deadline hints at the
  picker's time zone. The consent text says what is shared.
- Nobody can join a league with someone they've blocked or who has blocked them. A block during a
  season hides names and cheers between the two.
- League and team names are checked for abusive words and for posing as staff. The existing Report
  covers them, and `rpc_admin_user_text` lists them for the moderator.
- All tables are closed to the API. Everything goes through security-definer functions that check
  membership.

## Not in this version

Trades, waivers, late joining, chat, push notifications (the app has no push tokens, and the Privacy
Policy says so), under- or over-18 differences (credit stops at the goal and targets are capped for
everyone).
