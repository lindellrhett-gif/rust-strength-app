# Leagues: build plan (deleted before merge)

Contract files, already written, don't change them without telling the lead:
- `src/domain/leagues/types.ts` (server shapes + constants)
- `src/data/leagues.ts` (hooks), `src/lib/queryClient.ts` keys, `src/lib/database.types.ts`
- Rules: `store/LEAGUES.md`

## Domain API (`src/domain/leagues/*.ts`, pure, no React, no emoji in text)

goals.ts
- `GOAL_KINDS: GoalKind[]` in the order screens list them
- `goalTitle(kind)`: 'Workout days', 'Working sets', 'Muscles trained', 'Cardio minutes', 'Distance run', 'Steps', 'Rest days'
- `goalHelp(kind)`: one plain sentence on what counts
- `goalIcon(kind)`: Ionicons name (typed as `ComponentProps<typeof Ionicons>['name']`-compatible string literal)
- `formatGoalAmount(kind, value, distanceUnit: 'mi' | 'km')`: '3 days', '45 sets', '6 muscles', '90 min', '5 km', '49,000 steps', '1 day'
- `goalTargetLine(kind, target, distanceUnit)`: 'Train on 3 days', '49,000 steps (7,000 a day)', 'Run 5 km', ...
- `levelOf(kind, target, usual): GoalLevel` ; `levelTitle(level)`: 'Steady' | 'Push' | 'Stretch'
- `maxGoalPoints(level)`; `goalPoints(level, target, actual)`: same sums as the server, rounded to 1 decimal
- `targetStep(kind, distanceUnit)`: what one tap of the stepper moves the target by, in the target's own unit (metres for distance: 0.5 mi or 0.5 km)
- `stepTarget(option: GoalOption, target, direction: 1 | -1, distanceUnit)`: moved and kept inside min..max, whole number
- `lineupProblem(goals: LineupGoal[], options: GoalOption[]): string | null`: why it can't be saved ('Pick 4 goals', ...)
- `lineupMax(goals with level, starters count)`: most points this lineup can score

draft.ts
- `draftPollMs(draft: LeagueDraft): number | false` (3000 for the 60 s clock, 20000 for 8 h, false when over)
- `pickOwner(pick, teams: DraftTeam[]): DraftTeam` snake order; `pickRound(pick, teamCount)`
- `draftBoard(draft)`: `{ round: number; cells: { pick: number; team: DraftTeam; made: DraftPick | null; current: boolean }[] }[]`, cells in pick order
- `picksUntilMe(draft): number | null` (0 = my turn now, null = no more picks for me)
- `clockText(msLeft)`: '7h 12m', '12m', '0:42', 'Time is up'
- `deadlineMsLeft(deadline, serverNow, fetchedAt, now)`: corrects for the phone's clock being off
- `itemIcon(item)`: Ionicons name for exercise or activity
- `itemSubtitle(poolItem)`: 'Chest · Barbell · 9 sessions', 'Activity · 3 sessions'
- `searchPool(items, { query, muscle, type, hideTaken: Set<string> })`, sorted by sessions desc then name

standings.ts
- `recordText({wins, losses, ties})`: '3-1' or '3-1-1' ; `ordinal(n)`
- `pointsText(n)`: '84.5', '84' ; 
- `weekTitle(league, week)`: 'Week 3', 'Semifinals', 'Final'
- `matchKindTitle(kind)`: 'Matchup', 'Semifinal', 'Final', 'Third place', 'Consolation'
- `memberById(league, id)`, `teamName(league, id)`
- `matchupsIn(league, week)`, `myMatchup(league, week)`
- `matchupSides(matchup, week: LeagueWeek | undefined)`: live or final points for home and away, with the league average worked out live when away is null (average of the other teams that are neither left nor on a week off; null when there are none)
- `playoffSpots(league)`: how many teams make the playoffs now (2 if fewer than 4 active, else 4)
- `playoffBracket(league)`: rounds with matchups for display

recap.ts
- `weekAwards(league, week: LeagueWeek)`: up to 3 `{ id, title, team, detail }`, only good news (High score, Closest game, Most goals met, New records)
- `seasonAwards(league)`: champion, best record, most points, best week

cheers.ts: `CHEERS: { id, text }[]` with ids good_luck, bring_it, nice_work, too_close, respect, rematch; `cheerText(id)`

rules.ts: `RULES: { title: string; lines: string[] }[]` for the rules screen, plain words, from store/LEAGUES.md; includes "Bragging rights only: no entry fees, no prizes. Apple and Google aren't sponsors and aren't involved."

names.ts
- `leagueNameProblem(name)`, `teamNameProblem(name)` (2 to 30 characters after trimming; the server also checks words)
- `suggestTeamName(username)`; `normalizeCode(text)` (upper case, only letters and digits); `isCompleteCode(code)` (8 characters)
- `joinLink(code)`: `ruststrength://leagues/join?code=ABCD2345`; `inviteMessage(leagueName, code)`: words a friend without the app can use too (store link: see src/domain/invite.ts)
- `pickClockTitle(seconds)`: '8 hours a pick', '60 seconds a pick', 'Automatic draft'; `pickClockHelp(seconds)`

status.ts
- `leagueLine(item: LeagueListItem, now: Date)`: `{ text: string; tone: 'action' | 'live' | 'quiet' }` for the strip and list ("Your pick", "Check your lineup", "84.5 to 79, up on Team X", "Waiting for friends to join", "Champion: X")
- `leaguesNeedingYou(my: MyLeagues)`: count for the badge (invites + my turn + needs lineup)
- `lockText(locksAt, now)`: 'Locks today at 11:59 PM', 'Locks Monday at 11:59 PM', 'Locked'
- `startText(startDate, now)`: 'Week 1 starts Monday, January 4'

## Screens
- `app/leagues/index.tsx` list + invites + create/join; `new.tsx`; `join.tsx` (?code= or ?league=); `rules.tsx`
- `app/leagues/[id]/index.tsx` hub; `[id]/settings.tsx`; `[id]/draft.tsx`; `[id]/lineup.tsx` (?week=); `[id]/matchup.tsx` (?week=&home=); `[id]/swap.tsx`
- Shared pieces in `src/components/leagues/`
