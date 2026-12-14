import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import {
  DEFAULT_REMINDER_SETTINGS,
  REMINDER_ID_PREFIX,
  REMINDER_SETTING_KEY,
  parseReminderSettings,
  type PlannedReminder,
  type ReminderSettings,
} from '@/domain/reminders';

/**
 * Workout and streak reminders (src/domain/reminders.ts) on the phone.
 *
 * Local notifications only, like the rest alert (src/lib/restNotifications.ts,
 * which also owns asking for permission). Nothing here asks for a push token,
 * so no device identifier is created, sent or stored anywhere.
 */

/** Android: its own channel, so reminders can be silenced apart from the rest alert. */
const ANDROID_CHANNEL = 'reminders';

// --- Scheduling ------------------------------------------------------------------
//
// One at a time and in order, so an older plan can't land after a newer one.

let queue: Promise<void> = Promise.resolve();
/** What was last put on the phone in this run of the app, to skip identical replans. */
let lastApplied: string | null = null;
let channelReady = false;

function enqueue(task: () => Promise<void>): void {
  queue = queue.then(task).catch(() => {
    // Best effort: a reminder that didn't schedule loses a nudge, never data.
    // Forget what was applied so the next replan tries again in full.
    lastApplied = null;
  });
}

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android' || channelReady) return;
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL, {
    name: 'Workout reminders',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  channelReady = true;
}

function localDate(date: string, minutes: number): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, Math.floor(minutes / 60), minutes % 60, 0, 0);
}

/**
 * Makes the reminders waiting on the phone exactly `plan`: every earlier
 * reminder is cancelled and these are scheduled. An empty plan clears them.
 */
export function applyReminderPlan(plan: PlannedReminder[]): void {
  // Keyed on the moments they go off, not just the local dates and times: after
  // a time-zone change the same plan means new moments, so it's scheduled again.
  const key = JSON.stringify(plan.map((r) => [r.id, localDate(r.date, r.minutes).getTime(), r.title, r.body]));
  if (key === lastApplied) return;
  lastApplied = key;
  enqueue(async () => {
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    for (const n of pending) {
      if (n.identifier.startsWith(REMINDER_ID_PREFIX)) {
        await Notifications.cancelScheduledNotificationAsync(n.identifier);
      }
    }
    if (plan.length === 0) return;
    await ensureChannel();
    const now = Date.now();
    for (const r of plan) {
      const at = localDate(r.date, r.minutes);
      // A clock change between planning and now: never schedule into the past.
      if (at.getTime() <= now) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: r.id,
        content: { title: r.title, body: r.body, sound: 'default' },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: at,
          channelId: ANDROID_CHANNEL,
        },
      });
    }
  });
}

// --- The settings -----------------------------------------------------------------
//
// Kept on the phone, like the rest alert's switch: notification permission
// belongs to a device. Null until read at startup.

let settings: ReminderSettings | null = null;
const listeners = new Set<() => void>();
let loaded = false;

function emit(): void {
  listeners.forEach((listener) => listener());
}

/** Reads the saved settings once at startup. A failed read leaves reminders off. */
export function loadReminderSettings(): void {
  if (loaded) return;
  loaded = true;
  AsyncStorage.getItem(REMINDER_SETTING_KEY)
    .then((raw) => {
      // A change made while the read was under way wins over what was stored.
      if (settings == null) settings = parseReminderSettings(raw);
      emit();
    })
    .catch(() => {
      if (settings == null) settings = parseReminderSettings(null);
      emit();
    });
}

/** Merges a change into the settings and saves them on the phone. */
export function updateReminderSettings(change: Partial<ReminderSettings>): void {
  const base = settings ?? DEFAULT_REMINDER_SETTINGS;
  settings = { ...base, ...change };
  emit();
  AsyncStorage.setItem(REMINDER_SETTING_KEY, JSON.stringify(settings)).catch(() => {});
}

/** The settings, or null while they're still being read. */
export function useReminderSettings(): ReminderSettings | null {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => settings,
    () => null,
  );
}
