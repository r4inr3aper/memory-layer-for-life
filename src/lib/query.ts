/**
 * The app's data cache (ADR-067), so a screen opens at once with what it last showed and a
 * bad or missing connection never leaves it blank.
 *
 * - Every screen reads through React Query. What a screen last loaded is kept on the device
 *   (AsyncStorage) for a week and drawn at once on the next open, then refreshed behind it.
 * - Offline, nothing is fetched and the saved copy stays on screen; requests resume when the
 *   connection comes back (NetInfo) and when the app returns to the front.
 * - A request that fails on the network is tried again twice, with growing pauses; one the
 *   server refused (4xx) is not.
 * - Signing out empties the cache, on the device too, so the next person sees nothing.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { focusManager, onlineManager, QueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { AppState, Platform } from 'react-native';
import { ApiError } from '@/lib/api/client';
import { clearChatSeen } from '@/lib/chatSeen';
import { clearChatSnapshot } from '@/lib/chatSnapshot';
import { supabase } from '@/lib/supabase';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const CACHE_KEY = 'zoop.query-cache';

function shouldRetry(failures: number, error: unknown): boolean {
  if (failures >= 2) return false;
  if (error instanceof ApiError) {
    // Nothing reached the server, or it timed out or was busy: worth another go.
    return error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500;
  }
  return true;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Fresh for half a minute: switching tabs back and forth does not refetch.
      staleTime: 30_000,
      // Kept for a week, so the saved copy outlives a long time away.
      gcTime: 7 * DAY,
      retry: shouldRetry,
      retryDelay: (attempt) => Math.min(8_000, 800 * 2 ** attempt) * (0.75 + Math.random() * 0.5),
      // Shows the saved copy offline instead of pausing with nothing.
      networkMode: 'offlineFirst',
      refetchOnReconnect: true,
      refetchOnWindowFocus: true,
    },
    mutations: {
      networkMode: 'offlineFirst',
      retry: shouldRetry,
    },
  },
});

export const queryPersister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: CACHE_KEY,
  throttleTime: 1_000,
});

/** A saved cache from another app version may not match its screens: it is thrown away. */
export const CACHE_BUSTER = `${Constants.expoConfig?.version ?? '0'}-1`;
export const CACHE_MAX_AGE = 7 * DAY;

let wired = false;

/** Tells the cache when the device is online and when the app is in front. */
export function wireQueryManagers() {
  if (wired) return;
  wired = true;
  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((state) => {
      // `isInternetReachable` is null until known: only a definite "no" counts as offline.
      setOnline(Boolean(state.isConnected) && state.isInternetReachable !== false);
    })
  );
  // However the session ends (Sign out, a deleted account, an expired session), what it
  // showed goes with it.
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') void clearQueryCache();
  });
  if (Platform.OS !== 'web') {
    focusManager.setEventListener((handleFocus) => {
      const subscription = AppState.addEventListener('change', (status) =>
        handleFocus(status === 'active')
      );
      return () => subscription.remove();
    });
  }
}

/** Empties the cache, in memory and on the device. Called on sign-out. */
export async function clearQueryCache() {
  queryClient.clear();
  await Promise.all([
    AsyncStorage.removeItem(CACHE_KEY).catch(() => undefined),
    clearChatSnapshot(),
    AsyncStorage.removeItem('zoop.outbox').catch(() => undefined),
  ]);
  clearChatSeen();
}

/** The keys every screen uses, so a change in one place refreshes all who show it. */
export const queryKeys = {
  today: ['today'] as const,
  hand: ['hand'] as const,
  mind: ['mind'] as const,
  mindThoughts: ['mindThoughts'] as const,
  thought: (id: string) => ['thought', id] as const,
  thoughts: ['thought'] as const,
  life: ['life'] as const,
  schedules: ['schedules'] as const,
  followUps: ['followUps'] as const,
  usage: ['usage'] as const,
  me: ['me'] as const,
  channels: ['channels'] as const,
  chats: ['chats'] as const,
  gym: ['gym'] as const,
  memoryCount: ['memoryCount'] as const,
  usualWeek: ['usualWeek'] as const,
  story: ['story'] as const,
  owner: ['owner'] as const,
  ownerAccess: ['owner', 'access'] as const,
  ownerPeople: ['owner', 'people'] as const,
  ownerOverview: ['owner', 'overview'] as const,
  ownerAnalytics: (days: number) => ['owner', 'analytics', days] as const,
  imports: ['imports'] as const,
  memoriesToReview: ['memoriesToReview'] as const,
  ownerAnalyticsDetails: (days: number) => ['owner', 'analytics', 'details', days] as const,
  gymDay: (on: string) => ['gym', 'day', on] as const,
  gymExercise: (key: string) => ['gym', 'exercise', key] as const,
};
