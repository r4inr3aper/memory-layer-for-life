/**
 * What each message row needs to know about its neighbours, in one pass over the thread.
 * Rows get plain values, so a change further up the list cannot re-render them.
 */

import type { ChatMessage } from '@/types';

export interface MessageRowInfo {
  msg: ChatMessage;
  /** The space above: none at the top, tight within a sender's run, wide between senders. */
  gap: 'first' | 'same' | 'new';
  /** A user's message that starts a run in a skill. Follow-ups do not repeat the tag. */
  showSkillTag: boolean;
  /** A reply in a skill that nothing above it has shown: Zoop opened it itself. */
  showSkillLabel: boolean;
  /** Set on the first message of a day: the divider above it ("Today", "Tuesday"). */
  day: string | null;
  /** A reply that starts Zoop's turn: its name and avatar go above it. */
  showAuthor: boolean;
}

const DAY_MS = 86_400_000;
const WEEKDAYS = 6;

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** "Today", "Yesterday", a weekday within the week, then a date; the year only if not this one. */
export function dayLabel(value: string, now: Date): string {
  const date = new Date(value);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days <= WEEKDAYS) return date.toLocaleDateString('en-GB', { weekday: 'long' });
  const weekday = date.toLocaleDateString('en-GB', { weekday: 'short' });
  const month = date.toLocaleDateString('en-GB', { month: 'short' });
  const year = date.getFullYear() === now.getFullYear() ? '' : ` ${date.getFullYear()}`;
  return `${weekday} ${date.getDate()} ${month}${year}`;
}

function dayKey(value: string | undefined): number | null {
  return value ? startOfDay(new Date(value)) : null;
}

export function buildRows(messages: ChatMessage[], now: Date = new Date()): MessageRowInfo[] {
  let previous: ChatMessage | null = null;
  let previousDay: number | null = null;
  let lastUserSkill: string | null = null;
  let lastReplySkill: string | null = null;

  return messages.map((msg) => {
    const isUser = msg.sender === 'user';
    const slug = msg.skill?.slug ?? null;
    const before: ChatMessage | null = previous;
    const key = dayKey(msg.createdAt);
    const newDay = key !== null && key !== previousDay;
    const gap: MessageRowInfo['gap'] = !before
      ? 'first'
      : before.sender === msg.sender && !newDay
        ? 'same'
        : 'new';
    const row: MessageRowInfo = {
      msg,
      gap,
      showSkillTag: isUser && slug !== null && slug !== lastUserSkill,
      showSkillLabel:
        !isUser && slug !== null && slug !== lastReplySkill && before?.skill?.slug !== slug,
      day: newDay && msg.createdAt ? dayLabel(msg.createdAt, now) : null,
      showAuthor: !isUser && gap !== 'same',
    };
    if (isUser) {
      lastUserSkill = slug;
    } else {
      lastReplySkill = slug;
    }
    previous = msg;
    if (key !== null) previousDay = key;
    return row;
  });
}

/** What a routine's result says, without the words the server stores it under. */
export function routineResultParts(text: string): { failed: boolean; title: string; body: string } {
  const match = /^Scheduled task (complete|failed): ([^\n]*)(?:\n\n([\s\S]*))?$/.exec(text);
  if (!match) return { failed: false, title: '', body: text };
  return { failed: match[1] === 'failed', title: match[2].trim(), body: (match[3] ?? '').trim() };
}
