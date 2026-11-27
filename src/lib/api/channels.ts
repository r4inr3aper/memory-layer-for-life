/**
 * Channels (ADR-070): feeds the user describes, filled from the web once a day. Making one
 * and filling it read the web and take several seconds.
 */

import { apiRequest } from '@/lib/api/client';
import type { Channel } from '@/lib/api/types';

export async function listChannels(signal?: AbortSignal): Promise<Channel[]> {
  return (await apiRequest<{ items: Channel[] }>('/channels', { signal })).items;
}

// Planning, searching, reading pages, and writing cards: allow it a minute.
const READS_THE_WEB_MS = 60_000;

export function createChannel(prompt: string): Promise<Channel> {
  return apiRequest<Channel>('/channels', { method: 'POST', body: { prompt }, timeoutMs: READS_THE_WEB_MS });
}

export function fillChannel(channelId: string): Promise<Channel> {
  return apiRequest<Channel>(`/channels/${encodeURIComponent(channelId)}/fill`, {
    method: 'POST',
    timeoutMs: READS_THE_WEB_MS,
  });
}

export function deleteChannel(channelId: string): Promise<void> {
  return apiRequest<void>(`/channels/${encodeURIComponent(channelId)}`, { method: 'DELETE' });
}
