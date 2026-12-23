/**
 * League and team names, join codes, and the words an invite goes out with.
 * The server checks names again, and for words too.
 */
import { LEGAL } from '@/legal/config';

import { storeUrlFor } from '../invite';

export const NAME_MIN = 2;
export const NAME_MAX = 30;

const JOIN_CODE_LENGTH = 8;

/** Characters as people and Postgres count them, not UTF-16 halves. */
const characters = (s: string) => [...s];

function nameProblem(name: string, missing: string): string | null {
  const length = characters(name.trim()).length;
  if (length === 0) return missing;
  if (length < NAME_MIN) return `Use at least ${NAME_MIN} characters`;
  if (length > NAME_MAX) return `Use ${NAME_MAX} characters or fewer`;
  return null;
}

/** Why a league can't be called this, or null when it can. */
export function leagueNameProblem(name: string): string | null {
  return nameProblem(name, 'Give your league a name');
}

/** Why a team can't be called this, or null when it can. */
export function teamNameProblem(name: string): string | null {
  return nameProblem(name, 'Give your team a name');
}

/** The handle every account starts with (migration 0038). Nobody would know a team by it. */
const RANDOM_HANDLE = /^lifter_[0-9a-f]{6,}$/;

/** A team name to start from: "Team Heavy Lifter" for heavy_lifter. */
export function suggestTeamName(username: string | null | undefined): string {
  const handle = (username ?? '').trim();
  const words = RANDOM_HANDLE.test(handle) ? [] : handle.split(/[_\s]+/).filter(Boolean);
  if (words.length === 0) return 'New team';
  const name = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return characters(`Team ${name}`).slice(0, NAME_MAX).join('').trim();
}

/**
 * A join code however it was typed: "abcd-2345" is ABCD2345. A whole join
 * link pasted in gives the code inside it.
 */
export function normalizeCode(text: string): string {
  const inLink = /[?&]code=([^&#\s]+)/i.exec(text);
  return (inLink ? inLink[1] : text).replace(/[^a-z0-9]/gi, '').toUpperCase();
}

/** Whether a normalized code has every character, so it can be looked up. */
export function isCompleteCode(code: string): boolean {
  return code.length === JOIN_CODE_LENGTH && normalizeCode(code) === code;
}

/** Opens the join screen on a phone that has the app. */
export function joinLink(code: string): string {
  return `ruststrength://leagues/join?code=${normalizeCode(code)}`;
}

/**
 * What a league invite says. Like the app's own invite (src/domain/invite.ts),
 * it ends with the store for the phone it's sent from, and with referrals on
 * it asks a new friend to name you. The code is spelled out as well as linked,
 * because most messaging apps won't open an app's own links.
 */
export function inviteMessage(
  leagueName: string,
  code: string,
  platform = 'ios',
  {
    me = {},
    referrals = false,
  }: { me?: { username?: string | null; usernameChosen?: boolean }; referrals?: boolean } = {},
): string {
  const lines = [
    `Join my league "${leagueName.trim()}" in ${LEGAL.appName}. The code is ${normalizeCode(code)}, and it works until the draft starts.`,
    `In the app, open Friends, then Leagues, and enter the code. Or open ${joinLink(code)}`,
  ];
  const handle = me.usernameChosen && me.username ? me.username.trim() : '';
  if (referrals && handle) lines.push(`When the app asks who invited you, enter @${handle}.`);
  lines.push("Don't have the app yet? Get it here:", storeUrlFor(platform));
  return lines.join('\n');
}

/** "8 hours a pick", "60 seconds a pick", or "Automatic draft" for 0. */
export function pickClockTitle(seconds: number): string {
  if (seconds <= 0) return 'Automatic draft';
  const hours = seconds / 3600;
  if (Number.isInteger(hours)) return `${hours} ${hours === 1 ? 'hour' : 'hours'} a pick`;
  return `${seconds} seconds a pick`;
}

/** When to choose this clock, in a sentence or two. */
export function pickClockHelp(seconds: number): string {
  if (seconds <= 0) {
    return 'The app drafts for everyone at once, starting with what each person trains most. Nobody has to be there.';
  }
  if (seconds >= 3600) {
    return "Draft over a few days, whenever it suits. The clock stops from 11 PM to 7 AM where the picker is, though they can still pick.";
  }
  return "Draft together, in one place or on a call. If someone's clock runs out, the app picks for them.";
}
