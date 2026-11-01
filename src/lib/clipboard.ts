/**
 * Clipboard
 *
 * Copies text. `expo-clipboard` is a native module: an installed build made before it was
 * added has no such module, and importing it there would crash at startup. It is loaded
 * once, guarded, and copying then reports `false` instead of throwing. The web uses the
 * browser's clipboard. Pasting reads it the same way and reports `null` when it cannot.
 */

import { Platform } from 'react-native';

type ClipboardModule = typeof import('expo-clipboard');

let loaded: ClipboardModule | null | undefined;

function nativeClipboard(): ClipboardModule | null {
  if (loaded === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      loaded = require('expo-clipboard') as ClipboardModule;
      // A package whose native side is missing can load with its functions undefined.
      if (typeof loaded.setStringAsync !== 'function') loaded = null;
    } catch {
      loaded = null;
    }
  }
  return loaded;
}

/** Copies `text`. Resolves to whether it worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      if (typeof navigator === 'undefined' || !navigator.clipboard) return false;
      await navigator.clipboard.writeText(text);
      return true;
    }
    const clipboard = nativeClipboard();
    if (!clipboard) return false;
    return await clipboard.setStringAsync(text);
  } catch {
    return false;
  }
}

/** The clipboard's text, or null when it is empty or cannot be read. */
export async function pasteText(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) return null;
      return (await navigator.clipboard.readText()) || null;
    }
    const clipboard = nativeClipboard();
    if (!clipboard || typeof clipboard.getStringAsync !== 'function') return null;
    return (await clipboard.getStringAsync()) || null;
  } catch {
    return null;
  }
}
