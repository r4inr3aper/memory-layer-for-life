/**
 * Product analytics, first party (ADR-066): what people do in the app, sent to our own
 * backend, never to another company, and never what they type (see `events.ts`).
 *
 * - `track(name, props)` records an event; the current screen and session go with it.
 * - Events wait in a queue kept on the device, so a bad network or a closed app loses
 *   nothing. The queue is sent in batches every few seconds, when it fills, and when the app
 *   goes to the background; a failed batch waits and is tried again, oldest first.
 * - A session ends after 30 minutes in the background.
 * - A stored opt-out is honoured. Off means nothing is kept or sent, and what
 *   was waiting is thrown away.
 *
 * Calls never throw and never wait: tracking must not slow down or break what it watches.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { AppState, Platform } from 'react-native';
import { env, isApiConfigured } from '@/lib/env';
import { getAccessToken } from '@/lib/supabase';
import {
  type AnalyticsEvent,
  cleanProps,
  isEventName,
  randomId,
} from './events';

export { lengthBucket, pathTemplate, screenName } from './events';

const QUEUE_KEY = 'analytics.queue';
const INSTALL_KEY = 'analytics.install';
const ENABLED_KEY = 'analytics.enabled';

const MAX_QUEUE = 1000;
const BATCH = 50;
const FLUSH_EVERY_MS = 10_000;
const FLUSH_AT = 20;
const SESSION_GAP_MS = 30 * 60_000;
const MAX_BACKOFF_MS = 5 * 60_000;
const SEND_TIMEOUT_MS = 15_000;

interface State {
  ready: boolean;
  enabled: boolean;
  installId: string;
  sessionId: string;
  sessionStartedAt: number;
  backgroundAt: number | null;
  screen: string | null;
  screenAt: number;
  queue: AnalyticsEvent[];
  sending: boolean;
  failures: number;
  nextTryAt: number;
  network: string;
}

const state: State = {
  ready: false,
  enabled: true,
  installId: '',
  sessionId: randomId(),
  sessionStartedAt: Date.now(),
  backgroundAt: null,
  screen: null,
  screenAt: Date.now(),
  queue: [],
  sending: false,
  failures: 0,
  nextTryAt: 0,
  network: 'unknown',
};

// Events tracked before the stored queue is read wait here, in order.
const early: AnalyticsEvent[] = [];
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function context() {
  return {
    install_id: state.installId,
    app_version: Constants.expoConfig?.version ?? 'unknown',
    build: String(Constants.expoConfig?.runtimeVersion ?? Constants.nativeBuildVersion ?? ''),
    platform: Platform.OS,
    os_version: String(Platform.Version ?? ''),
    device: Device.modelName ?? null,
    locale: Intl.DateTimeFormat().resolvedOptions().locale ?? null,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? null,
    network: state.network,
  };
}

function persistSoon() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(state.queue.slice(-MAX_QUEUE))).catch(
      () => undefined
    );
  }, 500);
}

function enqueue(event: AnalyticsEvent) {
  if (!state.ready) {
    early.push(event);
    return;
  }
  if (!state.enabled) return;
  state.queue.push(event);
  if (state.queue.length > MAX_QUEUE) state.queue.splice(0, state.queue.length - MAX_QUEUE);
  persistSoon();
  if (state.queue.length >= FLUSH_AT) void flush();
}

/** Records that something happened. Never throws. */
export function track(name: string, props?: Record<string, unknown>) {
  try {
    if (!isEventName(name)) {
      if (__DEV__) console.warn(`[analytics] not an event name: ${name}`);
      return;
    }
    enqueue({
      id: randomId(),
      name,
      screen: state.screen,
      props: cleanProps(props),
      at: new Date().toISOString(),
      session_id: state.sessionId,
    });
  } catch {
    // Tracking never breaks the app.
  }
}

/** The screen now on display, and how long the last one was looked at. */
export function screen(name: string) {
  if (name === state.screen) return;
  const now = Date.now();
  if (state.screen) {
    track('screen_left', { seconds: Math.round((now - state.screenAt) / 1000) });
  }
  state.screen = name;
  state.screenAt = now;
  track('screen_view');
}

/** The connection the device has, for every event after this. */
export function setNetwork(type: string) {
  state.network = type;
}

export function isEnabled(): boolean {
  return state.enabled;
}

/** Sends what is waiting, a batch at a time, oldest first. */
export async function flush(): Promise<void> {
  if (!state.ready || state.sending || !state.enabled || !isApiConfigured) return;
  if (state.queue.length === 0 || Date.now() < state.nextTryAt) return;
  state.sending = true;
  try {
    while (state.queue.length > 0) {
      const batch = state.queue.slice(0, BATCH);
      const sent = await send(batch);
      if (!sent) {
        state.failures += 1;
        const backoff = Math.min(MAX_BACKOFF_MS, 2000 * 2 ** state.failures);
        state.nextTryAt = Date.now() + backoff * (0.75 + Math.random() * 0.5);
        break;
      }
      state.failures = 0;
      state.nextTryAt = 0;
      const ids = new Set(batch.map((event) => event.id));
      state.queue = state.queue.filter((event) => !ids.has(event.id));
      persistSoon();
    }
  } finally {
    state.sending = false;
  }
}

async function send(events: AnalyticsEvent[]): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const token = await getAccessToken().catch(() => null);
    const response = await fetch(`${env.apiUrl}/api/v1/analytics/events`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ context: context(), events }),
      signal: controller.signal,
    });
    // A batch the server will never take (a bad event) is dropped rather than retried.
    return response.ok || (response.status >= 400 && response.status < 500 && response.status !== 401 && response.status !== 429);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

let started = false;

/** Reads the stored queue and settings, and starts sending. Called once, at launch. */
export async function startAnalytics() {
  if (started) return;
  started = true;
  try {
    const [stored, install, enabled] = await Promise.all([
      AsyncStorage.getItem(QUEUE_KEY),
      AsyncStorage.getItem(INSTALL_KEY),
      AsyncStorage.getItem(ENABLED_KEY),
    ]);
    state.installId = install ?? randomId();
    if (!install) {
      await AsyncStorage.setItem(INSTALL_KEY, state.installId).catch(() => undefined);
    }
    state.enabled = enabled !== '0';
    const restored = stored ? (JSON.parse(stored) as AnalyticsEvent[]) : [];
    state.queue = state.enabled ? restored.filter((event) => event && isEventName(event.name)) : [];
    if (!install) early.unshift(makeEvent('app_installed'));
  } catch {
    state.installId = state.installId || randomId();
  }
  state.ready = true;
  early.splice(0).forEach(enqueue);
  track('app_open', { cold: true });

  setInterval(() => void flush(), FLUSH_EVERY_MS);
  AppState.addEventListener('change', (next) => {
    const now = Date.now();
    if (next === 'active') {
      if (state.backgroundAt !== null && now - state.backgroundAt > SESSION_GAP_MS) {
        track('session_end', { minutes: Math.round((state.backgroundAt - state.sessionStartedAt) / 60000) });
        state.sessionId = randomId();
        state.sessionStartedAt = now;
        track('session_start');
      }
      state.backgroundAt = null;
      state.screenAt = now;
      track('app_open', { cold: false });
      void flush();
    } else if (next === 'background') {
      state.backgroundAt = now;
      if (state.screen) {
        track('screen_left', { seconds: Math.round((now - state.screenAt) / 1000) });
      }
      track('app_background');
      void flush();
    }
  });
  track('session_start');
  void flush();
}

function makeEvent(name: string): AnalyticsEvent {
  return {
    id: randomId(),
    name,
    screen: null,
    props: {},
    at: new Date().toISOString(),
    session_id: state.sessionId,
  };
}

/** The install's id, for the dashboard to join events before and after sign-in. */
export function installId(): string {
  return state.installId;
}
