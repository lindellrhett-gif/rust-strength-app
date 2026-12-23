import {
  FORMER_MEMBER,
  leagueAverage,
  matchKindTitle,
  matchupSides,
  matchupsIn,
  memberById,
  myMatchup,
  ordinal,
  playoffBracket,
  playoffSpots,
  pointsText,
  recordText,
  roundPoints,
  teamName,
  weekTitle,
  type BracketGame,
} from '@/domain/leagues/standings';
import type { League, LeagueMember, LeagueWeek, Matchup, Standing, TeamWeek } from '@/domain/leagues/types';

const member = (id: string, over: Partial<LeagueMember> = {}): LeagueMember => ({
  member_id: id,
  user_id: `user-${id}`,
  username: id,
  team_name: `Team ${id.toUpperCase()}`,
  is_me: id === 'a',
  is_commissioner: false,
  status: 'active',
  week_off: null,
  roster: [],
  final_rank: null,
  ...over,
});

/** What the server sends for someone who left. */
const gone = (id: string) =>
  member(id, { status: 'left', user_id: null, username: null, team_name: FORMER_MEMBER });

const standing = (id: string, rank: number, over: Partial<Standing> = {}): Standing => ({
  member_id: id,
  rank,
  wins: 0,
  losses: 0,
  ties: 0,
  points: 0,
  ...over,
});

const game = (home: string, away: string | null, over: Partial<Matchup> = {}): Matchup => ({
  week: 3,
  kind: 'regular',
  slot: 1,
  home,
  away,
  home_points: null,
  away_points: null,
  home_result: null,
  away_result: null,
  final: false,
  ...over,
});

const league = (ids: (string | LeagueMember)[], over: Partial<League> = {}): League => {
  const members = ids.map((m) => (typeof m === 'string' ? member(m) : m));
  return {
    id: 'l1',
    name: 'Iron Circle',
    status: 'active',
    is_commissioner: false,
    my_member_id: 'a',
    join_code: null,
    season_weeks: 6,
    playoff_weeks: 2,
    total_weeks: 8,
    draft_rounds: 5,
    pick_seconds: 28_800,
    start_date: '2027-01-04',
    current_week: 3,
    created_at: '2026-12-23T00:00:00Z',
    finished_at: null,
    server_now: '2027-01-20T00:00:00Z',
    members,
    invites: [],
    standings: members.map((m, i) => standing(m.member_id, i + 1)),
    schedule: [],
    cheers: [],
    cheers_left: 3,
    swap_available: true,
    week_off: { week: null, can_take: true, can_undo: false },
    ...over,
  };
};

const team = (id: string, points: number, over: Partial<TeamWeek> = {}): TeamWeek => ({
  member_id: id,
  points,
  week_off: false,
  left: false,
  goals: [],
  starters: [],
  ...over,
});

const week = (teams: TeamWeek[], over: Partial<LeagueWeek> = {}): LeagueWeek => ({
  league_id: 'l1',
  week: 3,
  start: '2027-01-18',
  end: '2027-01-24',
  final: false,
  final_at: '2027-01-26T12:00:00Z',
  server_now: '2027-01-20T00:00:00Z',
  teams,
  ...over,
});

describe('words for numbers', () => {
  it('writes points with one decimal at most', () => {
    expect(pointsText(84.5)).toBe('84.5');
    expect(pointsText(84)).toBe('84');
    expect(pointsText(0)).toBe('0');
    expect(pointsText(0.1 + 0.2)).toBe('0.3');
    expect(pointsText(84.5 - 79.1)).toBe('5.4');
    expect(roundPoints(84.5 - 79.1)).toBe(5.4);
  });

  it('writes a record, with ties once there are any', () => {
    expect(recordText({ wins: 3, losses: 1, ties: 0 })).toBe('3-1');
    expect(recordText({ wins: 3, losses: 1, ties: 1 })).toBe('3-1-1');
    expect(recordText({ wins: 0, losses: 0, ties: 0 })).toBe('0-0');
  });

  it('writes places', () => {
    expect([1, 2, 3, 4, 10, 11, 12, 13, 20, 21, 22, 23, 101, 111, 112].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '10th',
      '11th',
      '12th',
      '13th',
      '20th',
      '21st',
      '22nd',
      '23rd',
      '101st',
      '111th',
      '112th',
    ]);
  });
});

describe('titles', () => {
  it('names the weeks of a season with two playoff weeks', () => {
    const l = { season_weeks: 6, total_weeks: 8 };
    expect([0, 1, 6, 7, 8].map((w) => weekTitle(l, w))).toEqual([
      'Before week 1',
      'Week 1',
      'Week 6',
      'Semifinals',
      'Final',
    ]);
  });

  it('goes straight to the final with one', () => {
    expect(weekTitle({ season_weeks: 4, total_weeks: 5 }, 5)).toBe('Final');
  });

  it('names the kinds of game', () => {
    expect((['regular', 'semi', 'final', 'third', 'consolation'] as const).map(matchKindTitle)).toEqual([
      'Matchup',
      'Semifinal',
      'Final',
      'Third place',
      'Consolation',
    ]);
  });
});

describe('who is who', () => {
  const l = league(['a', gone('b'), member('c', { user_id: null, username: null })]);

  it('finds a member, or nobody', () => {
    expect(memberById(l, 'a')?.team_name).toBe('Team A');
    expect(memberById(l, 'zz')).toBeNull();
    expect(memberById(l, null)).toBeNull();
  });

  it('keeps the team name of someone hidden by a block, and drops it for someone who left', () => {
    expect(teamName(l, 'c')).toBe('Team C');
    expect(teamName(l, 'b')).toBe('Former member');
    expect(teamName(league([member('d', { status: 'left' })]), 'd')).toBe('Former member');
    expect(teamName(l, 'zz')).toBe('Former member');
  });
});

describe('the schedule', () => {
  const l = league(['a', 'b', 'c', 'd', 'e'], {
    schedule: [
      game('a', 'b', { week: 8, kind: 'third', slot: 2 }),
      game('e', null, { week: 8, kind: 'consolation', slot: 3 }),
      game('c', 'd', { week: 8, kind: 'final', slot: 1 }),
      game('c', 'd', { week: 1, slot: 2 }),
      game('b', 'a', { week: 1, slot: 1 }),
      game('e', null, { week: 1, slot: 3 }),
    ],
  });

  it('lists a week in order, the final first', () => {
    expect(matchupsIn(l, 1).map((m) => m.home)).toEqual(['b', 'c', 'e']);
    expect(matchupsIn(l, 8).map((m) => m.kind)).toEqual(['final', 'third', 'consolation']);
    expect(matchupsIn(l, 5)).toEqual([]);
    expect(l.schedule[0].kind).toBe('third');
  });

  it('finds your game at home or away', () => {
    expect(myMatchup(l, 1)?.home).toBe('b');
    expect(myMatchup(l, 8)?.kind).toBe('third');
    expect(myMatchup(l, 5)).toBeNull();
  });
});

describe('leagueAverage', () => {
  it('averages everyone else still playing, to one decimal', () => {
    const w = week([
      team('a', 100),
      team('b', 80),
      team('c', 71),
      team('d', 60, { week_off: true }),
      team('e', 90, { left: true }),
    ]);
    expect(leagueAverage(w, 'a')).toBe(75.5);
    expect(leagueAverage(w, 'b')).toBe(85.5);
  });

  it('rounds an exact half up', () => {
    expect(leagueAverage(week([team('a', 0), team('b', 84.5), team('c', 79.2)]), 'a')).toBe(81.9);
    expect(leagueAverage(week([team('a', 0), team('b', 1.1), team('c', 1.2)]), 'a')).toBe(1.2);
  });

  it('is null with nobody else playing', () => {
    expect(leagueAverage(week([team('a', 50)]), 'a')).toBeNull();
    expect(leagueAverage(week([team('a', 50), team('b', 1, { week_off: true })]), 'a')).toBeNull();
  });

  it('keeps the settled points of someone who left later', () => {
    const teams = [team('a', 50), team('b', 80), team('c', 60, { left: true }), team('d', 0, { left: true })];
    expect(leagueAverage(week(teams, { final: true }), 'a')).toBe(70);
    expect(leagueAverage(week(teams), 'a')).toBe(80);
  });
});

describe('matchupSides', () => {
  const l = league(['a', 'b', 'c', 'd']);

  it('uses the live points until the week is final', () => {
    const w = week([team('a', 84.5), team('b', 79), team('c', 1), team('d', 2)]);
    expect(matchupSides(game('a', 'b'), w, l)).toEqual({
      home: { memberId: 'a', name: 'Team A', points: 84.5, note: null, against: 79, standing: 'ahead' },
      away: { memberId: 'b', name: 'Team B', points: 79, note: null, against: 84.5, standing: 'behind' },
      final: false,
    });
  });

  it('then uses the stored points and results', () => {
    const w = week([team('a', 1), team('b', 2)]);
    const m = game('a', 'b', { final: true, home_points: 90, away_points: 95.5, home_result: 'loss', away_result: 'win' });
    const { home, away, final } = matchupSides(m, w, l);
    expect(final).toBe(true);
    expect([home.points, home.standing, away?.points, away?.standing]).toEqual([90, 'behind', 95.5, 'ahead']);
    // Without the week, too: it isn't fetched for past games.
    expect(matchupSides(m, undefined, l).home.points).toBe(90);
  });

  it('calls equal points level', () => {
    const { home, away } = matchupSides(game('a', 'b'), week([team('a', 40.1), team('b', 40.1)]), l);
    expect([home.standing, away?.standing]).toEqual(['level', 'level']);
  });

  it('leaves names out without a league, and points out before they load', () => {
    const sides = matchupSides(game('a', 'b'), undefined);
    expect(sides.home).toEqual({ memberId: 'a', name: null, points: null, note: null, against: null, standing: null });
    expect(matchupSides(game('a', null), undefined).away).toMatchObject({ name: 'League average', points: null });
  });

  it('ignores the points of another week', () => {
    const w = week([team('a', 50), team('b', 60)], { week: 2 });
    expect(matchupSides(game('a', 'b'), w, l).home.points).toBeNull();
  });

  it('plays the spare team against the league average', () => {
    const w = week([team('a', 80), team('b', 70), team('c', 75.5), team('d', 99, { week_off: true })]);
    const { home, away } = matchupSides(game('a', null), w, l);
    expect(home).toMatchObject({ points: 80, against: 72.8, standing: 'ahead', note: null });
    expect(away).toEqual({
      memberId: null,
      name: 'League average',
      points: 72.8,
      note: null,
      against: 80,
      standing: 'behind',
    });
    const alone = matchupSides(game('a', null, { kind: 'consolation' }), week([team('a', 80)]), l);
    expect(alone.away).toMatchObject({ name: 'League average', points: null, standing: null });
  });

  it('shows the stored average once final', () => {
    const m = game('a', null, { final: true, home_points: 80, away_points: 81.2, home_result: 'loss' });
    const { home, away } = matchupSides(m, undefined, l);
    expect(home).toMatchObject({ against: 81.2, standing: 'behind' });
    expect(away).toMatchObject({ name: 'League average', points: 81.2, standing: 'ahead' });
  });

  it.each([
    ['home', game('b', 'a')],
    ['away', game('a', 'b')],
  ])('gives a team on its week off no result, and its opponent the average (%s)', (_, m) => {
    const w = week([team('a', 60), team('b', 10, { week_off: true }), team('c', 70), team('d', 80)]);
    const { home, away } = matchupSides(m, w, l);
    const [off, playing] = m.home === 'b' ? [home, away] : [away, home];
    expect(off).toMatchObject({ name: 'Team B', points: null, note: 'Week off', against: null, standing: null });
    expect(playing).toMatchObject({
      points: 60,
      note: 'Plays the league average: 75',
      against: 75,
      standing: 'behind',
    });
  });

  it('knows about a week off from the league before the points load', () => {
    const off = league(['a', member('b', { week_off: 3 })]);
    expect(matchupSides(game('a', 'b'), undefined, off).away?.note).toBe('Week off');
    expect(matchupSides(game('a', 'b', { week: 4 }), undefined, off).away?.note).toBeNull();
  });

  it('copes with both sides taking the week off', () => {
    const w = week([team('a', 5, { week_off: true }), team('b', 6, { week_off: true }), team('c', 70)]);
    const { home, away } = matchupSides(game('a', 'b'), w, l);
    for (const side of [home, away]) {
      expect(side).toMatchObject({ points: null, note: 'Week off', against: null, standing: null });
    }
    // And a spare team that is off leaves no average to show.
    expect(matchupSides(game('a', null), w, l).away?.points).toBeNull();
  });

  it('settles a week off by the result, whatever points were stored', () => {
    const off = league(['a', member('b', { week_off: 3 }), 'c', 'd']);
    const w = week([team('a', 60), team('b', 10, { week_off: true }), team('c', 50), team('d', 40)], { final: true });
    const m = game('a', 'b', { final: true, home_points: 60, away_points: 10, home_result: 'win', away_result: null });
    const { home, away } = matchupSides(m, w, off);
    expect(home).toMatchObject({ points: 60, against: 45, standing: 'ahead', note: 'Plays the league average: 45' });
    expect(away).toMatchObject({ points: null, note: 'Week off', standing: null });
    expect(matchupSides(m, undefined, off).home).toMatchObject({ against: null, standing: 'ahead' });
  });

  it('treats a team that left like one on its week off', () => {
    const left = league(['a', gone('b'), 'c']);
    const w = week([team('a', 60), team('b', 0, { left: true }), team('c', 55)]);
    const { home, away } = matchupSides(game('a', 'b'), w, left);
    expect(away).toMatchObject({ name: 'Former member', points: null, note: 'Left the league' });
    expect(home).toMatchObject({ against: 55, standing: 'ahead', note: 'Plays the league average: 55' });
  });

  it('keeps a game someone played before they left', () => {
    const left = league(['a', gone('b')]);
    const m = game('a', 'b', { final: true, home_points: 60, away_points: 66, home_result: 'loss', away_result: 'win' });
    const { home, away } = matchupSides(m, undefined, left);
    expect(home).toMatchObject({ against: 66, standing: 'behind', note: null });
    expect(away).toMatchObject({ name: 'Former member', points: 66, note: null, standing: 'ahead' });
  });

  it('sends a playoff team with no opponent through', () => {
    const w = week([team('a', 60), team('b', 50)]);
    const { home, away } = matchupSides(game('a', null, { kind: 'semi' }), w, l);
    expect(away).toBeNull();
    expect(home).toMatchObject({ points: 60, note: 'Goes through', against: null, standing: null });
    const left = league(['a', gone('b')]);
    expect(matchupSides(game('a', 'b', { kind: 'final' }), w, left).home.note).toBe('Goes through');
  });

  it('explains a playoff game won on seeding', () => {
    const m = game('a', 'b', {
      kind: 'final',
      final: true,
      home_points: 98,
      away_points: 98,
      home_result: 'win',
      away_result: 'loss',
    });
    const { home, away } = matchupSides(m, undefined, l);
    expect(home).toMatchObject({ standing: 'ahead', note: 'Won the tie as the higher seed' });
    expect(away).toMatchObject({ standing: 'behind', note: null });
  });
});

describe('playoffSpots', () => {
  it('is settled by the draft: a league that shrinks keeps its semifinals', () => {
    expect(playoffSpots(league(['a', 'b', 'c'], { playoff_weeks: 1 }))).toBe(2);
    expect(playoffSpots(league(['a', 'b', 'c', 'd']))).toBe(4);
    expect(playoffSpots(league(['a', 'b', 'c', gone('d')]))).toBe(4);
  });
});

describe('playoffBracket', () => {
  const sides = (g: BracketGame) => [g.home, g.away].map((s) => s && [s.label, s.name]);

  it('fills the semifinals from the standings until they are made', () => {
    const rounds = playoffBracket(
      league(['a', 'b', 'c', 'd', 'e'], {
        standings: [standing('e', 1), standing('d', 2), standing('a', 4), standing('c', 3), standing('b', 5)],
      }),
    );
    expect(rounds.map((r) => [r.week, r.title, r.provisional])).toEqual([
      [7, 'Semifinals', true],
      [8, 'Final', true],
    ]);
    const [semis, last] = rounds;
    expect(semis.games.map((g) => g.title)).toEqual(['Semifinal 1', 'Semifinal 2']);
    expect(semis.games.map(sides)).toEqual([
      [
        ['1st', 'Team E'],
        ['4th', 'Team A'],
      ],
      [
        ['2nd', 'Team D'],
        ['3rd', 'Team C'],
      ],
    ]);
    expect(semis.games.every((g) => g.provisional && g.matchup === null)).toBe(true);
    expect(last.games.map((g) => g.title)).toEqual(['Final', 'Third place']);
    expect(sides(last.games[0])).toEqual([
      ['Winner of semifinal 1', null],
      ['Winner of semifinal 2', null],
    ]);
    expect(sides(last.games[1])).toEqual([
      ['Runner-up of semifinal 1', null],
      ['Runner-up of semifinal 2', null],
    ]);
  });

  it('moves everyone up past a team that left', () => {
    const [semis] = playoffBracket(league(['a', gone('b'), 'c', 'd', 'e']));
    expect(semis.games.map(sides)).toEqual([
      [
        ['1st', 'Team A'],
        ['4th', 'Team E'],
      ],
      [
        ['2nd', 'Team C'],
        ['3rd', 'Team D'],
      ],
    ]);
  });

  it('shows only the places before there are standings', () => {
    const [semis] = playoffBracket(league(['a', 'b', 'c', 'd'], { standings: [] }));
    expect(sides(semis.games[0])).toEqual([
      ['1st', null],
      ['4th', null],
    ]);
  });

  const semi1 = game('a', 'd', { week: 7, kind: 'semi', slot: 1 });
  const semi2 = game('b', 'c', { week: 7, kind: 'semi', slot: 2 });
  const settle = (m: Matchup, homeWins: boolean): Matchup => ({
    ...m,
    final: true,
    home_points: homeWins ? 90 : 80,
    away_points: 85,
    home_result: homeWins ? 'win' : 'loss',
    away_result: homeWins ? 'loss' : 'win',
  });

  it('shows real semifinals with their seeds, then who has reached the final', () => {
    const [semis, last] = playoffBracket(
      league(['a', 'b', 'c', 'd'], { current_week: 7, schedule: [settle(semi2, false), semi1] }),
    );
    expect(semis.provisional).toBe(false);
    expect(semis.games.map((g) => [g.home.seed, g.away?.seed, g.matchup?.slot])).toEqual([
      [1, 4, 1],
      [2, 3, 2],
    ]);
    expect(last.provisional).toBe(true);
    expect(sides(last.games[0])).toEqual([
      ['Winner of semifinal 1', null],
      ['Winner of semifinal 2', 'Team C'],
    ]);
    expect(last.games[0].away?.seed).toBe(3);
    expect(last.games[1].away?.name).toBe('Team B');
  });

  it('keeps seeds as they were when someone leaves after the semifinals are made', () => {
    const [semis] = playoffBracket(
      league([gone('a'), 'b', 'c', 'd'], {
        schedule: [semi1, semi2],
        standings: [standing('b', 1), standing('c', 2), standing('d', 3)],
      }),
    );
    expect(semis.games).toHaveLength(2);
    expect(semis.games[0].home).toMatchObject({ seed: 1, name: 'Former member' });
    expect(semis.games[1].home).toMatchObject({ seed: 2, name: 'Team B' });
  });

  it('sends a team with no opponent straight to the final, with no third-place game to fill', () => {
    const [semis, last] = playoffBracket(
      league(['a', 'b', 'c', gone('d')], { schedule: [{ ...semi1, away: null }, semi2] }),
    );
    expect(semis.games[0].away).toBeNull();
    expect(last.games.map((g) => g.kind)).toEqual(['final']);
    expect(last.games[0].home.name).toBe('Team A');
    expect(last.games[0].away?.name).toBeNull();
  });

  it('is one final for two or three teams', () => {
    for (const ids of [
      ['a', 'b'],
      ['a', 'b', 'c'],
    ]) {
      const rounds = playoffBracket(league(ids, { playoff_weeks: 1, total_weeks: 7 }));
      expect(rounds).toHaveLength(1);
      expect(rounds[0]).toMatchObject({ week: 7, title: 'Final', provisional: true });
      expect(rounds[0].games.map(sides)).toEqual([
        [
          ['1st', 'Team A'],
          ['2nd', 'Team B'],
        ],
      ]);
    }
  });

  it('gives the top seed no game when a league shrinks under four before the playoffs, as the server will', () => {
    const [semis, last] = playoffBracket(league(['a', 'b', 'c', gone('d')]));
    expect(semis.games.map(sides)).toEqual([
      [['1st', 'Team A'], null],
      [
        ['2nd', 'Team B'],
        ['3rd', 'Team C'],
      ],
    ]);
    expect(last.games.map((g) => g.kind)).toEqual(['final']);
  });

  const final = game('a', 'c', { week: 8, kind: 'final', slot: 1 });
  const third = game('b', 'd', { week: 8, kind: 'third', slot: 2 });

  it('shows a finished league as it was played', () => {
    const l = league(['a', 'b', 'c', 'd'], {
      status: 'finished',
      schedule: [
        game('a', 'b', { week: 1 }),
        settle(semi1, true),
        settle(semi2, false),
        settle(final, true),
        settle(third, true),
      ],
    });
    const rounds = playoffBracket(l);
    expect(rounds.map((r) => r.provisional)).toEqual([false, false]);
    expect(rounds[1].games.map((g) => [g.kind, g.provisional, g.home.name, g.home.seed, g.away?.seed])).toEqual([
      ['final', false, 'Team A', 1, 3],
      ['third', false, 'Team B', 2, 4],
    ]);
    expect(rounds[1].games[0].matchup?.home_result).toBe('win');
  });

  it('shows a finished two-team league, seeded first and second', () => {
    const [round, ...rest] = playoffBracket(
      league(['a', 'b'], {
        status: 'finished',
        playoff_weeks: 1,
        total_weeks: 7,
        schedule: [settle(game('a', 'b', { week: 7, kind: 'final' }), true)],
      }),
    );
    expect(rest).toEqual([]);
    expect(round.games).toHaveLength(1);
    expect(round.games[0]).toMatchObject({ provisional: false, home: { seed: 1 }, away: { seed: 2 } });
  });

  it('makes nothing up for a league that ended before its playoffs', () => {
    expect(playoffBracket(league(['a', gone('b')], { status: 'finished' }))).toEqual([]);
    expect(playoffBracket(league(['a', 'b', 'c', 'd'], { status: 'cancelled' }))).toEqual([]);
  });
});
