/**
 * A set of handlers that never changes identity but always runs the latest code. Memoized
 * rows take these, so a re-render of the screen above them, such as a keystroke, does not
 * look like new props to every row.
 */

import { useEffect, useRef, useState } from 'react';

type Handlers = Record<string, (...args: never[]) => unknown>;

export function useStableActions<T extends Handlers>(handlers: T): T {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  const [stable] = useState(() => {
    const forwarding = {} as Record<string, unknown>;
    for (const name of Object.keys(handlers)) {
      forwarding[name] = (...args: never[]) => latest.current[name](...args);
    }
    return forwarding as T;
  });
  return stable;
}
