/**
 * Whether someone has seen the welcome screens, per account on this device. Kept in memory
 * after the first read, so the tabs do not wait on storage when they come back from it.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const prefix = 'zoop.welcomed.';
const seen = new Set<string>();

export async function hasSeenWelcome(userId: string): Promise<boolean> {
  if (seen.has(userId)) return true;
  try {
    const stored = (await AsyncStorage.getItem(prefix + userId)) === '1';
    if (stored) seen.add(userId);
    return stored;
  } catch {
    // Storage that cannot be read should never hold the app behind a welcome.
    return true;
  }
}

export async function markWelcomeSeen(userId: string): Promise<void> {
  seen.add(userId);
  await AsyncStorage.setItem(prefix + userId, '1').catch(() => undefined);
}
