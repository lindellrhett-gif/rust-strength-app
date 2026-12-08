import { PHOTO_REGIONS, isPhotoRegion, isPhotoTimeZone, photosOfferedIn } from '../src/domain/photoRegions';

/** Workout photos are offered in the US only (Rhett, December 8, 2026). */
describe('where workout photos are offered', () => {
  it('is the US and its territories', () => {
    for (const r of ['US', 'us', ' PR ', 'GU', 'VI', 'AS', 'MP', 'UM']) expect(isPhotoRegion(r)).toBe(true);
    for (const r of ['AU', 'GB', 'CA', 'FR', 'NZ', 'MX', '', null, undefined]) expect(isPhotoRegion(r)).toBe(false);
    expect(PHOTO_REGIONS.size).toBe(7);
  });

  it('knows the US time zones', () => {
    for (const z of [
      'America/New_York',
      'America/Chicago',
      'America/Los_Angeles',
      'America/Phoenix',
      'Pacific/Honolulu',
      'America/Anchorage',
      'America/Indiana/Indianapolis',
      'America/Kentucky/Louisville',
      'America/North_Dakota/Center',
      'America/Puerto_Rico',
      'US/Eastern',
      'America/Indianapolis',
      'America/Louisville',
      'Pacific/Samoa',
    ]) {
      expect(isPhotoTimeZone(z)).toBe(true);
    }
    for (const z of ['America/Toronto', 'America/Vancouver', 'America/Mexico_City', 'Europe/London', 'Australia/Sydney', 'Etc/UTC', '', null]) {
      expect(isPhotoTimeZone(z)).toBe(false);
    }
  });

  it('needs both the region and the time zone to say US', () => {
    expect(photosOfferedIn('US', 'America/Chicago')).toBe(true);
    // An Android phone in Canada set to English (United States).
    expect(photosOfferedIn('US', 'America/Toronto')).toBe(false);
    // An American travelling, or a phone set to another country.
    expect(photosOfferedIn('GB', 'America/New_York')).toBe(false);
    expect(photosOfferedIn('AU', 'Australia/Sydney')).toBe(false);
  });

  it('goes by the region when the phone gives no time zone, and is off with no region', () => {
    expect(photosOfferedIn('US', null)).toBe(true);
    expect(photosOfferedIn(null, 'America/Chicago')).toBe(false);
    expect(photosOfferedIn(null, null)).toBe(false);
  });
});
