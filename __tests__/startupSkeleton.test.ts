/**
 * The skeletons shown at launch in place of a spinner: they say what's
 * loading to VoiceOver, draw a tab for every tab, share one pulse across the
 * hand-off from one skeleton to the next, and hold still with Reduce Motion.
 */
/* eslint-disable @typescript-eslint/no-require-imports -- each test loads a fresh copy of the modules */
import { readFileSync } from 'fs';
import { join } from 'path';
import type { ReactTestRenderer } from 'react-test-renderer';

const mockStart = jest.fn();
const mockStop = jest.fn();
let mockReduceMotion = false;

jest.mock('react-native', () => {
  class Value {
    constructor(public v: number) {}
    setValue(v: number) {
      this.v = v;
    }
  }
  return {
    AccessibilityInfo: {
      isReduceMotionEnabled: () => Promise.resolve(mockReduceMotion),
      addEventListener: () => ({ remove: () => undefined }),
    },
    Animated: {
      Value,
      View: 'Animated.View',
      timing: () => ({}),
      sequence: () => ({}),
      loop: () => ({ start: mockStart, stop: mockStop }),
    },
    StyleSheet: { create: <T>(s: T) => s, hairlineWidth: 1 },
    View: 'View',
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
  useSafeAreaFrame: () => ({ x: 0, y: 0, width: 393, height: 852 }),
}));
jest.mock('expo-router/react-navigation', () => ({
  getDefaultHeaderHeight: (_frame: unknown, _modal: boolean, top: number) => 44 + top,
}));

type Skeletons = typeof import('@/components/StartupSkeleton');
type Renderer = typeof import('react-test-renderer');

// Each test loads its own copy of the modules (React with them), so the shared
// pulse and the remembered Reduce Motion answer start clean.
let createElement: typeof import('react').createElement;
let act: Renderer['act'];
let create: Renderer['create'];

function load(): Skeletons {
  let mod!: Skeletons;
  jest.isolateModules(() => {
    createElement = (require('react') as typeof import('react')).createElement;
    ({ act, create } = require('react-test-renderer') as Renderer);
    mod = require('@/components/StartupSkeleton') as Skeletons;
  });
  return mod;
}

async function mount(el: ReturnType<typeof createElement>): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  return r;
}

const pulsing = (r: ReactTestRenderer) =>
  r.root.findAll((n) => (n.type as unknown) === 'Animated.View' && n.props.style.some((s: unknown) => s && typeof s === 'object' && 'opacity' in s)).length;

beforeEach(() => {
  jest.useFakeTimers();
  mockStart.mockClear();
  mockStop.mockClear();
  mockReduceMotion = false;
});
afterEach(() => jest.useRealTimers());

describe('launch skeletons', () => {
  it('tells VoiceOver what is loading, as one busy element', async () => {
    const { StartupSkeleton } = load();
    const r = await mount(createElement(StartupSkeleton, { label: 'Loading your account' }));
    const wrap = r.root.find((n) => n.props.accessibilityRole === 'progressbar');
    expect(wrap.props.accessibilityLabel).toBe('Loading your account');
    expect(wrap.props.accessible).toBe(true);
    expect(wrap.props.accessibilityState).toEqual({ busy: true });
  });

  it('draws one tab for each tab in the tab bar', async () => {
    const { StartupSkeleton } = load();
    const r = await mount(createElement(StartupSkeleton));
    const tabs = readFileSync(join(__dirname, '../app/(tabs)/_layout.tsx'), 'utf8').match(/<Tabs\.Screen\b/g);
    // Each tab is an icon block over a label block.
    const tabCells = r.root.findAll(
      (n) => (n.type as unknown) === 'View' && n.children.length === 2 && n.props.style?.alignItems === 'center' && n.props.style?.flex === 1,
    );
    expect(tabCells).toHaveLength(tabs!.length);
  });

  it('starts one pulse, and keeps it running across a hand-off', async () => {
    const { StartupSkeleton, TodaySkeleton } = load();
    const r = await mount(createElement(StartupSkeleton));
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(pulsing(r)).toBeGreaterThan(10);

    // The consent check ends and Today's own skeleton takes over.
    await act(async () => {
      r.update(createElement(TodaySkeleton));
    });
    act(() => jest.runOnlyPendingTimers());
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockStop).not.toHaveBeenCalled();

    // Today's data arrives.
    await act(async () => r.unmount());
    act(() => jest.runOnlyPendingTimers());
    expect(mockStop).toHaveBeenCalledTimes(1);
  });

  it('holds still with Reduce Motion on', async () => {
    mockReduceMotion = true;
    const { TodaySkeleton } = load();
    const r = await mount(createElement(TodaySkeleton));
    expect(mockStart).not.toHaveBeenCalled();
    expect(pulsing(r)).toBe(0);
  });
});

describe('no spinner at launch', () => {
  const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

  it.each(['app/_layout.tsx', 'app/(tabs)/_layout.tsx', 'app/(tabs)/index.tsx'])('%s shows a skeleton', (file) => {
    const src = read(file);
    expect(src).not.toMatch(/LoadingView/);
    expect(src).toMatch(/<(Startup|Today)Skeleton\b/);
  });
});
