/**
 * Standings, matchups and the playoff bracket, as the screens show them. The
 * server decides every result; this only names things, and works out what a
 * live week looks like before the server settles it.
 */
import type {
  League,
  LeagueMember,
  LeagueWeek,
  Matchup,
  MatchKind,
  MatchResult,
  Standing,
  TeamWeek,
} from './types';

export const LEAGUE_AVERAGE = 'League average';
export const FORMER_MEMBER = 'Former member';

/** Points carry one decimal. Anything past it is float noise from adding them up. */
export function roundPoints(n: number): number {
  return Math.round(n * 10) / 10;
}

/** "84.5", or "84" for a whole number. */
export function pointsText(n: number): string {
  return String(roundPoints(n));
}

/** "3-1", or "3-1-1" once there's a tie to count. */
export function recordText({ wins, losses, ties }: Pick<Standing, 'wins' | 'losses' | 'ties'>): string {
  return ties > 0 ? `${wins}-${losses}-${ties}` : `${wins}-${losses}`;
}

/** "1st", "2nd", "11th", "22nd". */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const ending = teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${ending}`;
}

/** "Week 3", then "Semifinals" and "Final". The last week is always the final's. */
export function weekTitle(league: Pick<League, 'season_weeks' | 'total_weeks'>, week: number): string {
  if (week < 1) return 'Before week 1';
  if (week <= league.season_weeks) return `Week ${week}`;
  return week < league.total_weeks ? 'Semifinals' : 'Final';
}

const KIND_TITLE: Record<MatchKind, string> = {
  regular: 'Matchup',
  semi: 'Semifinal',
  final: 'Final',
  third: 'Third place',
  consolation: 'Consolation',
};

export function matchKindTitle(kind: MatchKind): string {
  return KIND_TITLE[kind];
}

export function isPlayoff(kind: MatchKind): boolean {
  return kind === 'semi' || kind === 'final' || kind === 'third';
}

export function memberById(league: Pick<League, 'members'>, id: string | null): LeagueMember | null {
  return (id != null && league.members.find((m) => m.member_id === id)) || null;
}

/** Someone who left keeps their place in the schedule, but not their team's name. */
export function teamName(league: Pick<League, 'members'>, id: string | null): string {
  const member = memberById(league, id);
  return member && member.status === 'active' ? member.team_name : FORMER_MEMBER;
}

/** The games that matter most first, so a playoff week opens with the final. */
const KIND_ORDER: MatchKind[] = ['final', 'third', 'semi', 'regular', 'consolation'];

export function matchupsIn(league: Pick<League, 'schedule'>, week: number): Matchup[] {
  return league.schedule
    .filter((m) => m.week === week)
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.slot - b.slot);
}

export function myMatchup(league: Pick<League, 'schedule' | 'my_member_id'>, week: number): Matchup | null {
  const me = league.my_member_id;
  return league.schedule.find((m) => m.week === week && (m.home === me || m.away === me)) ?? null;
}

// --- One matchup, side by side ------------------------------------------------

export interface MatchupSide {
  /** Null for the league average. */
  memberId: string | null;
  /** 'League average' or a team's name. Null for a team when no league was passed to name it. */
  name: string | null;
  /** Null with nothing to show: a week off, someone who left, or points that haven't loaded. */
  points: number | null;
  /** A few words to go under the points: 'Week off', 'Plays the league average: 41.5', 'Goes through'. */
  note: string | null;
  /**
   * What these points are up against: the other side's, or the league average
   * when the other side is out this week. Null when there is nothing to beat.
   */
  against: number | null;
  /** How it stands against that, live, or how it ended. Null with nothing to compare. */
  standing: 'ahead' | 'behind' | 'level' | null;
}

export interface MatchupSides {
  home: MatchupSide;
  /** Null in a playoff game with no opponent: the home team goes through. */
  away: MatchupSide | null;
  /** The scores are settled. */
  final: boolean;
}

/** A side as it's known when a league was passed: always with a name. */
export type NamedMatchupSide = MatchupSide & { name: string };
export interface NamedMatchupSides extends MatchupSides {
  home: NamedMatchupSide;
  away: NamedMatchupSide | null;
}

const RESULT_STANDING: Record<MatchResult, 'ahead' | 'behind' | 'level'> = {
  win: 'ahead',
  loss: 'behind',
  tie: 'level',
};

function compare(points: number | null, against: number | null): MatchupSide['standing'] {
  if (points == null || against == null) return null;
  const gap = roundPoints(points - against);
  return gap > 0 ? 'ahead' : gap < 0 ? 'behind' : 'level';
}

/**
 * Out of this week's games. Someone who left after a week was settled keeps
 * the points they made in it, so in a final week those still count.
 */
function sitsOut(team: TeamWeek, weekFinal: boolean): boolean {
  return team.week_off || (team.left && !(weekFinal && team.points > 0));
}

/**
 * What a team without an opponent plays: the average of the other teams in
 * this week, to one decimal. Null when there are none.
 */
export function leagueAverage(week: LeagueWeek, memberId: string): number | null {
  const others = week.teams.filter((t) => t.member_id !== memberId && !sitsOut(t, week.final));
  if (others.length === 0) return null;
  // Added up in whole tenths, so an average that ends in an exact half rounds
  // up here as it does on the server.
  const tenths = others.reduce((sum, t) => sum + Math.round(t.points * 10), 0);
  return Math.round(tenths / others.length) / 10;
}

interface RawSide {
  memberId: string;
  points: number | null;
  result: MatchResult | null;
  /** 'Week off' or 'Left the league', when this team isn't playing. */
  out: string | null;
}

/**
 * Both sides of a matchup, ready for a card: stored points once it's final,
 * the week's live points until then. Pass the league to have the teams named.
 */
export function matchupSides(
  matchup: Matchup,
  week: LeagueWeek | undefined,
  league: Pick<League, 'members'>,
): NamedMatchupSides;
export function matchupSides(matchup: Matchup, week: LeagueWeek | undefined): MatchupSides;
export function matchupSides(
  matchup: Matchup,
  week: LeagueWeek | undefined,
  league?: Pick<League, 'members'>,
): MatchupSides {
  // Another week's points would be shown as this one's.
  const scores = week?.week === matchup.week ? week : undefined;
  const { final } = matchup;

  const read = (memberId: string, stored: number | null, result: MatchResult | null): RawSide => {
    const team = scores?.teams.find((t) => t.member_id === memberId);
    const member = league ? memberById(league, memberId) : null;
    // Whatever has happened to a team since, a settled week keeps the result
    // and points it made then.
    const played = final && (result != null || (stored ?? 0) > 0);
    const weekOff = team?.week_off || member?.week_off === matchup.week;
    const left = team?.left || member?.status === 'left';
    return {
      memberId,
      points: final ? stored : (team?.points ?? null),
      result,
      out: weekOff && result == null ? 'Week off' : left && !played ? 'Left the league' : null,
    };
  };

  const home = read(matchup.home, matchup.home_points, matchup.home_result);
  const away = matchup.away == null ? null : read(matchup.away, matchup.away_points, matchup.away_result);

  const side = (me: RawSide, other: RawSide | null): MatchupSide => {
    const name = league ? teamName(league, me.memberId) : null;
    const base = { memberId: me.memberId, name };
    if (me.out) return { ...base, points: null, note: me.out, against: null, standing: null };
    if (other && !other.out) {
      const standing = final && me.result ? RESULT_STANDING[me.result] : compare(me.points, other.points);
      const onSeeding = final && standing === 'ahead' && compare(me.points, other.points) === 'level';
      return {
        ...base,
        points: me.points,
        note: onSeeding ? 'Won the tie as the higher seed' : null,
        against: other.points,
        standing,
      };
    }
    if (isPlayoff(matchup.kind)) {
      return { ...base, points: me.points, note: 'Goes through', against: null, standing: null };
    }
    const against =
      final && !other ? matchup.away_points : scores ? leagueAverage(scores, me.memberId) : null;
    return {
      ...base,
      points: me.points,
      // With the average in the other place, the card already says so.
      note: !other ? null : against == null ? 'Plays the league average' : `Plays the league average: ${pointsText(against)}`,
      against,
      standing: final && me.result ? RESULT_STANDING[me.result] : compare(me.points, against),
    };
  };

  const homeSide = side(home, away);
  if (away) return { home: homeSide, away: side(away, home), final };
  if (isPlayoff(matchup.kind)) return { home: homeSide, away: null, final };
  return {
    home: homeSide,
    away: {
      memberId: null,
      name: LEAGUE_AVERAGE,
      points: home.out ? null : homeSide.against,
      note: null,
      against: homeSide.points,
      standing:
        homeSide.standing === 'ahead' ? 'behind' : homeSide.standing === 'behind' ? 'ahead' : homeSide.standing,
    },
    final,
  };
}

// --- Playoffs -----------------------------------------------------------------

/**
 * How many teams make the playoffs. The draft settles it: two weeks of
 * playoffs start with semifinals, even if the league has shrunk under four
 * since, and then a top seed goes through without a game.
 */
export function playoffSpots(league: Pick<League, 'playoff_weeks'>): 2 | 4 {
  return league.playoff_weeks > 1 ? 4 : 2;
}

export interface BracketSide {
  /** Null while the place isn't filled. */
  memberId: string | null;
  /** The team, or null while the place isn't filled: show the label instead. */
  name: string | null;
  /** 1 for the top seed. Null for a place that a semifinal decides. */
  seed: number | null;
  /** The place itself: '1st', or 'Winner of semifinal 1'. */
  label: string;
}

export interface BracketGame {
  kind: 'semi' | 'final' | 'third';
  slot: number;
  /** 'Semifinal 1', 'Final', 'Third place'. */
  title: string;
  home: BracketSide;
  /** Null when the home team goes through without a game. */
  away: BracketSide | null;
  /** The real game, once the server has made it. */
  matchup: Matchup | null;
  /** Who plays here can still change: it's the standings, or a semifinal, as they are now. */
  provisional: boolean;
}

export interface BracketRound {
  week: number;
  /** 'Semifinals' or 'Final'. */
  title: string;
  provisional: boolean;
  games: BracketGame[];
}

/** Seeds per semifinal: 1 v 4, then 2 v 3. */
const SEMI_SEEDS = [
  [1, 4],
  [2, 3],
] as const;

function winnerOf(game: Matchup): string | null {
  if (game.away == null) return game.home;
  if (!game.final) return null;
  if (game.home_result === 'win') return game.home;
  return game.away_result === 'win' ? game.away : null;
}

/** The team a semifinal sends to the third-place game. */
function runnerUpOf(game: Matchup): string | null {
  const winner = winnerOf(game);
  if (winner == null || game.away == null) return null;
  return winner === game.home ? game.away : game.home;
}

/**
 * The playoffs, week by week. Games the server has made are shown as they
 * are. Until then the places are filled from the standings now and marked
 * provisional. A league that's over only shows games that were really set.
 */
export function playoffBracket(league: League): BracketRound[] {
  const real = league.schedule.filter((m) => isPlayoff(m.kind));
  const games = (kind: MatchKind) => real.filter((m) => m.kind === kind).sort((a, b) => a.slot - b.slot);
  const semis = games('semi');
  const [final] = games('final');
  const [third] = games('third');
  const over = league.status === 'finished' || league.status === 'cancelled';

  const seeded = seedOrder(league);
  const teams = league.members.filter((m) => m.status === 'active').length;
  const bySeed = (seed: number): BracketSide => {
    const memberId = seeded[seed - 1] ?? null;
    return { memberId, name: memberId && teamName(league, memberId), seed, label: ordinal(seed) };
  };

  // Seeds were settled when the semifinals were made. Reading them off the
  // standings afterwards would shift them if someone left in the meantime.
  const seedOf = new Map<string, number>();
  semis.forEach((m, i) => {
    const [top, low] = SEMI_SEEDS[m.slot - 1] ?? SEMI_SEEDS[i] ?? [];
    if (top != null) seedOf.set(m.home, top);
    if (m.away != null && low != null) seedOf.set(m.away, low);
  });
  if (semis.length === 0 && final) {
    seedOf.set(final.home, 1);
    if (final.away != null) seedOf.set(final.away, 2);
  }

  const inGame = (memberId: string, label?: string): BracketSide => {
    const seed = seedOf.get(memberId) ?? null;
    return {
      memberId,
      name: teamName(league, memberId),
      seed,
      label: label ?? (seed != null ? ordinal(seed) : ''),
    };
  };

  const set = (m: Matchup, kind: BracketGame['kind'], title: string): BracketGame => ({
    kind,
    slot: m.slot,
    title,
    home: inGame(m.home),
    away: m.away == null ? null : inGame(m.away),
    matchup: m,
    provisional: false,
  });

  const rounds: BracketRound[] = [];
  const round = (week: number, title: string, list: BracketGame[]) => {
    if (list.length === 0) return;
    rounds.push({ week, title, provisional: list.every((g) => g.provisional), games: list });
  };

  const withSemis = semis.length > 0 || (!final && playoffSpots(league) === 4);
  if (withSemis) {
    const list = semis.length
      ? semis.map((m) => set(m, 'semi', `Semifinal ${m.slot}`))
      : over
        ? []
        : SEMI_SEEDS.map(
            ([top, low], i): BracketGame => ({
              kind: 'semi',
              slot: i + 1,
              title: `Semifinal ${i + 1}`,
              home: bySeed(top),
              away: teams < low ? null : bySeed(low),
              matchup: null,
              provisional: true,
            }),
          );
    round(semis[0]?.week ?? league.total_weeks - 1, 'Semifinals', list);
  }

  const fromSemis = (kind: 'final' | 'third', place: string, pick: (m: Matchup) => string | null): BracketGame => {
    const [home, away] = SEMI_SEEDS.map((_, i): BracketSide => {
      const label = `${place} of semifinal ${i + 1}`;
      const game = semis.find((m) => m.slot === i + 1);
      const memberId = game ? pick(game) : null;
      return memberId ? inGame(memberId, label) : { memberId: null, name: null, seed: null, label };
    });
    return { kind, slot: 1, title: matchKindTitle(kind), home, away, matchup: null, provisional: true };
  };

  const last: BracketGame[] = [];
  if (final) last.push(set(final, 'final', matchKindTitle('final')));
  else if (!over && withSemis) last.push(fromSemis('final', 'Winner', winnerOf));
  else if (!over) {
    last.push({
      kind: 'final',
      slot: 1,
      title: matchKindTitle('final'),
      home: bySeed(1),
      away: bySeed(2),
      matchup: null,
      provisional: true,
    });
  }
  if (third) last.push(set(third, 'third', matchKindTitle('third')));
  // A semifinal nobody lost leaves no one to play for third.
  else if (!over && withSemis && !final && (semis.length ? semis.every((m) => m.away != null) : teams >= 4)) {
    last.push(fromSemis('third', 'Runner-up', runnerUpOf));
  }
  round(final?.week ?? league.total_weeks, 'Final', last);

  return rounds;
}

/** Everyone still in the league, best first. */
function seedOrder(league: Pick<League, 'members' | 'standings'>): string[] {
  return [...league.standings]
    .sort((a, b) => a.rank - b.rank)
    .map((s) => s.member_id)
    .filter((id) => memberById(league, id)?.status === 'active');
}
