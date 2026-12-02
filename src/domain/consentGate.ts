/**
 * Whether the app may open for a signed-in person, given what is known about
 * their consent to the Terms, the Privacy Policy and their health information.
 *
 * The app records health data, so nothing that records it opens until the
 * consent is confirmed (store/SECURITY_AUDIT_2026-12.md, High 4). A brand-new
 * Apple or Google account has a session before it has consent, so "the
 * profile hasn't loaded yet" must not count as consent. The person's own
 * last acceptance, remembered on the phone, does count, so a slow or offline
 * start doesn't lock someone out of their own training.
 */
import { needsConsent, type ConsentRecord } from './consent';

/**
 * open: the app opens. ask: the consent screen. checking: still finding out.
 * unknown: the profile couldn't be loaded and nothing on the phone says they
 * agreed, so they're offered Try again or Sign out.
 */
export type ConsentGate = 'open' | 'ask' | 'checking' | 'unknown';

export interface ConsentGateInput {
  signedIn: boolean;
  /** Mid password reset: the reset form stays on screen. */
  recovering: boolean;
  /** From the profile, once it has loaded (from the server or the cache). */
  profile: ConsentRecord | null;
  /** The profile couldn't be loaded. */
  profileFailed: boolean;
  /** The version agreed to on the consent screen in this session, if any. */
  acceptedNow: string | null;
  /** The version this account last agreed to on this phone; undefined while it's read. */
  remembered: string | null | undefined;
  currentVersion: string;
}

export function consentGate(s: ConsentGateInput): ConsentGate {
  if (!s.signedIn || s.recovering) return 'open';
  if (s.acceptedNow === s.currentVersion) return 'open';
  if (s.profile) return needsConsent(s.profile, s.currentVersion) ? 'ask' : 'open';
  // Remembered only once the age was confirmed too, so only the version matters.
  if (s.remembered && !needsConsent({ termsVersion: s.remembered, ageConfirmedAt: 'confirmed' }, s.currentVersion)) {
    return 'open';
  }
  if (s.remembered === undefined) return 'checking';
  return s.profileFailed ? 'unknown' : 'checking';
}
