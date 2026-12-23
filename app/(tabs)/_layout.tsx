import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, Tabs } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { CoachHeaderButton } from '@/components/coach/CoachCards';
import { ConsentScreen } from '@/components/ConsentScreen';
import { ReminderScheduler } from '@/components/ReminderScheduler';
import { RunRecovery } from '@/components/RunRecovery';
import { StartupSkeleton } from '@/components/StartupSkeleton';
import { useHealthSync } from '@/data/healthSync';
import { useSaveTimeZone } from '@/data/profile';
import { useSubscriptionIdentity } from '@/data/subscription';
import { useDailyStepsSync } from '@/data/trophies';
import { hasFeature } from '@/domain/entitlements';
import { TAB_TITLES } from '@/domain/tabs';
import { useLogbookMode } from '@/lib/logbookMode';
import { noteAppOpened } from '@/lib/ratingPrompt';
import { useAuth } from '@/providers/AuthProvider';
import { ConsentUnknown, useConsentGate } from '@/providers/ConsentGateProvider';
import { OnboardingProvider } from '@/providers/OnboardingProvider';
import { colors } from '@/theme/colors';

// The coach is a tap away on the tabs where questions come up most.
const coachHeader = () => <CoachHeaderButton />;

export default function TabsLayout() {
  const { session } = useAuth();
  const consent = useConsentGate();
  // Logbook mode hides the Friends tab (Profile > Sharing with friends).
  const logbook = useLogbookMode();
  // Shared daily steps stay up to date while sharing is on.
  useDailyStepsSync();
  // Apple Health or Health Connect, while one of its switches is on (Profile).
  useHealthSync();
  // RevenueCat follows the signed-in account (only once subscriptions are on).
  useSubscriptionIdentity();
  // Friends' streaks count sessions on this person's local days (migration 0051).
  useSaveTimeZone();
  // The rating prompt waits a few days after first use (src/domain/ratingPrompt.ts).
  useEffect(() => {
    void noteAppOpened();
  }, []);
  if (!session) return <Redirect href="/(auth)/sign-in" />;

  // Nothing that records training opens until the consent is confirmed: by the
  // profile, by the consent screen, or by this account's last agreement on the
  // phone, so an offline start still opens (src/domain/consentGate.ts).
  if (consent.gate === 'ask') return <ConsentScreen record={consent.record} onAccepted={consent.accepted} />;
  if (consent.gate === 'unknown') return <ConsentUnknown />;
  if (consent.gate === 'checking') return <StartupSkeleton label="Loading your account" />;

  // Wrapped here rather than at the root so the welcome cards can only appear
  // once someone is actually signed in, never over the sign-in screen.
  return (
    <OnboardingProvider>
      {hasFeature('running') ? <RunRecovery /> : null}
      {/* Workout and streak reminders follow what's logged (src/domain/reminders.ts). */}
      <ReminderScheduler />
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
          // Android makes room for the keyboard by shrinking the app
          // (AndroidKeyboardRoom), which would lift the tab bar above it.
          tabBarHideOnKeyboard: Platform.OS === 'android',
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
            href: logbook ? null : undefined,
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
