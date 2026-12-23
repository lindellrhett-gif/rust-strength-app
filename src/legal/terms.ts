import { LEGAL, representative } from './config';

/**
 * Terms of Service.
 *
 * Scoped to what this app actually is: a no-ads workout tracker with an
 * opt-in friends feature, free at its core, with Rust Strength Pro (the food
 * diary) sold through Apple and Google Play. Clauses that would not apply (our own payment
 * processing, marketplace rules) are deliberately absent.
 *
 * src/legal/fr/terms.ts is its French translation. Change both together.
 */
export const TERMS_OF_SERVICE = `# Terms of Service

**Last updated: ${LEGAL.lastUpdated}**

These Terms are an agreement between you and ${LEGAL.entity} ("we", "us") covering your use of ${LEGAL.appName} (the "App"). By creating an account you agree to them.

## 1. Not medical or fitness advice

**Read this section carefully.**

${LEGAL.appName} is a logging and calculation tool. It is **not** a medical device, a healthcare service, a personal trainer, or a substitute for professional advice.

- The weight suggestions are produced by a **mathematical formula** applied to numbers you type in. They are estimates, not a prescription.
- The estimated one-rep max is an **estimate**, not a measurement, and not a safe target.
- Generated workouts are **general suggestions** built from your equipment and history, not a program designed for you by a professional.
- Programs are **general plans** from the App's library. Their weights come from a formula applied to what you log, and they are not designed for you by a professional.
- Distance, pace, elevation, steps and calories from a recorded run are **estimates** from your phone's GPS and motion sensors, which can be wrong, especially near tall buildings, under trees or in tunnels. So are the distance and active calories the App saves to Apple Health or Health Connect.
- The Strength Score and lift levels are **estimates** from a public formula (DOTS) and the App's own rough guides by bodyweight multiple. They are not a standard, a test result or a measure of your health.
- Trophies, streaks and league points are for motivation. Nothing in the App is a recommendation to train through pain, injury, or exhaustion.
- Calories and nutrients in the food diary come from food labels, USDA FoodData Central, Open Food Facts (whose entries are added by its users) and what you type in. They can be wrong or missing. Check the label when it matters to you.
- The calorie goal is an **estimate** from a standard equation (Mifflin-St Jeor) and the numbers you enter. It is not a diet plan or nutrition advice. Weight-loss goals are offered only to adults, going by the birth year you enter.
- The adaptive calorie goal is an **estimate** from the food, exercise and weigh-ins you log and the goal calculator's answers, and is only as good as your logging. It is not a measurement, a diet plan or medical advice. It suggests weight-loss goals only to adults, going by the birth year you enter.

**The AI coach.** The coach's answers, workout notes and check-ins are written by artificial intelligence from the information you log. They can be wrong or incomplete, and they are not medical, nutritional or professional advice. The coach is not a person, a therapist or a counsellor. Don't use it in place of a doctor, physiotherapist, dietitian or qualified coach, and stop and get help if something hurts. You are responsible for what you decide to do. If you are thinking about hurting yourself, contact a crisis line or emergency services, not the coach: how the coach responds to those messages is set out at ${LEGAL.coachSafetyUrl}

**Lifting weights carries a real risk of serious injury.** You are solely responsible for deciding what is safe for you. Consult a qualified physician or trainer before starting or changing a training program, particularly if you have any medical condition or injury. Do not attempt a weight because the App suggested it. Use appropriate form, equipment, and spotters.

**Changing how you eat can affect your health.** Talk to a doctor or registered dietitian before you do, especially if you are pregnant or breastfeeding, have a medical condition, or have had an eating disorder. Do not rely on the food diary to manage a medical condition, such as diabetes or a food allergy.

**Running outdoors has its own risks.** Watch where you are going, not your phone, and obey traffic laws. Maps and saved routes do not tell you whether a route is safe, legal or open to the public.

## 2. Eligibility

You must be at least ${LEGAL.minimumAge} years old, at least ${LEGAL.minimumAgeCanada} if you live in Canada, or at least ${LEGAL.minimumAgeEea} if you live in the European Union, Iceland, Liechtenstein or Norway. By creating an account you confirm that you are. If you are under 18, you should have a parent or guardian review these Terms.

## 3. Your account

You are responsible for keeping your password, or the Apple ID or Google account you sign in with, secure, and for activity under your account. Give us accurate information and keep it current. Tell us at ${LEGAL.contactEmail} if you believe your account has been accessed without your permission.

One account per person. Do not share, sell or transfer your account.

## 4. Acceptable use

The App has a social layer where other users can see your username, display name and training stats, and leagues, where people who may not be your friends can see your username, team name and points. When you type or post anything visible to another person, or use the App at all, you agree not to:

- Harass, threaten, bully, stalk or abuse anyone
- Impersonate any person or organisation, or pick a username, display name, team name or league name suggesting you are someone you are not
- Use obscene, hateful, sexually explicit, or discriminatory names or text
- Post anything unlawful, or that infringes anyone's rights
- Post or name anything that encourages suicide, self-harm or an eating disorder
- Threaten violence, or promote terrorism or violent extremism
- Offer, sell or promote illegal drugs, other controlled substances (including anabolic steroids) or weapons
- Spam other users or send unsolicited promotions
- Attempt to access another user's account or data
- Probe, scan, overload, reverse-engineer, scrape or disrupt the service
- Use automated means to create accounts or extract data
- Use the App to build a competing product
- Try to make the AI coach produce harmful content, get around its limits or safety rules, or use it for anything other than your own training

**Photos (in versions of the App that offer them).** You must be 18 or older to add photos, whether workout photos or private progress photos. Only post photos you took or have the right to share, and add only photos of yourself as progress photos. Don't post nudity or sexual content, anything sexualising someone under 18, violence or graphic injury, self-harm, hate symbols, illegal drug use, threatening weapons, or anyone's private documents. These rules apply to progress photos too, even though nobody else sees them. Workout photos are checked automatically before they're shown, and we remove photos and suspend accounts that break these rules. Progress photos are not checked automatically or reviewed, because only you can see them, but if we learn that one breaks these rules, we may delete it and suspend your account. We report child sexual abuse material to the authorities.

### Leagues

Where the App offers leagues, you can play a season against other people, scored on your own training. Leagues are free.

- **For fun only.** There is no entry fee, no prize and no money in a league, and points are worth nothing outside it. Don't use the App to bet on a league or to collect money for one.
- **Apple and Google.** Apple and Google are not sponsors of leagues and are not involved in them in any way.
- **Points.** The App works out points automatically from what you log. They can be off, for example if a workout reaches us after the week is final. The result the App shows stands.
- **Names.** League names and team names must follow the rules above. We may rename or remove a league or a team name that breaks them.
- **Train within your limits.** Everything in Section 1 applies in a league too. Points stop at your goal, and rest counts: rest days can be one of your goals. If you're sick or hurt, take the week off. Never train through pain, injury or illness for points.
- **The people in it.** They may not be your friends. When you join, the App asks you to agree to what they will see, and the Privacy Policy sets it out. You can leave a league at any time.
- **Changes.** We may change how leagues work, or end them, at any time, even during a season.

## 5. Content you create

You keep ownership of everything you enter — your training data, names, notes, photos and preferences. You grant us only the permission needed to run the service for you: to store your content, display it back to you, show the parts you have chosen to share with the friends you have accepted, show the people in a league you join what the Privacy Policy describes, and have workout photos checked automatically by our service provider before they are shown.

We do not claim ownership of your content, and we do not use it for marketing.

You are responsible for your content and confirm you have the right to post it.

## 6. Reporting and enforcement

If someone's username, display name or behaviour breaks these rules, report them from their profile in the App, or email ${LEGAL.contactEmail}. To report a workout photo, tap the ••• button on the post. To report someone in a league, or a team name or league name, tap ••• by their name in its League settings, under People. You can also block any user immediately, which removes any friendship and hides you from each other. In a league you are both in, it hides your names from each other, but your points still show.

**Anyone can report illegal content**, with or without an account. Email ${LEGAL.contactEmail} saying where it is in the App and why you believe it is illegal.

We review reports and may remove content, restrict features, or suspend or terminate accounts that break these Terms or the law. We aim to act on reports of abusive content within 24 hours. We may act without notice where someone's safety is at risk. A person reviews every report. Where the App offers workout photos, they are also checked automatically before they're shown, and a photo that fails the check isn't posted.

**When we act, we tell you why.** If we remove something you wrote, or restrict, suspend or end your account, we tell you what we did, what rule or law it was based on, and how to challenge it, unless the law or someone's safety prevents us. If you think we got it wrong, email ${LEGAL.contactEmail} and a person will review the decision. You can also email us to complain about how we handle reports or content, or about how we meet our duties under the UK Online Safety Act, and we will reply.

**Contact point.** For users and authorities, including under the EU Digital Services Act: ${LEGAL.contactEmail}, in English or French. Our legal representative in the European Union: ${representative(LEGAL.euRepresentative, 'the European Union')}.

## 7. Copyright

If you believe content in the App infringes your copyright, email ${LEGAL.contactEmail} with a description of the work, where it appears, your contact details, a statement that you believe the use is unauthorised, and a statement under penalty of perjury that your notice is accurate and you are authorised to act. We will remove infringing material and may terminate repeat infringers.

## 8. Our content

The App itself — its code, design, text, icons and branding — belongs to us or our licensors. Open-source software in the App, and the food data from USDA FoodData Central and Open Food Facts, are used under their own licences, which the App lists under **Profile → Privacy & legal → Acknowledgements**. We grant you a personal, non-exclusive, non-transferable, revocable licence to use the App for your own non-commercial use. You may not copy, modify, distribute, sell or create derivative works from it.

## 9. ${LEGAL.appName} Pro

The App's core features are free. ${LEGAL.appName} Pro is an optional upgrade that adds extra features, which the App lists before you buy. It is sold as a monthly or yearly subscription, or as a one-time Lifetime purchase.

- **Price and billing.** The price is shown in the App before you confirm. Payment is taken by the store you buy from, not by us: by Apple through your Apple ID on iPhone, or by Google through Google Play on Android. It is subject to that store's terms.
- **Automatic renewal (monthly and yearly).** A subscription renews automatically at the end of each period, at the then-current price, unless you cancel before the period ends (on iPhone, at least 24 hours before). On iPhone, Apple charges the renewal within the 24 hours before the period ends.
- **Lifetime.** A single payment that unlocks Pro for as long as we offer Pro in the App. It does not renew and there is nothing to cancel. "Lifetime" means the life of the Pro service, not your lifetime: if we stop offering the App or Pro, Lifetime access ends with it.
- **Free trials.** If a free trial is offered, you are charged when it ends unless you cancel before then. On iPhone, any unused part of a free trial ends when you buy a subscription.
- **Cancelling.** You can cancel at any time: on iPhone in Settings > your name > Subscriptions, and on Android in the Play Store app > your profile > Payments & subscriptions > Subscriptions. Pro then stays active until the end of the period you have paid for. Deleting the App or your account does not cancel your subscription.
- **Refunds.** On iPhone, purchases are handled by Apple, so refund requests go to Apple under its policies; we cannot issue refunds ourselves. On Android, you can ask Google Play for a refund under its policies, or email us at ${LEGAL.contactEmail}, as we can refund a Google Play purchase.
- **Price changes.** If the price changes, the store you bought from tells you in advance and, where its rules or the law require, asks you to agree before you are charged the new price.
- **The AI coach.** Pro includes the AI coach, with limits on how many messages you can send: 20 in any 24 hours and 150 in any 30 days. Workout notes and weekly check-ins don't count toward them. We may change these limits, or the AI provider, to keep the coach working and affordable; if we lower the limits we will say so in the App first. Without Pro, you can turn the coach on for one free note after a workout, once per account.
- **Changes to Pro.** We may add, change or remove Pro features. If a change materially reduces what Pro includes, we will tell you before it takes effect, and you can cancel.

### Free months for inviting friends

Where the App offers it, you can earn free months of ${LEGAL.appName} Pro by inviting friends.

- **Who gets the reward.** Only the person who invited the friend. The invited friend gets nothing for joining.
- **When a friend counts.** The friend must create a new account, enter your username when the App asks who invited them (within their first 7 days), become your friend in the App, and, within their first 14 days, finish 3 workouts in the App with at least 3 working sets each, started on at least 2 different calendar days in Coordinated Universal Time (UTC). Workouts imported from a file don't count. We check about once an hour. A friend who still hasn't counted at the first check after 21 days from entering your username can no longer count, so a step finished just before then may be too late. A friend counts only once, and only for one person.
- **What you earn.** One free month (30 days) of Pro when your first friend counts, another at 4 friends, another at 9, and another for every 5 after that. You can earn at most 6 free months in any 365 days. A month usually arrives within a few hours, and starts after any free month already running.
- **If you already pay.** If you pay for Pro through the App Store or Google Play, a month you earn is kept and starts when your paid plan ends; it does not pause or reduce your billing. Lifetime members don't earn months.
- **No cash value.** Free months can't be exchanged for money or transferred to someone else, and they end if your account is deleted.
- **Fair use.** We may hold a reward for review, for example when several are earned within a few days, and may withhold or withdraw rewards, or end your participation, if we believe accounts were created or used only to earn rewards (such as fake or duplicate accounts).
- **Changes.** We may change or end this program at any time. Months already granted stay on your account.

## 10. Availability

We may change, suspend or discontinue any part of the App at any time. We do not guarantee it will be available, uninterrupted, or error-free. We may impose limits on storage or usage.

**Keep your own records of anything important to you.** Use the data export tool in the App to download a copy, or export your workouts as a CSV file.

## 11. Ending your account

You may delete your account at any time from **Profile → Privacy & legal → Delete account**. This permanently deletes your data and cannot be undone. Workout photos that were reported or held for review may be kept for a time, as the Privacy Policy explains. If you're in a league whose draft has started, your team stays in it as "Former member" with only its final points.

We may suspend or terminate your account if you break these Terms, if required by law, or if we stop operating the App.

## 12. Disclaimers

**THE APP IS PROVIDED "AS IS" AND "AS AVAILABLE", WITHOUT WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, TITLE, AND NON-INFRINGEMENT.**

We do not warrant that the App will meet your requirements, be uninterrupted or error-free, that defects will be corrected, or that any calculation, estimate or suggestion it produces is accurate or appropriate for you.

Some jurisdictions do not allow the exclusion of certain warranties, so parts of this section may not apply to you.

## 13. Limitation of liability

**TO THE MAXIMUM EXTENT PERMITTED BY LAW, WE WILL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, EXEMPLARY OR PUNITIVE DAMAGES, OR FOR ANY LOSS OF PROFITS, DATA, GOODWILL, OR PERSONAL INJURY, ARISING FROM YOUR USE OF THE APP.**

**OUR TOTAL LIABILITY FOR ALL CLAIMS RELATING TO THE APP WILL NOT EXCEED ONE HUNDRED US DOLLARS ($100).**

Some jurisdictions do not allow limiting liability for personal injury or gross negligence, so parts of this section may not apply to you. Nothing here limits liability that cannot be limited by law.

## 14. Indemnification

To the extent the law allows, you agree to indemnify and hold harmless ${LEGAL.entity} from claims, damages and reasonable legal fees arising from your use of the App, your content, or your breach of these Terms.

## 15. Governing law and disputes

These Terms are governed by the laws of the State of ${LEGAL.governingState}, without regard to conflict-of-law rules.

Please contact us at ${LEGAL.contactEmail} first — most issues can be resolved informally. If we cannot resolve a dispute within 30 days, it will be brought in the state or federal courts located in ${LEGAL.governingState}, and you and we consent to that jurisdiction.

Nothing here prevents either of us from bringing a claim in small-claims court.

**If you live outside the United States**, choosing ${LEGAL.governingState} law does not take away the protection of the consumer laws where you live that cannot be overridden by agreement, and if those laws let you bring a claim in your local courts, you still can.

- **Australia.** If you are a consumer, nothing in these Terms excludes, restricts or modifies any guarantee, right or remedy you have under the Australian Consumer Law.
- **New Zealand.** If you are a consumer, nothing in these Terms limits your rights under the Consumer Guarantees Act 1993 or the Fair Trading Act 1986.
- **Canada.** If you live in Quebec, nothing in these Terms limits your rights under Quebec's Consumer Protection Act, and you can bring a claim in the courts of Quebec.
- **United Kingdom and European Union.** If you are a consumer, you keep the rights the consumer law where you live gives you, and you can bring a claim in the courts where you live.

## 16. Apple and Google

These Terms are between you and us, not with Apple or Google. Apple and Google are not responsible for the App or for any claims about it, and are third-party beneficiaries of these Terms with the right to enforce them against you. Your use is also subject to the applicable App Store or Google Play terms.

## 17. Changes

We may update these Terms. If the change is material we will update the date above and ask you to accept the new version in the App. Continuing to use the App after that means you accept the change.

## 18. General

If any provision is unenforceable, the rest stays in force. Our not enforcing a provision is not a waiver of it. These Terms, with the Privacy Policy, are the whole agreement between us.

**Languages.** These Terms and the Privacy Policy are available in English and in French (${LEGAL.termsFrUrl} and ${LEGAL.privacyFrUrl}, and in the App under **Profile → Privacy & legal**). Both versions are equally valid. You can read either before you agree.

## 19. Contact

${LEGAL.entity}
${LEGAL.postalAddress}
${LEGAL.contactEmail}
`;
