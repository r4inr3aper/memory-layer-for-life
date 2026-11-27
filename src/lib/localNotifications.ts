/**
 * Notifications the phone fires by itself (ADR-079).
 *
 * A reminder must not depend on a server being awake or on Firebase being set up, so each
 * one is handed to the phone's alarm system the moment it is known. It then goes off at its
 * time with the app closed, offline, or after a restart.
 *
 * Whatever the server says is waiting is compared with what the phone holds, and only the
 * difference changes, so running this after every refresh costs nothing. A reminder that was
 * moved, ticked off, or deleted anywhere disappears from the phone the same way.
 */

import { router } from 'expo-router';
import { Linking, Platform } from 'react-native';
import { showToast } from '@/context/ToastContext';
import { getErrorMessage } from '@/lib/api/client';
import { closeItem, scheduleItem } from '@/lib/api/life';
import type { LifeOverview, Schedule } from '@/lib/api/types';
import { ACCENT, ensureChannel, getPushUnavailableReason, loadNotifications } from '@/lib/pushNotifications';

const PREFIX = 'zoop:';
const REMINDER_CATEGORY = 'zoop-reminder';
const ACTION_DONE = 'done';
const ACTION_SNOOZE = 'snooze';
// A phone holds a limited number of alarms; these are the soonest.
const MOST_HELD = 40;
const SNOOZE_MS = 60 * 60 * 1000;
// A routine takes a moment to run, so its alert comes just after.
const ROUTINE_DELAY_MS = 90 * 1000;
const TEST_SECONDS = 5;

const PRIVATE_TITLE = 'A private reminder';
const PRIVATE_BODY = 'Open Zoop to see it.';
const REMINDER_LINES = [
  'You asked. I remembered.',
  'Right on time.',
  'This is the one you mentioned.',
  "Now's the moment.",
];

export interface PlannedNotification {
  identifier: string;
  at: Date;
  title: string;
  body: string;
  channelId: 'reminders' | 'routines';
  data: Record<string, string>;
  withActions: boolean;
}

function lineFor(seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) hash = (hash * 31 + seed.charCodeAt(index)) | 0;
  return REMINDER_LINES[Math.abs(hash) % REMINDER_LINES.length];
}

/**
 * What should be waiting on this phone. Routines only when the server cannot reach it: a
 * real push carries the result, which beats a nudge to go and look.
 */
export function planNotifications(input: {
  life: Pick<LifeOverview, 'reminders'> | undefined;
  schedules: Schedule[];
  notificationsOn: boolean;
  remindersOn: boolean;
  pushWorks: boolean;
  now: Date;
}): PlannedNotification[] {
  if (!input.notificationsOn) return [];
  const planned: PlannedNotification[] = [];
  if (input.remindersOn) {
    for (const item of input.life?.reminders ?? []) {
      if (!item.remind_at) continue;
      const at = new Date(item.remind_at);
      if (at <= input.now) continue;
      planned.push({
        identifier: `${PREFIX}reminder:${item.id}:${item.remind_at}`,
        at,
        // Anyone can read a lock screen; a sensitive one says only that it is there.
        title: item.sensitive ? PRIVATE_TITLE : item.title || item.content,
        body: item.sensitive ? PRIVATE_BODY : lineFor(item.id),
        channelId: 'reminders',
        data: { kind: 'reminder', memory_id: item.id },
        withActions: true,
      });
    }
  }
  if (!input.pushWorks) {
    for (const routine of input.schedules) {
      for (const run of routine.upcoming_runs ?? []) {
        const at = new Date(new Date(run).getTime() + ROUTINE_DELAY_MS);
        if (at <= input.now) continue;
        planned.push({
          identifier: `${PREFIX}routine:${routine.id}:${run}`,
          at,
          title: routine.title,
          body: 'Your routine is due. Tap to see how it went.',
          channelId: 'routines',
          data: { kind: 'routine', schedule_id: routine.id },
          withActions: false,
        });
      }
    }
  }
  return planned.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, MOST_HELD);
}

let queue: Promise<unknown> = Promise.resolve();
let askedThisRun = false;

/** Makes the phone hold exactly `planned`. One at a time, so two refreshes cannot collide. */
export function applyPlan(planned: PlannedNotification[], options: { ask: boolean }): Promise<unknown> {
  queue = queue.then(() => apply(planned, options)).catch((error: unknown) => {
    console.warn('[notifications] Could not update what is scheduled:', error);
  });
  return queue;
}

async function apply(planned: PlannedNotification[], { ask }: { ask: boolean }) {
  const Notifications = await loadNotifications();
  if (!Notifications) return;
  await ensureChannel(Notifications);
  await Notifications.setNotificationCategoryAsync(REMINDER_CATEGORY, [
    { identifier: ACTION_DONE, buttonTitle: 'Done', options: { opensAppToForeground: true } },
    { identifier: ACTION_SNOOZE, buttonTitle: 'In 1 hour', options: { opensAppToForeground: true } },
  ]);
  let { granted, canAskAgain } = await Notifications.getPermissionsAsync();
  if (!granted && canAskAgain && ask && planned.length > 0 && !askedThisRun) {
    askedThisRun = true;
    ({ granted } = await Notifications.requestPermissionsAsync());
  }
  if (!granted) return;

  const held = await Notifications.getAllScheduledNotificationsAsync();
  const wanted = new Set(planned.map((item) => item.identifier));
  const present = new Set(held.map((item) => item.identifier));
  for (const item of held) {
    if (item.identifier.startsWith(PREFIX) && !wanted.has(item.identifier)) {
      await Notifications.cancelScheduledNotificationAsync(item.identifier);
    }
  }
  for (const item of planned) {
    if (present.has(item.identifier)) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: item.identifier,
      content: {
        title: item.title,
        body: item.body,
        data: item.data,
        sound: 'default',
        color: ACCENT,
        priority: Notifications.AndroidNotificationPriority.MAX,
        ...(item.withActions ? { categoryIdentifier: REMINDER_CATEGORY } : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: item.at,
        channelId: item.channelId,
      },
    });
  }
}

/** Done or In 1 hour, from a notification or the banner inside the app. */
export async function completeFromNotification(memoryId: string) {
  try {
    await closeItem(memoryId, 'complete');
    showToast('Done');
  } catch (error) {
    showToast(getErrorMessage(error, "Couldn't mark that done"), 3500);
  }
}

export async function snoozeFromNotification(memoryId: string) {
  try {
    await scheduleItem(memoryId, { remind_at: new Date(Date.now() + SNOOZE_MS).toISOString() });
    showToast("I'll remind you in an hour");
  } catch (error) {
    showToast(getErrorMessage(error, "Couldn't snooze that"), 3500);
  }
}

export function openFromNotification(data: Record<string, unknown>) {
  if (data.kind === 'routine' && typeof data.schedule_id === 'string') {
    router.push({ pathname: '/schedules/[id]', params: { id: data.schedule_id } });
  } else if (data.kind === 'reminder') {
    router.navigate('/(tabs)/tasks');
  }
}

export async function handleNotificationAction(data: Record<string, unknown>, action: string) {
  if (typeof data.memory_id === 'string' && action === ACTION_DONE) {
    await completeFromNotification(data.memory_id);
  } else if (typeof data.memory_id === 'string' && action === ACTION_SNOOZE) {
    await snoozeFromNotification(data.memory_id);
  } else {
    openFromNotification(data);
  }
}

export interface NotificationHealth {
  /** Can this device show notifications at all (not a browser or Expo Go). */
  supported: boolean;
  permission: 'granted' | 'denied' | 'undetermined';
  /** Android may hold back an alarm by a few minutes without this. */
  exactTiming: boolean;
  scheduled: number;
  /** The server can reach this phone, which is what routine results need. */
  pushWorks: boolean;
}

export async function notificationHealth(): Promise<NotificationHealth> {
  const pushWorks = getPushUnavailableReason() === null;
  const Notifications = await loadNotifications();
  if (!Notifications) {
    return { supported: false, permission: 'undetermined', exactTiming: false, scheduled: 0, pushWorks };
  }
  const permissions = await Notifications.getPermissionsAsync();
  const held = await Notifications.getAllScheduledNotificationsAsync();
  return {
    supported: true,
    permission: permissions.granted ? 'granted' : permissions.canAskAgain ? 'undetermined' : 'denied',
    exactTiming: await hasExactTiming(),
    scheduled: held.filter((item) => item.identifier.startsWith(PREFIX)).length,
    pushWorks,
  };
}

// The native method exists on Android and is missing from the package's published types.
async function hasExactTiming(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const module = (await loadNotifications()) as unknown as {
      getExactAlarmPermissionsAsync?: () => Promise<{ granted: boolean }>;
    } | null;
    if (!module?.getExactAlarmPermissionsAsync) return true;
    return (await module.getExactAlarmPermissionsAsync()).granted;
  } catch {
    return true;
  }
}

export function openExactTimingSettings() {
  void Linking.sendIntent('android.settings.REQUEST_SCHEDULE_EXACT_ALARM').catch(() =>
    Linking.openSettings()
  );
}

/** Goes off in a few seconds, so the look and the permission can be checked by eye. */
export async function sendTestNotification(): Promise<'sent' | 'denied' | 'unsupported'> {
  const Notifications = await loadNotifications();
  if (!Notifications) return 'unsupported';
  await ensureChannel(Notifications);
  let { granted } = await Notifications.getPermissionsAsync();
  if (!granted) ({ granted } = await Notifications.requestPermissionsAsync());
  if (!granted) return 'denied';
  await Notifications.scheduleNotificationAsync({
    identifier: `${PREFIX}test:${Date.now()}`,
    content: {
      title: 'Zoop is on it',
      body: 'This is what a reminder looks like. Lock your phone next time and watch.',
      data: { kind: 'test' },
      sound: 'default',
      color: ACCENT,
      priority: Notifications.AndroidNotificationPriority.MAX,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: TEST_SECONDS,
      channelId: 'reminders',
    },
  });
  return 'sent';
}
