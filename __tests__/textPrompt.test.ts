/** One-line prompts: Alert.prompt on iOS, a sheet on Android, which has no Alert.prompt. */
import { createElement, useEffect } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockPrompt = jest.fn();
const mockPlatform = { OS: 'ios' };

jest.mock('react-native', () => ({
  Alert: { prompt: (...args: unknown[]) => mockPrompt(...args) },
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Modal: 'Modal',
  Platform: mockPlatform,
  StyleSheet: { create: <T>(s: T) => s },
  Text: 'Text',
  View: 'View',
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('@/components/Button', () => ({ Button: 'Button' }));
jest.mock('@/components/Field', () => ({ Field: 'Field' }));
jest.mock('@/components/sheetPlacement', () => ({ useKeyboardSafeSheet: () => ({ backdrop: null, sheet: null }) }));

// eslint-disable-next-line @typescript-eslint/no-require-imports -- after the mocks above
const { useTextPrompt } = require('@/components/TextPrompt') as typeof import('@/components/TextPrompt');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Ask = ReturnType<typeof useTextPrompt>[1];
const handle: { ask?: Ask } = {};
const ask: Ask = (options) => handle.ask!(options);
function Host() {
  const [element, prompt] = useTextPrompt();
  useEffect(() => {
    handle.ask = prompt;
  });
  return element;
}

const mockFocus = jest.fn();
function render(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(Host), { createNodeMock: () => ({ focus: mockFocus }) });
  });
  return tree;
}

beforeEach(() => {
  mockPrompt.mockReset();
  mockFocus.mockClear();
  mockPlatform.OS = 'ios';
});

test('iOS keeps its own prompt, with the same title, text and starting value', () => {
  const onSubmit = jest.fn();
  const tree = render();
  act(() => ask({ title: 'Rename route', message: 'Pick a name.', defaultValue: 'Loop', onSubmit }));
  expect(mockPrompt).toHaveBeenCalledWith('Rename route', 'Pick a name.', expect.any(Function), 'plain-text', 'Loop');
  expect(tree.toJSON()).toBeNull();
  (mockPrompt.mock.calls[0][2] as (v: string) => void)('River loop');
  expect(onSubmit).toHaveBeenCalledWith('River loop');
});

test('Android shows a sheet that starts from the given value and saves what was typed', () => {
  mockPlatform.OS = 'android';
  const onSubmit = jest.fn();
  const tree = render();
  act(() => ask({ title: 'Save as a meal', defaultValue: 'Breakfast', confirmLabel: 'Save meal', onSubmit }));
  expect(mockPrompt).not.toHaveBeenCalled();

  const field = tree.root.findByType('Field' as never);
  expect(field.props.value).toBe('Breakfast');
  act(() => field.props.onChangeText('Big breakfast'));

  const save = tree.root.findAllByType('Button' as never).find((b) => b.props.label === 'Save meal')!;
  act(() => save.props.onPress());
  expect(onSubmit).toHaveBeenCalledWith('Big breakfast');
  expect(tree.toJSON()).toBeNull();
});

test('Android brings the keyboard up once the sheet is there to have it', () => {
  jest.useFakeTimers();
  mockPlatform.OS = 'android';
  const tree = render();
  act(() => ask({ title: 'Team name', onSubmit: jest.fn() }));
  expect(tree.root.findByType('Field' as never).props.autoFocus).toBeUndefined();
  act(() => tree.root.findByType('Modal' as never).props.onShow());
  jest.runAllTimers();
  expect(mockFocus).toHaveBeenCalledTimes(1);

  // Closed again before that: nothing left to focus.
  act(() => ask({ title: 'Team name', onSubmit: jest.fn() }));
  act(() => tree.root.findByType('Modal' as never).props.onShow());
  act(() => tree.root.findByType('Modal' as never).props.onRequestClose());
  jest.runAllTimers();
  expect(mockFocus).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});

test('Android won’t save an empty name, and Cancel closes without saving', () => {
  mockPlatform.OS = 'android';
  const onSubmit = jest.fn();
  const tree = render();
  act(() => ask({ title: 'Name this route', onSubmit }));
  const save = () => tree.root.findAllByType('Button' as never).find((b) => b.props.label === 'Save')!;
  expect(save().props.disabled).toBe(true);
  const cancel = tree.root.findAllByType('Button' as never).find((b) => b.props.label === 'Cancel')!;
  act(() => cancel.props.onPress());
  expect(onSubmit).not.toHaveBeenCalled();
  expect(tree.toJSON()).toBeNull();
});
