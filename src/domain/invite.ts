/**
 * Inviting someone to Rust Strength from the Friends tab: the text the share
 * sheet sends. Nothing about the invite reaches our servers; the person picks
 * where it goes (Messages, WhatsApp, a copied link) in the phone's share
 * sheet. The link is to the store of the phone the invite is sent from.
 */
import { LEGAL } from '@/legal/config';

/** The App Store listing. Opens in the right country's store for whoever taps it. */
export const APP_STORE_URL = 'https://apps.apple.com/app/rust-strength/id6811736131';

/** The Google Play listing, for invites sent from Android. */
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.ruststrength.app';

/** The store link for invites sent from this platform: Google Play on Android, else the App Store. */
export function storeUrlFor(platform: string): string {
  return platform === 'android' ? PLAY_STORE_URL : APP_STORE_URL;
}

/**
 * What the invite says. Your @username goes in only once you have chosen one,
 * so a friend who installs the app can search for you straight away; before
 * that it is a random handle nobody would recognise.
 */
export function inviteMessage(
  me: { username?: string | null; usernameChosen?: boolean } = {},
  platform = 'ios',
  { referrals = false }: { referrals?: boolean } = {},
): string {
  const handle = me.usernameChosen && me.username ? me.username.trim() : '';
  const lines = [
    handle
      ? `I'm training with ${LEGAL.appName}. Add me as a friend: @${handle}`
      : `I'm training with ${LEGAL.appName}. Join me and add me as a friend.`,
  ];
  // With referrals on (migration 0056), the friend names you once they join,
  // so your invite counts. Nothing is promised to them for it: only the
  // inviter is rewarded, as Apple requires.
  if (referrals && handle) lines.push(`When the app asks who invited you, enter @${handle}.`);
  lines.push(storeUrlFor(platform));
  return lines.join('\n');
}
