/**
 * Keeping every screen true (ADR-078). A change made in one place shows up everywhere it
 * matters, because every write the server accepts refreshes what depends on it. Screens do
 * not have to remember to do this, so a new one cannot forget.
 *
 * What a screen already changed by itself (`setQueryData`) stays; this confirms it.
 */

import type { QueryKey } from '@tanstack/react-query';
import { setWriteListener } from '@/lib/api/client';
import { queryClient, queryKeys } from '@/lib/query';

const SETTLE_MS = 150;

const MEMORY_KEYS: QueryKey[] = [
  queryKeys.life,
  queryKeys.today,
  queryKeys.mind,
  queryKeys.mindThoughts,
  queryKeys.thoughts,
  queryKeys.memoryCount,
  queryKeys.memoriesToReview,
  queryKeys.story,
];

// The address of a write, and everything that reads what it changed.
const RULES: readonly [RegExp, QueryKey[]][] = [
  [/^\/me\/(memories|life|today)/, MEMORY_KEYS],
  [/^\/me\/(usual-week|day-plan)/, [queryKeys.usualWeek]],
  [/^\/memories/, MEMORY_KEYS],
  [/^\/me(\/|$)/, [queryKeys.me, queryKeys.usage]],
  [/^\/schedules/, [queryKeys.schedules, queryKeys.today]],
  [/^\/follow-ups/, [queryKeys.followUps, queryKeys.today]],
  [/^\/moves/, [queryKeys.hand, queryKeys.today]],
  [/^\/channels/, [queryKeys.channels]],
  [/^\/threads/, [queryKeys.chats]],
  [/^\/gym/, [queryKeys.gym]],
  [/^\/owner/, [queryKeys.owner]],
];

// Anything a reply can have changed through its tools.
const AFTER_A_REPLY: QueryKey[] = [
  ...MEMORY_KEYS,
  queryKeys.chats,
  queryKeys.schedules,
  queryKeys.followUps,
  queryKeys.gym,
  queryKeys.usage,
  queryKeys.usualWeek,
];

let waiting = new Map<string, QueryKey>();
let timer: ReturnType<typeof setTimeout> | null = null;

function refresh(keys: readonly QueryKey[]) {
  for (const key of keys) waiting.set(JSON.stringify(key), key);
  if (timer) return;
  // One screen's write is often several requests: they share one refresh.
  timer = setTimeout(() => {
    timer = null;
    const due = waiting;
    waiting = new Map();
    for (const key of due.values()) void queryClient.invalidateQueries({ queryKey: key });
  }, SETTLE_MS);
}

/** What a write to this address should refresh. */
export function keysForWrite(path: string): QueryKey[] {
  const address = path.split('?')[0];
  return RULES.filter(([rule]) => rule.test(address)).flatMap(([, keys]) => keys);
}

export function refreshAfterReply() {
  refresh(AFTER_A_REPLY);
}

export function wireSync() {
  setWriteListener((path, method) => {
    if (method !== 'GET') refresh(keysForWrite(path));
  });
}
