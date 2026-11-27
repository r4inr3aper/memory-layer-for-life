/**
 * Shared Navigation Targets
 *
 * Where a message goes is never a surprise (ADR-071):
 * - Typing in the chat continues the chat on screen.
 * - Starting something from anywhere else (Today, Moves, a skill, a share) opens a new
 *   chat, named after what is sent. The server reuses an empty one, so a chat started and
 *   left never piles up.
 * - A chat from the list, a notification, or a search hit opens that chat.
 * - Reopening the app opens the chat that was open last.
 */

import { router } from 'expo-router';
import { useSyncExternalStore } from 'react';

export interface ChatRequest {
  id: number;
  thread?: string;
  new?: string;
  skill?: string;
  prefill?: string;
}

let request: ChatRequest | null = null;
let nextRequest = 0;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** What the chat has been asked to do; it takes the request and clears it. */
export function useChatRequest(): ChatRequest | null {
  return useSyncExternalStore(
    subscribe,
    () => request,
    () => request
  );
}

export function clearChatRequest(id: number) {
  if (request?.id !== id) return;
  request = null;
  for (const listener of listeners) listener();
}

/**
 * Opens the chat tab and hands it the request. The request does not ride on the route's
 * params, which a tab already on screen can miss, leaving the box empty (ADR-078). From a
 * screen pushed above the tabs, it goes back down to them: a plain `navigate` from there
 * would push a second copy of the whole tab bar and chat.
 */
function openChat(params: Omit<ChatRequest, 'id'>) {
  nextRequest += 1;
  request = { ...params, id: nextRequest };
  for (const listener of listeners) listener();
  if (router.canDismiss()) {
    router.dismissTo('/(tabs)/chat');
  } else {
    router.navigate('/(tabs)/chat');
  }
}

/** A fresh value for each request, so asking twice starts twice. */
function stamp(): string {
  return String(Date.now());
}

/** Opens a chat. Without an id, the chat tab as it is. */
export function openChatThread(threadId?: string) {
  openChat(threadId ? { thread: threadId } : {});
}

/** Starts a new chat, empty, with the keyboard up. */
export function openNewChat() {
  openChat({ new: stamp() });
}

/** Starts a new chat with a skill turned on, ready for the user's message. */
export function openChatWithSkill(slug: string, prefill?: string) {
  openChat({ new: stamp(), skill: slug, prefill });
}

/** Starts a new chat with `prompt` in the message input, ready to edit and send. */
export function openChatWithPrefill(prompt: string) {
  openChat({ new: stamp(), prefill: prompt });
}

/**
 * Shows a message where it was said, with what came before and after it, read-only. Without
 * a message, it shows the end of that conversation.
 */
export function openMoment(threadId: string, messageId?: string) {
  router.push({
    pathname: '/conversation',
    params: messageId ? { thread_id: threadId, message_id: messageId } : { thread_id: threadId },
  });
}
