import { APP_STORE_URL, PLAY_STORE_URL } from '@/domain/invite';
import { CHEERS, cheerText } from '@/domain/leagues/cheers';
import { GOAL_KINDS, goalHelp, goalTitle } from '@/domain/leagues/goals';
import {
  inviteMessage,
  isCompleteCode,
  joinLink,
  leagueNameProblem,
  normalizeCode,
  pickClockHelp,
  pickClockTitle,
  suggestTeamName,
  teamNameProblem,
} from '@/domain/leagues/names';
import { seasonAwards, weekAwards } from '@/domain/leagues/recap';
import { RULES } from '@/domain/leagues/rules';
import {
  asOfText,
  leagueLine,
  leaguesNeedingYou,
  lockText,
  nextLineupWeek,
  pickByText,
  startText,
} from '@/domain/leagues/status';
import {
  PICK_SECONDS_CHOICES,
  type GoalScore,
  type League,
  type LeagueListItem,
  type LeagueMember,
  type LeagueWeek,
  type Matchup,
  type MyLeagues,
  type Standing,
  type StarterScore,
  type TeamWeek,
} from '@/domain/leagues/types';

/** Newer ICU data puts a narrow no-break space before AM and PM. */
const plain = (s: string) => s.replace(/[\u202f\u00a0]/g, ' ');

describe('names', () => {
  it('wants 2 to 30 characters once trimmed', () => {
    for (const problem of [leagueNameProblem, teamNameProblem]) {
      expect(problem('Iron Circle')).toBeNull();
      expect(problem('AB')).toBeNull();
      expect(problem('x'.repeat(30))).toBeNull();
      expect(problem(`  ${'x'.repeat(30)}  `)).toBeNull();
      expect(problem('x'.repeat(31))).toBe('Use 30 characters or fewer');
      expect(problem(' A ')).toBe('Use at least 2 characters');
    }
    expect(leagueNameProblem('   ')).toBe('Give your league a name');
    expect(teamNameProblem('')).toBe('Give your team a name');
  });

  it('counts characters the way people do', () => {
    // Each of these is two UTF-16 units.
    expect(teamNameProblem('𝔸'.repeat(30))).toBeNull();
    expect(teamNameProblem('𝔸')).toBe('Use at least 2 characters');
  });

  it('suggests a team name from the username', () => {
    expect(suggestTeamName('heavy_lifter')).toBe('Team Heavy Lifter');
    expect(suggestTeamName('rhett')).toBe('Team Rhett');
    expect(suggestTeamName('__sam__')).toBe('Team Sam');
  });

  it('does not suggest the random handle an account starts with', () => {
    expect(suggestTeamName('lifter_8f3a2c')).toBe('New team');
    expect(suggestTeamName('lifter_joe')).toBe('Team Lifter Joe');
    for (const nobody of [null, undefined, '', '___']) expect(suggestTeamName(nobody)).toBe('New team');
  });

  it('only suggests names that would be accepted', () => {
    for (const name of ['a', 'abc', 'x'.repeat(20), 'x'.repeat(40), 'a_b_c_d_e_f_g_h_i_j']) {
      expect(teamNameProblem(suggestTeamName(name))).toBeNull();
    }
  });
});

describe('join codes', () => {
  it('reads a code however it was typed', () => {
    expect(normalizeCode('abcd2345')).toBe('ABCD2345');
    expect(normalizeCode(' abcd-2345 ')).toBe('ABCD2345');
    expect(normalizeCode('AB CD\n23.45')).toBe('ABCD2345');
    expect(normalizeCode('')).toBe('');
    expect(normalizeCode('é!?')).toBe('');
  });

  it('finds the code in a pasted link', () => {
    expect(normalizeCode(joinLink('ABCD2345'))).toBe('ABCD2345');
    expect(normalizeCode(inviteMessage('Iron Circle', 'ABCD2345'))).toBe('ABCD2345');
  });

  it('knows when a code is complete', () => {
    expect(isCompleteCode('ABCD2345')).toBe(true);
    expect(isCompleteCode('ABCD234')).toBe(false);
    expect(isCompleteCode('ABCD23456')).toBe(false);
    expect(isCompleteCode('ABCD-234')).toBe(false);
    expect(isCompleteCode('')).toBe(false);
  });

  it('links to the join screen', () => {
    expect(joinLink('ABCD2345')).toBe('ruststrength://leagues/join?code=ABCD2345');
    expect(joinLink('abcd-2345')).toBe('ruststrength://leagues/join?code=ABCD2345');
  });
});

describe('inviteMessage', () => {
  it('gives the code, how to use it, and the store last', () => {
    const message = inviteMessage(' Iron Circle ', 'ABCD2345');
    expect(message.split('\n')).toEqual([
      'Join my league "Iron Circle" in Rust Strength. The code is ABCD2345, and it works until the draft starts.',
      'In the app, open Friends, then Leagues, and enter the code. Or open ruststrength://leagues/join?code=ABCD2345',
      "Don't have the app yet? Get it here:",
      APP_STORE_URL,
    ]);
  });

  it('links to Google Play when sent from Android', () => {
    const message = inviteMessage('Iron Circle', 'ABCD2345', 'android');
    expect(message).toContain(PLAY_STORE_URL);
    expect(message).not.toContain(APP_STORE_URL);
  });

  it('asks a new friend to name you only with referrals on and a username you chose', () => {
    const me = { username: 'heavy_lifter', usernameChosen: true };
    expect(inviteMessage('Iron Circle', 'ABCD2345', 'ios', { me, referrals: true })).toContain(
      'When the app asks who invited you, enter @heavy_lifter.',
    );
    expect(inviteMessage('Iron Circle', 'ABCD2345', 'ios', { me })).not.toContain('@');
    expect(
      inviteMessage('Iron Circle', 'ABCD2345', 'ios', { me: { ...me, usernameChosen: false }, referrals: true }),
    ).not.toContain('@');
  });
});

describe('the pick clock', () => {
  it('has a title and a sentence for every choice', () => {
    expect(PICK_SECONDS_CHOICES.map(pickClockTitle)).toEqual(['8 hours a pick', '60 seconds a pick', 'Automatic draft']);
    const help = PICK_SECONDS_CHOICES.map(pickClockHelp);
    expect(new Set(help).size).toBe(3);
    expect(help[0]).toMatch(/11 PM to 7 AM/);
    expect(help[2]).toMatch(/drafts for everyone at once/);
  });
});

describe('cheers', () => {
  it('has the six the server knows', () => {
    expect(CHEERS.map((c) => c.id)).toEqual(['good_luck', 'bring_it', 'nice_work', 'too_close', 'respect', 'rematch']);
    for (const { id, text } of CHEERS) expect(cheerText(id)).toBe(text);
  });

  it('still says something for one it does not know', () => {
    expect(cheerText('from_a_newer_app')).toBe('Cheers');
  });
});

describe('the rules screen', () => {
  const all = RULES.flatMap((s) => [s.title, ...s.lines]);
  const text = all.join('\n');

  it('has the sections in order', () => {
    expect(RULES.map((s) => s.title)).toEqual([
      'How it works',
      'The draft',
      'Your weekly lineup',
      'Points',
      'Your usual',
      'Matchups and standings',
      'Playoffs',
      'Week off, swaps and leaving',
      'What others can see',
      'Bragging rights only',
    ]);
  });

  it('keeps each line to a sentence or two', () => {
    for (const line of RULES.flatMap((s) => s.lines)) {
      expect(line).toMatch(/[.]$/);
      expect(line.split(/[.:] (?=[A-Z])/).length).toBeLessThanOrEqual(2);
      expect(line.length).toBeLessThan(260);
    }
  });

  it('gives the numbers both sides use', () => {
    expect(text).toContain('2 to 12 friends');
    expect(text).toContain('4, 6 or 8 weeks');
    expect(text).toContain('3 to 6 exercises');
    expect(text).toContain('8 hours a pick');
    expect(text).toContain('60 seconds');
    expect(text).toContain('Pick 4 different goals');
    expect(text).toContain('up to 15 points');
    expect(text).toContain('5 for Steady, 8 for Push and 11 for Stretch');
    expect(text).toContain('A target under 110% of your usual is Steady');
    expect(text).toContain('from 125% a Stretch');
    expect(text).toContain('is 134.');
    expect(text).toContain('3 cheers a week');
  });

  it('says there is no money in it and who is not behind it', () => {
    expect(text).toMatch(/no entry fees and no prizes/i);
    expect(text).toContain("Apple and Google aren't sponsors and aren't involved.");
  });

  it('says rest counts, points stop at the goal, and to sit out when sick or hurt', () => {
    expect(text).toMatch(/Rest days count/);
    expect(text).toMatch(/Points stop at your goal, so there's nothing to gain from overdoing it/);
    expect(text).toMatch(/sick or hurt, take it/);
  });
});

describe('how it all reads', () => {
  const all = [
    ...RULES.flatMap((s) => [s.title, ...s.lines]),
    ...CHEERS.map((c) => c.text),
    ...GOAL_KINDS.flatMap((k) => [goalTitle(k), goalHelp(k)]),
    ...PICK_SECONDS_CHOICES.flatMap((s) => [pickClockTitle(s), pickClockHelp(s)]),
    inviteMessage('Iron Circle', 'ABCD2345'),
  ];

  it('stays plain: no dashes for pauses, no hype, no other people’s names', () => {
    for (const line of all) {
      expect(line).not.toMatch(/[—–!]/);
      expect(line).not.toMatch(/\bNFL\b|fantasy|super bowl/i);
      expect(line).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(line).not.toMatch(/\blos(er|ers|ing)\b/i);
    }
  });
});

const item = (over: Partial<LeagueListItem> = {}): LeagueListItem => ({
  id: 'l1',
  name: 'Iron Circle',
  status: 'active',
  members: 6,
  is_commissioner: false,
  my_team: 'Team A',
  season_weeks: 6,
  total_weeks: 8,
  week: 3,
  start_date: '2027-01-04',
  my_rank: 2,
  wins: 1,
  losses: 1,
  ties: 0,
  matchup: { kind: 'regular', my_points: 84.5, opponent: 'Team X', opponent_points: 79 },
  my_turn: false,
  pick_deadline: null,
  needs_lineup: false,
  champion: null,
  finished_at: null,
  ...over,
});

describe('leagueLine', () => {
  const now = new Date(2026, 11, 30, 9, 0);
  const line = (over: Partial<LeagueListItem>) => leagueLine(item(over), now);
  const versus = (my_points: number, opponent_points: number | null, opponent: string | null = 'Team X') =>
    line({ matchup: { kind: 'regular', my_points, opponent, opponent_points } }).text;

  it('says who a new league is waiting for', () => {
    expect(line({ status: 'forming', members: 1 })).toEqual({ text: 'Waiting for friends to join', tone: 'quiet' });
    expect(line({ status: 'forming', members: 3 }).text).toBe("The draft hasn't started yet");
    expect(line({ status: 'forming', members: 3, is_commissioner: true }).text).toBe("Start the draft when everyone's in");
  });

  it('asks for a pick or a lineup before anything else', () => {
    expect(line({ status: 'drafting', my_turn: true })).toEqual({ text: 'Your pick', tone: 'action' });
    expect(line({ status: 'drafting' })).toEqual({ text: 'Draft under way', tone: 'live' });
    expect(line({ needs_lineup: true })).toEqual({ text: 'Check your lineup', tone: 'action' });
    expect(line({ needs_lineup: true, week: null, matchup: null }).tone).toBe('action');
  });

  it('counts down to week 1', () => {
    expect(line({ week: null, matchup: null })).toEqual({ text: 'Week 1 starts Monday, January 4', tone: 'quiet' });
    expect(line({ week: null, matchup: null, start_date: null }).text).toBe('Week 1 starts the Monday after the draft');
  });

  it('gives the score with yours first', () => {
    expect(line({})).toEqual({ text: '84.5 to 79, up on Team X', tone: 'live' });
    expect(versus(79, 85.5)).toBe('79 to 85.5, behind Team X');
    expect(versus(40, 40)).toBe('40 to 40, level with Team X');
    expect(versus(79, 72.8, null)).toBe('79 to 72.8, up on the league average');
    expect(versus(79, null, null)).toBe('79 so far, against the league average');
  });

  it('names the playoff game, and copes when there is none', () => {
    const playoff = (kind: 'semi' | 'final' | 'third' | 'consolation', opponent: string | null) =>
      line({ week: 7, matchup: { kind, my_points: 50, opponent, opponent_points: opponent ? 45 : null } }).text;
    expect(playoff('semi', 'Team X')).toBe('Semifinal: 50 to 45, up on Team X');
    expect(playoff('third', 'Team X')).toBe('Third place: 50 to 45, up on Team X');
    expect(playoff('semi', null)).toBe('Semifinal: you go through without a game');
    expect(playoff('consolation', null)).toBe('Consolation: 50 so far, against the league average');
    expect(line({ week: 8, matchup: null })).toEqual({ text: "Your next playoff game isn't set yet", tone: 'quiet' });
    expect(line({ week: 3, matchup: null })).toEqual({ text: 'Week 3', tone: 'quiet' });
  });

  it('names the champion of a finished one', () => {
    expect(line({ status: 'finished', champion: 'Team X' })).toEqual({ text: 'Champion: Team X', tone: 'quiet' });
    expect(line({ status: 'finished' }).text).toBe('Season over');
    expect(line({ status: 'cancelled' }).text).toBe('Ended early');
  });
});

describe('leaguesNeedingYou', () => {
  const my = (over: Partial<MyLeagues>): MyLeagues => ({ leagues: [], invites: [], server_now: '', ...over });
  const invite = {
    league_id: 'l2',
    name: 'Second',
    invited_by: null,
    members: 2,
    season_weeks: 6,
    draft_rounds: 5,
    pick_seconds: 60,
    created_at: '',
  };

  it('counts invites, picks and lineups that wait for you', () => {
    expect(
      leaguesNeedingYou(
        my({ invites: [invite], leagues: [item({ my_turn: true }), item({ needs_lineup: true }), item()] }),
      ),
    ).toBe(3);
  });

  it('counts a league once, and nothing before it loads', () => {
    expect(leaguesNeedingYou(my({ leagues: [item({ my_turn: true, needs_lineup: true })] }))).toBe(1);
    expect(leaguesNeedingYou(my({}))).toBe(0);
    expect(leaguesNeedingYou(null)).toBe(0);
    expect(leaguesNeedingYou(undefined)).toBe(0);
  });
});

describe('lockText', () => {
  // The end of Monday, January 4 on this phone, however the server writes it.
  const endOfMonday = [new Date(2027, 0, 5, 0, 0, 0), new Date(2027, 0, 4, 23, 59, 59, 999), new Date(2027, 0, 4, 23, 59)];

  it('names the evening it locks, not midnight the day after', () => {
    for (const at of endOfMonday) {
      expect(plain(lockText(at.toISOString(), new Date(2027, 0, 4, 9, 0)))).toBe('Locks today at 11:59 PM');
      expect(plain(lockText(at.toISOString(), new Date(2027, 0, 3, 23, 0)))).toBe('Locks Monday at 11:59 PM');
      expect(plain(lockText(at.toISOString(), new Date(2026, 11, 29, 0, 1)))).toBe('Locks Monday at 11:59 PM');
    }
  });

  it('gives the date when it is a week or more away', () => {
    expect(plain(lockText(endOfMonday[0].toISOString(), new Date(2026, 11, 28, 9, 0)))).toBe(
      'Locks Monday, January 4 at 11:59 PM',
    );
  });

  it('says so once it has locked', () => {
    expect(lockText(endOfMonday[0].toISOString(), endOfMonday[0])).toBe('Locked');
    expect(lockText(endOfMonday[0].toISOString(), new Date(2027, 0, 6))).toBe('Locked');
    expect(plain(lockText(endOfMonday[0].toISOString(), new Date(2027, 0, 4, 23, 59, 30)))).toBe(
      'Locks today at 11:59 PM',
    );
  });

  it('is right in the weeks the clocks change', () => {
    // US clocks: March 14 and November 7, 2027, both the Sunday before.
    for (const [month, day] of [
      [2, 15],
      [10, 8],
    ]) {
      const at = new Date(2027, month, day + 1, 0, 0).toISOString();
      expect(plain(lockText(at, new Date(2027, month, day, 0, 5)))).toBe('Locks today at 11:59 PM');
      expect(plain(lockText(at, new Date(2027, month, day - 1, 0, 5)))).toBe('Locks Monday at 11:59 PM');
    }
  });
});

describe('nextLineupWeek', () => {
  const season = (current_week: number | null, status: League['status'] = 'active') => ({
    status,
    current_week,
    total_weeks: 7,
  });

  it('is the week after this one, as far as the season goes', () => {
    expect(nextLineupWeek(season(1), 1)).toBe(2);
    expect(nextLineupWeek(season(6), 6)).toBe(7);
    expect(nextLineupWeek(season(7), 7)).toBeNull();
  });

  it('is only offered from this week, which is as far ahead as the server goes', () => {
    expect(nextLineupWeek(season(2), 1)).toBeNull();
    expect(nextLineupWeek(season(2), 3)).toBeNull();
    // Before week 1, week 1 is itself the next one.
    expect(nextLineupWeek(season(0), 1)).toBeNull();
    expect(nextLineupWeek(season(null, 'forming'), 1)).toBeNull();
    expect(nextLineupWeek(season(7, 'finished'), 7)).toBeNull();
  });
});

describe('pickByText', () => {
  const at = (day: number, hour: number) => new Date(2027, 0, day, hour, 0);
  const by = (deadline: Date, now: Date, mine = true) => plain(pickByText(deadline.toISOString(), now, mine));

  it('names the time and the day it runs out', () => {
    // Wednesday, January 6, at 10 PM: with the night in between, 8 hours is 2 PM the day after.
    expect(by(at(7, 14), at(6, 22))).toBe('Pick by 2:00 PM tomorrow');
    expect(by(at(7, 14), at(7, 0))).toBe('Pick by 2:00 PM today');
    expect(by(at(9, 14), at(6, 22))).toBe('Pick by 2:00 PM Saturday');
    expect(by(at(20, 14), at(6, 22))).toBe('Pick by 2:00 PM on January 20');
    expect(by(at(7, 14), at(6, 22), false)).toBe('They have until 2:00 PM tomorrow');
  });

  it('says when it has run out', () => {
    expect(by(at(7, 14), at(7, 14))).toBe('Time is up');
    expect(by(at(7, 14), at(8, 9), false)).toBe('Time is up');
  });
});

describe('asOfText', () => {
  const now = new Date(2027, 0, 6, 9, 0);
  const from = (day: number, hour: number, minute = 0) =>
    plain(asOfText(new Date(2027, 0, day, hour, minute).getTime(), now));

  it('gives the time for today, and the day as well for anything older', () => {
    expect(from(6, 8, 12)).toBe('8:12 AM');
    expect(from(5, 23, 59)).toBe('11:59 PM yesterday');
    expect(from(4, 15, 12)).toBe('3:12 PM Monday');
    expect(plain(asOfText(new Date(2026, 11, 20, 15, 12).getTime(), now))).toBe('3:12 PM on December 20');
  });
});

describe('startText', () => {
  it('reads a date as that day here, not in UTC', () => {
    // A minute either side of midnight, over New Year.
    expect(startText('2027-01-04', new Date(2026, 11, 31, 23, 59))).toBe('Week 1 starts Monday, January 4');
    expect(startText('2027-01-04', new Date(2027, 0, 1, 0, 1))).toBe('Week 1 starts Monday, January 4');
    expect(startText('2026-12-28', new Date(2026, 11, 24))).toBe('Week 1 starts Monday, December 28');
  });

  it('counts the last day down', () => {
    expect(startText('2027-01-04', new Date(2027, 0, 3, 0, 1))).toBe('Week 1 starts tomorrow');
    expect(startText('2027-01-04', new Date(2027, 0, 3, 23, 59))).toBe('Week 1 starts tomorrow');
    expect(startText('2027-01-04', new Date(2027, 0, 4, 0, 1))).toBe('Week 1 starts today');
    expect(startText('2027-01-04', new Date(2027, 0, 5))).toBe('Week 1 started Monday, January 4');
  });

  it('is right the day after the clocks change', () => {
    expect(startText('2027-03-15', new Date(2027, 2, 13, 23, 59))).toBe('Week 1 starts Monday, March 15');
    expect(startText('2027-03-15', new Date(2027, 2, 14, 0, 1))).toBe('Week 1 starts tomorrow');
    expect(startText('2027-11-08', new Date(2027, 10, 7, 23, 59))).toBe('Week 1 starts tomorrow');
  });

  it('copes before there is a date', () => {
    expect(startText(null, new Date())).toBe('Week 1 starts the Monday after the draft');
  });
});

describe('awards', () => {
  const member = (id: string, over: Partial<LeagueMember> = {}): LeagueMember => ({
    member_id: id,
    user_id: id,
    username: id,
    team_name: `Team ${id.toUpperCase()}`,
    is_me: false,
    is_commissioner: false,
    status: 'active',
    week_off: null,
    roster: [],
    final_rank: null,
    ...over,
  });
  const standing = (id: string, rank: number, wins: number, losses: number, points: number, ties = 0): Standing => ({
    member_id: id,
    rank,
    wins,
    losses,
    ties,
    points,
  });
  const game = (home: string, away: string | null, points: [number, number] | null, over: Partial<Matchup> = {}): Matchup => ({
    week: 3,
    kind: 'regular',
    slot: 1,
    home,
    away,
    home_points: points?.[0] ?? null,
    away_points: points?.[1] ?? null,
    home_result: points ? (points[0] > points[1] ? 'win' : points[0] < points[1] ? 'loss' : 'tie') : null,
    away_result: points && away ? (points[1] > points[0] ? 'win' : points[1] < points[0] ? 'loss' : 'tie') : null,
    final: points != null,
    ...over,
  });
  const league = (over: Partial<League> = {}): League => ({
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
    current_week: 4,
    created_at: '',
    finished_at: null,
    server_now: '',
    members: ['a', 'b', 'c', 'd'].map((id) => member(id)),
    invites: [],
    standings: [],
    schedule: [],
    cheers: [],
    cheers_left: 3,
    swap_available: true,
    week_off: { week: null, can_take: true, can_undo: false },
    ...over,
  });
  const goals = (met: number, of = 4): GoalScore[] =>
    Array.from({ length: of }, (_, i) => ({
      kind: 'sets',
      level: 'steady',
      percent: i < met ? 100 : 50,
      met: i < met,
      points: 0,
      max_points: 20,
    }));
  const record = (name: string): StarterScore => ({ item: `ex:${name}`, name, points: 10, bonus: true });
  const team = (id: string, points: number, over: Partial<TeamWeek> = {}): TeamWeek => ({
    member_id: id,
    points,
    week_off: false,
    left: false,
    goals: goals(0),
    starters: [],
    ...over,
  });
  const week = (teams: TeamWeek[], over: Partial<LeagueWeek> = {}): LeagueWeek => ({
    league_id: 'l1',
    week: 3,
    start: '2027-01-18',
    end: '2027-01-24',
    final: true,
    final_at: '',
    server_now: '',
    teams,
    ...over,
  });
  const byId = (awards: { id: string; title: string; team: string; detail: string }[]) =>
    Object.fromEntries(awards.map((a) => [a.id, [a.team, a.detail]]));

  describe('weekAwards', () => {
    it('picks out the high score, the closest game and the goals met', () => {
      const l = league({ schedule: [game('a', 'b', [101.5, 80]), game('c', 'd', [70, 68.5], { slot: 2 })] });
      const w = week([
        team('a', 101.5, { goals: goals(4) }),
        team('b', 80, { goals: goals(2) }),
        team('c', 70, { goals: goals(1) }),
        team('d', 68.5, { goals: goals(4) }),
      ]);
      expect(weekAwards(l, w)).toEqual([
        { id: 'high_score', title: 'High score', team: 'Team A', detail: '101.5 points' },
        { id: 'closest_game', title: 'Closest game', team: 'Team C and Team D', detail: '1.5 points in it' },
        { id: 'most_goals', title: 'Most goals met', team: 'Team A and Team D', detail: 'All 4 goals' },
      ]);
    });

    it('gives at most three, with records ahead of goals', () => {
      const l = league({ schedule: [game('a', 'b', [90, 89])] });
      const w = week([team('a', 90, { goals: goals(3), starters: [record('Bench Press')] }), team('b', 89)]);
      const awards = weekAwards(l, w);
      expect(awards.map((a) => a.id)).toEqual(['high_score', 'closest_game', 'new_records']);
      expect(awards[1].detail).toBe('1 point in it');
      expect(awards[2]).toMatchObject({ title: 'New record', team: 'Team A', detail: 'Personal record on Bench Press' });
    });

    it('counts records on exercises, not a second day of an activity', () => {
      const secondDay: StarterScore = { item: 'act:run', name: 'Run', points: 10, bonus: true };
      const noRecord = { ...record('Row'), bonus: false };
      expect(byId(weekAwards(league(), week([team('a', 9, { starters: [secondDay, noRecord] })])))).toEqual({
        high_score: ['Team A', '9 points'],
      });
      const w = week([
        team('a', 9, { starters: [record('Row'), record('Squat')] }),
        team('b', 8, { starters: [record('Curl')] }),
      ]);
      expect(byId(weekAwards(league(), w)).new_records).toEqual(['Team A and Team B', '3 personal records']);
    });

    it('shares an award out by name, up to a point', () => {
      const three = week(['a', 'b', 'c'].map((id) => team(id, 50)));
      expect(byId(weekAwards(league(), three)).high_score).toEqual(['Team A, Team B and Team C', '50 points']);
      const four = week(['a', 'b', 'c', 'd'].map((id) => team(id, 50)));
      expect(byId(weekAwards(league(), four)).high_score[0]).toBe('Team A, Team B and 2 more');
    });

    it('never includes a team that left, or one on its week off', () => {
      const l = league({
        members: [member('a'), member('b', { status: 'left' }), member('c', { week_off: 3 }), member('d')],
        schedule: [game('a', 'b', [90, 91]), game('c', 'd', [50, 50.5], { slot: 2, home_result: null })],
      });
      const full = { goals: goals(4), starters: [record('Row')] };
      const w = week([
        team('a', 70, { goals: goals(1) }),
        team('b', 120, { left: true, ...full }),
        team('c', 110, { week_off: true, ...full }),
        team('d', 60),
      ]);
      expect(weekAwards(l, w)).toEqual([
        { id: 'high_score', title: 'High score', team: 'Team A', detail: '70 points' },
        { id: 'most_goals', title: 'Most goals met', team: 'Team A', detail: '1 goal' },
      ]);
      // Left since the week was loaded: the league knows, the week doesn't.
      const stale = week([team('a', 70), team('b', 120)]);
      expect(byId(weekAwards(l, stale)).high_score[0]).toBe('Team A');
    });

    it('does not call a wide gap or a game against the average close', () => {
      const w = week([team('a', 90), team('b', 60), team('c', 75)]);
      const l = league({ schedule: [game('a', 'b', [90, 60]), game('c', null, [75, 75], { slot: 2 })] });
      expect(weekAwards(l, w).map((a) => a.id)).toEqual(['high_score']);
      const level = league({ schedule: [game('a', 'b', [90, 90])] });
      expect(byId(weekAwards(level, w)).closest_game).toEqual(['Team A and Team B', 'Finished level']);
    });

    it('finds nothing to say about an empty or unfinished week', () => {
      const l = league({ schedule: [game('a', 'b', [0, 0])] });
      expect(weekAwards(l, week([team('a', 0), team('b', 0)]))).toEqual([]);
      expect(weekAwards(l, week([]))).toEqual([]);
      expect(weekAwards(l, week([team('a', 90)], { final: false }))).toEqual([]);
    });
  });

  describe('seasonAwards', () => {
    const final = (points: [number, number], over: Partial<Matchup> = {}) =>
      game('b', 'a', points, { week: 8, kind: 'final', ...over });
    const finished = (over: Partial<League> = {}) =>
      league({
        status: 'finished',
        standings: [
          standing('a', 1, 5, 1, 500.5),
          standing('b', 2, 4, 2, 512),
          standing('c', 3, 2, 4, 300),
          standing('d', 4, 1, 5, 200),
        ],
        schedule: [game('a', 'c', [118, 60], { week: 4 }), final([101, 98.5])],
        ...over,
      });

    it('names the champion, then the best of the season', () => {
      expect(seasonAwards(finished())).toEqual([
        { id: 'champion', title: 'Champion', team: 'Team B', detail: 'Won the final 101 to 98.5' },
        { id: 'best_record', title: 'Best record', team: 'Team A', detail: '5-1 in the regular season' },
        { id: 'most_points', title: 'Most points', team: 'Team B', detail: '512 points in the regular season' },
        { id: 'best_week', title: 'Best week', team: 'Team A', detail: '118 points in week 4' },
      ]);
    });

    it('waits for the season to end', () => {
      expect(seasonAwards(finished({ status: 'active' }))).toEqual([]);
    });

    it('explains a final won on seeding, and goes by the final rank without one', () => {
      const tied = finished({ schedule: [final([98, 98], { home_result: 'win', away_result: 'loss' })] });
      expect(seasonAwards(tied)[0].detail).toBe('Won the final as the higher seed, 98 each');
      const ranked = finished({ schedule: [], members: [member('a', { final_rank: 1 }), member('b')] });
      expect(seasonAwards(ranked)[0]).toMatchObject({ team: 'Team A', detail: 'Won the league' });
    });

    it('never includes a team that left, even the champion', () => {
      const l = finished({ members: [member('a'), member('b', { status: 'left', final_rank: 1 }), member('c'), member('d')] });
      const awards = seasonAwards(l);
      expect(awards.map((a) => a.id)).toEqual(['best_record', 'most_points', 'best_week']);
      expect(JSON.stringify(awards)).not.toMatch(/Team B|Former member/);
      expect(byId(awards).most_points).toEqual(['Team A', '500.5 points in the regular season']);
    });

    it('shares a record only between teams with the same one', () => {
      const l = finished({
        standings: [standing('a', 1, 6, 0, 500), standing('b', 2, 5, 0, 400), standing('c', 3, 6, 0, 390)],
      });
      expect(byId(seasonAwards(l)).best_record).toEqual(['Team A and Team C', '6-0 in the regular season']);
    });

    it('leaves a week off out of the best week, and says when it was in the playoffs', () => {
      const l = finished({
        members: [member('a', { week_off: 4 }), member('b'), member('c'), member('d')],
      });
      expect(byId(seasonAwards(l)).best_week).toEqual(['Team B', '101 points in the playoffs']);
      const twice = finished({
        schedule: [game('a', 'c', [90, 10], { week: 1 }), game('a', 'd', [90, 20], { week: 2 })],
      });
      expect(byId(seasonAwards(twice)).best_week).toEqual(['Team A', '90 points in a week']);
    });

    it('has nothing to say about a season with nothing in it', () => {
      expect(seasonAwards(league({ status: 'finished' }))).toEqual([]);
    });
  });
});
