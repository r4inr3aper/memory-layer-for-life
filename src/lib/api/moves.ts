/**
 * Moves API: the day's hand, dealt by the server from a library a person checked and from
 * the user's own records, and the week's poster. No model is involved.
 */

import { apiRequest } from '@/lib/api/client';
import { send } from '@/lib/outbox';
import type { Hand, MoveDecision, WeekPoster } from '@/lib/api/types';

export function getHand(signal?: AbortSignal): Promise<Hand> {
  return apiRequest<Hand>('/moves', { signal });
}

export function getWeekPoster(signal?: AbortSignal): Promise<WeekPoster> {
  return apiRequest<WeekPoster>('/moves/week', { signal });
}

/**
 * A card leaves today's hand either way; what is skipped often is dealt less. Sent through
 * the outbox: the card is already gone from the screen, and the decision reaches the server
 * whenever the connection allows.
 */
export function recordMove(moveId: string, decision: MoveDecision): Promise<void> {
  return send(`/moves/${encodeURIComponent(moveId)}/${decision}`, 'POST');
}
