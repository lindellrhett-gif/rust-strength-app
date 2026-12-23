import { readFileSync } from 'node:fs';

import { ACTIVITY_KINDS } from '@/domain/activities';
import {
  clockStopsOvernight,
  clockText,
  deadlineMsLeft,
  draftBoard,
  draftPollMs,
  itemIcon,
  itemSubtitle,
  laterDraft,
  pickOwner,
  pickRound,
  picksUntilMe,
  searchPool,
  serverTime,
  waitText,
} from '@/domain/leagues/draft';
import type { DraftTeam, LeagueDraft, PoolItem } from '@/domain/leagues/types';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const teams = (count: number): DraftTeam[] =>
  Array.from({ length: count }, (_, i) => ({
    member_id: `m${i + 1}`,
    team_name: `Team ${i + 1}`,
    username: `user${i + 1}`,
    is_me: i === 0,
    position: i + 1,
    autopilot: false,
    left: false,
  }));

const draft = (over: Partial<LeagueDraft> = {}): LeagueDraft => {
  const list = over.teams ?? teams(4);
  const rounds = over.rounds ?? 3;
  return {
    league_id: 'l1',
    name: 'Iron Circle',
    status: 'drafting',
    is_commissioner: false,
    my_member_id: 'm1',
    rounds,
    pick_seconds: 28_800,
    paused: false,
    current_pick: 1,
    total_picks: rounds * list.length,
    on_clock: 'm1',
    deadline: '2027-01-01T08:00:00Z',
    server_now: '2027-01-01T00:00:00Z',
    teams: list,
    picks: [],
    queue: [],
    ...over,
  };
};

describe('draftPollMs', () => {
  it('asks often with the 60-second clock and seldom with the 8-hour one', () => {
    expect(draftPollMs(draft({ pick_seconds: 60 }))).toBe(3000);
    expect(draftPollMs(draft({ pick_seconds: 28_800 }))).toBe(20_000);
    expect(draftPollMs(draft({ pick_seconds: 0 }))).toBe(3000);
  });

  it('keeps asking while paused, since someone else can resume', () => {
    expect(draftPollMs(draft({ pick_seconds: 60, paused: true, deadline: null }))).toBe(3000);
  });

  it('stops when the draft is over', () => {
    expect(draftPollMs(draft({ status: 'active', current_pick: null }))).toBe(false);
    expect(draftPollMs(draft({ current_pick: null }))).toBe(false);
    expect(draftPollMs(draft({ status: 'cancelled' }))).toBe(false);
  });
});

describe('snake order', () => {
  const owners = (count: number, picks: number) =>
    Array.from({ length: picks }, (_, i) => pickOwner(i + 1, teams(count)).position);

  it('goes there and back with four teams', () => {
    expect(owners(4, 12)).toEqual([1, 2, 3, 4, 4, 3, 2, 1, 1, 2, 3, 4]);
  });

  it('works from two teams up to twelve', () => {
    expect(owners(2, 6)).toEqual([1, 2, 2, 1, 1, 2]);
    expect(owners(3, 9)).toEqual([1, 2, 3, 3, 2, 1, 1, 2, 3]);
    for (let count = 2; count <= 12; count += 1) {
      const order = owners(count, count * 6);
      const up = Array.from({ length: count }, (_, i) => i + 1);
      for (let round = 0; round < 6; round += 1) {
        const picks = order.slice(round * count, (round + 1) * count);
        expect(picks).toEqual(round % 2 === 0 ? up : [...up].reverse());
      }
    }
  });

  it('goes by position, whatever order the teams arrive in, and leaves the list alone', () => {
    const shuffled = [...teams(4)].reverse();
    expect(pickOwner(1, shuffled).member_id).toBe('m1');
    expect(pickOwner(5, shuffled).member_id).toBe('m4');
    expect(shuffled[0].member_id).toBe('m4');
  });

  it('numbers the rounds', () => {
    expect([1, 4, 5, 8, 9].map((pick) => pickRound(pick, 4))).toEqual([1, 1, 2, 2, 3]);
    expect(pickRound(1, 0)).toBe(1);
  });
});

describe('draftBoard', () => {
  it('lays each round out in pick order, with what was picked and who is up', () => {
    const board = draftBoard(
      draft({
        teams: teams(3),
        rounds: 2,
        current_pick: 5,
        picks: [
          { pick: 1, member_id: 'm1', item: 'ex:bench', name: 'Bench Press', auto: false },
          { pick: 4, member_id: 'm3', item: 'act:run', name: 'Run', auto: true },
        ],
      }),
    );
    expect(board.map((r) => r.round)).toEqual([1, 2]);
    expect(board[0].cells.map((c) => [c.pick, c.team.member_id])).toEqual([[1, 'm1'], [2, 'm2'], [3, 'm3']]);
    expect(board[1].cells.map((c) => [c.pick, c.team.member_id])).toEqual([[4, 'm3'], [5, 'm2'], [6, 'm1']]);
    expect(board[0].cells[0].made?.name).toBe('Bench Press');
    expect(board[0].cells[1].made).toBeNull();
    expect(board[1].cells[0].made?.auto).toBe(true);
    expect(board.flatMap((r) => r.cells).filter((c) => c.current).map((c) => c.pick)).toEqual([5]);
  });

  it('has nobody up once it is over, and copes with no teams', () => {
    const over = draftBoard(draft({ status: 'active', current_pick: null }));
    expect(over.flatMap((r) => r.cells).some((c) => c.current)).toBe(false);
    expect(draftBoard(draft({ teams: [] }))).toEqual([]);
  });
});

describe('picksUntilMe', () => {
  it('counts down to your turn', () => {
    expect(picksUntilMe(draft({ my_member_id: 'm4', current_pick: 1 }))).toBe(3);
    expect(picksUntilMe(draft({ my_member_id: 'm4', current_pick: 3 }))).toBe(1);
    expect(picksUntilMe(draft({ my_member_id: 'm4', current_pick: 4 }))).toBe(0);
    // Last in one round is first in the next.
    expect(picksUntilMe(draft({ my_member_id: 'm4', current_pick: 5 }))).toBe(0);
    expect(picksUntilMe(draft({ my_member_id: 'm1', current_pick: 2 }))).toBe(6);
  });

  it('is null once you have no picks left', () => {
    expect(picksUntilMe(draft({ my_member_id: 'm1', current_pick: 10 }))).toBeNull();
    expect(picksUntilMe(draft({ my_member_id: 'm1', status: 'active', current_pick: null }))).toBeNull();
    expect(picksUntilMe(draft({ my_member_id: 'gone' }))).toBeNull();
  });

  it('still counts while the draft is paused', () => {
    expect(picksUntilMe(draft({ my_member_id: 'm2', paused: true, deadline: null }))).toBe(1);
  });

  it('reads as how many picks, not minutes', () => {
    expect(waitText(5)).toBe('5 picks until yours');
    expect(waitText(2)).toBe('2 picks until yours');
    expect(waitText(1)).toBe("You're next");
    expect(waitText(null)).toBe('You have all your picks');
  });
});

describe('laterDraft', () => {
  const at = (server_now: string, current_pick = 1) => draft({ server_now, current_pick });

  it('keeps the newer one, whichever arrived last', () => {
    const before = at('2027-01-01T00:00:01.250000+00:00', 1);
    const after = at('2027-01-01T00:00:01.900000+00:00', 2);
    expect(laterDraft(before, after)).toBe(after);
    expect(laterDraft(after, before)).toBe(after);
  });

  it('takes the answer to what you just did when neither is newer, or nothing is shown', () => {
    const shown = at('2027-01-01T00:00:01Z', 1);
    const answer = at('2027-01-01T00:00:01Z', 2);
    expect(laterDraft(shown, answer)).toBe(answer);
    expect(laterDraft(undefined, answer)).toBe(answer);
  });
});

describe('clockStopsOvernight', () => {
  it('is the 8-hour clock and not the 60-second one', () => {
    expect(clockStopsOvernight(28_800)).toBe(true);
    expect(clockStopsOvernight(60)).toBe(false);
  });
});

describe('clockText', () => {
  it('counts hours and minutes, then the last minute in seconds', () => {
    expect(clockText(7 * HOUR + 12 * MINUTE)).toBe('7h 12m');
    expect(clockText(8 * HOUR)).toBe('8h');
    expect(clockText(HOUR)).toBe('1h');
    expect(clockText(HOUR - SECOND)).toBe('59m');
    expect(clockText(12 * MINUTE + 59 * SECOND)).toBe('12m');
    expect(clockText(MINUTE + SECOND)).toBe('1m');
    expect(clockText(MINUTE)).toBe('1:00');
    expect(clockText(59 * SECOND)).toBe('0:59');
    expect(clockText(42 * SECOND)).toBe('0:42');
    expect(clockText(5 * SECOND)).toBe('0:05');
  });

  it('only says time is up when it is', () => {
    expect(clockText(1)).toBe('0:01');
    expect(clockText(0)).toBe('Time is up');
    expect(clockText(-5000)).toBe('Time is up');
    expect(clockText(NaN)).toBe('Time is up');
  });
});

describe('serverTime', () => {
  it('is the server’s clock plus the time since it answered, however wrong the phone’s is', () => {
    const serverNow = '2027-01-01T12:00:00Z';
    for (const off of [0, -9 * HOUR, 3 * HOUR]) {
      const fetchedAt = Date.parse(serverNow) + off;
      expect(serverTime(serverNow, fetchedAt, fetchedAt + 5 * MINUTE)).toBe(Date.parse(serverNow) + 5 * MINUTE);
      // A minute tick from just before the answer came in.
      expect(serverTime(serverNow, fetchedAt, fetchedAt - 500)).toBe(Date.parse(serverNow));
    }
  });
});

describe('deadlineMsLeft', () => {
  const deadline = '2027-01-01T12:01:00Z';
  const serverNow = '2027-01-01T12:00:00Z';

  it('counts from the server’s time and what has passed since', () => {
    const fetchedAt = Date.parse(serverNow);
    expect(deadlineMsLeft(deadline, serverNow, fetchedAt, fetchedAt)).toBe(MINUTE);
    expect(deadlineMsLeft(deadline, serverNow, fetchedAt, fetchedAt + 18 * SECOND)).toBe(42 * SECOND);
  });

  it('gives the same answer on a phone whose clock is hours out', () => {
    for (const off of [-9 * HOUR, 3 * HOUR, 400 * 24 * HOUR]) {
      const fetchedAt = Date.parse(serverNow) + off;
      expect(deadlineMsLeft(deadline, serverNow, fetchedAt, fetchedAt + 18 * SECOND)).toBe(42 * SECOND);
    }
  });

  it('never goes below zero, or over what the server said', () => {
    const fetchedAt = Date.parse(serverNow);
    expect(deadlineMsLeft(deadline, serverNow, fetchedAt, fetchedAt + HOUR)).toBe(0);
    expect(deadlineMsLeft(serverNow, deadline, fetchedAt, fetchedAt)).toBe(0);
    // A tick from just before the answer came in.
    expect(deadlineMsLeft(deadline, serverNow, fetchedAt, fetchedAt - 500)).toBe(MINUTE);
  });

  it('is null without a deadline, as while paused', () => {
    expect(deadlineMsLeft(null, serverNow, 0, 0)).toBeNull();
  });
});

describe('what can be drafted', () => {
  const item = (over: Partial<PoolItem>): PoolItem => ({
    item: `ex:${over.name}`,
    name: 'Bench Press',
    type: 'exercise',
    muscle: 'chest',
    equipment: 'barbell',
    sessions: 0,
    ...over,
  });
  const run = item({ item: 'act:run', name: 'Run', type: 'activity', muscle: null, equipment: null, sessions: 3 });

  it('has an icon in the icon font for everything', () => {
    const glyphs = JSON.parse(
      readFileSync(
        'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json',
        'utf8',
      ),
    ) as Record<string, number>;
    for (const kind of ACTIVITY_KINDS) expect(glyphs).toHaveProperty(itemIcon(`act:${kind}`));
    expect(itemIcon('ex:5e0f')).toBe('barbell-outline');
    expect(itemIcon('act:cycle')).toBe('bicycle-outline');
    expect(itemIcon('act:something_new')).toBe(itemIcon('act:other'));
    expect(glyphs).toHaveProperty(itemIcon('act:something_new'));
  });

  it('says what it is and how often you do it', () => {
    expect(itemSubtitle(item({ sessions: 9 }))).toBe('Chest · Barbell · 9 sessions');
    expect(itemSubtitle(item({ sessions: 1, equipment: null }))).toBe('Chest · 1 session');
    expect(itemSubtitle(item({}))).toBe('Chest · Barbell');
    expect(itemSubtitle(run)).toBe('Activity · 3 sessions');
    expect(itemSubtitle(item({ muscle: null, equipment: null }))).toBe('Exercise');
  });

  const pool = [
    item({ name: 'Leg Press', muscle: 'quads', equipment: 'machine', sessions: 2 }),
    item({ name: 'Bench Press', sessions: 9 }),
    item({ name: 'Cable Fly', equipment: 'cable' }),
    item({ name: 'Arnold Press', muscle: 'shoulders', equipment: 'dumbbell', sessions: 2 }),
    item({ name: 'Back Squat', muscle: 'quads' }),
    run,
  ];
  const names = (items: PoolItem[]) => items.map((i) => i.name);

  it('puts what you do most first, then goes by name', () => {
    expect(names(searchPool(pool, {}))).toEqual([
      'Bench Press',
      'Run',
      'Arnold Press',
      'Leg Press',
      'Back Squat',
      'Cable Fly',
    ]);
  });

  it('narrows by muscle, by type and by what is taken', () => {
    expect(names(searchPool(pool, { muscle: 'quads' }))).toEqual(['Leg Press', 'Back Squat']);
    expect(names(searchPool(pool, { type: 'activity' }))).toEqual(['Run']);
    expect(names(searchPool(pool, { type: 'exercise' }))).not.toContain('Run');
    const hideTaken = new Set(['ex:Bench Press', 'act:run']);
    expect(names(searchPool(pool, { query: '', muscle: null, type: null, hideTaken }))[0]).toBe('Arnold Press');
  });

  it('searches names, muscles and equipment, keeping that order', () => {
    expect(names(searchPool(pool, { query: 'press' }))).toEqual(['Bench Press', 'Arnold Press', 'Leg Press']);
    expect(names(searchPool(pool, { query: 'press bench' }))).toEqual(['Bench Press']);
    expect(names(searchPool(pool, { query: 'cable' }))).toEqual(['Cable Fly']);
    expect(names(searchPool(pool, { query: 'quads' }))).toEqual(['Leg Press', 'Back Squat']);
    expect(searchPool(pool, { query: 'zzzzzz' })).toEqual([]);
  });

  it('forgives a typo, after anything spelled that way', () => {
    expect(names(searchPool(pool, { query: 'bech press' }))).toEqual(['Bench Press']);
    const similar = [item({ name: 'Cable Crunch', sessions: 0 }), item({ name: 'Table Row', sessions: 20 })];
    expect(names(searchPool(similar, { query: 'cable' }))).toEqual(['Cable Crunch', 'Table Row']);
  });

  it('leaves the list it was given alone', () => {
    const before = names(pool);
    searchPool(pool, {});
    expect(names(pool)).toEqual(before);
  });
});
