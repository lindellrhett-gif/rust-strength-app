/**
 * The sharing question card (used on the Friends tab and the workout
 * summary): shown only to someone with a friend who hasn't answered, with
 * two equal answers that each save the choice and its time.
 */
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockMutate = jest.fn();
let mockProfile: { share_workouts: boolean; share_choice_at?: string | null } | undefined;
let mockFriends: { status: string }[] = [];

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  StyleSheet: { create: <T>(s: T) => s },
  Text: 'Text',
  View: 'View',
}));
jest.mock('@/components/Button', () => ({ Button: 'Button' }));
jest.mock('@/components/Card', () => ({ Card: 'Card' }));
jest.mock('@/data/friends', () => ({ useFriendships: () => ({ data: mockFriends }) }));
jest.mock('@/data/profile', () => ({
  useProfile: () => ({ data: mockProfile }),
  useUpdateProfile: () => ({ mutate: mockMutate, isPending: false }),
}));
jest.mock('@/theme/typography', () => ({ spacing: {}, text: {} }));

// eslint-disable-next-line @typescript-eslint/no-require-imports -- after the mocks above
const { SharePrompt } = require('@/components/SharePrompt') as typeof import('@/components/SharePrompt');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(): ReactTestRenderer {
  let tree: ReactTestRenderer;
  act(() => {
    tree = create(createElement(SharePrompt));
  });
  return tree!;
}

const button = (tree: ReactTestRenderer, label: string) =>
  tree.root.find((n) => (n.type as unknown) === 'Button' && n.props.label === label);

beforeEach(() => {
  mockMutate.mockReset();
  mockProfile = { share_workouts: false, share_choice_at: null };
  mockFriends = [{ status: 'accepted' }];
});

test('asks someone with a friend who hasn’t answered', () => {
  const tree = render();
  expect(tree.root.findByType('Card' as never).props.title).toBe('Share your sessions with friends?');
});

test('“Share” and “Keep private” each save the choice and when it was made', () => {
  const tree = render();
  act(() => button(tree, 'Share').props.onPress());
  expect(mockMutate).toHaveBeenLastCalledWith(
    { share_workouts: true, share_choice_at: expect.any(String) },
    expect.anything(),
  );
  act(() => button(tree, 'Keep private').props.onPress());
  expect(mockMutate).toHaveBeenLastCalledWith(
    { share_workouts: false, share_choice_at: expect.any(String) },
    expect.anything(),
  );
});

test('nothing once answered, while sharing, or with only a pending request', () => {
  mockProfile = { share_workouts: false, share_choice_at: '2026-12-01T04:06:31Z' };
  expect(render().toJSON()).toBeNull();
  mockProfile = { share_workouts: true, share_choice_at: null };
  expect(render().toJSON()).toBeNull();
  mockProfile = { share_workouts: false, share_choice_at: null };
  mockFriends = [{ status: 'pending' }];
  expect(render().toJSON()).toBeNull();
});
