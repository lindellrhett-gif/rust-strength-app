/**
 * The draft room: whose pick is whose, the clock, and finding something to
 * pick. The server makes every pick and keeps the real clock.
 */
import { ACTIVITY_KINDS, type ActivityKind } from '../activities';
import { formatClock, formatDurationShort } from '../duration';
import { searchScore } from '../search';
import type { LeagueIcon } from './goals';
import type { DraftItem, DraftPick, DraftTeam, LeagueDraft, PoolItem } from './types';

/**
 * How often to ask for the draft again, or false once it's over. A paused
 * draft is still asked for, since someone else can start it again.
 */
export function draftPollMs(draft: LeagueDraft): number | false {
  if (draft.status !== 'drafting' || draft.current_pick == null) return false;
  return draft.pick_seconds > 60 ? 20_000 : 3_000;
}

/** The 1-based round a pick falls in. */
export function pickRound(pick: number, teamCount: number): number {
  return Math.max(1, Math.ceil(pick / Math.max(1, teamCount)));
}

/** Who makes a pick. Odd rounds go in order and even ones back the other way. */
export function pickOwner(pick: number, teams: DraftTeam[]): DraftTeam {
  const order = [...teams].sort((a, b) => a.position - b.position);
  const round = pickRound(pick, order.length);
  const place = pick - 1 - (round - 1) * order.length;
  return order[round % 2 === 1 ? place : order.length - 1 - place];
}

export interface DraftBoardCell {
  pick: number;
  team: DraftTeam;
  made: DraftPick | null;
  current: boolean;
}

export interface DraftBoardRound {
  round: number;
  /** In pick order, so an even round starts with whoever ended the one before. */
  cells: DraftBoardCell[];
}

export function draftBoard(draft: LeagueDraft): DraftBoardRound[] {
  const count = draft.teams.length;
  const made = new Map(draft.picks.map((p) => [p.pick, p]));
  return Array.from({ length: count > 0 ? draft.rounds : 0 }, (_, r) => ({
    round: r + 1,
    cells: Array.from({ length: count }, (_, i): DraftBoardCell => {
      const pick = r * count + i + 1;
      return {
        pick,
        team: pickOwner(pick, draft.teams),
        made: made.get(pick) ?? null,
        current: pick === draft.current_pick,
      };
    }),
  }));
}

/** Picks to go before yours: 0 when it's your turn, null when you have none left. */
export function picksUntilMe(draft: LeagueDraft): number | null {
  const from = draft.current_pick;
  if (from == null || !draft.teams.some((t) => t.member_id === draft.my_member_id)) return null;
  for (let pick = from; pick <= draft.total_picks; pick += 1) {
    if (pickOwner(pick, draft.teams).member_id === draft.my_member_id) return pick - from;
  }
  return null;
}

/** How long until your turn, from picksUntilMe. */
export function waitText(until: number | null): string {
  if (until == null) return 'You have all your picks';
  return until === 1 ? "You're next" : `${until} picks until yours`;
}

/**
 * Which of two answers about a draft to show. A poll and a pick can be on
 * their way at once and arrive in either order, and the older one would take
 * the pick back off the screen.
 */
export function laterDraft(shown: LeagueDraft | undefined, answer: LeagueDraft): LeagueDraft {
  return shown && Date.parse(shown.server_now) > Date.parse(answer.server_now) ? shown : answer;
}

/** The slow clock stops from 11 PM to 7 AM (see "The draft" in store/LEAGUES.md), from an hour a pick up. */
export function clockStopsOvernight(pickSeconds: number): boolean {
  return pickSeconds >= 3600;
}

/** "7h 12m", "12m", then "1:00" and "0:42" for the last minute, then "Time is up". */
export function clockText(msLeft: number): string {
  if (!(msLeft > 0)) return 'Time is up';
  // Rounded up, so it never says 0:00 while there's still time to pick.
  const seconds = Math.ceil(msLeft / 1000);
  return seconds <= 60 ? formatClock(seconds) : formatDurationShort(seconds);
}

type Instant = string | number | Date;

const ms = (t: Instant) => new Date(t).getTime();

/**
 * What time it is for the server, in ms. The phone's own clock can be hours
 * out, so it's only used to measure how long ago the server answered.
 */
export function serverTime(serverNow: Instant, fetchedAt: Instant, now: Instant): number {
  return ms(serverNow) + Math.max(0, ms(now) - ms(fetchedAt));
}

/**
 * Time left on the clock, never below zero, by the server's time.
 * Null without a deadline: the draft is paused or over.
 */
export function deadlineMsLeft(deadline: Instant, serverNow: Instant, fetchedAt: Instant, now: Instant): number;
export function deadlineMsLeft(
  deadline: Instant | null,
  serverNow: Instant,
  fetchedAt: Instant,
  now: Instant,
): number | null;
export function deadlineMsLeft(
  deadline: Instant | null,
  serverNow: Instant,
  fetchedAt: Instant,
  now: Instant,
): number | null {
  if (deadline == null) return null;
  return Math.max(0, ms(deadline) - serverTime(serverNow, fetchedAt, now));
}

/** The nearest icon the app's icon font has. Kinds without one share the default. */
const ACTIVITY_ICON: Partial<Record<ActivityKind, LeagueIcon>> = {
  run: 'stopwatch-outline',
  walk: 'walk-outline',
  hike: 'trail-sign-outline',
  cycle: 'bicycle-outline',
  spin: 'bicycle-outline',
  swim: 'water-outline',
  surfing: 'water-outline',
  row: 'boat-outline',
  kayaking: 'boat-outline',
  paddleboarding: 'boat-outline',
  basketball: 'basketball-outline',
  soccer: 'football-outline',
  football: 'american-football-outline',
  rugby: 'american-football-outline',
  tennis: 'tennisball-outline',
  pickleball: 'tennisball-outline',
  badminton: 'tennisball-outline',
  table_tennis: 'tennisball-outline',
  racquetball: 'tennisball-outline',
  squash: 'tennisball-outline',
  baseball: 'baseball-outline',
  softball: 'baseball-outline',
  golf: 'golf-outline',
  skiing: 'snow-outline',
  snowboarding: 'snow-outline',
  yoga: 'body-outline',
  pilates: 'body-outline',
  stretching: 'body-outline',
  dance: 'musical-notes-outline',
  hiit: 'flame-outline',
  crossfit: 'flame-outline',
};

const isActivityKind = (s: string): s is ActivityKind => (ACTIVITY_KINDS as readonly string[]).includes(s);

export function itemIcon(item: DraftItem): LeagueIcon {
  if (!item.startsWith('act:')) return 'barbell-outline';
  const kind = item.slice('act:'.length);
  return (isActivityKind(kind) && ACTIVITY_ICON[kind]) || 'pulse-outline';
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Chest · Barbell · 9 sessions". Something you haven't done lately just leaves the last part off. */
export function itemSubtitle(poolItem: PoolItem): string {
  const { type, muscle, equipment, sessions } = poolItem;
  const about = type === 'activity' ? ['Activity'] : [muscle, equipment].filter((s) => !!s).map((s) => capitalize(s!));
  if (about.length === 0) about.push('Exercise');
  if (sessions > 0) about.push(`${sessions} ${sessions === 1 ? 'session' : 'sessions'}`);
  return about.join(' · ');
}

export interface PoolFilter {
  query?: string;
  /** A muscle group as the pool names it. Null or left out for any. */
  muscle?: string | null;
  /** Null or left out for both. */
  type?: PoolItem['type'] | null;
  /** Items to leave out: the ones somebody already has. */
  hideTaken?: ReadonlySet<DraftItem>;
}

/** A searchScore from here up has a letter or more off: a guess at a typo, not what was typed. */
const NEAR_MISS = 5;

/**
 * What's left to pick, the things you do most first, then by name. A search
 * forgives typos the way the exercise picker does, with those guesses after
 * everything that really contains what was typed.
 */
export function searchPool(
  items: readonly PoolItem[],
  { query = '', muscle = null, type = null, hideTaken }: PoolFilter,
): PoolItem[] {
  const found: { item: PoolItem; nearMiss: boolean }[] = [];
  for (const item of items) {
    if (type && item.type !== type) continue;
    if (muscle && item.muscle !== muscle) continue;
    if (hideTaken?.has(item.item)) continue;
    const sublabel = [item.muscle, item.equipment].filter(Boolean).join(' ');
    const score = searchScore({ label: item.name, sublabel }, query);
    if (score != null) found.push({ item, nearMiss: score >= NEAR_MISS });
  }
  return found
    .sort(
      (a, b) =>
        Number(a.nearMiss) - Number(b.nearMiss) ||
        b.item.sessions - a.item.sessions ||
        a.item.name.localeCompare(b.item.name),
    )
    .map((f) => f.item);
}
