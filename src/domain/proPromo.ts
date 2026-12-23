/**
 * The Pro and free-trial banners: what they say and when they show. Pure, no
 * I/O: the store's offer comes in from src/lib/purchases.ts, the history
 * from src/lib/promoHistory.ts.
 *
 * Decided with Rhett (December 2026): show the free month where people feel
 * the gap (Today, after a workout, the friends feed), say what Pro adds and
 * the price after the trial (Apple requires both next to a trial), and never
 * nag: each place has its own pace, and "Not now" quiets it for weeks.
 */

import type { ProFeature } from './subscription';

/** Where a banner can show. */
export type PromoPlace = 'summary' | 'feed';

// --- The store's offer ------------------------------------------------------

/** The parts of a RevenueCat package the banners read. */
export interface PromoPackageLike {
  product: {
    priceString: string;
    /** ISO 8601, "P1M" or "P1Y". Null for a one-time purchase. */
    subscriptionPeriod?: string | null;
    /** iOS: the introductory offer, a free trial when its price is 0. */
    introPrice?: { price: number; periodUnit: string; periodNumberOfUnits: number; cycles: number } | null;
    /** Google Play: the offer RevenueCat would buy, with its free phase if any. */
    defaultOption?: {
      freePhase?: { billingPeriod: { unit: string; value: number } } | null;
      /** A discounted paid phase (after any free one), which the banner can't describe. */
      introPhase?: unknown;
    } | null;
  };
}

/**
 * Whether this person can still get the trial. On iOS RevenueCat asks Apple;
 * Google Play only offers a free phase to people who qualify, so Android
 * reads it from the offer itself.
 */
export type TrialEligibility = 'eligible' | 'ineligible' | 'unknown';

export interface TrialOffer {
  /** "1 month", "7 days": the free time this person gets, or null for none. */
  free: string | null;
  /** The price after the trial, formatted by the store: "$4.99". */
  price: string;
  /** "month" or "year". */
  per: string;
}

function unitWord(unit: string, n: number): string | null {
  const u = unit.toUpperCase();
  const word = u === 'DAY' ? 'day' : u === 'WEEK' ? 'week' : u === 'MONTH' ? 'month' : u === 'YEAR' ? 'year' : null;
  if (!word || !Number.isFinite(n) || n <= 0) return null;
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** "P1M" → "month", "P1Y" → "year", "P3M" → "3 months". */
function periodWord(iso: string | null | undefined): string | null {
  const m = /^P(\d+)([DWMY])$/.exec(iso ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  const unit = { D: 'DAY', W: 'WEEK', M: 'MONTH', Y: 'YEAR' }[m[2] as 'D' | 'W' | 'M' | 'Y'];
  if (n === 1) return unit.toLowerCase();
  return unitWord(unit, n);
}

/**
 * What the banner can promise this person, from the package it would sell
 * (Pro Monthly). Null when there is nothing to quote (no subscription
 * period, no price): the banner then says "See plans" and quotes nothing.
 * When eligibility is unknown on iOS, no trial is promised, as RevenueCat
 * advises, so nobody is shown a free month they then don't get.
 */
export function trialOffer(
  pkg: PromoPackageLike | null | undefined,
  platform: string,
  eligibility: TrialEligibility,
): TrialOffer | null {
  const product = pkg?.product;
  const per = periodWord(product?.subscriptionPeriod);
  if (!product || !per || !product.priceString) return null;

  let free: string | null = null;
  if (platform === 'ios') {
    const intro = product.introPrice;
    // A paid introductory price: the next charge isn't the regular price,
    // which the banner's one line can't say, so it quotes nothing.
    if (intro && intro.price > 0 && eligibility !== 'ineligible') return null;
    if (intro && intro.price === 0 && eligibility === 'eligible') {
      free = unitWord(intro.periodUnit, intro.periodNumberOfUnits * Math.max(1, intro.cycles));
    }
  } else if (platform === 'android') {
    // As on iOS: a discounted phase means the price after the trial isn't
    // the regular one.
    if (product.defaultOption?.introPhase && eligibility !== 'ineligible') return null;
    const phase = product.defaultOption?.freePhase?.billingPeriod;
    if (phase && eligibility !== 'ineligible') free = unitWord(phase.unit, phase.value);
  }
  return { free, price: product.priceString, per };
}

/** The banner's title. */
export function promoHeadline(offer: TrialOffer | null): string {
  return offer?.free ? `Try Pro free for ${offer.free}` : 'Get Rust Strength Pro';
}

/** The button. */
export function promoButtonLabel(offer: TrialOffer | null): string {
  return offer?.free ? 'Start free trial' : 'See plans';
}

/**
 * The terms under the button: the free time and the price after it, as
 * Apple's guideline 3.1.2 asks. Null when the price isn't known yet, so
 * nothing is promised without it.
 */
export function promoFinePrint(offer: TrialOffer | null): string | null {
  if (!offer) return null;
  if (offer.free) return `Free for ${offer.free}, then ${offer.price} a ${offer.per}. Cancel any time.`;
  return `Pro Monthly is ${offer.price} a ${offer.per}.`;
}

/**
 * What Pro unlocks in this build and on this phone, for the banner's list.
 * Workout photos are left out where they aren't offered (photoRegions.ts),
 * so the banner never sells something the buyer can't use.
 */
export function promoFeatures(list: readonly ProFeature[], photosHere: boolean): ProFeature[] {
  return list.filter((f) => f.available && (photosHere || f.feature !== 'photos'));
}

/**
 * The full list for the Pro page (ProUpsell): `first` (the feature the
 * person tapped into) leads, the rest keep their order.
 */
export function upsellFeatures(list: readonly ProFeature[], photosHere: boolean, first?: string): ProFeature[] {
  const all = promoFeatures(list, photosHere);
  const lead = all.filter((f) => f.feature === first);
  return [...lead, ...all.filter((f) => f.feature !== first)];
}

/** The Pro page's button: "Try one month free" while the store offers the trial. */
export function upsellButtonLabel(offer: TrialOffer | null): string {
  if (!offer?.free) return 'See plans';
  return `Try ${offer.free.replace(/^1 /, 'one ')} free`;
}

/** One line of the trial timeline: when, and what happens then. */
export interface TrialStep {
  when: string;
  what: string;
}

const MONTH_WORDS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The day the free time runs out, from the offer's "1 month" / "7 days".
 * Months and years keep the day of the month, or the month's last day when
 * it has none (Jan 31 + 1 month = Feb 28), as the stores count them.
 * Null for wording it can't read.
 */
export function trialEndDate(free: string, now: Date): Date | null {
  const m = /^(\d+) (day|week|month|year)s?$/.exec(free);
  if (!m) return null;
  const n = Number(m[1]);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (m[2] === 'day' || m[2] === 'week') {
    end.setDate(end.getDate() + n * (m[2] === 'week' ? 7 : 1));
    return end;
  }
  const months = m[2] === 'year' ? 12 * n : n;
  const target = new Date(end.getFullYear(), end.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(end.getDate(), lastDay));
  return target;
}

/**
 * A day-by-day view of the free trial for the Pro page: what happens today,
 * how to cancel and by when, and the day the price starts. Both stores renew
 * unless the trial is cancelled at least 24 hours before it ends, hence "a
 * day before". Null without a free trial to describe.
 */
export function trialTimeline(offer: TrialOffer | null, now: Date, platform: string): TrialStep[] | null {
  if (!offer?.free) return null;
  const end = trialEndDate(offer.free, now);
  if (!end) return null;
  const day = `${MONTH_WORDS[end.getMonth()]} ${end.getDate()}`;
  const store = platform === 'ios' ? 'App Store' : 'Google Play';
  return [
    { when: 'Today', what: 'Everything in Pro unlocks. Nothing to pay today.' },
    { when: `By ${day}`, what: `Cancel at least a day before in your ${store} subscriptions and you pay nothing.` },
    { when: day, what: `Pro Monthly starts at ${offer.price} a ${offer.per}.` },
  ];
}

/** How a feature reads inside a sentence. */
const IN_A_SENTENCE: Partial<Record<string, string>> = {
  nutrition: 'the food diary',
  coach: 'the AI coach',
  photos: 'workout photos',
};

/** "the food diary, the AI coach and workout photos": the one-line banners' list. */
export function promoFeatureLine(list: readonly ProFeature[]): string {
  const names = list.map((f) => IN_A_SENTENCE[f.feature] ?? f.title);
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The one line every Pro pitch uses (the banners, the photo card, its
 * upsell), so Pro reads the same wherever it is offered: "Pro adds the food
 * diary, the AI coach and workout photos."
 */
export function proPitch(list: readonly ProFeature[]): string {
  return list.length ? `Pro adds ${promoFeatureLine(list)}.` : 'See what Pro adds.';
}

// --- Pace -------------------------------------------------------------------

/** When each banner last showed and was dismissed on this phone (epoch ms). */
export interface PromoHistory {
  shown: Partial<Record<PromoPlace, number>>;
  dismissed: Partial<Record<PromoPlace, number>>;
}

export const NO_PROMO_HISTORY: PromoHistory = { shown: {}, dismissed: {} };

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How often each place may show: at most once every `everyDays` (0 = it
 * stays until dismissed), and not again for `quietDays` after "Not now".
 */
export const PROMO_PACE: Record<PromoPlace, { everyDays: number; quietDays: number }> = {
  summary: { everyDays: 7, quietDays: 30 },
  feed: { everyDays: 1, quietDays: 30 },
};

/** Whether a banner may show here now. Times in the future (a clock moved back) count as just now. */
export function shouldShowPromo(place: PromoPlace, history: PromoHistory, now: number): boolean {
  const pace = PROMO_PACE[place];
  const since = (t: number | undefined) => (t == null ? Infinity : Math.max(0, now - t));
  if (since(history.dismissed[place]) < pace.quietDays * DAY_MS) return false;
  if (pace.everyDays > 0 && since(history.shown[place]) < pace.everyDays * DAY_MS) return false;
  return true;
}

/** Reads a stored history, keeping only well-formed times. */
export function parsePromoHistory(raw: string | null): PromoHistory {
  if (!raw) return NO_PROMO_HISTORY;
  try {
    const data = JSON.parse(raw) as Partial<Record<'shown' | 'dismissed', Record<string, unknown>>>;
    const clean = (o: Record<string, unknown> | undefined) => {
      const out: Partial<Record<PromoPlace, number>> = {};
      for (const place of Object.keys(PROMO_PACE) as PromoPlace[]) {
        const t = o?.[place];
        if (typeof t === 'number' && Number.isFinite(t)) out[place] = t;
      }
      return out;
    };
    return { shown: clean(data?.shown), dismissed: clean(data?.dismissed) };
  } catch {
    return NO_PROMO_HISTORY;
  }
}
