import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { draftBoard, pickOwner, picksUntilMe, searchPool } from '@/domain/leagues/draft';
import { goalPoints, levelOf, lineupMax, lineupProblem, stepTarget } from '@/domain/leagues/goals';
import { seasonAwards, weekAwards } from '@/domain/leagues/recap';
import { matchupSides, matchupsIn, myMatchup, playoffBracket, weekTitle } from '@/domain/leagues/standings';
import { leagueLine, leaguesNeedingYou } from '@/domain/leagues/status';
import type {
  GoalKind,
  GoalLevel,
  League,
  LeagueDraft,
  LeagueLineup,
  LeaguePreview,
  LeagueWeek,
  MyLeagues,
  PoolItem,
} from '@/domain/leagues/types';

/**
 * The app's league rules against answers the real SQL gave
 * (supabase/tests/leagues.test.mjs --record). The screens' own tests use
 * made-up data, so this is where a renamed field or a sum that rounds
 * differently would show.
 */
const recorded = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'leagues.json'), 'utf8')) as {
  forming: League;
  invited: MyLeagues;
  preview: LeaguePreview;
  drafting: LeagueDraft;
  draftingHub: League;
  draftingMine: MyLeagues;
  pool: PoolItem[];
  drafted: LeagueDraft;
  beforeWeek1: League;
  lineupBefore: LeagueLineup;
  week1: League;
  week1Live: LeagueWeek;
  week1Lineup: LeagueLineup;
  week2Lineup: LeagueLineup;
  week1Mine: MyLeagues;
  week2: League;
  week1Final: LeagueWeek;
  playoffs: League;
  playoffsLive: LeagueWeek;
  playoffsMine: MyLeagues;
  finished: League;
  finishedWeek: LeagueWeek;
  finishedMine: MyLeagues;
  goalSums: { target: number; actual: number; level: GoalLevel; points: number }[];
  levels: { kind: GoalKind; usual: number; target: number; level: GoalLevel }[];
};
const hubs = ['forming', 'draftingHub', 'beforeWeek1', 'week1', 'week2', 'playoffs', 'finished'] as const;
const weeks = ['week1Live', 'week1Final', 'playoffsLive', 'finishedWeek'] as const;
const lineups = ['lineupBefore', 'week1Lineup', 'week2Lineup'] as const;

/** A shape: each key with what `typeof` says about it, `null` allowed with a "?". */
type Shape = Record<string, string>;
function fits(value: object, shape: Shape, where: string): void {
  expect([where, ...Object.keys(value).sort()]).toEqual([where, ...Object.keys(shape).sort()]);
  for (const [key, kind] of Object.entries(shape)) {
    const got = (value as Record<string, unknown>)[key];
    const is = got === null ? 'null' : Array.isArray(got) ? 'array' : typeof got;
    const allowed = kind.endsWith('?') ? [kind.slice(0, -1), 'null'] : [kind];
    expect({ where: `${where}.${key}`, is }).toEqual({ where: `${where}.${key}`, is: allowed.includes(is) ? is : kind });
  }
}

describe('what the server returns is what the app reads', () => {
  const member: Shape = {
    member_id: 'string', user_id: 'string?', username: 'string?', team_name: 'string', is_me: 'boolean',
    is_commissioner: 'boolean', status: 'string', week_off: 'number?', roster: 'array', final_rank: 'number?',
  };
  const matchup: Shape = {
    week: 'number', kind: 'string', slot: 'number', home: 'string', away: 'string?', home_points: 'number?',
    away_points: 'number?', home_result: 'string?', away_result: 'string?', final: 'boolean',
  };

  it.each(hubs)('the league: %s', (name) => {
    const l = recorded[name];
    fits(l, {
      id: 'string', name: 'string', status: 'string', is_commissioner: 'boolean', my_member_id: 'string', join_code: 'string?',
      season_weeks: 'number', playoff_weeks: 'number', total_weeks: 'number', draft_rounds: 'number', pick_seconds: 'number',
      start_date: 'string?', current_week: 'number?', created_at: 'string', finished_at: 'string?', server_now: 'string',
      members: 'array', invites: 'array', standings: 'array', schedule: 'array', cheers: 'array', cheers_left: 'number',
      swap_available: 'boolean', week_off: 'object',
    }, name);
    fits(l.week_off, { week: 'number?', can_take: 'boolean', can_undo: 'boolean' }, 'week_off');
    for (const m of l.members) fits(m, member, 'member');
    for (const m of l.schedule) fits(m, matchup, 'matchup');
    for (const s of l.standings) {
      fits(s, { member_id: 'string', rank: 'number', wins: 'number', losses: 'number', ties: 'number', points: 'number' }, 'standing');
    }
    for (const c of l.cheers) {
      fits(c, { id: 'string', week: 'number', from: 'string', to: 'string', phrase: 'string', created_at: 'string' }, 'cheer');
    }
    for (const i of l.invites) fits(i, { user_id: 'string', username: 'string', mine: 'boolean' }, 'invite');
    expect(l.members.filter((m) => m.is_me)).toHaveLength(1);
  });

  it.each(weeks)('a week: %s', (name) => {
    const w = recorded[name];
    fits(w, { league_id: 'string', week: 'number', start: 'string', end: 'string', final: 'boolean', final_at: 'string', server_now: 'string', teams: 'array' }, name);
    const me = recorded.week1.my_member_id;
    for (const t of w.teams) {
      fits(t, { member_id: 'string', points: 'number', week_off: 'boolean', left: 'boolean', goals: 'array', starters: 'array' }, 'team');
      const mine = t.member_id === me;
      for (const g of t.goals) {
        fits(g, {
          kind: 'string', level: 'string', percent: 'number', met: 'boolean', points: 'number', max_points: 'number',
          ...(mine ? { target: 'number', usual: 'number', actual: 'number' } : {}),
        }, 'goal');
      }
      for (const s of t.starters) {
        fits(s, { item: 'string', name: 'string', points: 'number', bonus: 'boolean', ...(mine ? { actual: 'number' } : {}) }, 'starter');
      }
    }
  });

  it.each(lineups)('a lineup: %s', (name) => {
    const li = recorded[name];
    fits(li, {
      league_id: 'string', week: 'number', start: 'string', end: 'string', locked: 'boolean', locks_at: 'string', server_now: 'string',
      week_off: 'boolean', source: 'string', goals: 'array', starters: 'array', options: 'array', roster: 'array',
    }, name);
    for (const g of li.goals) fits(g, { kind: 'string', target: 'number', usual: 'number', level: 'string' }, 'goal');
    for (const o of li.options) {
      fits(o, { kind: 'string', available: 'boolean', usual: 'number', min: 'number', max: 'number', steady: 'number', push: 'number?', stretch: 'number?' }, 'option');
    }
  });

  it.each(['drafting', 'drafted'] as const)('the draft: %s', (name) => {
    const d = recorded[name];
    fits(d, {
      league_id: 'string', name: 'string', status: 'string', is_commissioner: 'boolean', my_member_id: 'string', rounds: 'number',
      pick_seconds: 'number', paused: 'boolean', current_pick: 'number?', total_picks: 'number', on_clock: 'string?', deadline: 'string?',
      server_now: 'string', teams: 'array', picks: 'array', queue: 'array',
    }, name);
    for (const t of d.teams) {
      fits(t, { member_id: 'string', team_name: 'string', username: 'string?', is_me: 'boolean', position: 'number', autopilot: 'boolean', left: 'boolean' }, 'team');
    }
    for (const p of d.picks) fits(p, { pick: 'number', member_id: 'string', item: 'string', name: 'string', auto: 'boolean' }, 'pick');
  });

  it.each(['invited', 'draftingMine', 'week1Mine', 'playoffsMine', 'finishedMine'] as const)('your leagues: %s', (name) => {
    const my = recorded[name];
    fits(my, { leagues: 'array', invites: 'array', server_now: 'string' }, name);
    for (const l of my.leagues) {
      fits(l, {
        id: 'string', name: 'string', status: 'string', members: 'number', is_commissioner: 'boolean', my_team: 'string',
        season_weeks: 'number', total_weeks: 'number', week: 'number?', start_date: 'string?', my_rank: 'number?', wins: 'number',
        losses: 'number', ties: 'number', matchup: 'object?', my_turn: 'boolean', pick_deadline: 'string?', needs_lineup: 'boolean',
        champion: 'string?', finished_at: 'string?',
      }, 'league');
      if (l.matchup) fits(l.matchup, { kind: 'string', my_points: 'number', opponent: 'string?', opponent_points: 'number?' }, 'matchup');
    }
    for (const i of my.invites) {
      fits(i, {
        league_id: 'string', name: 'string', invited_by: 'string?', members: 'number', season_weeks: 'number', draft_rounds: 'number',
        pick_seconds: 'number', created_at: 'string',
      }, 'invite');
    }
  });

  it('a preview and the pool', () => {
    fits(recorded.preview, {
      id: 'string', name: 'string', commissioner: 'string?', commissioner_id: 'string?', teams: 'array', season_weeks: 'number',
      draft_rounds: 'number', pick_seconds: 'number', already_in: 'boolean', full: 'boolean',
    }, 'preview');
    for (const p of recorded.pool) {
      fits(p, { item: 'string', name: 'string', type: 'string', muscle: 'string?', equipment: 'string?', sessions: 'number' }, 'pool');
    }
  });
});

describe('the app does the same sums as the server', () => {
  it('points for a goal', () => {
    expect(recorded.goalSums.length).toBeGreaterThan(150);
    for (const s of recorded.goalSums) expect({ ...s, points: goalPoints(s.level, s.target, s.actual) }).toEqual(s);
  });
  it('how hard a target is', () => {
    expect(recorded.levels.length).toBeGreaterThan(200);
    for (const s of recorded.levels) expect({ ...s, level: levelOf(s.kind, s.target, s.usual) }).toEqual(s);
  });
  it('every lineup the server makes could be saved as it is', () => {
    for (const name of lineups) {
      const li = recorded[name];
      if (li.locked) continue;
      expect(lineupProblem(li.goals, li.options)).toBeNull();
      expect(lineupMax(li.goals, li.starters.length)).toBeGreaterThan(80);
      for (const o of li.options) {
        for (const t of [o.steady, o.push, o.stretch]) if (t != null) expect(t >= o.min && t <= o.max).toBe(true);
        expect(stepTarget(o, o.max, 1, 'km')).toBe(o.max);
        expect(stepTarget(o, o.min, -1, 'mi')).toBe(o.min);
      }
    }
  });
  it('whose pick each one was', () => {
    for (const p of recorded.drafted.picks) expect(pickOwner(p.pick, recorded.drafted.teams).member_id).toBe(p.member_id);
    const d = recorded.drafting;
    expect(pickOwner(d.current_pick!, d.teams).member_id).toBe(d.on_clock);
    expect(draftBoard(d).flatMap((r) => r.cells).filter((c) => c.made)).toHaveLength(d.picks.length);
    expect(picksUntilMe(d)).not.toBeNull();
    expect(searchPool(recorded.pool, { query: '', muscle: null, type: null, hideTaken: new Set() })).toHaveLength(recorded.pool.length);
  });
  it('the league average in a live week, and in the final one', () => {
    const live = matchupsIn(recorded.week1, 1).map((m) => matchupSides(m, recorded.week1Live, recorded.week1));
    expect(live.every((s) => !s.final)).toBe(true);
    for (const m of matchupsIn(recorded.week2, 1)) {
      const sides = matchupSides(m, recorded.week1Final, recorded.week2);
      if (m.home_points != null) expect(sides.home.points).toBe(m.home_points);
      if (m.away === null && m.away_points != null) expect(sides.away?.points).toBe(m.away_points);
    }
  });
});

describe('every stage of a season has something to show', () => {
  const now = new Date(recorded.week1.server_now);
  it.each(hubs)('%s', (name) => {
    const l = recorded[name];
    for (let w = 1; w <= l.total_weeks; w += 1) expect(weekTitle(l, w)).toBeTruthy();
    for (const m of l.schedule) expect(matchupSides(m, undefined, l).home.memberId).toBe(m.home);
    expect(() => playoffBracket(l)).not.toThrow();
    expect(() => seasonAwards(l)).not.toThrow();
    if (l.current_week) expect(() => myMatchup(l, l.current_week!)).not.toThrow();
  });
  it('a line for each of your leagues, and a count for the badge', () => {
    for (const name of ['draftingMine', 'week1Mine', 'playoffsMine', 'finishedMine'] as const) {
      for (const l of recorded[name].leagues) expect(leagueLine(l, now).text.length).toBeGreaterThan(3);
    }
    expect(leaguesNeedingYou(recorded.invited)).toBe(1);
    expect(leaguesNeedingYou(recorded.draftingMine)).toBe(1);
  });
  it('awards never name someone who left', () => {
    const gone = recorded.week2.members.filter((m) => m.status === 'left').map((m) => m.member_id);
    expect(gone).toHaveLength(1);
    expect(weekAwards(recorded.week2, recorded.week1Final).every((a) => a.team !== 'Former member')).toBe(true);
    expect(seasonAwards(recorded.finished).every((a) => a.team !== 'Former member')).toBe(true);
    expect(seasonAwards(recorded.finished).length).toBeGreaterThan(0);
  });
  it('someone hidden by a block has no name anywhere', () => {
    const hidden = recorded.week2.members.filter((m) => m.team_name === 'Hidden team');
    expect(hidden.map((m) => [m.username, m.user_id])).toEqual([[null, null]]);
  });
});
