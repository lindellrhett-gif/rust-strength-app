/** Android's back button on the screens iOS holds on to. */
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';

const mockAdd = jest.fn();
const mockRemove = jest.fn();

jest.mock('react-native', () => ({
  BackHandler: {
    addEventListener: (event: string, handler: () => boolean) => {
      mockAdd(event, handler);
      return { remove: mockRemove };
    },
  },
}));
// Focused for as long as it is mounted.
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return { useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]) };
});

// eslint-disable-next-line @typescript-eslint/no-require-imports -- after the mocks above
const { useHardwareBack } = require('@/lib/hardwareBack') as typeof import('@/lib/hardwareBack');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe({ enabled, onBack }: { enabled: boolean; onBack?: () => void }) {
  useHardwareBack(enabled, onBack);
  return null;
}

beforeEach(() => {
  mockAdd.mockClear();
  mockRemove.mockClear();
});

test('swallows back, running onBack instead, while enabled', () => {
  const onBack = jest.fn();
  act(() => {
    create(createElement(Probe, { enabled: true, onBack }));
  });
  expect(mockAdd).toHaveBeenCalledTimes(1);
  const [event, handler] = mockAdd.mock.calls[0] as [string, () => boolean];
  expect(event).toBe('hardwareBackPress');
  expect(handler()).toBe(true);
  expect(onBack).toHaveBeenCalledTimes(1);
});

test('does nothing on back when there is no onBack', () => {
  act(() => {
    create(createElement(Probe, { enabled: true }));
  });
  const [, handler] = mockAdd.mock.calls[0] as [string, () => boolean];
  expect(handler()).toBe(true);
});

test('leaves back alone while disabled, and lets go when it turns off', () => {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(createElement(Probe, { enabled: false }));
  });
  expect(mockAdd).not.toHaveBeenCalled();
  act(() => tree.update(createElement(Probe, { enabled: true })));
  expect(mockAdd).toHaveBeenCalledTimes(1);
  act(() => tree.update(createElement(Probe, { enabled: false })));
  expect(mockRemove).toHaveBeenCalledTimes(1);
});
