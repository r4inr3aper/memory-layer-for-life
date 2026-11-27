/**
 * Finishing a task. It leaves the list in the same frame, the server hears behind that, and
 * a toast offers Undo: nobody waits for a round trip to tick something off.
 */

import { showToast } from '@/context/ToastContext';
import { getErrorMessage } from '@/lib/api/client';
import { closeItem } from '@/lib/api/life';
import type { LifeOverview, MemoryItem, TodayCards } from '@/lib/api/types';
import { queryClient, queryKeys } from '@/lib/query';

const UNDO_MS = 5000;

const OPEN_LISTS = [
  'overdue',
  'due_today',
  'upcoming',
  'later',
  'someday',
  'goals',
  'reminders',
  'questions',
  'triage',
] as const;

type TodayData = { cards: TodayCards; life: LifeOverview | null };

export function withoutTask(life: LifeOverview, id: string): LifeOverview {
  const next = { ...life };
  for (const list of OPEN_LISTS) next[list] = life[list].filter((item) => item.id !== id);
  return next;
}

function finish(item: MemoryItem, action: 'complete' | 'drop', message: string) {
  const life = queryClient.getQueryData<LifeOverview>(queryKeys.life);
  const today = queryClient.getQueryData<TodayData>(queryKeys.today);

  const restore = () => {
    if (life) queryClient.setQueryData(queryKeys.life, life);
    if (today) queryClient.setQueryData(queryKeys.today, today);
  };

  const closedAt = new Date().toISOString();
  if (life) {
    const open = withoutTask(life, item.id);
    queryClient.setQueryData<LifeOverview>(queryKeys.life, {
      ...open,
      recently_done:
        action === 'complete'
          ? [{ ...item, closed_at: closedAt }, ...open.recently_done]
          : open.recently_done,
    });
  }
  if (today) {
    queryClient.setQueryData<TodayData>(queryKeys.today, {
      ...today,
      cards: {
        ...today.cards,
        next_actions: today.cards.next_actions.filter((entry) => entry.id !== item.id),
      },
      life: today.life
        ? {
            ...withoutTask(today.life, item.id),
            // A tick stays on Today, ticked, until the day is over.
            recently_done:
              action === 'complete'
                ? [{ ...item, closed_at: closedAt }, ...today.life.recently_done]
                : today.life.recently_done,
          }
        : today.life,
    });
  }

  const sent = closeItem(item.id, action).catch((error) => {
    restore();
    showToast(getErrorMessage(error, 'Something went wrong'), 3500);
    throw error;
  });

  showToast(message, UNDO_MS, {
    label: 'Undo',
    onPress: () => {
      restore();
      sent
        .then(() => closeItem(item.id, 'reopen'))
        .catch(() => undefined)
        .finally(() => void refreshTasks());
    },
  });
}

/** Everything that shows tasks reads again. */
export function refreshTasks() {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.life }),
    queryClient.invalidateQueries({ queryKey: queryKeys.today }),
  ]);
}

export function completeTask(item: MemoryItem) {
  finish(item, 'complete', 'Done');
}

export function dropTask(item: MemoryItem) {
  finish(item, 'drop', 'Removed');
}

/** Puts a finished task back on the list, at once, on To do and on Today. */
export function reopenTask(item: MemoryItem) {
  const life = queryClient.getQueryData<LifeOverview>(queryKeys.life);
  const today = queryClient.getQueryData<TodayData>(queryKeys.today);
  const reopened = { ...item, closed_at: null };
  if (life) {
    const shelf = !item.due_on ? 'someday' : item.due_on <= life.today ? 'due_today' : 'upcoming';
    queryClient.setQueryData<LifeOverview>(queryKeys.life, {
      ...life,
      recently_done: life.recently_done.filter((entry) => entry.id !== item.id),
      [shelf]: [reopened, ...life[shelf]],
    });
  }
  if (today) {
    queryClient.setQueryData<TodayData>(queryKeys.today, {
      ...today,
      cards: { ...today.cards, next_actions: [reopened, ...today.cards.next_actions] },
      life: today.life
        ? {
            ...today.life,
            recently_done: today.life.recently_done.filter((entry) => entry.id !== item.id),
          }
        : today.life,
    });
  }
  closeItem(item.id, 'reopen')
    .catch((error) => {
      if (life) queryClient.setQueryData(queryKeys.life, life);
      if (today) queryClient.setQueryData(queryKeys.today, today);
      showToast(getErrorMessage(error, 'Could not undo that'), 3500);
    })
    .finally(() => void refreshTasks());
}
