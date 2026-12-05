/**
 * Where workout photos are held back for now.
 *
 * Australia: Rhett's decision of December 5, 2026, while an Australian lawyer
 * looks at the social media minimum age (legal/AU_SOCIAL_MEDIA_AGE.md,
 * "Workout photos: reassessment", option A). Phones in Australia get the app
 * as it was before photos: no Add photo, and no friends' photos on the feed.
 * The Online Safety Act 2021 extends to the external territories, so those
 * are held too.
 *
 * Two signals from the phone, and either one holds photos back:
 * - the region code. On iOS that is the Region setting. On Android it is
 *   usually the country of the first language, so a phone in Sydney set to
 *   English (United States) reports US;
 * - the time zone. Phones normally set it from the network, so it follows
 *   where the phone actually is, which is what eSafety looks at.
 *
 * Both can be changed by the user. This decides which version people in
 * Australia get; it isn't an age check.
 */
export const PHOTOS_HELD_REGIONS: ReadonlySet<string> = new Set([
  'AU',
  // Christmas Island, Cocos (Keeling) Islands, Norfolk Island, Heard Island
  // and McDonald Islands
  'CX', 'CC', 'NF', 'HM',
]);

/**
 * IANA time zones in Australia outside the `Australia/` names: Macquarie
 * Island (Tasmania), Christmas Island, the Cocos (Keeling) Islands and
 * Norfolk Island.
 */
export const PHOTOS_HELD_TIME_ZONES: ReadonlySet<string> = new Set([
  'Antarctica/Macquarie',
  'Indian/Christmas',
  'Indian/Cocos',
  'Pacific/Norfolk',
]);

export function isHeldRegion(region: string | null | undefined): boolean {
  return !!region && PHOTOS_HELD_REGIONS.has(region.trim().toUpperCase());
}

export function isHeldTimeZone(timeZone: string | null | undefined): boolean {
  const zone = timeZone?.trim();
  if (!zone) return false;
  return zone.startsWith('Australia/') || PHOTOS_HELD_TIME_ZONES.has(zone);
}

/**
 * Whether the app offers workout photos on a phone with this region code
 * and time zone.
 */
export function photosOfferedIn(region: string | null | undefined, timeZone: string | null | undefined): boolean {
  return !isHeldRegion(region) && !isHeldTimeZone(timeZone);
}
