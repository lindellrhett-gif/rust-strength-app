import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { Stack, ThemeProvider } from 'expo-router';
import { getFocusedRouteNameFromRoute } from 'expo-router/react-navigation';
import { StatusBar } from 'expo-status-bar';
import { LogBox } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AndroidKeyboardRoom } from '@/components/AndroidKeyboardRoom';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import { useLeagueLink } from '@/components/leagues/useLeagueLink';
import { OfflineBanner } from '@/components/OfflineBanner';
import { PendingPhotoRecovery } from '@/components/PendingPhotoRecovery';
import { RemindersSignedOut } from '@/components/ReminderScheduler';
import { StartupSkeleton } from '@/components/StartupSkeleton';
import { registerMutationDefaults } from '@/data/mutationDefaults';
import { useProfile } from '@/data/profile';
import { authTitle, tabTitle } from '@/domain/tabs';
import { persistOptions, queryClient, resumeRestoredWrites } from '@/lib/queryClient';
import { startNetworkWatcher } from '@/lib/network';
import { loadLogbookMode } from '@/lib/logbookMode';
import { loadReminderSettings } from '@/lib/reminderNotifications';
import {
  installNotificationHandler,
  loadRestAlertSetting,
  useRestAlertEnabled,
} from '@/lib/restNotifications';
// Defines the GPS task at import time, so iOS can deliver a run's location
// fixes even when it relaunches the app in the background.
import '@/lib/runTracker';
import { AuthProvider, useAuth } from '@/providers/AuthProvider';
import { ConsentGateProvider, useConsentGate } from '@/providers/ConsentGateProvider';
import { RestTimerProvider } from '@/providers/RestTimerProvider';
import { colors } from '@/theme/colors';
import { navigationTheme } from '@/theme/navigationTheme';

// Both run at import time, before anything renders. The queue is restored
// during the first paint, and a restored write has no function attached — so
// the defaults have to be registered before that happens or the write is
// dropped on the floor.
startNetworkWatcher();
registerMutationDefaults(queryClient);
installNotificationHandler();
loadRestAlertSetting();
loadReminderSettings();
loadLogbookMode();

// Dev builds only: a test run takes the phone out of Wi-Fi range of the dev
// server. The app keeps working, and this warning would otherwise sit over
// the run controls.
if (__DEV__) LogBox.ignoreLogs([/Disconnected from Metro/]);

/**
 * Expo Router installs an error boundary from a route file's `ErrorBoundary`
 * export. Exporting it from the root layout covers every screen beneath it, so
 * a render that throws shows a way out instead of a dead screen.
 */
export { AppErrorBoundary as ErrorBoundary };

/**
 * The rest timer lives above the navigator so it keeps counting while the user
 * moves between the workout screen and the add-set modal. It reads the user's
 * preferred duration here rather than inside the provider, which keeps the
 * provider itself free of data fetching.
 */
function RestTimerGate({ children }: { children: React.ReactNode }) {
  const profile = useProfile();
  const { userId } = useAuth();
  const alertEnabled = useRestAlertEnabled();
  return (
    <RestTimerProvider
      defaultSeconds={profile.data?.rest_seconds}
      alertEnabled={alertEnabled}
      signedIn={!!userId}
    >
      {children}
    </RestTimerProvider>
  );
}

function RootNavigator() {
  const { initializing } = useAuth();
  // Shaped like Today, where most launches land, until the session is known.
  if (initializing) return <StartupSkeleton label="Loading" />;
  return (
    <ConsentGateProvider>
      {/* Android: a workout photo picked just before the app was closed. */}
      <PendingPhotoRecovery />
      {/* Signing out must not leave workout reminders waiting on the phone. */}
      <RemindersSignedOut />
      <AppStack />
    </ConsentGateProvider>
  );
}

function AppStack() {
  const { gate } = useConsentGate();
  const { session, recovering } = useAuth();
  useLeagueLink(gate === 'open' && !!session && !recovering);

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        headerStyle: { backgroundColor: colors.background },
        headerTitleStyle: { color: colors.text },
        headerTintColor: colors.primary,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      {/*
        `(tabs)` owns "/" — its layout redirects to (auth) when signed out.
        Its title is never shown, but iOS uses it as the back button label on
        every screen opened from a tab, and without one that label is the
        folder name "(tabs)". Naming it after the focused tab means the button
        says where it goes: "Today", "Stats", "Friends".
      */}
      <Stack.Screen
        name="(tabs)"
        options={({ route }) => ({ title: tabTitle(getFocusedRouteNameFromRoute(route)) })}
      />
      {/* As with the tabs: the back button on the legal pages names the sign-in screen it returns to. */}
      <Stack.Screen
        name="(auth)"
        options={({ route }) => ({ title: authTitle(getFocusedRouteNameFromRoute(route)) })}
      />
      {/* Readable before agreeing: the consent screen links to them. */}
      <Stack.Screen name="legal/privacy" options={{ headerShown: true, title: 'Privacy Policy' }} />
      <Stack.Screen name="legal/terms" options={{ headerShown: true, title: 'Terms of Service' }} />
      <Stack.Screen name="legal/privacy-fr" options={{ headerShown: true, title: 'Politique de confidentialité' }} />
      <Stack.Screen name="legal/terms-fr" options={{ headerShown: true, title: 'Conditions d’utilisation' }} />
      <Stack.Screen name="legal/health-data" options={{ headerShown: true, title: 'Health Data Policy' }} />
      <Stack.Screen name="legal/notices" options={{ headerShown: true, title: 'Acknowledgements' }} />
      <Stack.Screen
        name="legal/privacy-center"
        options={{ headerShown: true, title: 'Privacy & legal' }}
      />
      {/* Crisis contacts from the coach: open whatever else is going on (signed out, no consent check yet, offline). */}
      <Stack.Screen name="crisis-support" options={{ headerShown: true, title: 'Get help now' }} />
      {/*
        Everything that records or shows training waits for the consent check
        (src/providers/ConsentGateProvider.tsx). Until then the tabs show the
        consent screen, a wait or Try again, and none of these can be opened.
      */}
      <Stack.Protected guard={gate === 'open'}>
        <Stack.Screen name="workout/[id]" options={{ headerShown: true, title: 'Workout' }} />
        <Stack.Screen name="friend/[id]" options={{ headerShown: true, title: 'Profile' }} />
        <Stack.Screen name="exercise/[id]" options={{ headerShown: true, title: 'Progress' }} />
        <Stack.Screen name="templates/index" options={{ headerShown: true, title: 'Presets' }} />
        <Stack.Screen name="templates/[id]" options={{ headerShown: true, title: 'Preset' }} />
        <Stack.Screen name="programs/index" options={{ headerShown: true, title: 'Programs' }} />
        <Stack.Screen name="programs/[id]" options={{ headerShown: true, title: 'Program' }} />
        <Stack.Screen name="programs/start" options={{ headerShown: true, title: 'Start program' }} />
        <Stack.Screen
          name="workout/review"
          options={{ headerShown: true, title: 'Review workout' }}
        />
        <Stack.Screen
          name="workout/summary"
          options={{ headerShown: true, title: 'Workout complete' }}
        />
        <Stack.Screen
          name="activity/new"
          options={{ headerShown: true, presentation: 'modal', title: 'Log activity' }}
        />
        <Stack.Screen
          name="generate"
          options={{ headerShown: true, presentation: 'modal', title: 'Generate workout' }}
        />
        <Stack.Screen
          name="set/new"
          options={{ headerShown: true, presentation: 'modal', title: 'Add set' }}
        />
        {/* No swipe-to-dismiss: a stray swipe must never abandon a run. */}
        <Stack.Screen
          name="run/record"
          options={{ presentation: 'fullScreenModal', gestureEnabled: false }}
        />
        <Stack.Screen name="run/index" options={{ headerShown: true, title: 'Running' }} />
        <Stack.Screen name="run/[id]" options={{ headerShown: true, title: 'Run' }} />
        <Stack.Screen
          name="run/edit/[id]"
          options={{ headerShown: true, presentation: 'modal', title: 'Edit run' }}
        />
        <Stack.Screen name="run/trim/[id]" options={{ headerShown: true, title: 'Trim run' }} />
        <Stack.Screen name="run/settings" options={{ headerShown: true, title: 'Running settings' }} />
        <Stack.Screen name="run/privacy-zones" options={{ headerShown: true, title: 'Privacy zones' }} />
        <Stack.Screen name="run/route/[id]" options={{ headerShown: true, title: 'Route' }} />
        <Stack.Screen
          name="run/manual"
          options={{ headerShown: true, presentation: 'modal', title: 'Enter a run' }}
        />
        <Stack.Screen name="recent" options={{ headerShown: true, title: 'Recent workouts' }} />
        <Stack.Screen name="stats" options={{ headerShown: true, title: 'All stats' }} />
        <Stack.Screen name="recap" options={{ headerShown: true, title: 'Monthly recap' }} />
        <Stack.Screen name="strength" options={{ headerShown: true, title: 'Strength Score' }} />
        <Stack.Screen name="import" options={{ headerShown: true, title: 'Import workouts' }} />
        <Stack.Screen name="health" options={{ headerShown: true, title: 'Health' }} />
        <Stack.Screen name="coach" options={{ headerShown: true, title: 'Coach' }} />
        <Stack.Screen name="trophies" options={{ headerShown: true, title: 'Trophies and badges' }} />
        <Stack.Screen name="leaderboard" options={{ headerShown: true, title: 'Leaderboard' }} />
        <Stack.Screen name="find-friends" options={{ headerShown: true, title: 'Find friends' }} />
        <Stack.Screen name="leagues/index" options={{ headerShown: true, title: 'Leagues' }} />
        <Stack.Screen name="leagues/new" options={{ headerShown: true, title: 'Start a league' }} />
        <Stack.Screen name="leagues/join" options={{ headerShown: true, title: 'Join a league' }} />
        <Stack.Screen name="leagues/rules" options={{ headerShown: true, title: 'How leagues work' }} />
        {/* The league's own name takes over once it has loaded. */}
        <Stack.Screen name="leagues/[id]/index" options={{ headerShown: true, title: 'League' }} />
        <Stack.Screen name="leagues/[id]/draft" options={{ headerShown: true, title: 'Draft room' }} />
        <Stack.Screen name="leagues/[id]/lineup" options={{ headerShown: true, title: 'Your lineup' }} />
        <Stack.Screen name="leagues/[id]/matchup" options={{ headerShown: true, title: 'Matchup' }} />
        <Stack.Screen name="leagues/[id]/swap" options={{ headerShown: true, title: 'Swap an exercise' }} />
        <Stack.Screen name="leagues/[id]/settings" options={{ headerShown: true, title: 'League settings' }} />
        <Stack.Screen
          name="nutrition/add"
          options={{ headerShown: true, presentation: 'modal', title: 'Add food' }}
        />
        <Stack.Screen
          name="nutrition/quick"
          options={{ headerShown: true, presentation: 'modal', title: 'Quick add' }}
        />
        <Stack.Screen
          name="nutrition/food-edit"
          options={{ headerShown: true, presentation: 'modal', title: 'Food' }}
        />
        <Stack.Screen
          name="nutrition/recipe"
          options={{ headerShown: true, presentation: 'modal', title: 'Recipe' }}
        />
        <Stack.Screen name="nutrition/goals" options={{ headerShown: true, title: 'Goals' }} />
        <Stack.Screen name="nutrition/adaptive" options={{ headerShown: true, title: 'Adaptive goal' }} />
        <Stack.Screen name="nutrition/weight" options={{ headerShown: true, title: 'Weight' }} />
        <Stack.Screen name="body/index" options={{ headerShown: true, title: 'Body' }} />
        <Stack.Screen name="body/photos" options={{ headerShown: true, title: 'Progress photos' }} />
        <Stack.Screen name="nutrition/reports" options={{ headerShown: true, title: 'Nutrition reports' }} />
        <Stack.Screen name="nutrition/settings" options={{ headerShown: true, title: 'Diary settings' }} />
        {/* The camera fills the screen; its own Close button leaves. */}
        <Stack.Screen name="nutrition/scan" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen
          name="share/workout/[id]"
          options={{ headerShown: true, presentation: 'modal', title: 'Share workout' }}
        />
        <Stack.Screen
          name="share/run/[id]"
          options={{ headerShown: true, presentation: 'modal', title: 'Share run' }}
        />
        <Stack.Screen
          name="share/recap/[month]"
          options={{ headerShown: true, presentation: 'modal', title: 'Share recap' }}
        />
        <Stack.Screen
          name="share/strength"
          options={{ headerShown: true, presentation: 'modal', title: 'Share Strength Score' }}
        />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {/*
          The cache is restored from the phone before anything renders, so the
          app opens with your training visible even with no signal — and any
          writes queued in a dead spot are picked back up here. They are sent
          all together, not one at a time in the order they were made.
        */}
        <PersistQueryClientProvider
          client={queryClient}
          persistOptions={persistOptions}
          onSuccess={() => resumeRestoredWrites(queryClient)}
        >
          <AuthProvider>
            <StatusBar style="light" />
            <OfflineBanner />
            <RestTimerGate>
              <AndroidKeyboardRoom>
                {/* Dark, so iOS draws the header buttons for a dark screen. */}
                <ThemeProvider value={navigationTheme}>
                  <RootNavigator />
                </ThemeProvider>
              </AndroidKeyboardRoom>
            </RestTimerGate>
          </AuthProvider>
        </PersistQueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
