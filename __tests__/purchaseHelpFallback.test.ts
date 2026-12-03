/**
 * When RevenueCat's Customer Center can't open: subscribers get Apple's (on
 * Android, Google Play's) subscription settings, and Lifetime owners, whose
 * purchase isn't listed there, get an email to support.
 */
const mockOpenURL = jest.fn(async () => true);
const mockShowManage = jest.fn(async () => undefined);
const mockPresent = jest.fn();
const mockAlert = jest.fn();

const mockPlatform = { OS: 'ios' };

jest.mock('react-native', () => ({ Alert: { alert: mockAlert }, Linking: { openURL: mockOpenURL }, Platform: mockPlatform }));
jest.mock('expo-application', () => ({ applicationId: 'com.ruststrength.app' }));
jest.mock('@/lib/env', () => ({ env: { subscriptionsSwitch: 'on', revenueCatIosKey: 'appl_test', revenueCatAndroidKey: null } }));
jest.mock('@/domain/subscription', () => ({
  ...jest.requireActual('@/domain/subscription'),
  subscriptionsEnabled: () => true,
}));
jest.mock('react-native-purchases', () => ({ __esModule: true, default: { showManageSubscriptions: mockShowManage } }), {
  virtual: true,
});
jest.mock('react-native-purchases-ui', () => ({ __esModule: true, default: { presentCustomerCenter: mockPresent } }), {
  virtual: true,
});

// A release build, as on the phone.
(globalThis as { __DEV__?: boolean }).__DEV__ = false;

// eslint-disable-next-line @typescript-eslint/no-require-imports -- after the mocks above
const { openCustomerCenter, playSubscriptionsUrl, PURCHASE_HELP_MAILTO } = require('@/lib/purchases') as typeof import('@/lib/purchases');

beforeEach(() => {
  mockPlatform.OS = 'ios';
  mockOpenURL.mockClear();
  mockShowManage.mockClear();
  mockPresent.mockReset();
  mockAlert.mockClear();
});

test('waits for the Customer Center when it opens', async () => {
  mockPresent.mockResolvedValue(undefined);
  await expect(openCustomerCenter({ lifetime: true })).resolves.toBe('customerCenter');
  expect(mockOpenURL).not.toHaveBeenCalled();
  expect(mockShowManage).not.toHaveBeenCalled();
});

test('sends a Lifetime owner to support when it can’t open', async () => {
  mockPresent.mockRejectedValue(new Error('no proxy'));
  await expect(openCustomerCenter({ lifetime: true })).resolves.toBe('emailSupport');
  expect(mockOpenURL).toHaveBeenCalledWith(PURCHASE_HELP_MAILTO);
  expect(mockShowManage).not.toHaveBeenCalled();
  expect(PURCHASE_HELP_MAILTO).toBe('mailto:support@bluestemsoftware.com?subject=Rust%20Strength%20Pro%20purchase%20help');
});

test('sends a subscriber to Apple’s subscription settings when it can’t open', async () => {
  mockPresent.mockRejectedValue(new Error('no proxy'));
  await expect(openCustomerCenter()).resolves.toBe('manageSubscriptions');
  expect(mockShowManage).toHaveBeenCalledTimes(1);
  expect(mockOpenURL).not.toHaveBeenCalled();
});

test('sends an Android subscriber to Google Play’s subscription page, as the Apple sheet is iOS only', async () => {
  mockPlatform.OS = 'android';
  mockPresent.mockRejectedValue(new Error('no proxy'));
  await expect(openCustomerCenter()).resolves.toBe('manageSubscriptions');
  expect(mockOpenURL).toHaveBeenCalledWith('https://play.google.com/store/account/subscriptions?package=com.ruststrength.app');
  expect(mockShowManage).not.toHaveBeenCalled();
});

test('Pro billed by Apple, on Android: says to cancel it on an iPhone, opens nothing', async () => {
  mockPlatform.OS = 'android';
  mockPresent.mockRejectedValue(new Error('no proxy'));
  await expect(openCustomerCenter({ store: 'APP_STORE' })).resolves.toBe('manageSubscriptions');
  expect(mockAlert).toHaveBeenCalledWith('Manage your subscription', expect.stringContaining('Settings > your name > Subscriptions'));
  expect(mockOpenURL).not.toHaveBeenCalled();
  expect(mockShowManage).not.toHaveBeenCalled();
});

test('Pro billed by Google, on an iPhone: Google Play’s page, not Apple’s sheet', async () => {
  mockPresent.mockRejectedValue(new Error('no proxy'));
  await expect(openCustomerCenter({ store: 'PLAY_STORE' })).resolves.toBe('manageSubscriptions');
  expect(mockOpenURL).toHaveBeenCalledWith('https://play.google.com/store/account/subscriptions?package=com.ruststrength.app');
  expect(mockShowManage).not.toHaveBeenCalled();
});

test('opens the dev app’s own Play subscriptions page', () => {
  expect(playSubscriptionsUrl('com.ruststrength.app.dev')).toBe(
    'https://play.google.com/store/account/subscriptions?package=com.ruststrength.app.dev',
  );
});
