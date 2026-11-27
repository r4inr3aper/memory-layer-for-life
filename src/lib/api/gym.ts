/**
 * The Gym tab (ADR-077). Numbers, targets, and advice are all worked out by the backend.
 */

import { apiRequest } from '@/lib/api/client';
import type { GymDay, GymExerciseDetail, GymOverview, GymMeasure } from '@/lib/api/types';

export function getGym(signal?: AbortSignal): Promise<GymOverview> {
  return apiRequest<GymOverview>('/gym', { signal });
}

export function getGymDay(on: string, signal?: AbortSignal): Promise<GymDay> {
  return apiRequest<GymDay>(gymDayPath(on), { signal });
}

export function getGymExercise(key: string, signal?: AbortSignal): Promise<GymExerciseDetail> {
  return apiRequest<GymExerciseDetail>(`/gym/exercises/${encodeURIComponent(key)}`, { signal });
}

export function gymDayPath(on: string): string {
  return `/gym/days/${on}`;
}

export function bodyWeightPath(on: string): string {
  return `/gym/body-weight/${on}`;
}

export function deleteGymDay(on: string): Promise<void> {
  return apiRequest<void>(gymDayPath(on), { method: 'DELETE' });
}

export interface IdentifiedExercise {
  key: string;
  name: string;
  measure: GymMeasure;
  area: string;
}

/** What a typed name means. Short timeout: gyms have bad signal, and it only adds an icon. */
export function identifyExercise(name: string): Promise<IdentifiedExercise> {
  return apiRequest<IdentifiedExercise>('/gym/identify', { query: { name }, timeoutMs: 2000 });
}
