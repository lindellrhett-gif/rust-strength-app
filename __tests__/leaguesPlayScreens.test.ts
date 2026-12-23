/**
 * The draft room, the lineup and the matchup, rendered in the states that
 * matter: your turn arriving, a pick that someone beat you to, offline, a
 * draft kept from days ago, the draft ending or the league going under you, a
 * lineup that can't be saved yet, locks while it's open or is locked, and a
 * matchup against somebody, nobody or the league average.
 */
import { createElement } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import type {
  GoalKind,
  GoalOption,
  GoalScore,
  League,
  LeagueDraft,
  LeagueLineup,
  LeagueMember,
  LeagueWeek,
  PoolItem,
} from '@/domain/leagues/types';
import { formatTime } from '@/lib/dates';

type Buttons = { text: string; onPress?: () => void }[];
type Settle = { onSuccess?: () => void; onError?: (e: unknown) => void };

const mockAlert = jest.fn();
const mockVibrate = jest.fn();
const mockShare = jest.fn(async (_: { message: string }) => undefined);
const mockRouter = {
  back: jest.fn(),
  canGoBack: () => true,
  dismissTo: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
};
const mockDispatch = jest.fn();
let mockParams: Record<string, string> = {};
let mockGuard: { on: boolean; tried: (e: { data: { action: unknown } }) => void } = { on: false, tried: () => undefined };
let mockOnline = true;
let mockHeader: { headerRight?: () => unknown } = {};

let mockDraft: ReturnType<typeof mockAnswer>;
let mockPool: PoolItem[] = [];
let mockLeague: League;
let mockLeagueError: unknown = null;
let mockWeek: LeagueWeek | undefined;
let mockWeekError: unknown = null;
let mockLineup: LeagueLineup;
let mockLineupError: unknown = null;
let mockSaving = false;
/** When the app was opened: anything fetched before then came off the phone. */
let mockLaunchedAt = 0;
let mockLogbook = false;
const mockDraftAct = jest.fn();
const mockDraftActAsync = jest.fn();
const mockRefetch = jest.fn(async () => undefined);
const mockLeagueAct = jest.fn();
const mockSave = jest.fn();
const mockPollFocus = jest.fn();

function mockAnswer<T>(
  data: T,
  over: { isError?: boolean; error?: unknown; fetchStatus?: string; dataUpdatedAt?: number } = {},
) {
  return {
    data,
    dataUpdatedAt: NOW,
    error: null as unknown,
    fetchStatus: 'idle',
    isError: false,
    isFetching: false,
    refetch: mockRefetch,
    ...over,
  };
}

jest.mock('react-native', () => {
  const { createElement: h } = jest.requireActual<typeof import('react')>('react');
  type Props = Record<string, unknown>;
  return {
    AccessibilityInfo: { announceForAccessibility: jest.fn() },
    Alert: { alert: mockAlert },
    AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
    FlatList: (p: {
      data: unknown[];
      renderItem: (i: { item: unknown }) => unknown;
      keyExtractor: (i: unknown) => string;
      ListHeaderComponent?: unknown;
      ListEmptyComponent?: unknown;
    }) =>
      h(
        'FlatList',
        null,
        p.ListHeaderComponent as never,
        p.data.length === 0
          ? (p.ListEmptyComponent as never)
          : p.data.map((item) => h('Row', { key: p.keyExtractor(item) }, p.renderItem({ item }) as never)),
      ),
    Keyboard: { addListener: () => ({ remove: () => undefined }) },
    Modal: (p: Props) => (p.visible ? h('Modal', null, p.children as never) : null),
    Platform: { OS: 'ios' },
    Pressable: 'Pressable',
    RefreshControl: 'RefreshControl',
    ScrollView: 'ScrollView',
    Share: { share: (m: { message: string }) => mockShare(m) },
    StyleSheet: { create: <T>(s: T) => s, absoluteFill: {} },
    Switch: 'Switch',
    Text: 'Text',
    TextInput: 'TextInput',
    Vibration: { vibrate: mockVibrate },
    View: 'View',
    useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
  };
});
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons');
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => undefined),
  deactivateKeepAwake: jest.fn(async () => undefined),
}));
jest.mock('expo-router', () => ({
  Stack: {
    Screen: ({ options }: { options: { headerRight?: () => unknown } }) => {
      mockHeader = { ...mockHeader, ...options };
      return null;
    },
  },
  useFocusEffect: () => undefined,
  useIsFocused: () => true,
  useLocalSearchParams: () => mockParams,
  useNavigation: () => ({ dispatch: mockDispatch }),
  useRouter: () => mockRouter,
}));
jest.mock('expo-router/react-navigation', () => ({
  usePreventRemove: (on: boolean, tried: typeof mockGuard.tried) => {
    mockGuard = { on, tried };
  },
}));
jest.mock('@/components', () => ({ Button: 'Button' }));
jest.mock('@/components/Button', () => ({ Button: 'Button' }));
jest.mock('@/components/ChoicePill', () => ({ ChoicePill: 'ChoicePill' }));
jest.mock('@/components/SettingRow', () => ({ SectionHeader: 'SectionHeader' }));
jest.mock('@/components/Skeleton', () => ({ SkeletonBlock: 'SkeletonBlock', SkeletonPulse: 'SkeletonPulse' }));
jest.mock('@/data/leagues', () => ({
  leagueError: (e: { code?: string; message?: string } | null) =>
    e?.code === 'P0001' ? e.message : "That didn't go through. Check your connection and try again.",
  useDraftAction: () => ({
    isError: false,
    isPending: false,
    mutate: mockDraftAct,
    mutateAsync: mockDraftActAsync,
    reset: jest.fn(),
  }),
  useLeague: () => mockAnswer(mockLeague, { error: mockLeagueError, isError: !!mockLeagueError }),
  useLeagueAction: () => ({ isError: false, isPending: false, mutate: mockLeagueAct, reset: jest.fn() }),
  useLeagueDraft: (_id: string, focused: boolean) => {
    mockPollFocus(focused);
    return mockDraft;
  },
  useLeagueLineup: () => mockAnswer(mockLineup, { error: mockLineupError, isError: !!mockLineupError }),
  useLeaguePool: () => mockAnswer(mockPool),
  useLeagueWeek: (_id: string, week: number | null) =>
    mockAnswer(week == null ? undefined : mockWeek, { error: mockWeekError, isError: !!mockWeekError }),
  useSaveLineup: () => ({ isPending: mockSaving, mutate: mockSave }),
}));
jest.mock('@/data/profile', () => ({ useProfile: () => ({ data: { unit: 'kg' } }) }));
jest.mock('@/lib/logbookMode', () => ({ useLogbookMode: () => mockLogbook }));
jest.mock('@/lib/network', () => ({ useIsOnline: () => mockOnline }));
jest.mock('@/lib/queryClient', () => ({ isFromLastTime: (at: number) => at < mockLaunchedAt }));

/* eslint-disable @typescript-eslint/no-require-imports -- after the mocks above */
const DraftScreen = (require('../app/leagues/[id]/draft') as typeof import('../app/leagues/[id]/draft')).default;
const LineupScreen = (require('../app/leagues/[id]/lineup') as typeof import('../app/leagues/[id]/lineup')).default;
const MatchupScreen = (require('../app/leagues/[id]/matchup') as typeof import('../app/leagues/[id]/matchup')).default;
/* eslint-enable @typescript-eslint/no-require-imports */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = new Date('2027-01-06T12:00:00Z').getTime();
const REMOVED = { code: 'P0001', message: "You're not in this league anymore." };
const clock = (at: string | number | Date) => formatTime(at);

let open: ReactTestRenderer | null = null;

function render(screen: () => unknown): ReactTestRenderer {
  act(() => {
    open = create(createElement(screen as never));
  });
  return open!;
}
const again = (tree: ReactTestRenderer, screen: () => unknown) =>
  act(() => tree.update(createElement(screen as never)));

/** Text content of one node, nested text included. */
const textOf = (n: ReactTestInstance): string =>
  n.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');

/** All the words on screen, joined. */
const words = (tree: ReactTestRenderer) =>
  tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map(textOf)
    .join(' | ');

/** The one control with this label, whether it's a Button or a Pressable. */
const control = (tree: ReactTestRenderer, label: string | RegExp) => {
  const fits = (s: unknown) => typeof s === 'string' && (typeof label === 'string' ? s === label : label.test(s));
  const found = tree.root.findAll(
    (n) =>
      ['Button', 'Pressable', 'Switch', 'View'].includes(n.type as unknown as string) &&
      (fits(n.props.accessibilityLabel) || fits(n.props.label)),
  );
  if (found.length === 0) throw new Error(`Nothing on screen is labelled ${String(label)}`);
  return found[0];
};
const has = (tree: ReactTestRenderer, label: string | RegExp) => {
  try {
    return !!control(tree, label);
  } catch {
    return false;
  }
};
const press = (tree: ReactTestRenderer, label: string | RegExp) => act(() => control(tree, label).props.onPress());

const lastAlert = () => {
  const [title, message, buttons, options] = mockAlert.mock.calls.at(-1) as [string, string, Buttons, unknown];
  return { title, message, buttons, options };
};

const draft = (over: Partial<LeagueDraft> = {}): LeagueDraft => ({
  league_id: 'l1',
  name: 'Iron Circle',
  status: 'drafting',
  is_commissioner: false,
  my_member_id: 'me',
  rounds: 3,
  pick_seconds: 28_800,
  paused: false,
  current_pick: 2,
  total_picks: 6,
  on_clock: 'ana',
  deadline: '2027-01-06T15:30:00Z',
  server_now: '2027-01-06T12:00:00Z',
  teams: [
    { member_id: 'me', team_name: 'Bar None', username: 'rhett', is_me: true, position: 1, autopilot: false, left: false },
    { member_id: 'ana', team_name: 'Squat Goals', username: 'ana', is_me: false, position: 2, autopilot: false, left: false },
  ],
  picks: [{ pick: 1, member_id: 'me', item: 'ex:bench', name: 'Bench Press', auto: false }],
  queue: [],
  ...over,
});
const myTurn = { current_pick: 4, on_clock: 'me' };

const pool: PoolItem[] = [
  { item: 'ex:bench', name: 'Bench Press', type: 'exercise', muscle: 'chest', equipment: 'barbell', sessions: 9 },
  { item: 'ex:row', name: 'Barbell Row', type: 'exercise', muscle: 'back', equipment: 'barbell', sessions: 7 },
  { item: 'ex:curl', name: 'Hammer Curl', type: 'exercise', muscle: 'biceps', equipment: 'dumbbell', sessions: 1 },
  { item: 'act:run', name: 'Run', type: 'activity', muscle: null, equipment: null, sessions: 3 },
];

const member = (id: string, name: string, over: Partial<LeagueMember> = {}): LeagueMember => ({
  member_id: id,
  user_id: `u-${id}`,
  username: id,
  team_name: name,
  is_me: id === 'me',
  is_commissioner: id === 'me',
  status: 'active',
  week_off: null,
  roster: [],
  final_rank: null,
  ...over,
});

const league = (over: Partial<League> = {}): League => ({
  id: 'l1',
  name: 'Iron Circle',
  status: 'active',
  is_commissioner: true,
  my_member_id: 'me',
  join_code: null,
  season_weeks: 6,
  playoff_weeks: 1,
  total_weeks: 7,
  draft_rounds: 3,
  pick_seconds: 28_800,
  start_date: '2027-01-04',
  current_week: 1,
  created_at: '2026-12-28T12:00:00Z',
  finished_at: null,
  server_now: '2027-01-06T12:00:00Z',
  members: [member('me', 'Bar None'), member('ana', 'Squat Goals')],
  invites: [],
  standings: [],
  schedule: [
    {
      week: 1,
      kind: 'regular',
      slot: 1,
      home: 'ana',
      away: 'me',
      home_points: null,
      away_points: null,
      home_result: null,
      away_result: null,
      final: false,
    },
  ],
  cheers: [],
  cheers_left: 2,
  swap_available: true,
  week_off: { week: null, can_take: true, can_undo: false },
  ...over,
});

const goal = (kind: GoalKind, over: Partial<GoalScore> = {}): GoalScore => ({
  kind,
  level: 'steady',
  percent: 75,
  met: false,
  points: 11.3,
  max_points: 20,
  ...over,
});

const week = (): LeagueWeek => ({
  league_id: 'l1',
  week: 1,
  start: '2027-01-04',
  end: '2027-01-10',
  final: false,
  final_at: '2027-01-12T12:00:00Z',
  server_now: '2027-01-06T12:00:00Z',
  teams: [
    {
      member_id: 'me',
      points: 41.3,
      week_off: false,
      left: false,
      goals: [goal('workouts', { target: 4, usual: 4, actual: 3 }), goal('distance', { target: 5000, usual: 5000, actual: 2500 })],
      starters: [{ item: 'ex:bench', name: 'Bench Press', points: 10, bonus: true, actual: 4 }],
    },
    {
      member_id: 'ana',
      points: 38,
      week_off: false,
      left: false,
      goals: [goal('steps', { percent: 100, met: true, points: 23, max_points: 23, level: 'push' })],
      starters: [{ item: 'act:run', name: 'Run', points: 10, bonus: true }],
    },
  ],
});

const option = (kind: GoalKind, over: Partial<GoalOption> = {}): GoalOption => ({
  kind,
  available: true,
  usual: 4,
  min: 4,
  max: 6,
  steady: 4,
  push: 5,
  stretch: 6,
  ...over,
});

const lineup = (over: Partial<LeagueLineup> = {}): LeagueLineup => ({
  league_id: 'l1',
  week: 1,
  start: '2027-01-04',
  end: '2027-01-10',
  locked: false,
  locks_at: '2027-01-08T05:00:00Z',
  server_now: '2027-01-06T12:00:00Z',
  week_off: false,
  source: 'auto',
  goals: [
    { kind: 'workouts', target: 4, level: 'steady', usual: 4 },
    { kind: 'sets', target: 40, level: 'steady', usual: 40 },
    { kind: 'muscles', target: 6, level: 'steady', usual: 6 },
    { kind: 'rest', target: 1, level: 'steady', usual: 1 },
  ],
  starters: ['ex:bench', 'ex:row'],
  options: [
    option('workouts'),
    option('sets', { usual: 40, min: 36, max: 60, steady: 40, push: 44, stretch: 50 }),
    option('muscles', { usual: 6, min: 6, max: 9, steady: 6, push: 7, stretch: 8 }),
    option('cardio', { usual: 60, min: 54, max: 90, steady: 60, push: 66, stretch: 75 }),
    option('distance', { usual: 5000, min: 4500, max: 6500, steady: 5000, push: 5500, stretch: 6250 }),
    option('steps', { available: false, usual: 35_000, min: 31_500, max: 52_500, steady: 35_000, push: 38_500, stretch: 43_750 }),
    option('rest', { usual: 1, min: 1, max: 2, steady: 1, push: null, stretch: null }),
  ],
  roster: [
    { item: 'ex:bench', name: 'Bench Press' },
    { item: 'ex:row', name: 'Barbell Row' },
    { item: 'act:run', name: 'Run' },
    { item: 'ex:curl', name: 'Hammer Curl' },
  ],
  ...over,
});

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  jest.clearAllMocks();
  mockParams = { id: 'l1' };
  mockGuard = { on: false, tried: () => undefined };
  mockHeader = {};
  mockOnline = true;
  mockSaving = false;
  mockLogbook = false;
  mockLaunchedAt = 0;
  mockLeagueError = null;
  mockWeekError = null;
  mockLineupError = null;
  mockDraft = mockAnswer(draft());
  mockPool = pool;
  mockLeague = league();
  mockWeek = week();
  mockLineup = lineup();
  mockDraftActAsync.mockResolvedValue(undefined);
});
afterEach(() => {
  act(() => open?.unmount());
  open = null;
  jest.useRealTimers();
});

describe('the draft room', () => {
  test('someone else is picking: who, how long they have, and that the clock stops overnight', () => {
    const tree = render(DraftScreen);
    const text = words(tree);
    expect(text).toContain('Squat Goals is picking');
    expect(text).toContain('Round 1, pick 2 of 6');
    expect(text).toContain(`They have until ${clock('2027-01-06T15:30:00Z')} today`);
    expect(text).toContain('The clock stops from 11\u00a0PM to 7\u00a0AM, their time.');
    expect(has(tree, 'Draft Barbell Row')).toBe(false);
  });

  test('the slow clock is a time and not a countdown, which would run through a night that doesn’t count', () => {
    // On the clock at 9 PM: two hours before the night, and six after it.
    const from = new Date(2027, 0, 6, 21, 0);
    const until = new Date(2027, 0, 7, 13, 0);
    mockDraft = mockAnswer(
      draft({ ...myTurn, server_now: from.toISOString(), deadline: until.toISOString() }),
    );
    const tree = render(DraftScreen);
    expect(words(tree)).toContain(`Your pick | Pick by ${clock(until)} tomorrow`);
    expect(words(tree)).not.toMatch(/\dh/);
    press(tree, 'Draft Barbell Row');
    const inSheet = tree.root.findAll((n) => (n.type as unknown) === 'Modal')[0];
    expect(textOf(inSheet)).toContain(`Pick by ${clock(until)} tomorrow`);
    // The server has picked by then, so it's asked once.
    for (let hour = 0; hour < 16; hour += 1) act(() => jest.advanceTimersByTime(3_600_000));
    act(() => jest.advanceTimersByTime(60_000));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
    expect(words(tree)).toContain('Time is up');
  });

  test('the clock counts down by itself, from the server’s time and not the phone’s', () => {
    mockDraft = mockAnswer(draft({ pick_seconds: 60, server_now: '2030-01-01T00:00:00Z', deadline: '2030-01-01T00:00:45Z' }));
    const tree = render(DraftScreen);
    expect(words(tree)).toContain('0:45');
    act(() => jest.advanceTimersByTime(5000));
    expect(words(tree)).toContain('0:40');
    expect(mockRefetch).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(41_000));
    expect(words(tree)).toContain('Time is up');
    // Asked once, for the pick the server has just made.
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  test('buzzes when your turn comes, and not for a turn that was already yours', () => {
    const tree = render(DraftScreen);
    expect(mockVibrate).not.toHaveBeenCalled();
    mockDraft = mockAnswer(draft(myTurn));
    again(tree, DraftScreen);
    expect(mockVibrate).toHaveBeenCalledTimes(1);
    expect(words(tree)).toContain('Your pick');
    act(() => tree.unmount());

    mockVibrate.mockClear();
    render(DraftScreen);
    expect(mockVibrate).not.toHaveBeenCalled();
  });

  test('taken exercises are gone, what you do most comes first', () => {
    const rows = render(DraftScreen)
      .root.findAll((n) => (n.type as unknown) === 'Row')
      .map((n) => n.findAll((x) => (x.type as unknown) === 'Text')[0])
      .map(textOf);
    expect(rows).toEqual(['Barbell Row', 'Run', 'Hammer Curl']);
  });

  test('drafting asks first, then sends the pick', () => {
    mockDraft = mockAnswer(draft(myTurn));
    const tree = render(DraftScreen);
    press(tree, 'Draft Barbell Row');
    expect(mockDraftAct).not.toHaveBeenCalled();
    expect(words(tree)).toContain('Draft Barbell Row?');
    const inSheet = tree.root.findAll((n) => (n.type as unknown) === 'Modal')[0];
    act(() => inSheet.find((n) => (n.type as unknown) === 'Button' && n.props.label === 'Draft').props.onPress());
    expect(mockDraftAct).toHaveBeenCalledWith({ type: 'pick', item: 'ex:row' }, expect.anything());
  });

  test('someone takes it, or the clock runs out, while you’re choosing', () => {
    mockDraft = mockAnswer(draft(myTurn));
    const tree = render(DraftScreen);
    press(tree, 'Draft Barbell Row');
    const picks = draft().picks;
    mockDraft = mockAnswer(
      draft({ current_pick: 5, on_clock: 'ana', picks: [...picks, { pick: 4, member_id: 'me', item: 'ex:curl', name: 'Hammer Curl', auto: true }] }),
    );
    again(tree, DraftScreen);
    expect(words(tree)).toContain("It isn't your turn any more.");
    expect(words(tree)).toContain('Picked for you: Hammer Curl.');

    mockDraft = mockAnswer(
      draft({ ...myTurn, picks: [...picks, { pick: 2, member_id: 'ana', item: 'ex:row', name: 'Barbell Row', auto: false }] }),
    );
    again(tree, DraftScreen);
    expect(words(tree)).toContain('Squat Goals already drafted it. Pick something else.');
  });

  test('quick taps on two stars queue both, one save at a time', async () => {
    let finish: () => void = () => undefined;
    mockDraftActAsync.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    const tree = render(DraftScreen);
    press(tree, 'Add Barbell Row to your queue');
    press(tree, 'Add Run to your queue');
    expect(mockDraftActAsync).toHaveBeenCalledTimes(1);
    expect(has(tree, 'Queue (2)')).toBe(true);
    await act(async () => finish());
    expect(mockDraftActAsync).toHaveBeenLastCalledWith({ type: 'queue', items: ['ex:row', 'act:run'] });
  });

  test('a queue that didn’t save says so and goes back', async () => {
    mockDraftActAsync.mockRejectedValueOnce({ code: 'P0001', message: 'The draft is over.' });
    const tree = render(DraftScreen);
    await act(async () => control(tree, 'Add Barbell Row to your queue').props.onPress());
    expect(lastAlert()).toMatchObject({ title: "Your queue didn't save", message: 'The draft is over.' });
    expect(has(tree, 'Add Barbell Row to your queue')).toBe(true);
  });

  test('the queue moves up and down', async () => {
    mockDraft = mockAnswer(draft({ queue: [{ item: 'ex:row', name: 'Barbell Row' }, { item: 'act:run', name: 'Run' }] }));
    const tree = render(DraftScreen);
    press(tree, 'Queue (2)');
    expect(control(tree, 'Move Barbell Row up').props.disabled).toBe(true);
    await act(async () => control(tree, 'Move Run up').props.onPress());
    expect(mockDraftActAsync).toHaveBeenCalledWith({ type: 'queue', items: ['act:run', 'ex:row'] });
  });

  test('autopilot on your own turn asks first, since it picks at once', () => {
    mockDraft = mockAnswer(draft(myTurn));
    const tree = render(DraftScreen);
    press(tree, 'Queue');
    act(() => control(tree, 'Autopilot').props.onValueChange(true));
    expect(mockDraftAct).not.toHaveBeenCalled();
    act(() => lastAlert().buttons.find((b) => b.text === 'Turn on')!.onPress!());
    expect(mockDraftAct).toHaveBeenCalledWith({ type: 'autopilot', on: true }, expect.anything());
  });

  test('the commissioner’s menu fits Android’s three buttons and can be dismissed', () => {
    mockDraft = mockAnswer(draft({ is_commissioner: true }));
    render(DraftScreen);
    const menu = mockHeader.headerRight!() as { props: { onPress: () => void } };
    act(() => menu.props.onPress());
    expect(lastAlert().buttons.map((b) => b.text)).toEqual(['Cancel', 'Pick for Squat Goals', 'Pause draft']);
    expect(lastAlert().options).toEqual({ cancelable: true });
    act(() => lastAlert().buttons[1].onPress!());
    // Asked again before it picks for someone.
    expect(mockDraftAct).not.toHaveBeenCalled();
    act(() => lastAlert().buttons.at(-1)!.onPress!());
    expect(mockDraftAct).toHaveBeenCalledWith({ type: 'pick-for', memberId: 'ana', pick: 2 }, expect.anything());
  });

  test('picking for someone names the pick the question was about, even once they’ve made it', () => {
    mockDraft = mockAnswer(draft({ is_commissioner: true }));
    const tree = render(DraftScreen);
    act(() => (mockHeader.headerRight!() as { props: { onPress: () => void } }).props.onPress());
    act(() => lastAlert().buttons[1].onPress!());
    // They pick while the question is up, and the next one is theirs too.
    mockDraft = mockAnswer(draft({ is_commissioner: true, current_pick: 3 }));
    again(tree, DraftScreen);
    act(() => lastAlert().buttons.at(-1)!.onPress!());
    expect(mockDraftAct).toHaveBeenCalledWith({ type: 'pick-for', memberId: 'ana', pick: 2 }, expect.anything());
  });

  test('a paused draft says so, and only the commissioner can resume it', () => {
    mockDraft = mockAnswer(draft({ ...myTurn, paused: true, deadline: null }));
    const tree = render(DraftScreen);
    expect(words(tree)).toContain('Draft paused');
    expect(has(tree, 'Draft Barbell Row')).toBe(false);
    expect(has(tree, 'Resume draft')).toBe(false);
    mockDraft = mockAnswer(draft({ ...myTurn, paused: true, deadline: null, is_commissioner: true }));
    again(tree, DraftScreen);
    press(tree, 'Resume draft');
    expect(mockDraftAct).toHaveBeenCalledWith({ type: 'pause', paused: false }, expect.anything());
  });

  test('a nudge goes through the share sheet, and never for someone hidden from you', () => {
    const tree = render(DraftScreen);
    press(tree, "Text Squat Goals that it's their pick");
    expect(mockShare.mock.calls[0][0].message).toContain("It's your pick in our Iron Circle draft.");
    const teams = draft().teams.map((t) => (t.is_me ? t : { ...t, username: null }));
    mockDraft = mockAnswer(draft({ teams }));
    again(tree, DraftScreen);
    expect(has(tree, /^Text /)).toBe(false);
  });

  test('offline keeps the last known draft and says when it’s from', () => {
    mockOnline = false;
    const text = words(render(DraftScreen));
    expect(text).toContain("You're offline. This is the draft as of");
    expect(text).toContain('Squat Goals is picking');
  });

  test('offline since yesterday says the day too', () => {
    mockOnline = false;
    const seen = new Date(2027, 0, 5, 15, 12).getTime();
    mockDraft = mockAnswer(draft(), { dataUpdatedAt: seen });
    expect(words(render(DraftScreen))).toContain(`This is the draft as of ${clock(seen)} yesterday.`);
  });

  test('a draft kept from the last time the app was open offers nothing to press until the server answers', () => {
    mockLaunchedAt = NOW;
    mockDraft = mockAnswer(draft({ ...myTurn, is_commissioner: true }), { dataUpdatedAt: NOW - 3 * 86_400_000 });
    const tree = render(DraftScreen);
    expect(words(tree)).toContain('Checking whose pick it is.');
    expect(words(tree)).not.toContain('Your pick');
    expect(words(tree)).not.toContain('On the clock');
    // The picks made by then still stand.
    expect(words(tree)).toContain('Bench Press');
    expect(has(tree, /^Draft /)).toBe(false);
    expect(mockHeader.headerRight).toBeUndefined();

    mockDraft = mockAnswer(draft(myTurn));
    again(tree, DraftScreen);
    expect(words(tree)).toContain('Your pick');
    expect(has(tree, 'Draft Barbell Row')).toBe(true);
    // It was already yours, so there's no turn to announce.
    expect(mockVibrate).not.toHaveBeenCalled();
  });

  test('removed from the league, or it was deleted: says so, and leads out', () => {
    const tree = render(DraftScreen);
    expect(words(tree)).toContain('Squat Goals is picking');
    mockDraft = mockAnswer(draft(), { isError: true, error: REMOVED });
    again(tree, DraftScreen);
    expect(words(tree)).toContain("You're not in this league anymore.");
    expect(words(tree)).not.toContain('is picking');
    expect(has(tree, 'Try again')).toBe(false);
    expect(mockHeader.headerRight).toBeUndefined();
    press(tree, 'Back to Friends');
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/(tabs)/friends');
  });

  test('the end: your team, and the first lineup in place of the draft', () => {
    mockDraft = mockAnswer(draft({ status: 'active', current_pick: null, on_clock: null, deadline: null }));
    mockLeague = league({ current_week: 0 });
    const tree = render(DraftScreen);
    expect(words(tree)).toContain('The draft is done');
    expect(words(tree)).toContain('Bench Press');
    expect(mockHeader.headerRight).toBeUndefined();
    press(tree, 'Set your lineup');
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/leagues/[id]/lineup', params: { id: 'l1', week: '1' } });
  });
});

describe('the lineup', () => {
  const save = (tree: ReactTestRenderer) =>
    tree.root.findAll((n) => (n.type as unknown) === 'Button').find((n) => /lineup$|^Saved$/.test(n.props.label))!;

  test('one the server made: says so, and can be kept as it is', () => {
    const tree = render(LineupScreen);
    expect(words(tree)).toContain('Picked for you from your training.');
    expect(words(tree)).toContain('Most you can score: 100');
    expect(save(tree).props).toMatchObject({ label: 'Keep this lineup', disabled: false });
    expect(mockGuard.on).toBe(false);
  });

  test('your own, untouched, has nothing to save', () => {
    mockLineup = lineup({ source: 'set' });
    expect(save(render(LineupScreen)).props).toMatchObject({ label: 'Saved', disabled: true });
  });

  test('choosing a harder level moves the points, and leaving asks first', () => {
    const tree = render(LineupScreen);
    press(tree, /^Goal 1: Workout days/);
    press(tree, 'Stretch: Train on 6 days, up to 26 points');
    expect(words(tree)).toContain('Most you can score: 106');
    expect(mockGuard.on).toBe(true);
    act(() => mockGuard.tried({ data: { action: 'pop' } }));
    expect(mockDispatch).not.toHaveBeenCalled();
    act(() => lastAlert().buttons.find((b) => b.text === 'Leave')!.onPress!());
    expect(mockDispatch).toHaveBeenCalledWith('pop');
  });

  test('the stepper updates the level as it goes', () => {
    const tree = render(LineupScreen);
    press(tree, /^Goal 1: Workout days/);
    expect(control(tree, 'Less').props.disabled).toBe(true);
    press(tree, 'More');
    expect(control(tree, 'Target').props.accessibilityValue.text).toBe('Train on 5 days. Stretch · up to 26 points');
  });

  test('small numbers have no Push, and the sheet says why', () => {
    const with2 = (more: Partial<ReturnType<typeof option>>) =>
      lineup({
        options: lineup().options.map((o) =>
          o.kind === 'workouts' ? option('workouts', { usual: 2, min: 2, max: 3, steady: 2, push: null, stretch: 3, ...more }) : o,
        ),
      });
    mockLineup = with2({});
    let tree = render(LineupScreen);
    press(tree, /^Goal 1: Workout days/);
    expect(control(tree, 'Push: One step up is already Stretch').props.disabled).toBe(true);

    mockLineup = with2({ usual: 6, min: 6, max: 6, steady: 6, stretch: null });
    tree = render(LineupScreen);
    press(tree, /^Goal 1: Workout days/);
    expect(control(tree, 'Push: More than this week allows').props.disabled).toBe(true);
  });

  test('kinds: distance in your unit, steps off with where to turn them on, used ones off', () => {
    const tree = render(LineupScreen);
    press(tree, /^Goal 1: Workout days/);
    press(tree, 'Choose a different goal');
    expect(control(tree, /^Distance run/).props.accessibilityLabel).toContain('Your usual: 5 km a week');
    expect(control(tree, /^Steps/).props.disabled).toBe(true);
    expect(control(tree, /^Steps/).props.accessibilityLabel).toContain('turn on "Share daily steps" on the Profile tab.');
    expect(control(tree, /^Working sets/).props.accessibilityLabel).toContain('Already one of your goals.');
    press(tree, /^Distance run/);
    expect(has(tree, /^Goal 1: Distance run. Run 5 km/)).toBe(true);
  });

  test('three starters at most', () => {
    const tree = render(LineupScreen);
    expect(words(tree)).toContain('You can choose 1 more starter.');
    press(tree, 'Run');
    expect(words(tree)).toContain('Most you can score: 110');
    expect(control(tree, 'Hammer Curl').props.disabled).toBe(true);
    expect(control(tree, 'Run').props.accessibilityState).toEqual({ checked: true, disabled: false });
  });

  test('a goal left alone still saves once your usual has moved, at the level it was set at', () => {
    // Set when the usual was 40 sets. A workout that arrived late has taken it to 60, so 40 is under this week's least.
    mockLineup = lineup({
      source: 'set',
      goals: [
        { kind: 'workouts', target: 4, level: 'steady', usual: 4 },
        { kind: 'sets', target: 44, level: 'push', usual: 40 },
        { kind: 'muscles', target: 6, level: 'steady', usual: 6 },
        { kind: 'rest', target: 1, level: 'steady', usual: 1 },
      ],
      options: lineup().options.map((o) =>
        o.kind === 'sets' ? option('sets', { usual: 60, min: 54, max: 90, steady: 60, push: 66, stretch: 75 }) : o,
      ),
    });
    const tree = render(LineupScreen);
    expect(words(tree)).toContain('Push · up to 23 points');
    expect(words(tree)).not.toContain('too low');
    press(tree, 'Run');
    expect(words(tree)).toContain('Most you can score: 113');
    expect(save(tree).props).toMatchObject({ label: 'Save lineup', disabled: false });
    // The sheet agrees with the card, until the target is moved: then it's this week's limits.
    press(tree, /^Goal 2: Working sets/);
    expect(words(tree)).toContain('Your usual: 40 sets a week');
    expect(control(tree, 'Target').props.accessibilityValue.text).toBe('Do 44 working sets. Push · up to 23 points');
    press(tree, 'More');
    expect(control(tree, 'Target').props.accessibilityValue.text).toBe('Do 54 working sets. Steady · up to 20 points');
    expect(words(tree)).toContain('Your usual: 60 sets a week');
  });

  test('a level is only chosen while the target is exactly its amount', () => {
    const picked = (tree: ReactTestRenderer) =>
      tree.root
        .findAll((n) => (n.type as unknown) === 'Pressable' && n.props.accessibilityRole === 'radio')
        .filter((n) => n.props.accessibilityState.checked)
        .map((n) => n.props.accessibilityLabel.split(':')[0]);
    const tree = render(LineupScreen);
    press(tree, /^Goal 2: Working sets/);
    press(tree, /^Push: /);
    expect(picked(tree)).toEqual(['Push']);
    press(tree, 'More');
    expect(picked(tree)).toEqual([]);
    press(tree, 'Less');
    expect(picked(tree)).toEqual(['Push']);
  });

  test('a starter that has left your team isn’t counted or sent', () => {
    mockLineup = lineup({ source: 'set', starters: ['ex:gone', 'ex:bench', 'ex:row'] });
    const tree = render(LineupScreen);
    expect(words(tree)).toContain('You can choose 1 more starter.');
    // The server still has it, so there's something to save.
    expect(save(tree).props).toMatchObject({ label: 'Keep this lineup', disabled: false });
    press(tree, 'Run');
    // Swapped away on another phone while this was being changed.
    mockLineup = lineup({ source: 'set', starters: ['ex:bench', 'act:run'], roster: lineup().roster.slice(0, 1) });
    again(tree, LineupScreen);
    act(() => save(tree).props.onPress());
    expect(mockSave.mock.calls[0][0].starters).toEqual(['ex:bench']);
  });

  test('missing goals: Save is off and says why', () => {
    mockLineup = lineup({ goals: lineup().goals.slice(0, 3) });
    const tree = render(LineupScreen);
    expect(save(tree).props.disabled).toBe(true);
    expect(words(tree)).toContain('Pick 4 goals.');
    // An empty place opens on the list of kinds.
    press(tree, 'Goal 4: Choose a goal');
    expect(has(tree, /^Cardio minutes/)).toBe(true);
  });

  /** The guard lets this through by itself: turning it off as the screen goes crashes Android. */
  const letsGo = () => {
    expect(mockGuard.on).toBe(true);
    act(() => mockGuard.tried({ data: { action: 'back' } }));
    expect(mockAlert).not.toHaveBeenCalled();
    expect(mockDispatch.mock.calls).toEqual([['back']]);
  };

  test('saving lets the screen go without asking', () => {
    const tree = render(LineupScreen);
    press(tree, 'Run');
    act(() => save(tree).props.onPress());
    const [input, settle] = mockSave.mock.calls[0] as [{ goals: unknown[]; starters: string[] }, Settle];
    expect(input.starters).toEqual(['ex:bench', 'ex:row', 'act:run']);
    expect(input.goals[0]).toEqual({ kind: 'workouts', target: 4 });
    act(() => settle.onSuccess!());
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    letsGo();
  });

  test('a refusal is said in the server’s words and keeps what was chosen', () => {
    const tree = render(LineupScreen);
    press(tree, 'Run');
    act(() => save(tree).props.onPress());
    const [, settle] = mockSave.mock.calls[0] as [unknown, Settle];
    act(() => settle.onError!({ code: 'P0001', message: 'This lineup is locked.' }));
    expect(lastAlert()).toMatchObject({ title: "Your lineup didn't save", message: 'This lineup is locked.' });
    expect(mockRefetch).toHaveBeenCalled();
    expect(mockGuard.on).toBe(true);
  });

  test('back while it’s saving waits for the answer, and never says the changes are lost', () => {
    const tree = render(LineupScreen);
    press(tree, 'Run');
    act(() => save(tree).props.onPress());
    mockSaving = true;
    again(tree, LineupScreen);
    expect(mockGuard.on).toBe(true);
    act(() => mockGuard.tried({ data: { action: 'pop' } }));
    expect(mockAlert).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
    act(() => (mockSave.mock.calls[0][1] as Settle).onSuccess!());
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    letsGo();
  });

  test('left open past the lock: it locks on time by the server’s clock, says so and asks the server', () => {
    // The phone is five hours behind the server, and the lock is 90 seconds off.
    mockLineup = lineup({ server_now: '2027-01-06T17:00:00Z', locks_at: '2027-01-06T17:01:30Z' });
    const tree = render(LineupScreen);
    press(tree, 'Run');
    act(() => jest.advanceTimersByTime(89_000));
    expect(save(tree).props.label).toBe('Save lineup');
    expect(mockRefetch).not.toHaveBeenCalled();

    act(() => jest.advanceTimersByTime(1000));
    expect(words(tree)).toContain("This lineup has locked, and your last changes weren't saved.");
    expect(has(tree, /^Goal 1/)).toBe(false);
    expect(has(tree, 'Save lineup')).toBe(false);
    // Nothing left to lose by going back.
    expect(mockGuard.on).toBe(false);
    // The lineup and the league, once.
    expect(mockRefetch).toHaveBeenCalledTimes(2);

    mockLineup = lineup({ locked: true, server_now: '2027-01-06T17:01:31Z', locks_at: '2027-01-06T17:01:30Z' });
    again(tree, LineupScreen);
    expect(words(tree)).toContain('41.3 | points so far');
    expect(words(tree)).toContain('has locked');
    expect(mockRefetch).toHaveBeenCalledTimes(2);
  });

  test('locked: next week’s can be set, up to the last week', () => {
    mockLineup = lineup({ locked: true, source: 'set' });
    const tree = render(LineupScreen);
    press(tree, "Set next week's lineup");
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/leagues/[id]/lineup', params: { id: 'l1', week: '2' } });
    act(() => tree.unmount());

    mockLeague = league({ current_week: 7 });
    mockLineup = lineup({ week: 7, locked: true, source: 'set' });
    expect(has(render(LineupScreen), "Set next week's lineup")).toBe(false);
    act(() => open?.unmount());

    // One from weeks ago isn't followed by one that can be set.
    mockLeague = league({ current_week: 3 });
    mockLineup = lineup({ week: 1, locked: true, source: 'set' });
    expect(has(render(LineupScreen), "Set next week's lineup")).toBe(false);
  });

  test('refused: out of the league leads out, and a week that can’t be set yet leads back to it', () => {
    mockLeagueError = REMOVED;
    mockLogbook = true;
    const tree = render(LineupScreen);
    expect(words(tree)).toContain("You're not in this league anymore.");
    expect(has(tree, /^Goal 1/)).toBe(false);
    // The Friends tab is hidden, so not there.
    press(tree, 'Back to Profile');
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/(tabs)/profile');

    mockLeagueError = null;
    mockLineupError = { code: 'P0001', message: 'You can set that lineup once the week before it starts.' };
    again(tree, LineupScreen);
    expect(words(tree)).toContain('You can set that lineup once the week before it starts.');
    press(tree, 'Back to the league');
    expect(mockRouter.dismissTo).toHaveBeenLastCalledWith({ pathname: '/leagues/[id]', params: { id: 'l1' } });
  });

  test('locked: how it’s going, and nothing to change', () => {
    mockLineup = lineup({ locked: true, source: 'set' });
    const tree = render(LineupScreen);
    const text = words(tree);
    expect(text).toContain('Locked');
    expect(text).toContain('41.3 | points so far');
    expect(text).toContain('3 of 4 days');
    expect(text).toContain('2.5 of 5 km');
    expect(has(tree, /^Goal 1/)).toBe(false);
    // It was locked when it opened, so there's no news about that.
    expect(text).not.toContain('has locked');
    expect(tree.root.findAll((n) => (n.type as unknown) === 'Button').map((n) => n.props.label)).toEqual([
      "Set next week's lineup",
    ]);
  });

  test('a week off says so', () => {
    mockLineup = lineup({ week_off: true });
    const tree = render(LineupScreen);
    expect(words(tree)).toContain('This is your week off');
    expect(has(tree, /^Goal 1/)).toBe(false);
  });
});

describe('the matchup', () => {
  test('percentages for both, and the numbers behind them only for you', () => {
    const tree = render(MatchupScreen);
    const text = words(tree);
    expect(text).toContain("You're ahead by 3.3");
    expect(text).toContain('Scores are final Tuesday');
    expect(text).toContain('3 of 4 days');
    expect(text).toContain('Record');
    expect(text).toContain('Second day');
    const theirs = control(tree, 'Steps, Push, met, 23 of 23 points');
    expect(theirs.props.accessibilityRole).toBe('progressbar');
    expect(theirs.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 100, text: '100%' });
  });

  test('a cheer: how many are left, and one tap sends it', () => {
    mockLeague = league({
      cheers: [
        { id: 'c1', week: 1, from: 'ana', to: 'me', phrase: 'bring_it', created_at: '2027-01-05T12:00:00Z' },
        { id: 'c2', week: 1, from: 'ana', to: 'someone', phrase: 'respect', created_at: '2027-01-05T12:00:00Z' },
      ],
    });
    const tree = render(MatchupScreen);
    expect(words(tree)).toContain('Bring it on');
    expect(words(tree)).not.toContain('Respect');
    press(tree, 'Send Squat Goals a cheer, 2 left this week');
    expect(words(tree)).toContain('You have 2 left this week.');
    press(tree, 'Send: Nice work');
    expect(mockLeagueAct).toHaveBeenCalledWith({ type: 'cheer', toMemberId: 'ana', phrase: 'nice_work' }, expect.anything());
  });

  test('none left turns the button off; a hidden member has no button', () => {
    mockLeague = league({ cheers_left: 0 });
    const tree = render(MatchupScreen);
    expect(control(tree, 'Send Squat Goals a cheer, 0 left this week').props.disabled).toBe(true);
    expect(words(tree)).toContain("You've sent all 3 for this week.");
    mockLeague = league({ members: [member('me', 'Bar None'), member('ana', 'Squat Goals', { username: null, user_id: null })] });
    again(tree, MatchupScreen);
    expect(has(tree, /^Send Squat Goals a cheer/)).toBe(false);
  });

  test('out of the league: says so in place of what was saved, and leads out', () => {
    mockLeagueError = REMOVED;
    const tree = render(MatchupScreen);
    expect(words(tree)).toContain("You're not in this league anymore.");
    expect(words(tree)).not.toContain("You're ahead by");
    press(tree, 'Back to Friends');
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/(tabs)/friends');
  });

  test('against the league average', () => {
    const game = league().schedule[0];
    mockLeague = league({ schedule: [{ ...game, home: 'me', away: null }] });
    const text = words(render(MatchupScreen));
    expect(text).toContain('League average');
    expect(text).toContain("You play the league average, which is the average of the other teams' points this week.");
  });

  test('an opponent who took the week off, or left', () => {
    const [mine, theirs] = week().teams;
    mockWeek = { ...week(), teams: [mine, { ...theirs, week_off: true, goals: [], starters: [] }] };
    expect(words(render(MatchupScreen))).toContain('Squat Goals took this week off. You play the league average');
    act(() => open?.unmount());

    mockWeek = { ...week(), teams: [mine, { ...theirs, left: true, goals: [], starters: [] }] };
    mockLeague = league({
      members: [member('me', 'Bar None'), member('ana', 'Former member', { status: 'left', username: null, user_id: null })],
    });
    const tree = render(MatchupScreen);
    expect(words(tree)).toContain('Former member left the league. You play the league average');
    expect(has(tree, /cheer/)).toBe(false);
  });

  test('a week that hasn’t started asks for no points', () => {
    mockLeague = league({ current_week: 0 });
    const text = words(render(MatchupScreen));
    expect(text).toContain('Not started');
    expect(text).toContain('once the week starts');
  });

  test('a playoff game that isn’t set yet', () => {
    mockParams = { id: 'l1', week: '7' };
    expect(words(render(MatchupScreen))).toContain("This playoff game isn't set yet.");
  });
});
