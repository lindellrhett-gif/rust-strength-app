/**
 * The Leagues screens' promises: nobody joins, starts or repeats a league
 * without ticking the consent themselves; there's no sign of leagues on the
 * Friends tab until the server has them; only whoever runs a league can delete
 * it, and only before its season; and an invite link survives the wait for the
 * consent check.
 */
import { createElement, type ComponentType } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import type {
  League,
  LeagueListItem,
  LeagueMember,
  LeaguePreview,
  LeagueWeek,
  Matchup,
  MyLeagues,
} from '@/domain/leagues/types';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  dismissTo: jest.fn(),
  navigate: jest.fn(),
  canGoBack: jest.fn(() => true),
};
const mockAlert = jest.fn();
let mockParams: Record<string, string> = {};
let mockWidth = 390;
let mockSession: object | null = {};
let mockMy: MyLeagues | null | undefined;
let mockLeague: { data?: League; error: unknown; isError: boolean };
let mockPreview: { data?: LeaguePreview; error: unknown; isError: boolean };
const mockPreviewSource = jest.fn();
const mockJoin = jest.fn();
const mockCreate = jest.fn();
const mockRunBack = jest.fn();
const mockExit = jest.fn();
const mockAction = jest.fn();
let mockInitialUrl: string | null = null;
let mockUrlListener: ((e: { url: string }) => void) | null = null;

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: (...args: unknown[]) => mockAlert(...args) },
  FlatList: 'FlatList',
  Linking: {
    getInitialURL: async () => mockInitialUrl,
    addEventListener: (_: string, listener: (e: { url: string }) => void) => {
      mockUrlListener = listener;
      return { remove: jest.fn() };
    },
  },
  Modal: 'Modal',
  Platform: { OS: 'ios' },
  Pressable: 'Pressable',
  RefreshControl: 'RefreshControl',
  ScrollView: 'ScrollView',
  Share: { share: jest.fn(async () => undefined) },
  StyleSheet: { create: <T>(s: T) => s, absoluteFill: {} },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
  useWindowDimensions: () => ({ width: mockWidth, height: 800 }),
}));
jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons');
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: 'StackScreen' },
  Tabs: { Screen: 'TabsScreen' },
}));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ refetchQueries: jest.fn(async () => undefined), invalidateQueries: jest.fn() }),
}));
jest.mock('@/lib/queryClient', () => ({
  qk: { leagues: ['leagues'], league: (id: string) => ['leagues', id], referrals: ['referrals'] },
}));
jest.mock('@/components/leagues/draft/onScreen', () => ({ useOnScreen: () => true }));
jest.mock('@/lib/purchases', () => ({ subscriptionsOn: false }));
jest.mock('@/lib/pullRefresh', () => ({
  usePullToRefresh: () => ({ refreshing: false, onRefresh: jest.fn() }),
  settledOrAfter: jest.fn(),
}));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ session: mockSession, userId: 'me' }) }));

jest.mock('@/components', () => ({ Button: 'Button', Card: 'Card', Field: 'Field' }));
jest.mock('@/components/Avatar', () => ({ Avatar: 'Avatar' }));
jest.mock('@/components/Button', () => ({ Button: 'Button' }));
jest.mock('@/components/Card', () => ({ Card: 'Card' }));
jest.mock('@/components/ChoicePill', () => ({ ChoicePill: 'ChoicePill' }));
jest.mock('@/components/FeedCard', () => ({ FeedCard: 'FeedCard' }));
jest.mock('@/components/FriendsRow', () => ({ FriendsRow: 'FriendsRow' }));
jest.mock('@/components/InviteFriendsButton', () => ({
  InviteFriendsButton: 'InviteFriendsButton',
  useInviteFriends: () => jest.fn(),
}));
jest.mock('@/components/ProPromo', () => ({ ProPromo: 'ProPromo' }));
jest.mock('@/components/ReferralCard', () => ({ ReferralCard: 'ReferralCard' }));
jest.mock('@/components/ReportUserModal', () => ({ ReportUserModal: 'ReportUserModal' }));
jest.mock('@/components/SettingRow', () => ({
  SectionHeader: 'SectionHeader',
  SettingGroup: 'SettingGroup',
  SettingRow: 'SettingRow',
}));
jest.mock('@/components/SharePrompt', () => ({ SharePrompt: 'SharePrompt' }));
jest.mock('@/components/Skeleton', () => ({ SkeletonBlock: 'SkeletonBlock', SkeletonPulse: 'SkeletonPulse' }));
jest.mock('@/components/TextPrompt', () => ({ useTextPrompt: () => [null, jest.fn()] }));

jest.mock('@/data/feed', () => ({
  useFriendFeed: () => ({ data: [], refetch: jest.fn() }),
  useReact: () => ({ mutate: jest.fn() }),
}));
jest.mock('@/data/friends', () => ({ useFriendships: () => ({ data: [], refetch: jest.fn() }) }));
jest.mock('@/data/privacy', () => ({
  useReportUser: () => ({ mutate: jest.fn(), isPending: false }),
  useBlockUser: () => ({ mutate: jest.fn(), isPending: false }),
}));
jest.mock('@/data/profile', () => ({ useProfile: () => ({ data: { username: 'heavy_lifter' } }) }));
jest.mock('@/data/subscription', () => ({ useRefreshProStatus: () => jest.fn() }));
jest.mock('@/data/workoutPhotos', () => ({ useReportPhotoPrompt: () => jest.fn() }));
jest.mock('@/data/leagues', () => {
  const idle = { isPending: false, isError: false, error: null, variables: undefined };
  const query = { isLoading: false, isFetching: false, dataUpdatedAt: 0, refetch: jest.fn() };
  return {
    leagueError: (e: { message?: string } | null) => e?.message ?? 'Check your connection',
    useMyLeagues: () => ({ ...query, data: mockMy }),
    useLeague: () => ({ ...query, ...mockLeague }),
    useLeagueWeek: () => ({ ...query, data: undefined, isError: false }),
    useLeagueLineup: () => ({ ...query, data: undefined, isError: false }),
    useLeaguePreview: (source: unknown) => {
      mockPreviewSource(source);
      return { ...query, ...mockPreview };
    },
    useLeagueAction: () => ({ ...idle, mutate: mockAction }),
    useJoinLeague: () => ({ ...idle, mutate: mockJoin }),
    useCreateLeague: () => ({ ...idle, mutate: mockCreate }),
    useRunItBack: () => ({ ...idle, mutate: mockRunBack }),
    useExitLeague: () => ({ ...idle, mutate: mockExit }),
  };
});

/* eslint-disable @typescript-eslint/no-require-imports -- after the mocks above */
type Screen = { default: ComponentType };
const JoinScreen = (require('../app/leagues/join') as Screen).default;
const NewScreen = (require('../app/leagues/new') as Screen).default;
const HubScreen = (require('../app/leagues/[id]/index') as Screen).default;
const SettingsScreen = (require('../app/leagues/[id]/settings') as Screen).default;
const FriendsScreen = (require('../app/(tabs)/friends') as Screen).default;
const { LEAGUE_CONSENT_TEXT } =
  require('@/components/leagues/ConsentCheck') as typeof import('@/components/leagues/ConsentCheck');
const { LeaguesStrip } = require('@/components/leagues/LeaguesStrip') as typeof import('@/components/leagues/LeaguesStrip');
const { MatchupCard } = require('@/components/leagues/MatchupCard') as typeof import('@/components/leagues/MatchupCard');
const { codeFromLink, useLeagueLink } =
  require('@/components/leagues/useLeagueLink') as typeof import('@/components/leagues/useLeagueLink');
/* eslint-enable @typescript-eslint/no-require-imports */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: ReactTestRenderer[] = [];
function render<P extends object>(component: ComponentType<P>, props = {} as P): ReactTestRenderer {
  let tree: ReactTestRenderer;
  act(() => {
    tree = create(createElement(component, props));
  });
  mounted.push(tree!);
  return tree!;
}

const all = (tree: ReactTestRenderer, type: string): ReactTestInstance[] => tree.root.findAllByType(type as never);
const button = (tree: ReactTestRenderer, label: string) => all(tree, 'Button').find((n) => n.props.label === label);
const consent = (tree: ReactTestRenderer) =>
  all(tree, 'Pressable').find((n) => n.props.accessibilityRole === 'checkbox')!;
const words = (tree: ReactTestRenderer): string =>
  all(tree, 'Text')
    .map((n) => [n.props.children].flat().filter((c) => typeof c === 'string').join(''))
    .join('\n');

const member = (id: string, over: Partial<LeagueMember> = {}): LeagueMember => ({
  member_id: id,
  user_id: `user-${id}`,
  username: id,
  team_name: `Team ${id}`,
  is_me: id === 'a',
  is_commissioner: id === 'a',
  status: 'active',
  week_off: null,
  roster: [],
  final_rank: null,
  ...over,
});

const league = (over: Partial<League> = {}): League => ({
  id: 'l1',
  name: 'Sunday lifters',
  status: 'forming',
  is_commissioner: true,
  my_member_id: 'a',
  join_code: 'ABCD2345',
  season_weeks: 6,
  playoff_weeks: 1,
  total_weeks: 7,
  draft_rounds: 5,
  pick_seconds: 28_800,
  start_date: null,
  current_week: null,
  created_at: '2026-12-23T12:00:00Z',
  finished_at: null,
  server_now: '2026-12-23T12:00:00Z',
  members: [member('a'), member('b')],
  invites: [],
  standings: [],
  schedule: [],
  cheers: [],
  cheers_left: 3,
  swap_available: false,
  week_off: { week: null, can_take: false, can_undo: false },
  ...over,
});

const listItem = (over: Partial<LeagueListItem> = {}): LeagueListItem => ({
  id: 'l1',
  name: 'Sunday lifters',
  status: 'forming',
  members: 2,
  is_commissioner: false,
  my_team: 'Team a',
  season_weeks: 6,
  total_weeks: 7,
  week: null,
  start_date: null,
  my_rank: null,
  wins: 0,
  losses: 0,
  ties: 0,
  matchup: null,
  my_turn: false,
  pick_deadline: null,
  needs_lineup: false,
  champion: null,
  finished_at: null,
  ...over,
});

const my = (over: Partial<MyLeagues> = {}): MyLeagues => ({
  leagues: [],
  invites: [],
  server_now: '2026-12-23T12:00:00Z',
  ...over,
});

const preview = (over: Partial<LeaguePreview> = {}): LeaguePreview => ({
  id: 'l1',
  name: 'Sunday lifters',
  commissioner: 'b',
  commissioner_id: 'b',
  teams: [{ team_name: 'Team b', username: 'b' }],
  season_weeks: 6,
  draft_rounds: 5,
  pick_seconds: 28_800,
  already_in: false,
  full: false,
  ...over,
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockRouter.canGoBack.mockReturnValue(true);
  mockParams = {};
  mockWidth = 390;
  mockSession = {};
  mockMy = undefined;
  mockLeague = { data: league(), error: null, isError: false };
  mockPreview = { data: undefined, error: null, isError: false };
  mockInitialUrl = null;
});
afterEach(() => {
  act(() => mounted.splice(0).forEach((tree) => tree.unmount()));
  jest.useRealTimers();
});

describe('the consent', () => {
  test('is the exact sentence, unticked, and Join waits for it', () => {
    mockParams = { league: 'l1' };
    mockPreview = { data: preview(), error: null, isError: false };
    const tree = render(JoinScreen);

    // Word for word: LEAGUE_CONSENT_VERSION says which words people agreed to.
    expect(LEAGUE_CONSENT_TEXT).toBe(
      "Anyone with an invite or the code can see my username and team name. People in the league, even if we aren't friends, also see the exercises I draft, which goals I pick and how hard I set them, how close I get, whether I set a record, my points and results, my week off and the cheers I send. They never see my weights, distances or steps. I can leave any time.",
    );
    expect(words(tree)).toContain(LEAGUE_CONSENT_TEXT);
    expect(consent(tree).props.accessibilityState).toEqual({ checked: false });
    expect(button(tree, 'Join league')!.props.disabled).toBe(true);
    // Even if a press got through, nothing is sent.
    act(() => button(tree, 'Join league')!.props.onPress());
    expect(mockJoin).not.toHaveBeenCalled();

    act(() => consent(tree).props.onPress());
    expect(button(tree, 'Join league')!.props.disabled).toBe(false);
    act(() => button(tree, 'Join league')!.props.onPress());
    expect(mockJoin.mock.calls[0][0]).toEqual({ leagueId: 'l1', teamName: 'Team Heavy Lifter' });
  });

  test('is unticked when starting a league, and Create waits for it', () => {
    const tree = render(NewScreen);
    act(() => all(tree, 'Field')[0].props.onChangeText('Sunday lifters'));
    expect(consent(tree).props.accessibilityState).toEqual({ checked: false });
    act(() => button(tree, 'Create league')!.props.onPress());
    expect(mockCreate).not.toHaveBeenCalled();

    act(() => consent(tree).props.onPress());
    act(() => button(tree, 'Create league')!.props.onPress());
    expect(mockCreate.mock.calls[0][0]).toEqual({
      name: 'Sunday lifters',
      teamName: 'Team Heavy Lifter',
      seasonWeeks: 6,
      draftRounds: 5,
      pickSeconds: 28_800,
    });
  });

  test('is asked again, unticked, each time someone runs it back', () => {
    mockLeague.data = league({ status: 'finished', members: [member('a', { final_rank: 1 }), member('b', { final_rank: 2 })] });
    const tree = render(HubScreen);
    for (let i = 0; i < 2; i += 1) {
      act(() => button(tree, 'Run it back')!.props.onPress());
      expect(consent(tree).props.accessibilityState).toEqual({ checked: false });
      expect(button(tree, 'Start the new league')!.props.disabled).toBe(true);
      act(() => consent(tree).props.onPress());
      expect(button(tree, 'Start the new league')!.props.disabled).toBe(false);
      act(() => button(tree, 'Not now')!.props.onPress());
    }
    expect(mockRunBack).not.toHaveBeenCalled();
  });
});

describe('joining', () => {
  test('a code in the link is looked up without typing it', () => {
    mockParams = { code: 'abcd2345' };
    render(JoinScreen);
    expect(mockPreviewSource).toHaveBeenLastCalledWith({ code: 'ABCD2345' });
  });

  test('a wrong code says so under the field', () => {
    mockParams = { code: 'ABCD2345' };
    mockPreview = { error: { message: 'No league has that code.' }, isError: true };
    const tree = render(JoinScreen);
    expect(all(tree, 'Field')[0].props.error).toBe('No league has that code.');
  });

  test('nothing to agree to when it’s full or you’re already in', () => {
    mockParams = { league: 'l1' };
    mockPreview = { data: preview({ full: true }), error: null, isError: false };
    const full = render(JoinScreen);
    expect(words(full)).toContain('This league is full');
    expect(button(full, 'Join league')).toBeUndefined();

    mockPreview = { data: preview({ already_in: true }), error: null, isError: false };
    const already = render(JoinScreen);
    expect(button(already, 'Join league')).toBeUndefined();
    act(() => button(already, 'Open the league')!.props.onPress());
    expect(mockRouter.replace).toHaveBeenCalledWith('/leagues/l1');
  });

  test('asks someone signed out to sign in, without calling the server', () => {
    mockSession = null;
    mockParams = { code: 'ABCD2345' };
    const tree = render(JoinScreen);
    expect(mockPreviewSource).toHaveBeenLastCalledWith(null);
    expect(button(tree, 'Sign in')).toBeDefined();
  });
});

describe('invite links', () => {
  function Probe({ ready }: { ready: boolean }) {
    useLeagueLink(ready);
    return null;
  }
  const toJoin = { pathname: '/leagues/join', params: { code: 'ABCD2345' } };

  test('reads the code from any build’s link, and nothing from other links', () => {
    expect(codeFromLink('ruststrength://leagues/join?code=ABCD2345')).toBe('ABCD2345');
    expect(codeFromLink('ruststrength-dev:///leagues/join?x=1&code=abcd2345')).toBe('ABCD2345');
    expect(codeFromLink('ruststrength://run/record')).toBeNull();
    expect(codeFromLink('ruststrength://leagues/join?code=ABC')).toBeNull();
    expect(codeFromLink(null)).toBeNull();
  });

  test('one that opened the app waits for the consent check, then opens once', async () => {
    mockInitialUrl = 'ruststrength://leagues/join?code=ABCD2345';
    const tree = render(Probe, { ready: false });
    await act(async () => undefined);
    expect(mockRouter.push).not.toHaveBeenCalled();
    act(() => tree.update(createElement(Probe, { ready: true })));
    expect(mockRouter.push).toHaveBeenCalledWith(toJoin);
    act(() => tree.update(createElement(Probe, { ready: false })));
    act(() => tree.update(createElement(Probe, { ready: true })));
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
  });

  test('left to the router once the app is open', async () => {
    mockInitialUrl = 'ruststrength://leagues/join?code=ABCD2345';
    render(Probe, { ready: true });
    await act(async () => undefined);
    act(() => mockUrlListener!({ url: 'ruststrength://leagues/join?code=ABCD2345' }));
    expect(mockRouter.push).not.toHaveBeenCalled();
  });
});

describe('the Friends tab', () => {
  const headerLabels = (): string[] => {
    const screen = render(FriendsScreen);
    const options = all(screen, 'TabsScreen')[0].props.options as { headerRight: () => React.ReactElement };
    const header = render(() => options.headerRight());
    return all(header, 'Pressable').map((n) => n.props.accessibilityLabel as string);
  };

  test.each([[undefined], [null]])('shows no sign of leagues while the list is %s', (data) => {
    mockMy = data;
    expect(headerLabels()).toEqual(['Invite friends', 'Leaderboard', 'Find friends']);
    expect(render(LeaguesStrip, { nowMs: 0 }).toJSON()).toBeNull();
  });

  test('has the icon with a count, and makes room for it on a narrow phone', () => {
    mockMy = my({ leagues: [listItem({ status: 'drafting', my_turn: true })] });
    expect(headerLabels()).toEqual(['Invite friends', 'Leagues, 1 waiting for you', 'Leaderboard', 'Find friends']);
    mockWidth = 320;
    expect(headerLabels()).toEqual(['Leagues, 1 waiting for you', 'Leaderboard', 'Find friends']);
  });

  test('offers one quiet row with no leagues, and a card for each otherwise', () => {
    mockMy = my();
    expect(words(render(LeaguesStrip, { nowMs: 0 }))).toBe('Start a league with friends');

    mockMy = my({
      leagues: [
        listItem({ status: 'drafting', my_turn: true }),
        // Weeks ago, so its result has been seen.
        listItem({ id: 'l2', name: 'Old one', status: 'finished', finished_at: '2026-01-01T00:00:00Z' }),
      ],
    });
    const strip = render(LeaguesStrip, { nowMs: Date.parse('2026-12-23T12:00:00Z') });
    expect(all(strip, 'Pressable').map((n) => n.props.accessibilityLabel)).toEqual(['Sunday lifters. Your pick']);
  });
});

describe('league settings', () => {
  test.each([
    ['forming', true, true],
    ['drafting', true, true],
    ['active', true, false],
    ['forming', false, false],
    ['drafting', false, false],
  ] as const)('%s, runs it %s: Delete shows %s', (status, is_commissioner, shown) => {
    mockLeague.data = league({ status, is_commissioner });
    const tree = render(SettingsScreen);
    expect(button(tree, 'Delete league') !== undefined).toBe(shown);
    expect(button(tree, 'Leave league')).toBeDefined();
  });

  test('the season can change only for whoever runs it, before the draft', () => {
    expect(all(render(SettingsScreen), 'ChoicePill')).toHaveLength(3);
    mockLeague.data = league({ is_commissioner: false });
    expect(all(render(SettingsScreen), 'ChoicePill')).toHaveLength(0);
    mockLeague.data = league({ status: 'drafting' });
    expect(all(render(SettingsScreen), 'ChoicePill')).toHaveLength(0);
  });

  test('leaving says what is deleted before it happens', () => {
    mockLeague.data = league({ status: 'active', members: [member('a'), member('b'), member('c')] });
    const tree = render(SettingsScreen);
    act(() => button(tree, 'Leave league')!.props.onPress());
    expect(mockExit).not.toHaveBeenCalled();
    const [, message, buttons] = mockAlert.mock.calls[0] as [string, string, { text: string; onPress?: () => void }[]];
    expect(message).toBe(
      'Your goals and lineups in this league are deleted and your team shows as Former member.',
    );
    act(() => buttons.find((b) => b.text === 'Leave')!.onPress!());
    expect(mockExit).toHaveBeenCalledWith('leave', expect.anything());
  });

  test('someone hidden or gone can’t be reported', () => {
    mockLeague.data = league({
      is_commissioner: false,
      members: [member('a'), member('b'), member('c', { user_id: null, username: null })],
    });
    const actions = all(render(SettingsScreen), 'Pressable').map((n) => n.props.accessibilityLabel);
    expect(actions).toEqual(['Report: @b']);
  });
});

describe('the hub', () => {
  test('the draft needs two teams', () => {
    mockLeague.data = league({ members: [member('a')] });
    expect(button(render(HubScreen), 'Start the draft')!.props.disabled).toBe(true);
    mockLeague.data = league();
    expect(button(render(HubScreen), 'Start the draft')!.props.disabled).toBe(false);
  });

  test('a member waits for whoever runs it', () => {
    mockLeague.data = league({
      is_commissioner: false,
      members: [member('a', { is_commissioner: false }), member('b', { is_commissioner: true })],
    });
    const tree = render(HubScreen);
    expect(button(tree, 'Start the draft')).toBeUndefined();
    expect(words(tree)).toContain('Waiting for @b to start the draft');
  });

  test('keeps showing what it has offline, but not after the server says no', () => {
    mockLeague = { data: league(), error: { message: 'Network request failed' }, isError: true };
    expect(words(render(HubScreen))).toContain('Everyone in?');
    mockLeague = { data: league(), error: { code: 'P0001', message: "You're not in this league." }, isError: true };
    const tree = render(HubScreen);
    expect(words(tree)).not.toContain('Everyone in?');
    expect(words(tree)).toContain("You're not in this league.");
  });
});

describe('a matchup card', () => {
  const matchup: Matchup = {
    week: 2,
    kind: 'regular',
    slot: 1,
    home: 'b',
    away: 'a',
    home_points: null,
    away_points: null,
    home_result: null,
    away_result: null,
    final: false,
  };
  const team = (id: string, points: number) => ({
    member_id: id,
    points,
    week_off: false,
    left: false,
    goals: [],
    starters: [],
  });
  const week = { league_id: 'l1', week: 2, final: false, teams: [team('a', 84.5), team('b', 79.1)] } as unknown as LeagueWeek;

  test('puts you first and says how it stands in words', () => {
    const tree = render(MatchupCard, { league: league({ status: 'active' }), matchup, week, size: 'hero' as const });
    const shown = words(tree);
    expect(shown.indexOf('Team a')).toBeLessThan(shown.indexOf('Team b'));
    expect(shown).toContain("You're ahead by 5.4");
  });

  test('says when it hasn’t started', () => {
    expect(words(render(MatchupCard, { league: league(), matchup }))).toContain('Not started');
  });
});
