/** Sorting what an import found into groups a person can get through (ADR-083). Pure. */

import type { MemoryItem } from '@/lib/api/types';

export interface ReviewGroup {
  id: string;
  label: string;
  kinds: string[] | null;
}

export const REVIEW_GROUPS: ReviewGroup[] = [
  { id: 'all', label: 'All', kinds: null },
  { id: 'ideas', label: 'Ideas', kinds: ['idea'] },
  { id: 'todo', label: 'To do', kinds: ['task', 'commitment'] },
  { id: 'plans', label: 'Plans', kinds: ['plan', 'intention', 'goal', 'project'] },
  { id: 'questions', label: 'Questions', kinds: ['open_loop'] },
  { id: 'feelings', label: 'Feelings', kinds: ['reflection'] },
  { id: 'saved', label: 'Saved', kinds: ['resource'] },
  { id: 'spending', label: 'Spending', kinds: ['financial_note'] },
  { id: 'notes', label: 'Notes', kinds: [] },
];

const NAMED = new Set(REVIEW_GROUPS.flatMap((group) => group.kinds ?? []));

export function inGroup(memory: MemoryItem, group: ReviewGroup): boolean {
  if (group.kinds === null) return true;
  // Notes takes whatever no other group named, so nothing can go missing.
  if (group.kinds.length === 0) return !NAMED.has(memory.memory_type);
  return group.kinds.includes(memory.memory_type);
}

export function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
  return out;
}
