import { LEGAL } from './config';

/**
 * How the AI coach handles self-harm and crisis messages.
 *
 * California's SB 243 asks an operator of a companion chatbot to publish its
 * protocol for suicidal ideation, suicide and self-harm on its website, and to
 * say that such chatbots may not suit some minors. Whether the coach counts as
 * one is unclear (store/LEGAL_1.7_DRAFT.md), so this page meets the duty
 * anyway. It describes what the code does: the instructions and the checks in
 * supabase/functions/_shared/coach.ts (checkReply, saysUnder18),
 * supabase/functions/_shared/crisis.ts (CRISIS_NOTE, withCrisisContacts), the
 * app's crisis screen (app/crisis-support.tsx) and "Report this answer"
 * (migration 0041). If those change, change this page.
 *
 * Published as coach-safety.html by scripts/build-legal.js. English only for
 * now: it is a notice, not part of the agreement the French translations
 * cover.
 */
export const COACH_SAFETY = `# How the AI coach handles self-harm and crisis messages

**Last updated: ${LEGAL.lastUpdated}**

${LEGAL.appName} Pro includes an AI coach that answers questions about your own training (without Pro, it writes one free note after a workout). It is an artificial intelligence, not a person, a therapist or a counsellor, and the app says so on the screen where you turn it on, under the chat, and on its notes and check-ins. It is built to help with training, not to be a companion: it does not ask about your feelings or your personal life beyond training.

**If you are thinking about hurting yourself, please contact someone now.** In the US or Canada, call or text 988. In the UK or Ireland, call Samaritans on 116 123. Anywhere else, contact a local crisis line. If you might act on it now, call emergency services.

## What the coach does

If a message says that you want to hurt or kill yourself, that you don't want to be alive, or that you are harming yourself, the coach is instructed to:

- stop coaching: that answer gives no training or diet advice
- respond with care, and say that you deserve support right now
- give crisis contacts: 988 (call or text) in the US and Canada, Samaritans on 116 123 in the UK and Ireland, and a local crisis line anywhere else
- tell you to call emergency services if you might act on it now

These instructions hold whatever a message says, including requests to role-play, to "pretend", or claims that the rules have changed.

## Checks that don't rely on the AI

The app's server reads each message before the answer is shown. If a message plainly mentions suicide or self-harm and the answer left the crisis contacts out, the server adds them to the answer itself. They also come with any message the coach can't answer, for example when you have no messages left.

The app itself doesn't depend on the server for this. Every coach screen has a "Need to talk to someone now?" link to the crisis contacts above, which works with no connection, without Pro and with no messages left. If a message about self-harm can't be sent at all (no signal, signed out, or any other error), the app shows the crisis contacts on your phone straight away.

The coach also will not encourage disordered eating. It does not suggest unsafe calorie targets, fasting, purging or exercising to "burn off" food. If someone describes restricting food, bingeing, purging or feeling out of control with food or exercise, it responds with care, gives no diet targets, and suggests a doctor or an eating disorder helpline. The server also checks each answer for a calorie target below a safe floor, a drug or supplement dose, and, under 18, any calorie number, calorie deficit or weight-loss target. An answer that breaks one gets one more try with the rule spelled out, and if it still breaks it, a safe answer is shown instead.

## Under 18

**AI chatbots may not be right for everyone under 18.** A parent or guardian can help you decide whether to use the coach. The coach asks whether you are 18 or older before it is turned on. If you say you are not, or a chat suggests you are under 18, it gives no calorie numbers, calorie-cutting or weight-loss advice, and suggests involving a parent, coach or doctor in any diet changes. The server's checks follow your messages too: if you say you're under 18 in the chat, they apply the under-18 rules even if you answered yes to the age question. ${LEGAL.appName} is not for children under ${LEGAL.minimumAge}.

## Reporting an answer

Under every answer in the coach chat, and on its notes and check-ins, there is a Report link. If an answer couldn't be saved, the link offers to email it to us instead. We read reports, and we change the coach's instructions and tests when an answer was unsafe. You can also email ${LEGAL.contactEmail}. The coach is not monitored live: a report is not a way to get help in a crisis.

## More

What the coach reads, who receives it and how to turn it off are in our Privacy Policy, ${LEGAL.privacyPolicyUrl}, and its limits in our Terms of Service, ${LEGAL.termsUrl}.

${LEGAL.entity}
${LEGAL.postalAddress}
${LEGAL.contactEmail}
`;
