/** ModalScreen's onDismiss: React Native reports it on iOS only, so Android gets it after the close animation. */
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';

const mockPlatform = { OS: 'android' };

jest.mock('react-native', () => ({
  Modal: 'Modal',
  View: 'View',
  Platform: mockPlatform,
  StyleSheet: { create: <T>(s: T) => s },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports -- after the mocks above
const { ModalScreen } = require('@/components/ModalScreen') as typeof import('@/components/ModalScreen');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Props = Parameters<typeof ModalScreen>[0];
const sheet = (visible: boolean, onDismiss: () => void, animationType?: 'slide' | 'fade') =>
  createElement(ModalScreen as (p: Omit<Props, 'children'>) => ReturnType<typeof ModalScreen>, {
    visible,
    onRequestClose: () => undefined,
    onDismiss,
    animationType,
  });

beforeEach(() => {
  jest.useFakeTimers();
  mockPlatform.OS = 'android';
});
afterEach(() => jest.useRealTimers());

test('calls onDismiss on Android once the slide out has had time to finish', () => {
  const onDismiss = jest.fn();
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(sheet(true, onDismiss));
  });
  act(() => tree.update(sheet(false, onDismiss)));
  act(() => jest.advanceTimersByTime(300));
  expect(onDismiss).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(100));
  expect(onDismiss).toHaveBeenCalledTimes(1);
});

test('does not call it when the modal only opens, or reopens before the close finishes', () => {
  const onDismiss = jest.fn();
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(sheet(false, onDismiss, 'fade'));
  });
  act(() => tree.update(sheet(true, onDismiss, 'fade')));
  act(() => tree.update(sheet(false, onDismiss, 'fade')));
  act(() => tree.update(sheet(true, onDismiss, 'fade')));
  act(() => jest.advanceTimersByTime(1000));
  expect(onDismiss).not.toHaveBeenCalled();
});

test('leaves iOS to React Native, which reports it itself', () => {
  mockPlatform.OS = 'ios';
  const onDismiss = jest.fn();
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(sheet(true, onDismiss));
  });
  act(() => tree.update(sheet(false, onDismiss)));
  act(() => jest.advanceTimersByTime(1000));
  expect(onDismiss).not.toHaveBeenCalled();
});
