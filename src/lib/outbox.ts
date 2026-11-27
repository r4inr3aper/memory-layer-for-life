/**
 * The outbox (ADR-067): small writes that must reach the server but that nobody waits for,
 * such as a card played or skipped. The screen has already changed; the request waits on
 * the device until it goes through, across a bad network or a restart, oldest first.
 *
 * Only for requests that are safe to send twice (the server stores a decision once) and
 * that make sense later. A message, an approval, or anything a person watches happen is
 * sent directly and says so when it fails.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { track } from '@/lib/analytics';
import { ApiError, apiRequest } from '@/lib/api/client';

const KEY = 'zoop.outbox';
const MAX_ITEMS = 200;
const MAX_TRIES = 8;

interface Item {
  id: string;
  path: string;
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  tries: number;
  queuedAt: number;
}

let items: Item[] = [];
let loaded: Promise<void> | null = null;
let running: Promise<void> | null = null;

function load(): Promise<void> {
  loaded ??= AsyncStorage.getItem(KEY)
    .then((stored) => {
      items = stored ? (JSON.parse(stored) as Item[]) : [];
    })
    .catch(() => {
      items = [];
    });
  return loaded;
}

function save() {
  AsyncStorage.setItem(KEY, JSON.stringify(items.slice(-MAX_ITEMS))).catch(() => undefined);
}

/**
 * Queues a write and tries to send it now. With `collapse`, it replaces what is still
 * waiting for the same address, for a write that says the whole of something: only the
 * newest matters. The item being sent right now is left alone.
 */
export async function send(
  path: string,
  method: Item['method'],
  body?: unknown,
  options?: { collapse?: boolean }
) {
  await load();
  if (options?.collapse) {
    const inFlight = running !== null ? items[0] : undefined;
    items = items.filter(
      (item) => item === inFlight || item.path !== path || item.method !== method
    );
  }
  items.push({ id: `${Date.now()}-${Math.random()}`, path, method, body, tries: 0, queuedAt: Date.now() });
  save();
  void flushOutbox();
}

/** Whether a write to this address has not reached the server yet. */
export function isWaiting(path: string): boolean {
  return items.some((item) => item.path === path);
}

/** Sends what is waiting, oldest first; resolves when it has gone or the network stopped it. */
export function flushOutbox(): Promise<void> {
  running ??= drain().finally(() => {
    running = null;
  });
  return running;
}

async function drain() {
  await load();
  try {
    while (items.length > 0) {
      const item = items[0];
      try {
        await apiRequest(item.path, { method: item.method, body: item.body });
        items.shift();
        if (item.tries > 0) track('outbox_sent', { tries: item.tries, waited_s: Math.round((Date.now() - item.queuedAt) / 1000) });
      } catch (error) {
        const refused = error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;
        item.tries += 1;
        if (refused || item.tries >= MAX_TRIES) {
          // The server said no, or it never got through: it will not get better by waiting.
          items.shift();
          track('outbox_dropped', { status: error instanceof ApiError ? error.status : 0, tries: item.tries });
          continue;
        }
        break;
      } finally {
        save();
      }
    }
  } catch {
    // Nothing above throws on purpose; a storage failure just waits for the next try.
  }
}

let wired = false;

/** Sends what waits whenever the connection or the app comes back. */
export function wireOutbox() {
  if (wired) return;
  wired = true;
  NetInfo.addEventListener((state) => {
    if (state.isConnected) void flushOutbox();
  });
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void flushOutbox();
  });
  void flushOutbox();
}
