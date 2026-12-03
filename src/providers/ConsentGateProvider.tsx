import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, Screen } from '@/components';
import type { ConsentRecord } from '@/domain/consent';
import { consentGate, type ConsentGate } from '@/domain/consentGate';
import { useProfile } from '@/data/profile';
import { LEGAL } from '@/legal/config';
import { rememberConsent, rememberedConsent } from '@/lib/consentMemory';
import { useAuth } from '@/providers/AuthProvider';
import { spacing, text } from '@/theme/typography';

interface ConsentGateState {
  gate: ConsentGate;
  /** What the consent screen shows: the profile's record, or none yet. */
  record: ConsentRecord;
  /** The consent screen saved an agreement to this version. */
  accepted: (version: string) => void;
  retry: () => void;
}

const ConsentGateContext = createContext<ConsentGateState | undefined>(undefined);

/**
 * Decides, once for the whole app, whether it may open (src/domain/consentGate.ts).
 * The root stack keeps every screen that records training behind it, and the
 * tabs show the consent screen, a wait or Try again in its place.
 */
export function ConsentGateProvider({ children }: { children: ReactNode }) {
  const { session, userId, recovering } = useAuth();
  const profile = useProfile();
  const [acceptedNow, setAcceptedNow] = useState<{ userId: string; version: string } | null>(null);
  const [remembered, setRemembered] = useState<{ userId: string; version: string | null } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let current = true;
    void rememberedConsent(userId).then((version) => {
      if (current) setRemembered({ userId, version });
    });
    return () => {
      current = false;
    };
  }, [userId]);

  const record = useMemo<ConsentRecord | null>(
    () =>
      profile.data
        ? { termsVersion: profile.data.terms_version, ageConfirmedAt: profile.data.age_confirmed_at }
        : null,
    [profile.data],
  );

  const gate = consentGate({
    signedIn: !!session,
    recovering,
    profile: record,
    profileFailed: profile.isError,
    acceptedNow: acceptedNow && acceptedNow.userId === userId ? acceptedNow.version : null,
    remembered: remembered && remembered.userId === userId ? remembered.version : undefined,
    currentVersion: LEGAL.version,
  });

  // The server shows the agreement: remember it for an offline start.
  const agreedVersion = gate === 'open' && record ? record.termsVersion : null;
  useEffect(() => {
    if (userId && agreedVersion) void rememberConsent(userId, agreedVersion);
  }, [userId, agreedVersion]);

  const value = useMemo<ConsentGateState>(
    () => ({
      gate,
      record: record ?? { termsVersion: null, ageConfirmedAt: null },
      accepted: (version) => {
        if (!userId) return;
        setAcceptedNow({ userId, version });
        void rememberConsent(userId, version);
      },
      retry: () => void profile.refetch(),
    }),
    [gate, record, userId, profile],
  );

  return <ConsentGateContext.Provider value={value}>{children}</ConsentGateContext.Provider>;
}

export function useConsentGate(): ConsentGateState {
  const value = useContext(ConsentGateContext);
  if (!value) throw new Error('useConsentGate must be used inside ConsentGateProvider');
  return value;
}

/** In place of the app when the agreement can't be checked and none is remembered. */
export function ConsentUnknown() {
  const { retry } = useConsentGate();
  const { signOut } = useAuth();
  return (
    <Screen>
      <View style={styles.wrap}>
        <Text style={text.heading}>Couldn’t load your account</Text>
        <Text style={text.bodyMuted}>
          Check your connection and try again. The app opens once it can confirm you agreed to the Terms and Privacy
          Policy.
        </Text>
        <Button label="Try again" onPress={retry} />
        <Button label="Sign out" variant="secondary" onPress={() => void signOut().catch(() => undefined)} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', gap: spacing.md },
});
