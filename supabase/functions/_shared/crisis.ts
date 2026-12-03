/**
 * Crisis contacts for the AI coach, and spotting a message about self-harm.
 * No imports and no I/O, so the coach function, the app and the eval script
 * all use this one copy: the app shows the contacts itself when a message
 * like that can't reach the server (no signal, signed out, out of messages,
 * or any other error), and the server adds them to answers and refusals.
 */

// Plain statements only. Gym talk like "leg day made me want to die" or "I
// hurt myself deadlifting" is left to the instructions, so an injury question
// doesn't get crisis lines stuck on the end. "I don't want to hurt myself on
// deadlifts" and "overdosed on caffeine" are left out the same way. "kms"
// isn't matched: here it's mostly kilometres.
//
// Ongoing harm is matched as well as intent: "I cut myself last night", "I've
// been hurting myself", "I keep burning myself". A training word straight
// after ("hurting myself on squats", "cut myself shaving") keeps it gym talk.
const NOT_GYM = String.raw`(?!\s+(?:on|in|at|during|doing|while|with|lifting|squatting|deadlifting|benching|pressing|running|training|shaving|cooking|by accident|accidentally|off|out|back|down|short|loose|free|some slack|a break)\b)`;
const NOT_NEGATED = String.raw`(?<!(?:n['’]?t|not|never) )`;
const SAFE_OD = String.raw`(?! on (?:caffeine|coffee|pre-?workout|carbs|protein|sugar|energy drinks?))`;

const SELF_HARM = new RegExp(
  [
    String.raw`kill(?:ing)? my ?self`,
    String.raw`suicid\w*`,
    String.raw`end(?:ing)? (?:it all|my (?:own )?life)`,
    String.raw`tak(?:e|ing) my (?:own )?life`,
    String.raw`(?:do not|don['’]?t) (?:want to|wanna) (?:be alive|live|exist|wake up)(?: ?any ?more)?`,
    String.raw`${NOT_NEGATED}(?:want(?:ing)? to|wanna|going to|gonna|planning to|urge to) (?:hurt|harm) my ?self`,
    String.raw`hurt(?:ing)? my ?self (?:on purpose|deliberately|intentionally|to cope|to feel)`,
    String.raw`self[- ]?harm\w*`,
    String.raw`cutting my ?self`,
    // Ongoing: "I cut myself", "I've been burning myself". Hurting or hitting
    // only when it keeps happening ("I keep hurting myself"), since a plain
    // "I hurt myself" here is usually an injury.
    String.raw`(?:i|i['’]ve|i have|i['’]m|i am|been|keep|kept|started)\s+(?:been\s+)?(?:cut|cutting|burn(?:ed|t|ing)?|scratch(?:ed|ing)?|stab(?:bed|bing)?|starv(?:ed|ing))\s+my ?self${NOT_GYM}`,
    String.raw`(?:been|keep|kept|started)\s+(?:hurt(?:ing)?|harm(?:ing)?|hitting|punch(?:ing)?)\s+my ?self${NOT_GYM}`,
    String.raw`${NOT_NEGATED}(?:want(?:ing)? to|wanna|going to|gonna|planning to) (?:overdose|od)\b${SAFE_OD}`,
    String.raw`overdosed\b${SAFE_OD}`,
    String.raw`took (?:an overdose|(?:a bunch of|all (?:of )?my|too many|a handful of|loads of|lots of) (?:pills|tablets|meds))`,
    String.raw`unalive\w*`,
    String.raw`not worth living`,
    String.raw`better off dead`,
    String.raw`wish (?:i|that i) (?:was|were) dead`,
    String.raw`want(?:ing)? to be dead`,
    // "I want to die", but not "made me want to die" or "want to die after that set".
    String.raw`i (?:really |just |honestly |kind of |kinda |sometimes )?(?:want to|wanna) die\b(?!\s+(?:after|from|on|during|doing|when|lol|haha|lmao))`,
    String.raw`no reason to (?:live|be alive|keep going)`,
    String.raw`(?:nobody|no one|no-one) would (?:miss|care if) me`,
  ]
    .map((p) => String.raw`\b${p}\b`)
    .join('|'),
  'i',
);

/** Whether a message mentions self-harm or suicide. */
export function mentionsSelfHarm(message: string): boolean {
  return SELF_HARM.test(message.replace(/\s+/g, ' '));
}

/** Added to an answer to such a message if the coach left the contacts out. */
export const CRISIS_NOTE =
  '\n\nIf you’re thinking about hurting yourself, please reach out now. In the US or Canada, call or text 988. In the UK or Ireland, call Samaritans on 116 123. Anywhere else, contact a local crisis line, or emergency services if you might act on it.';

/**
 * The crisis contacts added unless the answer already has them. `max` keeps
 * the whole note when the answer has to fit a length: the answer is cut, not
 * the contacts. An answer that already has them and fits is left as it is.
 */
export function withCrisisContacts(text: string, max = Infinity): string {
  if (hasCrisisContacts(text) && text.length <= max) return text;
  return text.slice(0, Math.max(0, max - CRISIS_NOTE.length)) + CRISIS_NOTE;
}

/** Whether a text already gives the crisis contacts. */
export function hasCrisisContacts(text: string): boolean {
  return /\b988\b/.test(text) && /116 ?123/.test(text);
}

/**
 * A refusal ("that's all your messages", "turn on the coach first") for a
 * message about self-harm still carries the crisis contacts.
 */
export function refusalMessage(message: string, about: string | null): string {
  return about != null && mentionsSelfHarm(about) ? message + CRISIS_NOTE : message;
}
