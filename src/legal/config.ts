/**
 * Everything in the legal documents that depends on a business decision rather
 * than on the code.
 *
 * !! THE FIVE VALUES BELOW MUST BE FILLED IN BEFORE SUBMITTING TO THE
 *    APP STORE. They are not guesses to be left as-is — Apple requires a
 *    working support contact and a reachable privacy policy URL, and the
 *    documents are not enforceable without a real legal entity and a
 *    governing-law choice.
 */

export const LEGAL = {
  /** Trading/legal name of whoever publishes the app. */
  entity: 'Bluestem Software LLC',

  /** Monitored inbox for privacy requests and support. */
  contactEmail: 'support@bluestemsoftware.com',

  /**
   * The LLC's postal address, printed in the Privacy Policy. New Zealand's
   * Privacy Act (IPP 3) requires the name and address of the agency that
   * collects and holds the information. A registered agent's address or a PO
   * box is fine; it does not have to be a home address. One line, commas
   * between parts.
   */
  postalAddress: '308 6th St W, Park River, ND 58270',

  /**
   * Who is in charge of protecting personal information: the person Quebec's
   * Law 25 (s 3.1) and PIPEDA's accountability principle ask for. By default
   * that is the head of the business. Published by title, with contactEmail,
   * not by name.
   */
  privacyOfficerTitle: 'Privacy Officer',

  /**
   * Representatives for people in the UK and the EU, required because the LLC
   * has no office there: Article 27 of the UK GDPR and of the EU GDPR, and, for
   * the EU, Article 13 of the Digital Services Act (usually the same firm).
   * Fill in "Firm name, address, email" once appointed. Until then the
   * documents say one will be named before the app is offered there, so keep
   * the UK and EU storefronts off in App Store Connect while either is empty.
   */
  ukRepresentative: '',
  euRepresentative: '',

  /** US state whose law governs the Terms, normally where you live. */
  governingState: 'North Dakota',
  /**
   * The same state as the French Terms write it, after "l’État": with its
   * article, because French varies it ("du Dakota du Nord", "de l’Ohio").
   */
  governingStateFr: 'du Dakota du Nord',

  /**
   * Public URLs. Apple requires a privacy policy reachable from the App Store
   * listing itself, not only inside the app.
   */
  privacyPolicyUrl: 'https://bluestemsoftware.com/rust-strength/privacy.html',
  termsUrl: 'https://bluestemsoftware.com/rust-strength/terms.html',
  /**
   * The Consumer Health Data Privacy Policy, linked on its own from the site's
   * homepage, the App Store description and Privacy & legal in the app.
   */
  healthDataPolicyUrl: 'https://bluestemsoftware.com/rust-strength/health-data.html',
  /** The French translations, for Quebec (Charter of the French language, s 55). */
  termsFrUrl: 'https://bluestemsoftware.com/rust-strength/conditions.html',
  privacyFrUrl: 'https://bluestemsoftware.com/rust-strength/confidentialite.html',
  /**
   * Where the sign-up confirmation link lands. Must also be listed under
   * Supabase → Authentication → URL Configuration → Redirect URLs, or Supabase
   * ignores it and falls back to the Site URL.
   */
  emailConfirmedUrl: 'https://bluestemsoftware.com/rust-strength/email-confirmed.html',
  /**
   * How the AI coach handles self-harm and crisis messages: the protocol
   * California's SB 243 asks to be published on the website. Written by
   * scripts/build-legal.js from src/legal/coachSafety.ts. It's new in 1.7.0,
   * so unlike the pages above it has no old github.io address redirecting to
   * it.
   */
  coachSafetyUrl: 'https://bluestemsoftware.com/rust-strength/coach-safety.html',

  /**
   * How many days Anthropic keeps what the AI coach sends it, for example 30.
   * Copy it from the data retention terms for this account in the Anthropic
   * Console, and check there that API data isn't used for training. The
   * exceptions in the sentence come from Anthropic's privacy center ("How long
   * do you store my organization's data?", checked December 2, 2026). Until
   * it's filled in (0), the documents say so in brackets, npm run legal
   * refuses to sync the published site, and a production EAS build fails
   * (scripts/check-build-env.js).
   */
  anthropicRetentionDays: 30,

  // --- Settled by the decisions already made -------------------------------

  /** Product name shown in the documents. */
  appName: 'Rust Strength',

  /** Minimum age. 13+ keeps the app outside COPPA. */
  minimumAge: 13,

  /**
   * Minimum age in the EU, Iceland, Liechtenstein and Norway. The GDPR's age
   * of digital consent (Article 8) is as high as 16 in several of them, and the
   * app relies on consent for health information, which a younger child
   * there could not give without a parent. The phone's region decides which
   * applies; see src/domain/age.ts.
   */
  minimumAgeEea: 16,

  /**
   * Minimum age in Canada, decided November 7, 2026. Quebec's private-sector
   * privacy Act (s 4.1) needs a parent's consent to collect information from
   * a child under 14, and the phone's region ("CA") can't tell Quebec from the
   * rest of Canada, so 14 applies across Canada.
   */
  minimumAgeCanada: 14,

  /**
   * major.minor.patch. A major or minor bump is a material change: every
   * signed-in user is asked to accept again (see src/domain/consent.ts). A
   * patch — a clarification, a new contact address — asks nobody.
   */
  // 1.6.0 adds Rust Strength Pro (feature/subscriptions) and the food diary
  // it unlocks (feature/nutrition, app 1.2). Publish it only when Pro goes on
  // sale with 1.2; 1.5.0 is the running update.
  // It also carries 1.5.1, the New Zealand and Australia sections, and adds
  // Canada, the UK and the EU, explicit consent for health information, the
  // EU minimum age and sharing off by default. The French translations in
  // src/legal/fr must be updated with every change to this version.
  // 1.6.1: Resend sends the sign-up and password codes instead of Gmail, from
  // support@bluestemsoftware.com. A patch: the same job, a different provider.
  // 1.6.2: the support address moves to support@bluestemsoftware.com, a Zoho
  // Mail business mailbox, from consumer Gmail. A patch: a new contact address.
  // 1.7.0: the AI coach (app 1.3). Anthropic as a service provider, what the
  // coach reads and keeps, the stored 18+ answer, the coach-safety page, and
  // the COPPA statement. A minor bump, so everyone accepts again. Publish it
  // when 1.3 goes to App Review. The document URLs move to bluestemsoftware.com,
  // where the old github.io pages already redirect. emailConfirmedUrl moved
  // there with the Android app, so Supabase's Redirect URLs must list
  // the bluestemsoftware.com address. Before it was published, 1.7.0 also
  // took in Android: payments, cancelling and refunds through Google Play,
  // Google Maps on Android, and no step counting there.
  // 1.8.0: workout photos (the update after 1.3). Who can post (18+), what is
  // stored, the automatic check by Anthropic before friends see a photo, who
  // sees it, Report photo, how long photo files and their records are kept,
  // and the photo rules in the Terms. Written so it stays true before photos
  // ship: the photo parts apply "in versions of the app that offer them".
  // A minor bump, so everyone accepts again before they can post a photo.
  // 1.8.1: photos are US-only for now, and each photo keeps the internet
  // address it was sent from (for abuse reports). A patch: it sharpens what
  // 1.8.0 already described, before photos ship.
  // 1.9.0: free Pro months for inviting friends (migration 0056, app 1.4.0).
  // The rules in the Terms (who counts, the 1/4/9/+5 ladder, 6 a year, fair
  // use) and, in the Privacy Policy, the link between inviter and invited and
  // the months granted through RevenueCat. A minor bump: new terms, so
  // everyone accepts again.
  // 1.9.1: the starting questions (migration 0060, app 1.5): goal, why it
  // matters, experience and days a week, kept with the preferences and sent to
  // the coach with the rest of the summary. A patch: optional answers picked
  // from lists, of the same kind as the preferences already listed, sent to
  // the coach only once someone has answered them, and the coach's own
  // consent screen lists them for anyone turning it on. Published on
  // bluestemsoftware.com with only that change.
  // 1.9.2 (app 1.5): the one free coach note without Pro (migration 0061):
  // the same coach, the same consent and the same data, once, for someone who
  // turns the coach on to try it; and workout and streak reminders: local
  // notifications the phone schedules, like the rest alert, with nothing sent
  // to us and no push token. A patch, so nobody is asked to accept again.
  // 1.9.3 (app 1.6, the Q1 features): importing workouts from a Strong, Hevy
  // or Rust Strength CSV (migration 0062): the file is read on the phone and
  // not uploaded, what is stored (the workouts and sets, import_source and
  // import_key, the workout_import_calls record, kept while the account
  // exists), and that imports count for your own history, records,
  // suggestions and the coach but never for the feed, streaks, XP, levels,
  // trophies, the leaderboard, what friends see or a referral (Terms: the 3
  // workouts must be finished in the App). Exporting workouts as a CSV
  // through the share sheet, under access and portability; the monthly
  // recap and its share card; the files the app leaves in its temporary
  // storage. A patch, so nobody is asked to accept again: optional features
  // the person starts, of the same kind of training data the documents
  // already list, sent to nobody new, and the referral line only says that
  // a workout must be done in the App to count. Publish it with app 1.6, not
  // with 1.5.0: 1.9.2 goes live alone first.
  // 1.10.0 (the Q2 features): programs (0064: the program, training days,
  // place in it and target weights, as training data); body measurements and
  // private progress photos (0065: 18+, Pro, US-only to add, a private
  // bucket, never shared, never checked, never sent to the coach or
  // Anthropic, deleted at once and swept by photo-cleanup, listed in the
  // export, and the photo rules in the Terms); adaptive calorie goals (0066:
  // the estimate, suggestion and decision of each check-in, no deficit under
  // 18 or without a birth year, not read by the coach); the Strength Score
  // (worked out on the phone, the DOTS table choice kept on the phone, a
  // share card without bodyweight); and Apple Health / Health Connect sync
  // (what is written and read, weigh-ins read reaching the account and the
  // coach, no iCloud storage of the app's own, Google's Limited Use statement). A minor bump,
  // so everyone accepts again: measurements and body photos are new kinds of
  // health data, the Health Data policy promises separate consent before
  // health data is collected or shared in a way it doesn't describe, Apple
  // Health and Health Connect are new places health data goes, and a
  // weigh-in read from them can reach Anthropic. The Terms gain new rules
  // for progress photos too. Publish it with the app version that ships
  // these features, not before.
  // 1.10.1 (Leagues, migration 0067): free leagues with a draft, weekly goals
  // and points, and nothing to win: what a league keeps (its name, team
  // names, the draft, goals and starters, points and the numbers behind them,
  // the usual week, the week off, cheers, invites, and wrong join codes for
  // about an hour), what the other people in it see (which goals, how close,
  // points; never weights, distances or steps), what leaving or deleting the
  // account removes ("Former member" keeps the final points), how long
  // leagues are kept, and the Leagues rules in the Terms. A patch, so nobody
  // is asked to accept again: nobody is in a league until they join one, the
  // join screen asks for its own consent (consented_at and consent_version,
  // kept with the team) and says what the league will see, and the points
  // come from the same training data the documents already list. Publish it
  // with the app version that ships leagues, together with or after 1.10.0,
  // not before.
  version: '1.10.1',

  /** Last substantive edit to the documents. */
  lastUpdated: 'December 23, 2026',
  /** The same date, as the French translations write it. A test keeps the two in step. */
  lastUpdatedFr: '23 décembre 2026',

  /** Where the app is offered. Drives which privacy laws the documents address. */
  region: 'United States, New Zealand, Australia, Canada, the United Kingdom and the European Economic Area',
} as const;

/**
 * A representative's details, or the promise to name one first. `where` reads
 * after "offered in", in the document's language.
 */
export function representative(details: string, where: string, lang: 'en' | 'fr' = 'en'): string {
  if (details.trim()) return details.trim();
  return lang === 'fr'
    ? `sera nommé ici avant que ${LEGAL.appName} soit offert ${where}`
    : `to be named here before ${LEGAL.appName} is offered in ${where}`;
}

/**
 * The Privacy Policy's sentence on Anthropic's retention and training terms.
 * Until LEGAL.anthropicRetentionDays is filled in it reads as a bracketed note, so
 * an unfinished draft can't pass for the real thing.
 */
export function anthropicRetentionSentence(lang: 'en' | 'fr' = 'en'): string {
  const days: number = LEGAL.anthropicRetentionDays;
  if (lang === 'fr') {
    return days > 0
      ? `Anthropic n’utilise pas ces renseignements pour entraîner ses modèles et les supprime dans les ${days} jours, sauf s’il doit les conserver plus longtemps pour faire respecter sa politique d’utilisation (jusqu’à 2 ans pour un contenu signalé) ou si la loi l’exige.`
      : '[Durée de conservation chez Anthropic : à confirmer dans la console Anthropic.]';
  }
  return days > 0
    ? `Anthropic does not use it to train its models and deletes it within ${days} days, unless it has to keep it longer to enforce its usage policy (up to 2 years for content flagged as breaking it) or the law requires it.`
    : '[Anthropic retention: to be confirmed in the Anthropic Console.]';
}

/** True while a placeholder is still unfilled — surfaced in-app during dev. */
export function hasUnresolvedPlaceholders(): boolean {
  if (!(LEGAL.anthropicRetentionDays > 0)) return true;
  return [
    LEGAL.entity,
    LEGAL.contactEmail,
    LEGAL.postalAddress,
    LEGAL.governingState,
    LEGAL.privacyPolicyUrl,
    LEGAL.termsUrl,
  ].some(
    (v) =>
      v.includes('TODO') ||
      // Catches values pasted in while leaving the placeholder brackets on,
      // e.g. '[Rhett Lindell]' — which would print the brackets verbatim.
      /[[\]]/.test(v) ||
      v.trim().length === 0,
  );
}
