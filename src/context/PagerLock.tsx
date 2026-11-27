/**
 * PagerLock: lets a horizontal gesture inside a tab (the Moves deck, the day's ribbon, a row
 * of chips) keep the finger, instead of the swipe between tabs taking it (ADR-068).
 *
 * The tabs swipe on a native pager. A part of a screen that is dragged sideways spreads
 * `usePagerLock()` on the view around it: the moment a finger lands there, before it has
 * moved far enough for the pager to start, swiping between tabs is paused, and it comes back
 * when the finger lifts. Locks from several places count up, so one ending early cannot free
 * another.
 */

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { GestureResponderEvent } from 'react-native';

interface PagerLockValue {
  locked: boolean;
  lock: () => void;
  unlock: () => void;
}

const PagerLockContext = createContext<PagerLockValue>({
  locked: false,
  lock: () => undefined,
  unlock: () => undefined,
});

export function PagerLockProvider({ children }: { children: React.ReactNode }) {
  const holds = useRef(0);
  const [locked, setLocked] = useState(false);
  const lock = useCallback(() => {
    holds.current += 1;
    setLocked(true);
  }, []);
  const unlock = useCallback(() => {
    holds.current = Math.max(0, holds.current - 1);
    if (holds.current === 0) setLocked(false);
  }, []);
  const value = useMemo(() => ({ locked, lock, unlock }), [locked, lock, unlock]);
  return <PagerLockContext.Provider value={value}>{children}</PagerLockContext.Provider>;
}

/** Whether a gesture inside a tab holds the finger: the pager must not swipe. */
export function usePagerLocked(): boolean {
  return useContext(PagerLockContext).locked;
}

/**
 * Touch handlers for the view around a sideways gesture. Spread them on it:
 * `<View {...usePagerLock()}>`.
 */
export function usePagerLock() {
  const { lock, unlock } = useContext(PagerLockContext);
  const held = useRef(false);
  const release = useCallback(() => {
    if (!held.current) return;
    held.current = false;
    unlock();
  }, [unlock]);
  return useMemo(
    () => ({
      onTouchStart: (_event: GestureResponderEvent) => {
        if (held.current) return;
        held.current = true;
        lock();
      },
      onTouchEnd: release,
      onTouchCancel: release,
    }),
    [lock, release]
  );
}
