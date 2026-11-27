/**
 * Records how long a screen took to show its content, once per visit, and whether it came
 * from the saved cache (ADR-066, ADR-067). The dashboard's "slow screens" come from this.
 */

import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';

export function useScreenReady(screen: string, ready: boolean, fromCache: boolean) {
  const [startedAt] = useState(() => Date.now());
  const reported = useRef(false);
  useEffect(() => {
    if (!ready || reported.current) return;
    reported.current = true;
    track('screen_ready', { screen, ms: Date.now() - startedAt, from_cache: fromCache });
  }, [ready, fromCache, screen, startedAt]);
}
