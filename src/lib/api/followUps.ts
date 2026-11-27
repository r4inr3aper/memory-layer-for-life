/**
 * On it: what Zoop is staying on until it is finished.
 */

import { apiRequest } from '@/lib/api/client';
import type { FollowUp } from '@/lib/api/types';

export async function listFollowUps(signal?: AbortSignal): Promise<FollowUp[]> {
  const result = await apiRequest<{ items: FollowUp[] }>('/follow-ups', { signal });
  return result.items;
}

/** Zoop stops checking. */
export function closeFollowUp(id: string, outcome: 'done' | 'dropped'): Promise<FollowUp> {
  return apiRequest<FollowUp>(`/follow-ups/${encodeURIComponent(id)}/close`, {
    method: 'POST',
    body: { outcome },
  });
}

/** Asks Zoop to stay on something. */
export function createFollowUp(title: string): Promise<FollowUp> {
  return apiRequest<FollowUp>('/follow-ups', { method: 'POST', body: { title } });
}

/** Undoes a close: Zoop goes back to checking. */
export function reopenFollowUp(id: string): Promise<FollowUp> {
  return apiRequest<FollowUp>(`/follow-ups/${encodeURIComponent(id)}/reopen`, { method: 'POST' });
}
