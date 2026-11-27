/** The user's usual week (ADR-079). */

import { apiRequest } from '@/lib/api/client';
import type { UsualWeek } from '@/lib/api/types';

export function getUsualWeek(signal?: AbortSignal): Promise<UsualWeek> {
  return apiRequest<UsualWeek>('/me/usual-week', { signal });
}
