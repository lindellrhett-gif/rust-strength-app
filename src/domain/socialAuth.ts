/**
 * Sign in with Apple and Google: the parts that are plain logic. The native
 * sign-in sheets are in src/lib/socialSignIn.ts.
 */

export type SocialProvider = 'apple' | 'google';

/** The bits of a Supabase user these helpers read. */
export interface AuthUserLike {
  created_at?: string;
  last_sign_in_at?: string | null;
  app_metadata?: { provider?: unknown; providers?: unknown };
  identities?: { provider: string }[] | null;
}

/** Every way this account can sign in: "email", "apple", "google". */
export function signInProviders(user: AuthUserLike | null | undefined): string[] {
  if (!user) return [];
  const found = new Set<string>();
  const { provider, providers } = user.app_metadata ?? {};
  if (typeof provider === 'string') found.add(provider);
  if (Array.isArray(providers)) for (const p of providers) if (typeof p === 'string') found.add(p);
  for (const identity of user.identities ?? []) found.add(identity.provider);
  return [...found];
}

/**
 * Apple requires an app to revoke its Sign in with Apple tokens when the
 * account is deleted, so these accounts are deleted through the server.
 */
export function hasAppleSignIn(user: AuthUserLike | null | undefined): boolean {
  return signInProviders(user).includes('apple');
}

/** How close together creation and sign-in are for a brand-new account. */
const NEW_ACCOUNT_WINDOW_MS = 60_000;

/**
 * True when this sign-in just created the account, rather than signing back
 * in to one that already existed: Supabase stamps both times in the same
 * request for a new account.
 */
export function isNewAccount(user: AuthUserLike | null | undefined): boolean {
  const created = Date.parse(user?.created_at ?? '');
  const signedIn = Date.parse(user?.last_sign_in_at ?? '');
  if (Number.isNaN(created) || Number.isNaN(signedIn)) return false;
  return Math.abs(signedIn - created) < NEW_ACCOUNT_WINDOW_MS;
}

const GOOGLE_CLIENT_SUFFIX = '.apps.googleusercontent.com';

/** What Google's library is configured with on this phone. */
export type GoogleSignInConfig = { iosClientId: string } | { webClientId: string };

/**
 * Google's setup for this app, or null when the build has none, and then the
 * app doesn't offer Sign in with Google.
 *
 * - iOS: the iOS client id, one for the real app and one for the dev app
 *   (each is tied to its bundle id). The token is issued to that client.
 * - Android: the web client id. Google issues the token to it, and finds the
 *   app's Android client (registered with its package name and signing
 *   certificate in the same Google Cloud project) on its own, so the app
 *   never needs the Android client's id.
 *
 * Supabase must list whichever client the token is for among the Google
 * client ids it accepts.
 */
export function googleSignInConfig(
  platform: string,
  appId: string | null | undefined,
  ids: {
    ios: string | null | undefined;
    iosDev: string | null | undefined;
    web: string | null | undefined;
  },
): GoogleSignInConfig | null {
  const valid = (id: string | null | undefined) => (id?.endsWith(GOOGLE_CLIENT_SUFFIX) ? id : null);
  if (platform === 'ios') {
    const iosClientId = valid(appId?.endsWith('.dev') ? ids.iosDev : ids.ios);
    return iosClientId ? { iosClientId } : null;
  }
  if (platform === 'android') {
    const webClientId = valid(ids.web);
    return webClientId ? { webClientId } : null;
  }
  return null;
}

const NAMES: Record<SocialProvider, string> = { apple: 'Apple', google: 'Google' };

/** What to show when signing in with Apple or Google failed. */
export function socialSignInMessage(error: unknown, provider: SocialProvider): string {
  const name = NAMES[provider];
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  // Supabase: the provider isn't switched on (or not for this app's id).
  if (/provider.*(not enabled|disabled)|unsupported provider/i.test(message)) {
    return `Signing in with ${name} isn't available yet. Use your email for now.`;
  }
  if (/network|fetch|offline|timed? ?out/i.test(message)) {
    return `Couldn't reach ${name}. Check your connection and try again.`;
  }
  return `Couldn't sign in with ${name}. Please try again, or use your email.`;
}
