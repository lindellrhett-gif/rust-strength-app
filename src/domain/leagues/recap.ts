/**
 * What to celebrate about a week, and about a season. Good news only: nobody
 * is named for a low score, and nobody who left is named at all.
 */
import {
  matchupSides,
  memberById,
  pointsText,
  recordText,
  roundPoints,
  teamName,
} from './standings';
import { LINEUP_GOALS, type League, type LeagueWeek, type Matchup, type Standing, type TeamWeek } from './types';

export interface Award {
  id: string;
  title: string;
  /** Who it goes to: a team, or teams that share it. */
  team: string;
  detail: string;
}

const WEEK_AWARDS = 3;

/** Further apart than this and "closest game" isn't news, even if it was the closest. */
const CLOSE_GAME_POINTS = 10;

const count = (n: number, one: string) => `${pointsText(n)} ${n === 1 ? one : `${one}s`}`;

/** "A", "A and B", "A, B and C", "A, B and 3 more". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length > 3) return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Everyone who shares the highest value, with that value. Null when nobody has any. */
function best<T>(items: T[], value: (item: T) => number): { value: number; items: T[] } | null {
  const top = Math.max(0, ...items.map(value));
  return top > 0 ? { value: top, items: items.filter((i) => value(i) === top) } : null;
}

const isActive = (league: Pick<League, 'members'>, id: string | null) =>
  memberById(league, id)?.status === 'active';

const isRecord = (s: TeamWeek['starters'][number]) => s.bonus && s.item.startsWith('ex:');

/** Up to three awards for a week, once its scores are final. */
export function weekAwards(league: League, week: LeagueWeek): Award[] {
  if (!week.final) return [];
  const playing = week.teams.filter((t) => !t.left && !t.week_off && isActive(league, t.member_id));
  const names = (teams: TeamWeek[]) => joinNames(teams.map((t) => teamName(league, t.member_id)));
  const awards: Award[] = [];

  const high = best(playing, (t) => roundPoints(t.points));
  if (high) {
    awards.push({
      id: 'high_score',
      title: 'High score',
      team: names(high.items),
      detail: count(high.value, 'point'),
    });
  }

  const closest = closestGame(league, week);
  if (closest) awards.push(closest);

  const recordsOf = (t: TeamWeek) => t.starters.filter(isRecord);
  const withRecords = playing.filter((t) => recordsOf(t).length > 0);
  const records = withRecords.flatMap(recordsOf);
  if (records.length > 0) {
    awards.push({
      id: 'new_records',
      title: records.length === 1 ? 'New record' : 'New records',
      team: names(withRecords),
      detail: records.length === 1 ? `Personal record on ${records[0].name}` : `${records.length} personal records`,
    });
  }

  const goals = best(playing, (t) => t.goals.filter((g) => g.met).length);
  if (goals) {
    awards.push({
      id: 'most_goals',
      title: 'Most goals met',
      team: names(goals.items),
      detail: goals.value === LINEUP_GOALS ? `All ${LINEUP_GOALS} goals` : count(goals.value, 'goal'),
    });
  }

  return awards.slice(0, WEEK_AWARDS);
}

function closestGame(league: League, week: LeagueWeek): Award | null {
  let closest: { gap: number; matchup: Matchup } | null = null;
  for (const matchup of league.schedule) {
    if (matchup.week !== week.week || !isActive(league, matchup.home) || !isActive(league, matchup.away)) continue;
    const { home, away } = matchupSides(matchup, week, league);
    // Both have to have played, or it's a game against the league average.
    if (!home.points || !away?.points) continue;
    const gap = roundPoints(Math.abs(home.points - away.points));
    if (gap <= CLOSE_GAME_POINTS && (!closest || gap < closest.gap)) closest = { gap, matchup };
  }
  if (!closest) return null;
  const { gap, matchup } = closest;
  return {
    id: 'closest_game',
    title: 'Closest game',
    team: joinNames([teamName(league, matchup.home), teamName(league, matchup.away)]),
    detail: gap === 0 ? 'Finished level' : `${count(gap, 'point')} in it`,
  };
}

/** The season's awards, once it's over: the champion first. */
export function seasonAwards(league: League): Award[] {
  if (league.status !== 'finished') return [];
  const awards: Award[] = [];
  const names = (ids: string[]) => joinNames(ids.map((id) => teamName(league, id)));

  const champion = championOf(league);
  if (champion) {
    awards.push({ id: 'champion', title: 'Champion', team: names([champion.id]), detail: champion.detail });
  }

  const standings = league.standings.filter((s) => isActive(league, s.member_id)).sort((a, b) => a.rank - b.rank);

  const record = best(standings, winPct);
  if (record) {
    // A week off makes 5-0 and 6-0 equal shares of wins. Only the same record is shared.
    const text = recordText(record.items[0]);
    const shared = record.items.filter((s) => recordText(s) === text);
    awards.push({
      id: 'best_record',
      title: 'Best record',
      team: names(shared.map((s) => s.member_id)),
      detail: `${text} in the regular season`,
    });
  }

  const points = best(standings, (s) => roundPoints(s.points));
  if (points) {
    awards.push({
      id: 'most_points',
      title: 'Most points',
      team: names(points.items.map((s) => s.member_id)),
      detail: `${count(points.value, 'point')} in the regular season`,
    });
  }

  const scores = league.schedule
    .filter((m) => m.final)
    .flatMap((m) => [
      { id: m.home, week: m.week, points: m.home_points ?? 0 },
      { id: m.away, week: m.week, points: m.away_points ?? 0 },
    ])
    .filter(({ id, week }) => isActive(league, id) && memberById(league, id)?.week_off !== week);
  const top = best(scores, (s) => roundPoints(s.points));
  if (top) {
    const weeks = new Set(top.items.map((s) => s.week));
    const [week] = weeks;
    const when = weeks.size > 1 ? 'in a week' : week > league.season_weeks ? 'in the playoffs' : `in week ${week}`;
    awards.push({
      id: 'best_week',
      title: 'Best week',
      team: joinNames([...new Set(top.items.map((s) => teamName(league, s.id)))]),
      detail: `${count(top.value, 'point')} ${when}`,
    });
  }
  return awards;
}

function winPct(s: Standing): number {
  const games = s.wins + s.losses + s.ties;
  return games > 0 ? (s.wins + s.ties / 2) / games : 0;
}

function championOf(league: League): { id: string; detail: string } | null {
  const final = league.schedule.find((m) => m.kind === 'final' && m.final);
  const won = final?.home_result === 'win' ? final.home : final?.away_result === 'win' ? final.away : null;
  const id = league.members.find((m) => m.final_rank === 1)?.member_id ?? won;
  if (id == null || !isActive(league, id)) return null;
  if (!final || won !== id || final.home_points == null || final.away_points == null) {
    return { id, detail: 'Won the league' };
  }
  const [mine, theirs] =
    won === final.home ? [final.home_points, final.away_points] : [final.away_points, final.home_points];
  return {
    id,
    detail:
      roundPoints(mine - theirs) === 0
        ? `Won the final as the higher seed, ${pointsText(mine)} each`
        : `Won the final ${pointsText(mine)} to ${pointsText(theirs)}`,
  };
}
