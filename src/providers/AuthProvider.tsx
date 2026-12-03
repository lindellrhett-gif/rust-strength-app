import type { Session } from '@supabase/supabase-js';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { EXISTING_ACCOUNT_MESSAGE, isExistingAccount } from '@/domain/emailConfirm';
import { isNewAccount, type SocialProvider } from '@/domain/socialAuth';
import { discardActiveRun, discardRunsNotOwnedBy, stopTrackingForEndedSession } from '@/lib/activeRun';
import { deviceUnits } from '@/lib/deviceUnits';
import { persister, queryClient, resolveLaunchOwner, setCacheOwner } from '@/lib/queryClient';
import { LEGAL } from '@/legal/config';
import { SignInCancelled, appleIdToken, googleIdToken, googleSignOut } from '@/lib/socialSignIn';
import { firstSession, supabase } from '@/lib/supabase';

export interface SignUpConsent {
  /** The Terms / Privacy Policy version the user agreed to. */
  termsVersion: string;
  /** They confirmed they meet the minimum age. */
  ageConfirmed: boolean;
}

interface AuthState {
  session: Session | null;
  userId: string | null;
  initializing: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  /**
   * Signs in with Apple or Google, creating the account the first time. A new
   * account has no consent on record yet, so the consent screen asks for it
   * before the app opens. Resolves false when the person backed out.
   */
  signInWith: (provider: SocialProvider) => Promise<boolean>;
  /**
   * Creates the account with the user's consent attached, so it is recorded
   * even when email confirmation means nobody is signed in yet.
   *
   * Resolves with `needsConfirmation`: true when the account exists but no
   * session was issued, which means the emailed code has to be entered first.
   */
  signUp: (
    email: string,
    password: string,
    consent: SignUpConsent,
  ) => Promise<{ needsConfirmation: boolean }>;
  /** Sends the confirmation email again, for a code that expired or never arrived. */
  resendConfirmation: (email: string) => Promise<void>;
  /** Confirms a new account with the code from the email, which signs them in. */
  confirmEmail: (email: string, code: string) => Promise<void>;
  signOut: () => Promise<void>;
  /**
   * True from the moment a reset code is submitted until the new password is
   * saved or the reset is abandoned. The code signs the user in, and without
   * this the auth layout would whisk them into the app before they had chosen
   * a new password.
   */
  recovering: boolean;
  sendResetCode: (email: string) => Promise<void>;
  /** Checks the emailed code. Signs the user in, with `recovering` held true. */
  verifyResetCode: (email: string, code: string) => Promise<void>;
  /** Saves the new password and ends the reset. */
  setNewPassword: (password: string) => Promise<void>;
  /** Leaves a half-finished reset, signing out if the code was already used. */
  abandonReset: () => Promise<void>;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [recovering, setRecovering] = useState(false);
  // Mirrors `recovering` for the async functions below. They are created once
  // per render, and a screen can still hold an old copy when it unmounts — an
  // old copy reading stale state could sign someone out right after a reset
  // that succeeded.
  const recoveringRef = useRef(false);

  useEffect(() => {
    void firstSession()
      .catch(() => null)
      .then((first) => {
        // The copy of the cache on the phone is restored only once this is
        // known, and only if it belongs to this account (src/lib/queryClient.ts).
        resolveLaunchOwner(first?.user.id ?? null);
        setSession(first);
        setInitializing(false);
      });

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      // firstSession answers this one, and can tell a failed refresh from a sign-out.
      if (event === 'INITIAL_SESSION') return;
      setSession(next);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  /**
   * Throw away every cached query when the signed-in account changes.
   *
   * Without this, signing out leaves one person's profile, workouts, personal
   * records, friends and feed sitting in the React Query cache. The next person
   * to sign in on the same phone is served that cache while their own data
   * loads — and with a 30-second stale time, a query mounted soon enough never
   * refetches at all. Deleting an account already clears the cache; plain
   * signing out has to do the same.
   *
   * The cache is also written to disk so the app works without a signal, so
   * the stored copy has to go with it — otherwise one person's training would
   * sit in storage on a phone somebody else is now signed in to.
   *
   * Keyed on the user id rather than on the event, so a routine token refresh
   * does not throw away data the user is looking at.
   *
   * Nothing is compared until the first session has resolved. `session` starts
   * out null for everyone, so comparing from there makes every signed-in launch
   * look like someone signing in, and that would throw away the sets queued in
   * a dead spot and the cache that lets the app open with no signal.
   */
  const lastUserId = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (initializing) return;
    const id = session?.user.id ?? null;
    if (lastUserId.current === undefined) {
      lastUserId.current = id;
      setCacheOwner(id);
      if (id) void discardRunsNotOwnedBy(id).catch(() => undefined);
      return;
    }
    if (lastUserId.current !== id) {
      lastUserId.current = id;
      // First, so nothing from here on is stamped, saved or sent as the last account.
      setCacheOwner(id);
      // Reset, not clear: clearing removes queries that mounted screens are
      // still attached to, and those screens then never see fresh data (which
      // is how the consent screen could fail to go away after agreeing).
      // Resetting drops every cached answer all the same, and refetches what
      // is on screen for the new account.
      queryClient.getMutationCache().clear();
      void queryClient.resetQueries();
      void persister.removeClient();
      // A run left on the phone by a different account goes too: one
      // person's route never stays behind for the next person.
      if (id) void discardRunsNotOwnedBy(id).catch(() => undefined);
      // The session ended without a sign-out (signing out deletes the run
      // itself): GPS stops now rather than recording for nobody.
      else void stopTrackingForEndedSession().catch(() => undefined);
    }
  }, [session, initializing]);

  const value = useMemo<AuthState>(
    () => ({
      session,
      userId: session?.user.id ?? null,
      initializing,
      signIn: async (email, password) => {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      },
      signInWith: async (provider) => {
        let credentials: { provider: SocialProvider; token: string; nonce?: string };
        try {
          credentials =
            provider === 'apple'
              ? { provider, ...(await appleIdToken()) }
              : { provider, token: await googleIdToken() };
        } catch (e) {
          if (e instanceof SignInCancelled) return false;
          throw e;
        }
        const { data, error } = await supabase.auth.signInWithIdToken(credentials);
        if (error) throw error;
        // The token can't carry the phone's units the way an email sign-up's
        // request does (0028), so a brand-new profile gets them here. Only a
        // profile that has never been used: no consent and no chosen handle.
        // A failure leaves pounds, the old default, and isn't worth an error.
        if (isNewAccount(data.user)) {
          await supabase
            .from('profiles')
            .update({ unit: deviceUnits().weight })
            .eq('user_id', data.user.id)
            .is('terms_version', null)
            .eq('username_chosen', false);
        }
        return true;
      },
      signUp: async (email, password, consent) => {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            // Read by the database trigger that creates the profile, which
            // stamps the consent onto it (migration 0011) and starts it in
            // the phone's weight unit (0028).
            data: {
              terms_version: consent.termsVersion,
              age_confirmed: consent.ageConfirmed,
              unit: deviceUnits().weight,
            },
            // Without this the confirmation link lands on Supabase's Site URL,
            // which defaulted to a blank localhost page.
            emailRedirectTo: LEGAL.emailConfirmedUrl,
          },
        });
        if (error) throw error;
        if (isExistingAccount(data.user)) {
          throw Object.assign(new Error(EXISTING_ACCOUNT_MESSAGE), { code: 'user_already_exists' });
        }
        return { needsConfirmation: data.session == null };
      },
      resendConfirmation: async (email) => {
        const { error } = await supabase.auth.resend({
          type: 'signup',
          email,
          options: { emailRedirectTo: LEGAL.emailConfirmedUrl },
        });
        if (error) throw error;
      },
      confirmEmail: async (email, code) => {
        // 'signup' is the type Supabase issues for a new account's code. It
        // both confirms the address and signs them in, so the (auth) layout
        // takes them into the app from here.
        const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'signup' });
        if (error) throw error;
      },
      signOut: async () => {
        // A run still on the phone holds this person's location; it doesn't
        // outlive their session.
        await discardActiveRun().catch(() => undefined);
        // So the next person to sign in with Google gets the account picker.
        await googleSignOut();
        const { error } = await supabase.auth.signOut();
        if (error) throw error;
      },
      recovering,
      sendResetCode: async (email) => {
        const { error } = await supabase.auth.resetPasswordForEmail(email);
        if (error) throw error;
      },
      verifyResetCode: async (email, code) => {
        // Set before the request, not after: the session lands through
        // onAuthStateChange, and the layout must already know to stay put.
        recoveringRef.current = true;
        setRecovering(true);
        const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'recovery' });
        if (error) {
          recoveringRef.current = false;
          setRecovering(false);
          throw error;
        }
      },
      setNewPassword: async (password) => {
        // On failure `recovering` stays true, so the user is still on the form
        // and can try another password without needing a fresh code.
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        recoveringRef.current = false;
        setRecovering(false);
      },
      abandonReset: async () => {
        // A used code has already signed them in with the old password still
        // set. Leaving that session behind would be a sign-in they never
        // finished, so end it.
        if (!recoveringRef.current) return;
        recoveringRef.current = false;
        await supabase.auth.signOut().catch(() => {});
        setRecovering(false);
      },
    }),
    [session, initializing, recovering],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
