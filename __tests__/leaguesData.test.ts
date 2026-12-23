/**
 * How the league hooks (src/data/leagues.ts) behave between the screens and
 * the server: what a refusal stops, who keeps asking and when, that a poll
 * can't take a pick back off the screen, that leaving a league finishes even
 * with its settings swiped away, and what is never kept on the phone.
 */
import { QueryClientProvider, dehydrate, environmentManager } from '@tanstack/react-query';
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import type { League, LeagueDraft } from '@/domain/leagues/types';

type Answer = { data: unknown; error: unknown };
const mockRpc = jest.fn<Promise<Answer>, [name: string, args?: Record<string, unknown>]>();

jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (name: string, args?: Record<string, unknown>) => mockRpc(name, args) },
}));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ userId: 'me' }) }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.3.0' } } }));
jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: {} }));

/* eslint-disable @typescript-eslint/no-require-imports */
const leagues = require('@/data/leagues') as typeof import('@/data/leagues');
const { persistOptions, qk, queryClient } = require('@/lib/queryClient') as typeof import('@/lib/queryClient');
/* eslint-enable @typescript-eslint/no-require-imports */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// With no window, React Query takes this for a server and never polls.
environmentManager.setIsServer(() => false);

const league = (over: Partial<League> = {}) =>
  ({ id: 'l1', name: 'Sunday lifters', status: 'forming', season_weeks: 6, draft_rounds: 5, pick_seconds: 60, ...over }) as League;
const draft = (second: number, current_pick: number, over: Partial<LeagueDraft> = {}) =>
  ({
    league_id: 'l1',
    status: 'drafting',
    pick_seconds: 60,
    paused: false,
    current_pick,
    server_now: `2026-12-23T12:00:0${second}.000000+00:00`,
    ...over,
  }) as LeagueDraft;

const ok = (data: unknown): Answer => ({ data, error: null });
const GONE: Answer = { data: null, error: { code: 'P0001', message: "You're not in this league anymore." } };
const NO_SIGNAL: Answer = { data: null, error: { message: 'TypeError: Network request failed' } };

/** What the server says to each function; the latest answer given for it. */
const server: Record<string, () => Answer | Promise<Answer>> = {};
const calls = (name: string) => mockRpc.mock.calls.filter(([called]) => called === name);
/** An answer that arrives when the test says so. */
function later() {
  let send: (answer: Answer) => void = () => undefined;
  const answer = new Promise<Answer>((resolve) => {
    send = resolve;
  });
  return { answer: () => answer, send: (a: Answer) => act(async () => send(a)) };
}

const trees: ReactTestRenderer[] = [];
/** Runs a hook in a screen of its own. */
async function screen<T>(useIt: () => T) {
  const seen = {} as { now: T };
  function Screen() {
    seen.now = useIt();
    return null;
  }
  const page = () => createElement(QueryClientProvider, { client: queryClient }, createElement(Screen));
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(page());
  });
  trees.push(tree);
  return {
    get now() {
      return seen.now;
    },
    again: () => act(async () => tree.update(page())),
    close: () => act(async () => tree.unmount()),
  };
}
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  jest.useFakeTimers();
  mockRpc.mockReset();
  mockRpc.mockImplementation(async (name) => (server[name] ? server[name]() : ok(null)));
  for (const name of Object.keys(server)) delete server[name];
});
afterEach(async () => {
  await act(async () => trees.splice(0).forEach((tree) => tree.unmount()));
  queryClient.clear();
  jest.useRealTimers();
});

describe('a refusal', () => {
  const QUERIES = [
    ['rpc_my_leagues', () => leagues.useMyLeagues()],
    ['rpc_league', () => leagues.useLeague('l1', true)],
    ['rpc_league_week', () => leagues.useLeagueWeek('l1', 2)],
    ['rpc_league_lineup', () => leagues.useLeagueLineup('l1', 2)],
    ['rpc_league_draft', () => leagues.useLeagueDraft('l1', true)],
    ['rpc_league_pool', () => leagues.useLeaguePool('l1')],
    ['rpc_league_preview', () => leagues.useLeaguePreview({ leagueId: 'l1' })],
  ] as const;

  test.each(QUERIES)('is not asked about again: %s', async (name, useIt) => {
    server[name] = () => GONE;
    const page = await screen<{ error: unknown }>(useIt);
    await wait(120_000);
    expect(calls(name)).toHaveLength(1);
    expect(page.now.error).toBe(GONE.error);
  });

  test('no signal still is', async () => {
    server.rpc_league_lineup = () => NO_SIGNAL;
    await screen(() => leagues.useLeagueLineup('l1', 2));
    await wait(120_000);
    expect(calls('rpc_league_lineup').length).toBeGreaterThan(1);
  });

  test('stops the draft room asking, with the last draft still in hand', async () => {
    server.rpc_league_draft = () => ok(draft(0, 1));
    const page = await screen(() => leagues.useLeagueDraft('l1', true));
    await wait(6_500);
    expect(calls('rpc_league_draft')).toHaveLength(3);
    server.rpc_league_draft = () => GONE;
    await wait(120_000);
    expect(calls('rpc_league_draft')).toHaveLength(4);
    expect(page.now.error).toBe(GONE.error);
  });

  test('stops the hub asking who has joined', async () => {
    server.rpc_league = () => ok(league());
    await screen(() => leagues.useLeague('l1', true));
    server.rpc_league = () => GONE;
    await wait(120_000);
    expect(calls('rpc_league')).toHaveLength(2);
  });
});

describe('a league people are still joining', () => {
  test('is asked about every 15 seconds, only while it’s being looked at', async () => {
    server.rpc_league = () => ok(league());
    let onScreen = false;
    const page = await screen(() => leagues.useLeague('l1', onScreen));
    await wait(60_000);
    expect(calls('rpc_league')).toHaveLength(1);
    onScreen = true;
    await page.again();
    await wait(30_500);
    expect(calls('rpc_league')).toHaveLength(3);
    // The draft has started, so there's nobody left to wait for.
    server.rpc_league = () => ok(league({ status: 'drafting' }));
    await wait(60_000);
    expect(calls('rpc_league')).toHaveLength(4);
  });

  test('shows a new setting as soon as it’s saved, before the league is read again', async () => {
    server.rpc_league = () => ok(league());
    const page = await screen(() => ({ league: leagues.useLeague('l1'), act: leagues.useLeagueAction('l1') }));
    const refetch = later();
    server.rpc_league = refetch.answer;
    await act(async () => page.now.act.mutate({ type: 'update', seasonWeeks: 8 }));
    await wait(0);
    expect(page.now.act.isPending).toBe(false);
    expect(page.now.league.data).toMatchObject({ season_weeks: 8, draft_rounds: 5, pick_seconds: 60 });
    await refetch.send(ok(league({ season_weeks: 8 })));
  });
});

describe('the draft room', () => {
  const room = () =>
    screen(() => ({ draft: leagues.useLeagueDraft('l1', true), act: leagues.useDraftAction('l1') }));

  test('a poll that set off during a pick can’t take it back off the screen', async () => {
    server.rpc_league_draft = () => ok(draft(0, 1));
    const page = await room();
    const pick = later();
    server.rpc_league_pick = pick.answer;
    await act(async () => page.now.act.mutate({ type: 'pick', item: 'squat' }));
    // Sent after the pick, but read before it had landed.
    const poll = later();
    server.rpc_league_draft = poll.answer;
    await wait(3_000);
    expect(calls('rpc_league_draft')).toHaveLength(2);
    await pick.send(ok(draft(3, 2)));
    await wait(0);
    expect(page.now.draft.data?.current_pick).toBe(2);
    await poll.send(ok(draft(2, 1)));
    await wait(0);
    expect(page.now.draft.data?.current_pick).toBe(2);
  });

  test('a poll already newer than the answer stays, and the draft is asked for again', async () => {
    server.rpc_league_draft = () => ok(draft(0, 1));
    const page = await room();
    const pick = later();
    server.rpc_league_pick = pick.answer;
    await act(async () => page.now.act.mutate({ type: 'pick', item: 'squat' }));
    server.rpc_league_draft = () => ok(draft(5, 3));
    await wait(3_100);
    expect(page.now.draft.data?.current_pick).toBe(3);
    await pick.send(ok(draft(2, 2)));
    await wait(0);
    expect(page.now.draft.data?.current_pick).toBe(3);
    expect(calls('rpc_league_draft')).toHaveLength(3);
  });

  test('changing your queue doesn’t ask for your leagues again; a pick does', async () => {
    server.rpc_my_leagues = () => ok({ leagues: [], invites: [], server_now: '2026-12-23T12:00:00Z' });
    server.rpc_league_draft = () => ok(draft(0, 1));
    server.rpc_league_set_queue = () => ok(draft(1, 1));
    server.rpc_league_pick = () => ok(draft(2, 2));
    await screen(() => leagues.useMyLeagues());
    const page = await room();
    await act(async () => page.now.act.mutate({ type: 'queue', items: ['squat', 'bench'] }));
    await wait(0);
    expect(calls('rpc_league_set_queue')).toHaveLength(1);
    expect(calls('rpc_my_leagues')).toHaveLength(1);
    await act(async () => page.now.act.mutate({ type: 'pick', item: 'squat' }));
    await wait(0);
    expect(calls('rpc_my_leagues')).toHaveLength(2);
  });

  test('picking for someone says which pick was meant', async () => {
    server.rpc_league_draft = () => ok(draft(0, 4));
    server.rpc_league_force_pick = () => ok(draft(1, 5));
    const page = await room();
    await act(async () => page.now.act.mutate({ type: 'pick-for', memberId: 'b', pick: 4 }));
    await wait(0);
    expect(calls('rpc_league_force_pick')[0][1]).toEqual({ p_league_id: 'l1', p_member_id: 'b', p_pick: 4 });
  });

  test('one kept from the last launch is asked for again, however fresh', async () => {
    server.rpc_league_draft = () => ok(draft(5, 2));
    // A moment before the app opened.
    queryClient.setQueryData(qk.leagueDraft('l1'), draft(0, 1), { updatedAt: jest.getRealSystemTime() - 60_000 });
    jest.setSystemTime(jest.getRealSystemTime() - 50_000);
    const page = await screen(() => leagues.useLeagueDraft('l1', true));
    await wait(0);
    expect(calls('rpc_league_draft')).toHaveLength(1);
    expect(page.now.data?.current_pick).toBe(2);
  });
});

describe('leaving a league', () => {
  test('finishes with the settings screen gone, and the hub sees it', async () => {
    server.rpc_my_leagues = () => ok({ leagues: [], invites: [], server_now: '2026-12-23T12:00:00Z' });
    server.rpc_league = () => ok(league());
    const leave = later();
    server.rpc_leave_league = leave.answer;
    await screen(() => leagues.useMyLeagues());
    const hub = await screen(() => leagues.useLeague('l1', true));
    queryClient.setQueryData(qk.leagueDraft('l1'), draft(0, 1));
    const settings = await screen(() => leagues.useExitLeague('l1', () => undefined));
    await act(async () => settings.now.mutate('leave'));
    await settings.close();

    // The hub asks who has joined just as the answer comes.
    const poll = later();
    server.rpc_league = poll.answer;
    await wait(15_000);
    const asked = calls('rpc_league').length;
    await leave.send(ok(null));
    await wait(0);
    await poll.send(ok(league()));
    await wait(120_000);
    expect(hub.now.data).toBeNull();
    // Not asked about again: the answer would only be a refusal.
    expect(calls('rpc_league')).toHaveLength(asked);
    expect(queryClient.getQueryData(qk.leagueDraft('l1'))).toBeUndefined();
    expect(calls('rpc_my_leagues')).toHaveLength(2);
  });

  test('says so when it didn’t work, with the settings screen gone too', async () => {
    const leave = later();
    server.rpc_leave_league = leave.answer;
    const failed = jest.fn();
    queryClient.setQueryData(qk.league('l1'), league());
    const settings = await screen(() => leagues.useExitLeague('l1', failed));
    await act(async () => settings.now.mutate('leave'));
    await settings.close();
    await leave.send(NO_SIGNAL);
    await wait(0);
    expect(failed).toHaveBeenCalledWith('leave', NO_SIGNAL.error);
    expect(queryClient.getQueryData(qk.league('l1'))).toMatchObject({ id: 'l1' });
  });
});

describe('what is kept on the phone', () => {
  test('the league and its draft, but not the exercise list, an invite’s preview or a league you’ve left', () => {
    queryClient.setQueryData(qk.leagues, { leagues: [], invites: [] });
    queryClient.setQueryData(qk.league('l1'), league());
    queryClient.setQueryData(qk.leagueDraft('l1'), draft(0, 1));
    queryClient.setQueryData(qk.leagueLineup('l1', 2), { week: 2 });
    queryClient.setQueryData(qk.leaguePool('l1'), []);
    queryClient.setQueryData(qk.leaguePreview('ABCD2345'), { id: 'l1' });
    queryClient.setQueryData(qk.league('l2'), null, { updatedAt: 0 });
    expect(dehydrate(queryClient, persistOptions.dehydrateOptions).queries.map((q) => q.queryKey)).toEqual([
      qk.leagues,
      qk.league('l1'),
      qk.leagueDraft('l1'),
      qk.leagueLineup('l1', 2),
    ]);
  });
});
