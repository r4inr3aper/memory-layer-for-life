/**
 * The conversation as it last looked, kept on the device (ADR-067), so the chat opens with it
 * at once, offline too, while the real one loads. Only stored messages are kept, the newest
 * fifty, without file contents. Emptied on sign-out with the rest of the cache.
 */

import type { ThreadKind } from '@/lib/api/types';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ChatMessage } from '@/types';

const KEY = 'zoop.chat-snapshot';
const KEPT = 50;
const LOCAL_ID_PREFIX = 'local-';

export interface ChatSnapshot {
  thread: { id: string; kind: ThreadKind; title?: string | null };
  messages: ChatMessage[];
}

export async function readChatSnapshot(): Promise<ChatSnapshot | null> {
  try {
    const stored = await AsyncStorage.getItem(KEY);
    if (!stored) return null;
    const snapshot = JSON.parse(stored) as ChatSnapshot;
    return snapshot?.thread?.id && Array.isArray(snapshot.messages) ? snapshot : null;
  } catch {
    return null;
  }
}

export function saveChatSnapshot(thread: ChatSnapshot['thread'], messages: ChatMessage[]) {
  const kept = messages
    .filter((message) => !message.id.startsWith(LOCAL_ID_PREFIX) && !message.streaming && !message.pending)
    .slice(-KEPT)
    .map((message) => ({
      ...message,
      isFresh: false,
      attachments: message.attachments?.map(({ data: _data, ...file }) => file),
      scheduleAction: undefined,
      scheduleError: undefined,
      jobDraftAction: undefined,
      jobDraftError: undefined,
      appActionBusy: undefined,
      appActionError: undefined,
    }));
  AsyncStorage.setItem(KEY, JSON.stringify({ thread, messages: kept })).catch(() => undefined);
}

export async function clearChatSnapshot() {
  await AsyncStorage.removeItem(KEY).catch(() => undefined);
}
