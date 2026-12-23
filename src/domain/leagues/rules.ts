/**
 * The Rules screen: store/LEAGUES.md in the words of someone explaining it to
 * a friend. Numbers the app also uses come from their constants so they can't
 * drift; the rest are only on the server, and in that document.
 */
import { GOAL_KINDS, goalTitle, levelTitle, lineupMax } from './goals';
import { FORMER_MEMBER } from './standings';
import {
  CHEERS_A_WEEK,
  DRAFT_ROUND_CHOICES,
  GOAL_PROGRESS_POINTS,
  LEAGUE_MAX_OPEN,
  LEAGUE_MAX_TEAMS,
  LEAGUE_MIN_TEAMS,
  LEVEL_BONUS,
  LINEUP_GOALS,
  LINEUP_STARTERS,
  PICK_SECONDS_CHOICES,
  PUSH_AT,
  SEASON_WEEK_CHOICES,
  STARTER_MAX_POINTS,
  STRETCH_AT,
  type GoalLevel,
} from './types';

export interface RulesSection {
  title: string;
  lines: string[];
}

/** "4, 6 or 8". */
const orList = (items: readonly (string | number)[]) =>
  `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;

const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;
const bonus = (level: GoalLevel) => `${LEVEL_BONUS[level]} for ${levelTitle(level)}`;

const [slowClock, quickClock] = PICK_SECONDS_CHOICES;
const fewestRounds = DRAFT_ROUND_CHOICES[0];
const mostRounds = DRAFT_ROUND_CHOICES[DRAFT_ROUND_CHOICES.length - 1];
const mostPoints = lineupMax(
  Array.from({ length: LINEUP_GOALS }, () => ({ level: 'stretch' as const })),
  LINEUP_STARTERS,
);

export const RULES: RulesSection[] = [
  {
    title: 'How it works',
    lines: [
      `${LEAGUE_MIN_TEAMS} to ${LEAGUE_MAX_TEAMS} friends each run a team. You draft exercises, set your own goals every week and play one other team at a time.`,
      "Points come from your own training, measured against what's usual for you. A beginner can beat a strong lifter.",
      `A season is ${orList(SEASON_WEEK_CHOICES)} weeks, Monday to Sunday, and then the playoffs. Week 1 starts the Monday after the draft.`,
      `You can be in up to ${LEAGUE_MAX_OPEN} leagues at once.`,
    ],
  },
  {
    title: 'The draft',
    lines: [
      `Each team drafts ${fewestRounds} to ${mostRounds} exercises or activities, one a round. Once a team has one, nobody else in the league can.`,
      'The order is drawn at random and reverses every round, so whoever picks last in one round picks first in the next.',
      `You get ${slowClock / 3600} hours a pick, with the clock stopped from 11 PM to 7 AM your time, or ${quickClock} seconds when you all draft together. The app can also draft for everyone at once.`,
      "If your clock runs out, the app picks from your queue, then from what you've trained most lately. After two missed picks in a row it keeps picking for you until you take over again.",
    ],
  },
  {
    title: 'Your weekly lineup',
    lines: [
      `Pick ${LINEUP_GOALS} different goals with a target for each, and start ${LINEUP_STARTERS} of the exercises you drafted.`,
      `Goals can be ${orList(GOAL_KINDS.map((kind) => goalTitle(kind).toLowerCase()))}. Rest days count like any other goal.`,
      "Lineups lock at the end of Monday, your time. If you don't touch yours, last week's carries over.",
    ],
  },
  {
    title: 'Points',
    lines: [
      `A goal is worth up to ${GOAL_PROGRESS_POINTS} points for how far you get, plus a bonus for meeting it: ${bonus('steady')}, ${bonus('push')} and ${bonus('stretch')}.`,
      "Points stop at your goal, so there's nothing to gain from overdoing it.",
      `A starter is worth up to ${STARTER_MAX_POINTS} points. An exercise earns 2 for each working set, up to 3 sets, and 4 for beating your own record on it.`,
      'An activity earns 3 points for every 10 minutes, up to 20 minutes, and 4 for doing it on a second day.',
      `The most anyone can score in a week is ${mostPoints}.`,
      "Scores are final on Tuesday, so workouts logged without a signal have time to arrive. Imported workouts don't score, but they do count toward your usual and your records.",
    ],
  },
  {
    title: 'Your usual',
    lines: [
      "Your usual is your average over the last 6 full weeks, leaving out weeks with nothing logged. If you're new, it starts from a standard amount.",
      `A target under ${percent(PUSH_AT)} of your usual is ${levelTitle('steady')}. From ${percent(PUSH_AT)} it's a ${levelTitle('push')}, and from ${percent(STRETCH_AT)} a ${levelTitle('stretch')}.`,
      "Targets have to stay near your usual, so a goal can't be set too low to mean anything or too high to be sensible.",
    ],
  },
  {
    title: 'Matchups and standings',
    lines: [
      "Everyone plays one other team a week. If there's an odd number of teams, the spare one plays the league average: the average of the other teams' points that week.",
      'Standings go by the share of games won, with a tie as half a win. After that it goes by points, then by who joined first.',
      `You can send ${CHEERS_A_WEEK} cheers a week, from a short list.`,
    ],
  },
  {
    title: 'Playoffs',
    lines: [
      'With 4 teams or more, the top 4 play semifinals: 1st v 4th and 2nd v 3rd. The winners meet in the final, and the other two play for third place.',
      'With 2 or 3 teams, the top 2 play one final.',
      "The higher seed wins a playoff game that ends level. Everyone else plays a consolation game that doesn't change the standings.",
    ],
  },
  {
    title: 'Week off, swaps and leaving',
    lines: [
      "You have one week off a season, no reason asked. If you're sick or hurt, take it.",
      'Take it by the end of Thursday, in the regular season. You get no result that week and your opponent plays the league average.',
      "Once a week you can swap a drafted exercise for one nobody has, unless it's a starter in a lineup that has locked.",
      `You can leave at any time. After the draft, your team stays in the schedule as "${FORMER_MEMBER}" with only its final points, and your goals and lineups are deleted.`,
    ],
  },
  {
    title: 'What others can see',
    lines: [
      'People in your league see your username, team name, drafted exercises and points. They also see which kinds of goals you picked, how far along each one is as a percentage, and whether you set a record.',
      'They never see the numbers behind it, like your weights, distances or steps. Body weight, measurements and food are never scored or shown.',
      "Leagues are invite only, by name or by a code that works until the draft starts. You can't join a league with someone you've blocked, or who has blocked you.",
    ],
  },
  {
    title: 'Bragging rights only',
    lines: ['There are no entry fees and no prizes.', "Apple and Google aren't sponsors and aren't involved."],
  },
];
