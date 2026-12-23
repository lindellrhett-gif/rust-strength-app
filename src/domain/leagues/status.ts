/**
 * One line on where a league stands, for the Friends tab and the Leagues
 * list, and what the lock, pick and start times say.
 */
import { formatTime, toLocalDateString } from '@/lib/dates';

import { daysBetween } from '../stats';
import { isPlayoff, matchKindTitle, pointsText, roundPoints } from './standings';
import { LEAGUE_MIN_TEAMS, type League, type LeagueListItem, type MyLeagues } from './types';

export interface LeagueLine {
  text: string;
  /** 'action' when it's waiting on you, 'live' when something is under way. */
  tone: 'action' | 'live' | 'quiet';
}

export function leagueLine(item: LeagueListItem, now: Date): LeagueLine {
  switch (item.status) {
    case 'forming':
      if (item.members < LEAGUE_MIN_TEAMS) return { text: 'Waiting for friends to join', tone: 'quiet' };
      return {
        text: item.is_commissioner ? "Start the draft when everyone's in" : "The draft hasn't started yet",
        tone: 'quiet',
      };
    case 'drafting':
      return item.my_turn ? { text: 'Your pick', tone: 'action' } : { text: 'Draft under way', tone: 'live' };
    case 'active':
      if (item.needs_lineup) return { text: 'Check your lineup', tone: 'action' };
      if (item.week == null || item.week < 1) return { text: startText(item.start_date, now), tone: 'quiet' };
      if (item.matchup) return { text: matchupText(item.matchup), tone: 'live' };
      return {
        text: item.week > item.season_weeks ? "Your next playoff game isn't set yet" : `Week ${item.week}`,
        tone: 'quiet',
      };
    case 'finished':
      return { text: item.champion ? `Champion: ${item.champion}` : 'Season over', tone: 'quiet' };
    case 'cancelled':
      return { text: 'Ended early', tone: 'quiet' };
  }
}

/** "84.5 to 79, up on Team X". Your points come first either way. */
function matchupText(matchup: NonNullable<LeagueListItem['matchup']>): string {
  const { kind, my_points: mine, opponent, opponent_points: theirs } = matchup;
  const prefix = kind === 'regular' ? '' : `${matchKindTitle(kind)}: `;
  if (opponent == null && isPlayoff(kind)) return `${prefix}you go through without a game`;
  const who = opponent ?? 'the league average';
  if (theirs == null) return `${prefix}${pointsText(mine)} so far, against ${who}`;
  const gap = roundPoints(mine - theirs);
  const where = gap > 0 ? `up on ${who}` : gap < 0 ? `behind ${who}` : `level with ${who}`;
  return `${prefix}${pointsText(mine)} to ${pointsText(theirs)}, ${where}`;
}

/** For the badge: invites waiting, and leagues where a pick or a lineup is up to you. */
export function leaguesNeedingYou(my: MyLeagues | null | undefined): number {
  if (!my) return 0;
  return my.invites.length + my.leagues.filter((l) => l.my_turn || l.needs_lineup).length;
}

/** Noon, so no time zone or clock change can move the date. */
const atNoon = (date: string) => new Date(`${date}T12:00:00`);

const dayName = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'long' });

const dayAndDate = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

/** "Locks today at 11:59 PM", "Locks Monday at 11:59 PM", then "Locked". */
export function lockText(locksAt: string, now: Date): string {
  const at = new Date(locksAt);
  if (at.getTime() <= now.getTime()) return 'Locked';
  // A lineup locks as Monday ends. Said as 12:00 AM on Tuesday, that reads as a day later.
  const midnight = at.getHours() === 0 && at.getMinutes() === 0;
  const shown = midnight ? new Date(at.getTime() - 60_000) : at;
  const days = daysBetween(toLocalDateString(now), toLocalDateString(shown));
  const day = days <= 0 ? 'today' : days < 7 ? dayName(shown) : dayAndDate(shown);
  return `Locks ${day} at ${formatTime(shown)}`;
}

/**
 * The week whose lineup can be set once `week`'s can't change any more, or
 * null. The server takes this week's and the next one's, and no further ahead.
 */
export function nextLineupWeek(
  league: Pick<League, 'status' | 'current_week' | 'total_weeks'>,
  week: number,
): number | null {
  return league.status === 'active' && week === league.current_week && week < league.total_weeks ? week + 1 : null;
}

const NEAR_DAYS: Record<number, string> = { [-1]: 'yesterday', 0: 'today', 1: 'tomorrow' };

/** "2:00 PM today", "2:00 PM tomorrow", "2:00 PM Thursday", "2:00 PM on December 20". */
function timeAndDay(at: Date, now: Date): string {
  const days = daysBetween(toLocalDateString(now), toLocalDateString(at));
  const day =
    NEAR_DAYS[days] ??
    (Math.abs(days) < 7 ? dayName(at) : `on ${at.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`);
  return `${formatTime(at)} ${day}`;
}

/**
 * The slow pick clock, as the time it runs out: "Pick by 2:00 PM tomorrow". It
 * stops overnight, so a countdown would say 14 hours when there are 6 to use.
 */
export function pickByText(deadline: string, now: Date, mine: boolean): string {
  const at = new Date(deadline);
  if (at.getTime() <= now.getTime()) return 'Time is up';
  return `${mine ? 'Pick by' : 'They have until'} ${timeAndDay(at, now)}`;
}

/** When something on screen is from: only the time for today, and the day too for anything older. */
export function asOfText(fetchedAt: number, now: Date): string {
  const at = new Date(fetchedAt);
  return toLocalDateString(at) === toLocalDateString(now) ? formatTime(at) : timeAndDay(at, now);
}

/** "Week 1 starts Monday, January 4". Week 1 always starts on a Monday. */
export function startText(startDate: string | null, now: Date): string {
  if (!startDate) return 'Week 1 starts the Monday after the draft';
  const days = daysBetween(toLocalDateString(now), startDate);
  if (days === 0) return 'Week 1 starts today';
  if (days === 1) return 'Week 1 starts tomorrow';
  return `Week 1 ${days < 0 ? 'started' : 'starts'} ${dayAndDate(atNoon(startDate))}`;
}
