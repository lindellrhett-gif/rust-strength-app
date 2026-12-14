import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { usePlannedSessions } from '@/data/planned';
import { useRestDays } from '@/data/restDays';
import { useActivityDates, useWorkoutDates } from '@/data/stats';
import { reminderPlan, remindersOn } from '@/domain/reminders';
import { todayLocal } from '@/lib/dates';
import { applyReminderPlan, useReminderSettings } from '@/lib/reminderNotifications';
import { useAuth } from '@/providers/AuthProvider';

/**
 * Keeps the workout and streak reminders on the phone in step with the
 * settings and with what has been logged. Mounted with the tabs, so only once
 * someone is signed in and has agreed to the terms; RemindersSignedOut clears
 * them on sign-out. Renders nothing.
 */
export function ReminderScheduler() {
  const settings = useReminderSettings();
  const workouts = useWorkoutDates();
  const activities = useActivityDates();
  const rest = useRestDays();
  const planned = usePlannedSessions();
  // Bumped when the app comes back, so today and "already past" are fresh.
  const [opened, setOpened] = useState(0);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setOpened((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!settings) return;
    if (!remindersOn(settings)) {
      applyReminderPlan([]);
      return;
    }
    // A read that failed with nothing cached counts as nothing logged or
    // planned: better a reminder on a day already trained than none at all.
    // One still loading, or waiting for a signal, keeps what's on the phone.
    const workoutDates = workouts.data ?? (workouts.isError ? [] : undefined);
    const activityDates = activities.data ?? (activities.isError ? [] : undefined);
    const trained = workoutDates && activityDates ? [...workoutDates, ...activityDates] : undefined;
    const restDates = rest.data ?? (rest.isError ? [] : undefined);
    const plannedSessions = planned.data ?? (planned.isError ? [] : undefined);
    if (!trained || !restDates || !plannedSessions) return;
    const now = new Date();
    applyReminderPlan(
      reminderPlan({
        settings,
        signedIn: true,
        today: todayLocal(),
        nowMinutes: now.getHours() * 60 + now.getMinutes(),
        trainedDates: trained,
        restDates: restDates.map((r) => r.rest_date),
        planned: plannedSessions,
      }),
    );
  }, [
    settings,
    workouts.data,
    workouts.isError,
    activities.data,
    activities.isError,
    rest.data,
    rest.isError,
    planned.data,
    planned.isError,
    opened,
  ]);

  return null;
}

/** Clears every reminder while nobody is signed in. Renders nothing. */
export function RemindersSignedOut() {
  const { userId } = useAuth();
  useEffect(() => {
    if (!userId) applyReminderPlan([]);
  }, [userId]);
  return null;
}
