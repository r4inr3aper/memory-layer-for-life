/**
 * Skills API
 */

import { apiRequest } from '@/lib/api/client';
import type { Skill } from '@/lib/api/types';

/** Every skill, in the order to show them. */
export function listSkills(signal?: AbortSignal): Promise<Skill[]> {
  return apiRequest<Skill[]>('/skills', { signal });
}

/** Takes a thread out of its skill. 409 while a reply runs in it. */
export function endThreadSkill(threadId: string): Promise<void> {
  return apiRequest<void>(`/threads/${encodeURIComponent(threadId)}/skill`, { method: 'DELETE' });
}
