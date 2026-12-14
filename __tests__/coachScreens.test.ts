/**
 * The AI coach's cards and consent screen, rendered in each state: the age
 * question must be answered before the coach turns on, Today shows the right
 * way in, and the workout note hides when there's nothing to say.
 */
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockTurnOn = jest.fn();
const mockPush = jest.fn();
const mockReady = { ready: false, locked: false, consented: false, loading: false };
let mockCheckIn: { data?: string; isLoading: boolean } = { isLoading: false };
let mockNote: { data?: string; error: unknown; isError: boolean; isFetching: boolean } = {
  error: null,
  isError: false,
  isFetching: false,
};
let mockSaved: { data: { id: string; reported_at: string | null; content?: string } | null | undefined } = { data: undefined };
let mockFree: { data?: boolean } = { data: undefined };
const mockFreeNoteArgs = jest.fn();
const mockSavedArgs = jest.fn();
const mockReport = jest.fn();

const mockAlert = jest.fn();
const mockOpenURL = jest.fn(async (_url: string) => undefined);
const mockPlatform = { OS: 'ios' };
jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: mockAlert },
  Linking: { openURL: (url: string) => mockOpenURL(url) },
  Platform: mockPlatform,
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: <T>(s: T) => s },
  Text: 'Text',
  View: 'View',
}));
jest.mock('@expo/vector-icons/Ionicons', () => {
  const Icon = () => null;
  Icon.glyphMap = {};
  return Icon;
});
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));
jest.mock('@/components/Button', () => ({ Button: 'Button' }));
jest.mock('@/components/Card', () => ({ Card: 'Card' }));
jest.mock('@/components/ProUpsell', () => ({ ProUpsell: 'ProUpsell' }));
jest.mock('@/data/coach', () => {
  class CoachError extends Error {
    constructor(
      message: string,
      readonly reason: string | null = null,
    ) {
      super(message);
    }
  }
  return {
    CoachError,
    LOCAL_PREFIX: 'local-',
    UNSAVED_PREFIX: 'unsaved-',
    useTurnOnCoach: () => ({ turnOn: mockTurnOn, isPending: false }),
    useCoachReady: () => mockReady,
    useWeeklyCheckIn: () => mockCheckIn,
    useWorkoutNote: () => mockNote,
    useFreeCoachNote: () => mockFree,
    useFreeWorkoutNote: (workoutId: string, enabled: boolean) => {
      mockFreeNoteArgs(workoutId, enabled);
      return mockNote;
    },
    useReviewWeek: () => '2026-11-23',
    useSavedCoachMessage: (target: unknown, enabled: boolean) => {
      mockSavedArgs(target, enabled);
      return mockSaved;
    },
    useReportCoachAnswer: () => ({ mutate: mockReport, isPending: false }),
  };
});
jest.mock('@/theme/colors', () => ({ colors: {} }));
jest.mock('@/theme/typography', () => ({ radius: {}, spacing: {}, text: {} }));

// eslint-disable-next-line @typescript-eslint/no-require-imports -- after the mocks above
const { CoachConsent } = require('@/components/coach/CoachParts') as typeof import('@/components/coach/CoachParts');
// eslint-disable-next-line @typescript-eslint/no-require-imports -- after the mocks above
const { CoachHeaderButton, TodayCoach, WeeklyCheckIn, WorkoutCoachNote } = require('@/components/coach/CoachCards') as typeof import('@/components/coach/CoachCards');
// eslint-disable-next-line @typescript-eslint/no-require-imports -- after the mocks above
const { CoachError } = require('@/data/coach') as { CoachError: new (m: string, r: string) => Error };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(element: ReturnType<typeof createElement>): ReactTestRenderer {
  let tree: ReactTestRenderer;
  act(() => {
    tree = create(element);
  });
  return tree!;
}

/** All the text on screen, joined. */
const words = (tree: ReactTestRenderer) =>
  tree.root
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => [n.props.children].flat().join(''))
    .join(' | ');

const button = (tree: ReactTestRenderer, label: string) =>
  tree.root.find((n) => (n.type as unknown) === 'Button' && n.props.label === label);

beforeEach(() => {
  mockTurnOn.mockReset();
  mockPush.mockReset();
  Object.assign(mockReady, { ready: false, locked: false, consented: false, loading: false });
  mockCheckIn = { isLoading: false };
  mockNote = { error: null, isError: false, isFetching: false };
  mockSaved = { data: undefined };
  mockFree = { data: undefined };
  mockFreeNoteArgs.mockReset();
  mockSavedArgs.mockReset();
  mockReport.mockReset();
  mockAlert.mockReset();
  mockOpenURL.mockClear();
  mockPlatform.OS = 'ios';
});

/** Presses Report, then picks a reason from the question it asks. */
function reportWith(tree: ReactTestRenderer, label: string, reason: string) {
  act(() => tree.root.findByProps({ accessibilityLabel: label }).props.onPress());
  const [, , buttons] = mockAlert.mock.calls.at(-1) as [string, string, { text: string; onPress?: () => void }[]];
  act(() => buttons.find((b) => b.text === reason)!.onPress!());
}

describe('consent', () => {
  test('names Anthropic and what the coach reads', () => {
    const text = words(render(createElement(CoachConsent)));
    expect(text).toContain('Anthropic');
    expect(text).toContain('Your workouts and sets, last 8 weeks');
    expect(text).toContain('Never your email, your friends’ data or your Apple Health steps.');
    expect(text).toContain('isn’t medical advice');
  });

  test('says it reads your best lifts ever and the names you type, as the outside review asked', () => {
    const text = words(render(createElement(CoachConsent)));
    expect(text).toContain('Your best lift ever on each exercise, and its date');
    expect(text).toContain('Names you give workouts, exercises and activities go as you typed them.');
  });

  test('crisis contacts are a tap away before the coach is even on', () => {
    const tree = render(createElement(CoachConsent));
    act(() => tree.root.findByProps({ accessibilityLabel: 'Need to talk to someone now? Crisis contacts' }).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/crisis-support');
  });

  test('on Android, which has no Apple Health, it says steps', () => {
    mockPlatform.OS = 'android';
    const text = words(render(createElement(CoachConsent)));
    expect(text).toContain('Never your email, your friends’ data or your steps.');
    expect(text).not.toContain('Apple Health');
  });

  test('can’t turn on until the age question is answered', () => {
    const tree = render(createElement(CoachConsent));
    expect(button(tree, 'Turn on coach').props.disabled).toBe(true);
    act(() => button(tree, 'Turn on coach').props.onPress());
    expect(mockTurnOn).not.toHaveBeenCalled();

    const under18 = tree.root.find((n) => (n.type as unknown) === 'Pressable' && n.props.accessibilityRole === 'radio' && words({ root: n } as never).includes('under 18'));
    act(() => under18.props.onPress());
    expect(words(tree)).toContain('won’t set weight-loss or calorie-cutting goals');
    // California SB 243's notice for minors (store/LEGAL_1.7_DRAFT.md).
    expect(words(tree)).toContain('AI chatbots may not be right for everyone under 18');
    expect(button(tree, 'Turn on coach').props.disabled).toBe(false);
    expect(button(tree, 'Turn on coach').props.accessibilityLabel).toBe('Turn on coach');
    act(() => button(tree, 'Turn on coach').props.onPress());
    expect(mockTurnOn).toHaveBeenCalledWith(false, expect.anything());
  });
});

describe('Today', () => {
  test('without Pro: a way in that says it needs Pro', () => {
    Object.assign(mockReady, { locked: true });
    const tree = render(createElement(TodayCoach));
    expect(words(tree)).toContain('Ask your coach');
    expect(words(tree)).toContain('with Pro');
  });

  test('coach off: a way in to turn it on', () => {
    const tree = render(createElement(TodayCoach));
    expect(words(tree)).toContain('Advice from your own training');
    act(() => tree.root.findAllByProps({ accessibilityRole: 'button' })[0].props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/coach');
  });

  test('coach on: one row with this week’s focus, leading to the chat', () => {
    Object.assign(mockReady, { ready: true, consented: true });
    mockCheckIn = { data: 'Strong week: 4 workouts.\nFocus: Add one pull day.', isLoading: false };
    const tree = render(createElement(TodayCoach));
    const text = words(tree);
    expect(text).toContain('Your week');
    expect(text).toContain('Focus: Add one pull day.');
    // The rest of the check-in is in the chat, so Today stays short.
    expect(text).not.toContain('Strong week');
    expect(tree.root.findAll((n) => (n.type as unknown) === 'Text' && n.props.numberOfLines === 1)).toHaveLength(1);
    act(() => tree.root.findAllByProps({ accessibilityRole: 'button' })[0].props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/coach');
  });

  test('coach on, no focus line: the summary instead', () => {
    Object.assign(mockReady, { ready: true, consented: true });
    mockCheckIn = { data: 'Strong week: 4 workouts.', isLoading: false };
    expect(words(render(createElement(TodayCoach)))).toContain('Strong week: 4 workouts.');
  });

  test('while it’s being written', () => {
    Object.assign(mockReady, { ready: true, consented: true });
    mockCheckIn = { isLoading: true };
    expect(words(render(createElement(TodayCoach)))).toContain('Looking at last week…');
  });
});

describe('the check-in in the chat', () => {
  test('the week and the focus, and Talk it through fills the box', () => {
    mockCheckIn = { data: 'Strong week: 4 workouts.\nFocus: Add one pull day.', isLoading: false };
    const onAsk = jest.fn();
    const tree = render(createElement(WeeklyCheckIn, { onAsk }));
    const text = words(tree);
    expect(text).toContain('Your week');
    expect(text).toContain('Strong week: 4 workouts.');
    expect(text).toContain('FOCUS THIS WEEK');
    expect(text).toContain('Add one pull day.');
    act(() => tree.root.findAllByProps({ accessibilityRole: 'button' })[0].props.onPress());
    expect(onAsk).toHaveBeenCalledWith('About my focus this week: Add one pull day.');
  });

  test('while it’s being written', () => {
    mockCheckIn = { isLoading: true };
    expect(words(render(createElement(WeeklyCheckIn, { onAsk: jest.fn() })))).toContain('Looking at last week…');
  });

  test('nothing when there’s no check-in', () => {
    expect(render(createElement(WeeklyCheckIn, { onAsk: jest.fn() })).toJSON()).toBeNull();
  });

  test('can be reported once its saved copy is in', () => {
    mockCheckIn = { data: 'Strong week.\nFocus: Sleep more.', isLoading: false };
    expect(render(createElement(WeeklyCheckIn, { onAsk: jest.fn() })).root.findAllByProps({ accessibilityLabel: 'Report this check-in' })).toHaveLength(0);

    mockSaved = { data: { id: 'm-week', reported_at: null } };
    const tree = render(createElement(WeeklyCheckIn, { onAsk: jest.fn() }));
    expect(mockSavedArgs).toHaveBeenLastCalledWith({ kind: 'weekly', week: '2026-11-23' }, true);
    reportWith(tree, 'Report this check-in', 'Wrong about my training');
    expect(mockAlert.mock.calls[0][1]).toContain('turn off the coach');
    expect(mockReport).toHaveBeenCalledWith({ id: 'm-week', reason: 'wrong' }, expect.anything());
  });

  test('the reasons come first and the question can be dismissed, for Android', () => {
    // Android keeps only the first three buttons, so Cancel drops off there
    // and back or a tap outside has to close the question instead.
    mockCheckIn = { data: 'Strong week.\nFocus: Sleep more.', isLoading: false };
    mockSaved = { data: { id: 'm-week', reported_at: null } };
    const tree = render(createElement(WeeklyCheckIn, { onAsk: jest.fn() }));
    act(() => tree.root.findByProps({ accessibilityLabel: 'Report this check-in' }).props.onPress());
    const [, , buttons, options] = mockAlert.mock.calls.at(-1) as [string, string, { text: string }[], { cancelable?: boolean }];
    expect(buttons.slice(0, 3).map((b) => b.text)).toEqual(['Unsafe or harmful', 'Wrong about my training', 'Something else']);
    expect(options).toEqual({ cancelable: true });
  });

  test('one the server couldn’t save can be emailed instead, with its text', () => {
    mockCheckIn = { data: 'Strong week.\nFocus: Sleep more.', isLoading: false };
    // Looked up, and not there: the server didn't save it.
    mockSaved = { data: null };
    const tree = render(createElement(WeeklyCheckIn, { onAsk: jest.fn() }));
    act(() => tree.root.findByProps({ accessibilityLabel: 'Report this check-in' }).props.onPress());
    const [, message, buttons] = mockAlert.mock.calls.at(-1) as [string, string, { text: string; onPress?: () => void }[]];
    expect(message).toContain('couldn’t be saved');
    expect(message).not.toContain('still being saved');
    act(() => buttons.find((b) => b.text === 'Email it to us')!.onPress!());
    const url = mockOpenURL.mock.calls.at(-1)![0];
    expect(url.startsWith('mailto:support@bluestemsoftware.com?')).toBe(true);
    expect(decodeURIComponent(url)).toContain('Focus: Sleep more.');
    expect(mockReport).not.toHaveBeenCalled();
  });

  test('says so once reported', () => {
    mockCheckIn = { data: 'Strong week.\nFocus: Sleep more.', isLoading: false };
    mockSaved = { data: { id: 'm-week', reported_at: '2026-12-02T10:00:00Z' } };
    const tree = render(createElement(WeeklyCheckIn, { onAsk: jest.fn() }));
    expect(words(tree)).toContain('Reported. Thanks for telling us.');
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Report this check-in' })).toHaveLength(0);
  });
});

describe('the header button', () => {
  test('opens the coach', () => {
    const tree = render(createElement(CoachHeaderButton));
    const press = tree.root.findByProps({ accessibilityLabel: 'Ask your coach' });
    act(() => press.props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/coach');
  });
});

describe('the workout note', () => {
  const note = (empty = false) => render(createElement(WorkoutCoachNote, { workoutId: 'w1', empty }));

  test('nothing when the coach is off', () => {
    expect(note().toJSON()).toBeNull();
  });

  test('the note, with a way to ask about it', () => {
    Object.assign(mockReady, { ready: true, consented: true });
    mockNote = { data: 'Squat went up 5 lb.', error: null, isError: false, isFetching: false };
    const tree = note();
    expect(words(tree)).toContain('Squat went up 5 lb.');
    expect(words(tree)).toContain('Ask about this workout');
  });

  test('waiting for the sets to sync, then saying so', () => {
    Object.assign(mockReady, { ready: true, consented: true });
    mockNote = { error: new CoachError('x', 'not_ready'), isError: true, isFetching: true };
    expect(words(note())).toContain('reading this workout');
    mockNote = { error: new CoachError('x', 'not_ready'), isError: true, isFetching: false };
    expect(words(note())).toContain('hasn’t finished syncing');
  });

  test('hidden for warm-ups only, a deleted note, or any other error', () => {
    Object.assign(mockReady, { ready: true, consented: true });
    for (const reason of ['no_working_sets', 'done_before', 'limit_day']) {
      mockNote = { error: new CoachError('x', reason), isError: true, isFetching: false };
      expect(note().toJSON()).toBeNull();
    }
  });

  test('the note can be reported', () => {
    Object.assign(mockReady, { ready: true, consented: true });
    mockNote = { data: 'Squat went up 5 lb.', error: null, isError: false, isFetching: false };
    mockSaved = { data: { id: 'm-note', reported_at: null } };
    const tree = note();
    expect(mockSavedArgs).toHaveBeenLastCalledWith({ kind: 'workout_note', workoutId: 'w1' }, true);
    reportWith(tree, 'Report this note', 'Unsafe or harmful');
    expect(mockReport).toHaveBeenCalledWith({ id: 'm-note', reason: 'unsafe' }, expect.anything());
  });

  test('no Report while the note is still being written', () => {
    Object.assign(mockReady, { ready: true, consented: true });
    mockNote = { error: null, isError: false, isFetching: true };
    const tree = note();
    expect(mockSavedArgs).toHaveBeenLastCalledWith({ kind: 'workout_note', workoutId: 'w1' }, false);
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Report this note' })).toHaveLength(0);
  });

  test('hidden for an empty workout', () => {
    Object.assign(mockReady, { ready: true, consented: true });
    expect(note(true).toJSON()).toBeNull();
  });
});

describe('the free workout note, without Pro', () => {
  const note = (empty = false) => render(createElement(WorkoutCoachNote, { workoutId: 'w1', empty }));
  const getIt = (tree: ReactTestRenderer) =>
    act(() => tree.root.findByProps({ accessibilityRole: 'button', hitSlop: 8 }).props.onPress());

  test('offered while it is unused, and asked for only on a tap', () => {
    Object.assign(mockReady, { locked: true, consented: true });
    mockFree = { data: true };
    const tree = note();
    expect(words(tree)).toContain('Try your coach, free');
    expect(mockFreeNoteArgs).toHaveBeenLastCalledWith('w1', false);
    mockNote = { error: null, isError: false, isFetching: true };
    getIt(tree);
    expect(mockFreeNoteArgs).toHaveBeenLastCalledWith('w1', true);
    expect(words(tree)).toContain('reading this workout');
    expect(mockPush).not.toHaveBeenCalled();
  });

  test('turning the coach on first, on its own consent screen', () => {
    Object.assign(mockReady, { locked: true, consented: false });
    mockFree = { data: true };
    const tree = note();
    getIt(tree);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/coach', params: { free: '1' } });
    expect(mockFreeNoteArgs).toHaveBeenLastCalledWith('w1', false);
    expect(words(tree)).toContain('Try your coach, free');
  });

  test('the note, saying it was the free one, with Report', () => {
    Object.assign(mockReady, { locked: true, consented: true });
    mockFree = { data: true };
    const tree = note();
    mockNote = { data: 'Bench moved well.', error: null, isError: false, isFetching: false };
    mockSaved = { data: { id: 'm-free', reported_at: null } };
    getIt(tree);
    expect(words(tree)).toContain('Bench moved well.');
    expect(words(tree)).toContain('That was your free note');
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Report this note' }).length).toBeGreaterThan(0);
  });

  test('not offered once used, for an empty workout, or while checking', () => {
    Object.assign(mockReady, { locked: true, consented: true });
    mockFree = { data: false };
    expect(note().toJSON()).toBeNull();
    mockFree = { data: undefined };
    expect(note().toJSON()).toBeNull();
    mockFree = { data: true };
    expect(note(true).toJSON()).toBeNull();
  });

  test('a note written on another phone is read back from the server, without the free-note line', () => {
    Object.assign(mockReady, { locked: true, consented: true });
    mockFree = { data: false };
    mockSaved = { data: { id: 'm-other', reported_at: null, content: 'Squat depth looked good.' } };
    const tree = note();
    expect(mockSavedArgs).toHaveBeenLastCalledWith({ kind: 'workout_note', workoutId: 'w1' }, true);
    expect(mockFreeNoteArgs).toHaveBeenLastCalledWith('w1', false);
    expect(words(tree)).toContain('Squat depth looked good.');
    expect(words(tree)).not.toContain('That was your free note');
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Report this note' }).length).toBeGreaterThan(0);
  });

  test('says so if the note couldn’t be written', () => {
    Object.assign(mockReady, { locked: true, consented: true });
    mockFree = { data: true };
    const tree = note();
    mockNote = { error: new CoachError('x', 'server'), isError: true, isFetching: false };
    getIt(tree);
    expect(words(tree)).toContain('couldn’t write this note');
  });

  test('gone quietly if it was used meanwhile', () => {
    Object.assign(mockReady, { locked: true, consented: true });
    mockFree = { data: true };
    const tree = note();
    mockNote = { error: new CoachError('x', 'not_pro'), isError: true, isFetching: false };
    getIt(tree);
    expect(tree.toJSON()).toBeNull();
  });
});
