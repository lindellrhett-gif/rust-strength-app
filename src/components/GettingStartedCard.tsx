import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from './Card';
import { ReminderControls } from './ReminderControls';
import { SettingsSheet } from './SettingsSheet';
import { useFriendships } from '@/data/friends';
import { useProfile } from '@/data/profile';
import { useTrainedDates } from '@/data/stats';
import {
  gettingStartedHiddenKey,
  gettingStartedSteps,
  showGettingStarted,
  stepsDone,
  type GettingStartedStep,
} from '@/domain/gettingStarted';
import { remindersOn } from '@/domain/reminders';
import { profileHasTrainingGoal } from '@/domain/trainingGoal';
import { useReminderSettings } from '@/lib/reminderNotifications';
import { useAuth } from '@/providers/AuthProvider';
import { useOnboardingControls } from '@/providers/OnboardingProvider';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** Whether this account hid the card on this phone; null until storage answers. */
function useHidden(userId: string | null): [boolean | null, () => void] {
  // Tagged with the account it was read for, so another account's answer is never used.
  const [state, setState] = useState<{ userId: string; hidden: boolean } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    AsyncStorage.getItem(gettingStartedHiddenKey(userId))
      .then((v) => {
        if (!cancelled) setState({ userId, hidden: v === 'true' });
      })
      .catch(() => {
        if (!cancelled) setState({ userId, hidden: false });
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);
  const hide = () => {
    if (!userId) return;
    setState({ userId, hidden: true });
    AsyncStorage.setItem(gettingStartedHiddenKey(userId), 'true').catch(() => {});
  };
  return [state && state.userId === userId ? state.hidden : null, hide];
}

/**
 * "Getting started" on Today for a new account (src/domain/gettingStarted.ts):
 * the first steps, some already ticked, with a bar that starts part-filled.
 */
export function GettingStartedCard() {
  const router = useRouter();
  const { userId } = useAuth();
  const profile = useProfile();
  const dates = useTrainedDates();
  const friends = useFriendships();
  const reminders = useReminderSettings();
  const onboarding = useOnboardingControls();
  const [hidden, hide] = useHidden(userId);
  const [remindersOpen, setRemindersOpen] = useState(false);
  // Friends that couldn't be read (failed, or waiting for a signal) count as
  // none, rather than hiding the card.
  const friendList = friends.data ?? (friends.isLoading ? undefined : []);
  // Always the second child of a fragment, whatever the card does, so
  // finishing the last step from the sheet doesn't remount it under the user.
  const sheet = remindersOpen ? <RemindersSheet onClose={() => setRemindersOpen(false)} /> : null;

  // Nothing shows until everything it depends on has answered, so no step
  // flickers from not done to done.
  if (!profile.data || !dates.data || !friendList || !reminders || hidden == null) return <>{null}{sheet}</>;

  const p = profile.data;
  const steps = gettingStartedSteps({
    goalAvailable: profileHasTrainingGoal(p) && !!onboarding,
    goalSet: p.training_answered_at != null || p.training_goal != null,
    trained: dates.data.length > 0,
    reminders: remindersOn(reminders),
    friend: friendList.some((f) => f.status === 'accepted' || f.outgoing),
  });
  const visible = showGettingStarted({ createdAt: p.created_at, now: new Date(), hidden, steps });
  if (!visible) return <>{null}{sheet}</>;

  const done = stepsDone(steps);
  const action = (step: GettingStartedStep): (() => void) | undefined => {
    if (step.done) return undefined;
    switch (step.id) {
      case 'goal':
        return onboarding ? () => onboarding.editGoal() : undefined;
      case 'reminders':
        return () => setRemindersOpen(true);
      case 'friend':
        return () => router.push('/find-friends');
      default:
        return undefined;
    }
  };

  return (
    <>
      <Card>
        <View style={styles.head}>
          <Text style={text.label}>GETTING STARTED</Text>
          <Pressable onPress={hide} hitSlop={12} accessibilityRole="button" accessibilityLabel="Hide getting started">
            <Text style={styles.hide}>Hide</Text>
          </Pressable>
        </View>
        <Text style={text.body}>
          {done} of {steps.length} done
        </Text>
        <View
          style={styles.track}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: steps.length, now: done }}
        >
          <View style={[styles.fill, { width: `${(done / steps.length) * 100}%` }]} />
        </View>
        <View style={styles.steps}>
          {steps.map((step) => {
            const onPress = action(step);
            const hint = !step.done && step.id === 'workout' ? 'Tap Start workout below' : null;
            return (
              <Pressable
                key={step.id}
                onPress={onPress}
                disabled={!onPress}
                style={styles.step}
                accessibilityRole={onPress ? 'button' : 'text'}
                accessibilityState={{ checked: step.done }}
                accessibilityLabel={`${step.label}${step.done ? ', done' : ''}`}
              >
                <Ionicons
                  name={step.done ? 'checkmark-circle' : 'ellipse-outline'}
                  size={22}
                  color={step.done ? colors.primary : colors.textFaint}
                />
                <View style={styles.stepText}>
                  <Text style={[text.body, step.done && styles.stepDone]}>{step.label}</Text>
                  {hint ? <Text style={text.caption}>{hint}</Text> : null}
                </View>
                {onPress ? <Ionicons name="chevron-forward" size={18} color={colors.textFaint} /> : null}
              </Pressable>
            );
          })}
        </View>
      </Card>
      {sheet}
    </>
  );
}

function RemindersSheet({ onClose }: { onClose: () => void }) {
  return (
    <SettingsSheet visible title="Reminders" onClose={onClose}>
      <ReminderControls />
    </SettingsSheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hide: { color: colors.textMuted, fontSize: 15, fontWeight: '700' },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.primary },
  steps: { gap: spacing.sm },
  step: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 36 },
  stepText: { flex: 1, gap: 2 },
  stepDone: { color: colors.textMuted },
});
