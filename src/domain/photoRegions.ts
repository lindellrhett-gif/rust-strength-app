/**
 * Where workout photos are offered: the United States only, for now.
 *
 * Rhett's decision of December 8, 2026, for legal reasons, replacing the
 * Australia-only hold of December 5: photos launch in the US, and phones
 * anywhere else get the app as it was before photos, with no Add photo and
 * no friends' photos on the feed ("US only, posting and seeing"). Other
 * countries wait for their own legal review (legal/AU_SOCIAL_MEDIA_AGE.md,
 * legal/UK_ONLINE_SAFETY.md).
 *
 * Two signals from the phone, and both have to say US:
 * - the region code. On iOS that is the Region setting. On Android it is
 *   usually the country of the first language, so a phone in Toronto set to
 *   English (United States) reports US;
 * - the time zone, which phones normally set from the network, so it
 *   follows where the phone actually is. If the phone gives none, the
 *   region decides.
 *
 * US territories count as the US. Both signals can be changed by the user;
 * this decides which version of the app people get, it isn't proof of
 * where they are.
 */

/** The US and its territories: Puerto Rico, Guam, the US Virgin Islands, American Samoa, the Northern Mariana Islands, and the minor outlying islands. */
export const PHOTO_REGIONS: ReadonlySet<string> = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM']);

/** IANA time zones used in the US and its territories, outside the America/Indiana, Kentucky and North_Dakota groups (matched by prefix). */
export const PHOTO_TIME_ZONES: ReadonlySet<string> = new Set([
  'America/New_York',
  'America/Detroit',
  'America/Chicago',
  'America/Menominee',
  'America/Denver',
  'America/Boise',
  'America/Phoenix',
  'America/Los_Angeles',
  'America/Anchorage',
  'America/Juneau',
  'America/Sitka',
  'America/Metlakatla',
  'America/Yakutat',
  'America/Nome',
  'America/Adak',
  'America/Puerto_Rico',
  'America/St_Thomas',
  'Pacific/Honolulu',
  'Pacific/Guam',
  'Pacific/Saipan',
  'Pacific/Pago_Pago',
  'Pacific/Midway',
  'Pacific/Wake',
  // Older names phones may still report. ICU (and so Intl on some phones)
  // still uses a few of these as the main name, such as America/Indianapolis.
  'America/Indianapolis',
  'America/Fort_Wayne',
  'America/Knox_IN',
  'America/Louisville',
  'America/Atka',
  'America/Shiprock',
  'America/Virgin',
  'Navajo',
  'Pacific/Johnston',
  'Pacific/Samoa',
  'US/Pacific-New',
  'US/Eastern',
  'US/Central',
  'US/Mountain',
  'US/Pacific',
  'US/Alaska',
  'US/Hawaii',
  'US/Arizona',
  'US/Michigan',
  'US/East-Indiana',
  'US/Indiana-Starke',
  'US/Aleutian',
  'US/Samoa',
]);

const US_ZONE_PREFIXES = ['America/Indiana/', 'America/Kentucky/', 'America/North_Dakota/'];

export function isPhotoRegion(region: string | null | undefined): boolean {
  return !!region && PHOTO_REGIONS.has(region.trim().toUpperCase());
}

export function isPhotoTimeZone(timeZone: string | null | undefined): boolean {
  const zone = timeZone?.trim();
  if (!zone) return false;
  return PHOTO_TIME_ZONES.has(zone) || US_ZONE_PREFIXES.some((p) => zone.startsWith(p));
}

/**
 * Whether the app offers workout photos on a phone with this region code
 * and time zone: both US, or a US region and no time zone.
 */
export function photosOfferedIn(region: string | null | undefined, timeZone: string | null | undefined): boolean {
  if (!isPhotoRegion(region)) return false;
  return !timeZone?.trim() || isPhotoTimeZone(timeZone);
}
