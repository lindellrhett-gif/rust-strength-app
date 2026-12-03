/**
 * Nothing that records health data opens before the person's consent is
 * confirmed. A new Apple or Google account has a session before it has
 * consent, so a profile that hasn't loaded yet must not count as consent,
 * while the person's own earlier agreement on this phone still opens the app
 * with no signal.
 */
import { consentGate, type ConsentGateInput } from '../src/domain/consentGate';

const CURRENT = '1.6.2';
const AGREED = { termsVersion: '1.6.0', ageConfirmedAt: '2026-11-21T10:00:00Z' };
const NONE = { termsVersion: null, ageConfirmedAt: null };

const base: ConsentGateInput = {
  signedIn: true,
  recovering: false,
  profile: null,
  profileFailed: false,
  acceptedNow: null,
  remembered: null,
  currentVersion: CURRENT,
};
const gate = (over: Partial<ConsentGateInput>) => consentGate({ ...base, ...over });

describe('a new Apple or Google account', () => {
  it('waits while the profile loads, instead of opening the app', () => {
    expect(gate({})).toBe('checking');
  });

  it('asks for consent once the profile shows none', () => {
    expect(gate({ profile: NONE })).toBe('ask');
  });

  it('offers Try again when the profile can’t be loaded, instead of opening the app', () => {
    expect(gate({ profileFailed: true })).toBe('unknown');
  });

  it('opens once the consent screen has saved the agreement', () => {
    expect(gate({ profile: NONE, acceptedNow: CURRENT })).toBe('open');
  });
});

describe('someone who has agreed', () => {
  it('opens when the profile shows it', () => {
    expect(gate({ profile: AGREED })).toBe('open');
  });

  it('opens with no signal from their earlier agreement on this phone', () => {
    expect(gate({ profileFailed: true, remembered: '1.6.0' })).toBe('open');
  });

  it('is asked again after a material change, even offline', () => {
    expect(gate({ profile: { ...AGREED, termsVersion: '1.5.1' } })).toBe('ask');
    expect(gate({ profileFailed: true, remembered: '1.5.1' })).toBe('unknown');
  });

  it('waits while the phone’s record is still being read', () => {
    expect(gate({ remembered: undefined })).toBe('checking');
  });
});

describe('outside the app', () => {
  it('leaves the sign-in screens alone', () => {
    expect(gate({ signedIn: false })).toBe('open');
  });

  it('leaves a password reset on screen', () => {
    expect(gate({ recovering: true, profile: NONE })).toBe('open');
  });
});
