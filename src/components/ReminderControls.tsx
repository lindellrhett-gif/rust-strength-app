import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Alert, AppState, Linking, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import type { AlertPermission } from '@/domain/restAlert';
import {
  REMINDER_STEP_MINUTES,
  STREAK_REMINDER_MINUTES,
  WEEKDAY_ORDER,
  cleanDays,
  cleanMinutes,
  weekdayLetter,
  weekdayShort,
  type ReminderSettings,
  type Weekday,
} from '@/domain/reminders';
import { getAlertPermission, requestAlertPermission } from '@/lib/restNotifications';
import { updateReminderSettings, useReminderSettings } from '@/lib/reminderNotifications';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** A time of day as the phone writes it: "6:00 PM", or "18:00" on a 24-hour phone. */
export function reminderTime(minutes: number): string {
  return new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Where notification permission stands, re-checked whenever the app comes back. */
function usePermission(): [AlertPermission | null, (p: AlertPermission) => void] {
  const [permission, setPermission] = useState<AlertPermission | null>(null);
  useEffect(() => {
    let cancelled = false;
    const check = () => {
      getAlertPermission()
        .then((next) => {
          if (!cancelled) setPermission(next);
        })
        .catch(() => {});
    };
    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);
  return [permission, setPermission];
}

const openSettings = () => {
  Linking.openSettings().catch(() => {});
};

/**
 * Switching on a reminder: asks for notification permission first (never on
 * launch, the same as the rest alert), and saves the change only once it's
 * granted.
 */
async function turnOnReminders(
  change: Partial<ReminderSettings>,
  onPermission?: (p: AlertPermission) => void,
): Promise<boolean> {
  try {
    const answer = await requestAlertPermission();
    onPermission?.(answer);
    if (answer === 'granted') {
      updateReminderSettings(change);
      return true;
    }
    Alert.alert(
      'Notifications are off',
      'To get reminders, allow notifications for Rust Strength in Settings.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open Settings', onPress: openSettings },
      ],
    );
  } catch {
    Alert.alert('Could not turn this on', 'Please try again.');
  }
  return false;
}

/**
 * The reminder settings: training-day reminders (days and time) and the
 * streak reminder. Used on Profile, on the plan page after the first-run
 * questions, and from the Today checklist.
 */
export function ReminderControls({ suggestedDays }: { suggestedDays?: Weekday[] }) {
  const settings = useReminderSettings();
  const [permission, setPermission] = usePermission();
  const [busy, setBusy] = useState(false);

  if (!settings) return null;

  // The switches show what's saved, so one can still be turned off while
  // notifications are blocked; the line below says they won't arrive.
  const blocked = permission === 'blocked';
  const trainingOn = settings.training;
  const streakOn = settings.streak;

  const toggle = async (change: Partial<ReminderSettings>, on: boolean) => {
    if (!on) {
      updateReminderSettings(change);
      return;
    }
    setBusy(true);
    try {
      await turnOnReminders(change, setPermission);
    } finally {
      setBusy(false);
    }
  };

  const toggleDay = (day: Weekday) => {
    const days = settings.days.includes(day) ? settings.days.filter((d) => d !== day) : [...settings.days, day];
    updateReminderSettings({ days: cleanDays(days) });
  };

  const shiftTime = (by: number) => updateReminderSettings({ minutes: cleanMinutes(settings.minutes + by) });

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View style={styles.label}>
          <Text style={text.body}>Training-day reminders</Text>
          <Text style={text.caption}>Skipped on a day you’ve already logged.</Text>
        </View>
        <Switch
          value={trainingOn}
          disabled={busy}
          onValueChange={(on) =>
            void toggle(
              on && suggestedDays && suggestedDays.length > 0
                ? { training: true, days: cleanDays(suggestedDays) }
                : { training: on },
              on,
            )
          }
          trackColor={{ true: colors.primary, false: colors.border }}
          accessibilityLabel="Training-day reminders"
        />
      </View>

      {trainingOn ? (
        <>
          <View style={styles.days} accessibilityRole="none">
            {WEEKDAY_ORDER.map((day) => {
              const on = settings.days.includes(day);
              return (
                <Pressable
                  key={day}
                  onPress={() => toggleDay(day)}
                  style={[styles.day, on && styles.dayOn]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={weekdayShort(day)}
                  hitSlop={4}
                >
                  <Text style={[styles.dayText, on && styles.dayTextOn]}>{weekdayLetter(day)}</Text>
                </Pressable>
              );
            })}
          </View>
          {settings.days.length === 0 ? <Text style={styles.warning}>Pick at least one day.</Text> : null}
          <View style={styles.time}>
            <Pressable
              onPress={() => shiftTime(-REMINDER_STEP_MINUTES)}
              style={styles.timeButton}
              accessibilityRole="button"
              accessibilityLabel="Earlier"
              hitSlop={8}
            >
              <Ionicons name="remove" size={22} color={colors.text} />
            </Pressable>
            <Text style={styles.timeText} accessibilityLiveRegion="polite">
              {reminderTime(settings.minutes)}
            </Text>
            <Pressable
              onPress={() => shiftTime(REMINDER_STEP_MINUTES)}
              style={styles.timeButton}
              accessibilityRole="button"
              accessibilityLabel="Later"
              hitSlop={8}
            >
              <Ionicons name="add" size={22} color={colors.text} />
            </Pressable>
          </View>
        </>
      ) : null}

      <View style={styles.row}>
        <View style={styles.label}>
          <Text style={text.body}>Streak reminder</Text>
          <Text style={text.caption}>
            At {reminderTime(STREAK_REMINDER_MINUTES)}, only on a day your streak would end.
          </Text>
        </View>
        <Switch
          value={streakOn}
          disabled={busy}
          onValueChange={(on) => void toggle({ streak: on }, on)}
          trackColor={{ true: colors.primary, false: colors.border }}
          accessibilityLabel="Streak reminder"
        />
      </View>

      {(settings.training || settings.streak) && blocked ? (
        <Pressable onPress={openSettings} accessibilityRole="link">
          <Text style={styles.warning}>Notifications are turned off for Rust Strength. Tap to open Settings.</Text>
        </Pressable>
      ) : null}
      <Text style={text.caption}>Set on your phone. Nothing about them is sent anywhere.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  label: { flex: 1, gap: 2 },
  days: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.xs },
  day: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayText: { color: colors.textMuted, fontSize: 15, fontWeight: '700' },
  dayTextOn: { color: colors.onPrimary },
  time: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  timeButton: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeText: { color: colors.text, fontSize: 20, fontWeight: '700', minWidth: 110, textAlign: 'center' },
  warning: { ...text.caption, color: colors.warning },
});
