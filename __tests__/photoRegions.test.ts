import {
  PHOTOS_HELD_REGIONS,
  isHeldRegion,
  isHeldTimeZone,
  photosOfferedIn,
} from '../src/domain/photoRegions';

describe('photosOfferedIn', () => {
  it('holds photos back when the region is Australia or one of its external territories', () => {
    for (const region of ['AU', 'CX', 'CC', 'NF', 'HM']) {
      expect(photosOfferedIn(region, null)).toBe(false);
    }
    expect(PHOTOS_HELD_REGIONS.size).toBe(5);
  });

  it('holds them back when the time zone is in Australia, whatever the region says', () => {
    // An Android phone in Sydney set to English (United States) reports US.
    for (const zone of [
      'Australia/Sydney',
      'Australia/Melbourne',
      'Australia/Brisbane',
      'Australia/Perth',
      'Australia/Adelaide',
      'Australia/Darwin',
      'Australia/Hobart',
      'Australia/Lord_Howe',
      'Australia/Eucla',
      'Antarctica/Macquarie',
      'Indian/Christmas',
      'Indian/Cocos',
      'Pacific/Norfolk',
    ]) {
      expect(photosOfferedIn('US', zone)).toBe(false);
    }
  });

  it('offers them everywhere else, New Zealand and the UK included', () => {
    expect(photosOfferedIn('US', 'America/New_York')).toBe(true);
    expect(photosOfferedIn('GB', 'Europe/London')).toBe(true);
    expect(photosOfferedIn('NZ', 'Pacific/Auckland')).toBe(true);
    expect(photosOfferedIn('CA', 'America/Toronto')).toBe(true);
    expect(photosOfferedIn('ID', 'Asia/Jakarta')).toBe(true);
  });

  it('offers them when nothing is known', () => {
    expect(photosOfferedIn(null, null)).toBe(true);
    expect(photosOfferedIn(undefined, undefined)).toBe(true);
    expect(photosOfferedIn('', '')).toBe(true);
  });

  it('reads codes regardless of case and spacing, and zones exactly', () => {
    expect(isHeldRegion('au')).toBe(true);
    expect(isHeldRegion(' Au ')).toBe(true);
    expect(isHeldRegion('nz')).toBe(false);
    expect(isHeldTimeZone(' Australia/Sydney ')).toBe(true);
    expect(isHeldTimeZone('Australia')).toBe(false);
    expect(isHeldTimeZone('Pacific/Auckland')).toBe(false);
  });
});
