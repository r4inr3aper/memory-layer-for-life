/**
 * The analytics that run on their own, mounted once at the root (ADR-066): a screen view for
 * every navigation (with how long the last screen was on), the kind of connection, and every
 * error nothing else caught. Everything else is a `track` call where it happens.
 */

import NetInfo from '@react-native-community/netinfo';
import { usePathname } from 'expo-router';
import { useEffect } from 'react';
import { screen, screenName, setNetwork, startAnalytics, track } from '@/lib/analytics';

type ErrorHandler = (error: unknown, isFatal?: boolean) => void;
interface ErrorUtilsShape {
  getGlobalHandler(): ErrorHandler;
  setGlobalHandler(handler: ErrorHandler): void;
}

let errorsWatched = false;

function watchErrors() {
  if (errorsWatched) return;
  errorsWatched = true;
  const utils = (globalThis as { ErrorUtils?: ErrorUtilsShape }).ErrorUtils;
  if (!utils) return;
  const previous = utils.getGlobalHandler();
  utils.setGlobalHandler((error, isFatal) => {
    trackError(error, isFatal ? 'fatal' : 'uncaught');
    previous(error, isFatal);
  });
}

/** An error, by its kind and first line: enough to group it, not to read anyone's data. */
export function trackError(error: unknown, where: string) {
  const name = error instanceof Error ? error.name : typeof error;
  const message = error instanceof Error ? error.message : String(error);
  const frame =
    error instanceof Error && error.stack
      ? (error.stack.split('\n').find((line) => line.includes('at ')) ?? '').trim()
      : '';
  track('app_error', {
    where,
    error: name,
    message: message.split('\n')[0],
    frame,
  });
}

export function useAnalytics() {
  const pathname = usePathname();

  useEffect(() => {
    void startAnalytics();
    watchErrors();
    const unsubscribe = NetInfo.addEventListener((info) => {
      const type = !info.isConnected
        ? 'offline'
        : info.type === 'cellular'
          ? `cellular_${info.details && 'cellularGeneration' in info.details ? (info.details.cellularGeneration ?? 'unknown') : 'unknown'}`
          : info.type;
      setNetwork(type);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (pathname) screen(screenName(pathname));
  }, [pathname]);
}
