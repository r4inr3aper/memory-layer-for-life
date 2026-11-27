/**
 * Your mind: the user's ideas, views, decisions, plans, and questions read together
 * (ADR-063). Reading the map is free; `refreshMind` asks the model again, which the server
 * does only when the thoughts changed, at most every half hour.
 */

import { apiRequest } from '@/lib/api/client';
import type { MindMap, MindThoughtDetail, MindThoughts } from '@/lib/api/types';

export function getMind(signal?: AbortSignal): Promise<MindMap> {
  return apiRequest<MindMap>('/mind', { signal });
}

export function refreshMind(signal?: AbortSignal): Promise<MindMap> {
  return apiRequest<MindMap>('/mind/refresh', { method: 'POST', signal });
}

/** Every thought to browse, what to come back to, and feelings. No model is called. */
export function getThoughts(signal?: AbortSignal): Promise<MindThoughts> {
  return apiRequest<MindThoughts>('/mind/thoughts', { signal });
}

/** One thought: its themes, connections, and what else was said near it. */
export function getThought(id: string, signal?: AbortSignal): Promise<MindThoughtDetail> {
  return apiRequest<MindThoughtDetail>(`/mind/thoughts/${encodeURIComponent(id)}`, { signal });
}
