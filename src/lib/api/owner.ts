/** The owner console (ADR-078). The server refuses all of this to anyone else. */

import { apiRequest } from '@/lib/api/client';
import type { AccessView, OwnerOverview, OwnerPerson } from '@/lib/api/types';

export function getOwnerOverview(signal?: AbortSignal): Promise<OwnerOverview> {
  return apiRequest<OwnerOverview>('/owner/overview', { signal });
}

export async function getOwnerPeople(signal?: AbortSignal): Promise<OwnerPerson[]> {
  const result = await apiRequest<{ items: OwnerPerson[] }>('/owner/people', { signal });
  return result.items;
}

export function getAccess(signal?: AbortSignal): Promise<AccessView> {
  return apiRequest<AccessView>('/owner/access', { signal });
}

export function addAccess(email: string): Promise<AccessView> {
  return apiRequest<AccessView>('/owner/access', { method: 'POST', body: { email } });
}

export function removeAccess(email: string): Promise<AccessView> {
  return apiRequest<AccessView>(`/owner/access/${encodeURIComponent(email)}`, { method: 'DELETE' });
}

export function setPersonLimit(id: string, dailyLimit: number | null): Promise<void> {
  return apiRequest<void>(`/owner/people/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { daily_limit: dailyLimit },
  });
}

export interface OwnerAnalytics {
  overview: {
    days: number;
    series: { day: string; active: number; sessions: number; messages: number; new_people: number }[];
    dau: number;
    wau: number;
    mau: number;
    stickiness: number;
    sessions: number;
    session_median_seconds: number;
  };
  retention: { day1: number; day7: number; day30: number; people: number };
}

export interface OwnerAnalyticsDetails {
  features: { key: string; label: string; people: number; events: number; adoption: number }[];
  funnels: { title: string; steps: { label: string; people: number; of_start: number }[] }[];
  replies: {
    count: number;
    failure_rate: number;
    first_words_p50_ms: number | null;
    total_p50_ms: number | null;
  };
  slow_requests: { method: string; path: string; calls: number; p95_ms: number | null }[];
  errors: { where: string | null; error: string | null; count: number; people: number }[];
  insights: { severity: 'good' | 'info' | 'warning' | 'bad'; title: string; detail: string }[];
}

// These read every event there is, so they are given longer than an ordinary request.
const ANALYTICS_TIMEOUT_MS = 60_000;

export function getOwnerAnalytics(days: number, signal?: AbortSignal): Promise<OwnerAnalytics> {
  return apiRequest<OwnerAnalytics>('/owner/analytics', {
    query: { days },
    signal,
    timeoutMs: ANALYTICS_TIMEOUT_MS,
  });
}

export function getOwnerAnalyticsDetails(
  days: number,
  signal?: AbortSignal
): Promise<OwnerAnalyticsDetails> {
  return apiRequest<OwnerAnalyticsDetails>('/owner/analytics/details', {
    query: { days },
    signal,
    timeoutMs: ANALYTICS_TIMEOUT_MS,
  });
}
