import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, Tabs } from 'expo-router';
import { useEffect, useState } from 'react';

import { CoachHeaderButton } from '@/components/coach/CoachCards';
import { ConsentScreen } from '@/components/ConsentScreen';
import { RunRecovery } from '@/components/RunRecovery';
import { useProfile } from '@/data/profile';
import { useSubscriptionIdentity } from '@/data/subscription';
import { useDailyStepsSync } from '@/data/trophies';
import { needsConsent } from '@/domain/consent';
import { hasFeature } from '@/domain/entitlements';
import { TAB_TITLES } from '@/domain/tabs';
import { LEGAL } from '@/legal/config';
import { noteAppOpened } from '@/lib/ratingPrompt';
import { useAuth } from '@/providers/AuthProvider';
import { OnboardingProvider } from '@/providers/OnboardingProvider';
import { colors } from '@/theme/colors';

// The coach is a tap away on the tabs where questions come up most.
const coachHeader = () => <CoachHeaderButton />;

export default function TabsLayout() {
  const { session } = useAuth();
  const profile = useProfile();
  // Shared daily steps stay up to date while sharing is on.
  useDailyStepsSync();
  // RevenueCat follows the signed-in account (only once subscriptions are on).
  useSubscriptionIdentity();
  // The rating prompt waits a few days after first use (src/domain/ratingPrompt.ts).
  useEffect(() => {
    void noteAppOpened();
  }, []);
  // The version agreed to on the consent screen during this session, if any.
  const [acceptedVersion, setAcceptedVersion] = useState<string | null>(null);
  if (!session) return <Redirect href="/(auth)/sign-in" />;

  // Only once the profile has actually loaded: a slow or offline start must
  // not lock someone out of their own training while it is still unknown.
  if (profile.data) {
    const record = {
      termsVersion: profile.data.terms_version,
      ageConfirmedAt: profile.data.age_confirmed_at,
    };
    if (acceptedVersion !== LEGAL.version && needsConsent(record, LEGAL.version)) {
      return <ConsentScreen record={record} onAccepted={setAcceptedVersion} />;
    }
  }

  // Wrapped here rather than at the root so the welcome cards can only appear
  // once someone is actually signed in, never over the sign-in screen.
  return (
    <OnboardingProvider>
      {hasFeature('running') ? <RunRecovery /> : null}
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTitleStyle: { color: colors.text },
          headerShadowVisible: false,
          tabBarStyle: {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
          },
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.textFaint,
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: TAB_TITLES.index,
            headerRight: coachHeader,
            tabBarIcon: ({ color, size }) => <Ionicons name="barbell" color={color} size={size} />,
          }}
        />
        {/* Shown with or without Pro: without it, the diary explains Pro instead. */}
        <Tabs.Screen
          name="food"
          options={{
            title: TAB_TITLES.food,
            headerRight: coachHeader,
            tabBarIcon: ({ color, size }) => <Ionicons name="nutrition" color={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="progress"
          options={{
            title: TAB_TITLES.progress,
            headerRight: coachHeader,
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="stats-chart" color={color} size={size} />
            ),
          }}
        />
        <Tabs.Screen
          name="friends"
          options={{
            title: TAB_TITLES.friends,
            tabBarIcon: ({ color, size }) => <Ionicons name="people" color={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: TAB_TITLES.profile,
            tabBarIcon: ({ color, size }) => <Ionicons name="person" color={color} size={size} />,
          }}
        />
      </Tabs>
    </OnboardingProvider>
  );
}
