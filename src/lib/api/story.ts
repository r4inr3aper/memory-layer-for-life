/** Your story: what the user told Zoop they did (ADR-078). */

import { apiRequest } from '@/lib/api/client';
import type { Story } from '@/lib/api/types';

export function getStory(signal?: AbortSignal): Promise<Story> {
  return apiRequest<Story>('/me/story', { signal });
}
