/**
 * What has been seen of each chat, on this device: the time of the newest message the user
 * had on screen. A chat whose newest message is from Zoop and newer than that has news (a
 * routine's result, the brief, a reply that finished after the user left), and the chat
 * list and the header's chats button show a dot for it.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import type { Thread } from '@/lib/api/types';

const KEY = 'zoop.chatSeen';
const MAX_KEPT = 200;

let seen: Record<string, string> = {};
let loaded = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function persist() {
  const entries = Object.entries(seen)
    .sort(([, a], [, b]) => (a < b ? 1 : -1))
    .slice(0, MAX_KEPT);
  seen = Object.fromEntries(entries);
  AsyncStorage.setItem(KEY, JSON.stringify(seen)).catch(() => undefined);
}

/** Reads what was seen before, once per launch. */
export async function loadChatSeen(): Promise<void> {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) seen = { ...JSON.parse(raw), ...seen };
    emit();
  } catch {
    // Nothing kept: every chat starts as seen up to its first open.
  }
}

/** Marks a chat seen up to `at` (an ISO time); never moves backwards. */
export function markChatSeen(threadId: string, at: string) {
  const current = seen[threadId];
  if (current && current >= at) return;
  seen = { ...seen, [threadId]: at };
  persist();
  emit();
}

/** Forgets everything, at sign-out. */
export function clearChatSeen() {
  seen = {};
  AsyncStorage.removeItem(KEY).catch(() => undefined);
  emit();
}

/** Whether a listed chat has a message from Zoop the user has not had on screen. */
export function hasNews(thread: Thread, marks: Record<string, string>): boolean {
  const last = thread.last_message;
  if (!last || last.role !== 'assistant') return false;
  const mark = marks[thread.id];
  // A chat never opened on this device counts as news only once it is not the user's own.
  if (!mark) return thread.kind !== 'side';
  return last.created_at > mark;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The marks, re-rendering when one moves. */
export function useChatSeen(): Record<string, string> {
  return useSyncExternalStore(
    subscribe,
    () => seen,
    () => seen
  );
}
