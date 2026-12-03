/** Whether a build can draw maps: read from the app config built into it, never the dev server's. */
const mockPlatform = { OS: 'android' };
let mockEmbedded: unknown = null;

jest.mock('react-native', () => ({ Platform: mockPlatform }));
jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => (name === 'ExponentConstants' ? { manifest: mockEmbedded } : null),
}));

type MapsModule = typeof import('@/lib/maps');
const load = (): MapsModule => {
  let mod: MapsModule | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- fresh copy per platform and build
    mod = require('@/lib/maps') as MapsModule;
  });
  return mod!;
};

describe('hasGoogleMapsKey', () => {
  const { hasGoogleMapsKey } = load();

  it('reads the flag from the embedded config, which Android passes as JSON text', () => {
    expect(hasGoogleMapsKey(JSON.stringify({ extra: { googleMapsAndroid: true } }))).toBe(true);
    expect(hasGoogleMapsKey({ extra: { googleMapsAndroid: true } })).toBe(true);
  });

  it('treats anything else as no key', () => {
    expect(hasGoogleMapsKey(JSON.stringify({ extra: { googleMapsAndroid: false } }))).toBe(false);
    expect(hasGoogleMapsKey(JSON.stringify({ extra: {} }))).toBe(false);
    expect(hasGoogleMapsKey('{not json')).toBe(false);
    expect(hasGoogleMapsKey(null)).toBe(false);
  });
});

describe('mapsAvailable', () => {
  afterEach(() => {
    mockPlatform.OS = 'android';
    mockEmbedded = null;
  });

  it('is off on Android when the installed build has no key', () => {
    mockEmbedded = JSON.stringify({ extra: { googleMapsAndroid: false } });
    expect(load().mapsAvailable).toBe(false);
  });

  it('is on on Android when the installed build has one', () => {
    mockEmbedded = JSON.stringify({ extra: { googleMapsAndroid: true } });
    expect(load().mapsAvailable).toBe(true);
  });

  it('is always on on iOS, which uses Apple Maps', () => {
    mockPlatform.OS = 'ios';
    expect(load().mapsAvailable).toBe(true);
  });
});
