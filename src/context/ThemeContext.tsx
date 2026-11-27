/**
 * The app's appearance, light or dark, decided in one place so every screen changes together.
 *
 * The user picks it in Settings: Automatic follows the phone; Light and Dark stay put;
 * Evenings is dark from the hour Today closes the day until morning. The choice is kept on
 * the device and read before the splash screen hides, so the first frame is already right.
 * The phone's own UI (alerts, the keyboard, date pickers) is told the same scheme.
 *
 * Components never pick an appearance. They read colours through `usePalette()`, styles
 * through a hook made by `makeStyles()`, and tiles through `useTiles()`. Each caches one
 * style sheet per scheme, so switching costs a re-render and nothing more.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SystemUI from 'expo-system-ui';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, AppState, Platform, useColorScheme } from 'react-native';
import {
  type ColorScheme,
  type Palette,
  Palettes,
  TilePalettes,
  type TileColor,
  type TileTheme,
} from '@/constants/colors';
import { dayMode } from '@/lib/todayBoard';

export type AppearancePreference = 'automatic' | 'light' | 'dark' | 'evenings';

export const APPEARANCE_OPTIONS: readonly {
  value: AppearancePreference;
  label: string;
  detail: string;
}[] = [
  { value: 'automatic', label: 'Automatic', detail: 'Matches your phone' },
  { value: 'light', label: 'Light', detail: 'Always light' },
  { value: 'dark', label: 'Dark', detail: 'Always dark' },
  { value: 'evenings', label: 'Evenings', detail: 'Dark from 8 pm until morning' },
];

const STORAGE_KEY = 'appearance';
const MINUTE_MS = 60_000;

interface ThemeState {
  scheme: ColorScheme;
  preference: AppearancePreference;
  setPreference: (preference: AppearancePreference) => void;
  /** False until the saved preference is read; the splash waits for it. */
  isReady: boolean;
}

const SchemeContext = createContext<ColorScheme>('light');
const ThemeStateContext = createContext<ThemeState>({
  scheme: 'light',
  preference: 'automatic',
  setPreference: () => undefined,
  isReady: true,
});

function isPreference(value: unknown): value is AppearancePreference {
  return value === 'automatic' || value === 'light' || value === 'dark' || value === 'evenings';
}

/** The phone's own scheme, ignoring the override this app sets on it. */
function useSystemScheme(preference: AppearancePreference): ColorScheme {
  const reported = useColorScheme();
  // While an override is in force the hook reports the override, so only trust it in
  // Automatic, where there is none.
  return preference === 'automatic' && reported === 'dark' ? 'dark' : 'light';
}

/** Whether it is evening, re-checked each minute and whenever the app comes back. */
function useIsEvening(enabled: boolean): boolean {
  const [isEvening, setIsEvening] = useState(() => dayMode(new Date()) === 'close');
  useEffect(() => {
    if (!enabled) return;
    const check = () => setIsEvening(dayMode(new Date()) === 'close');
    check();
    const timer = setInterval(check, MINUTE_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [enabled]);
  return isEvening;
}

export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] = useState<AppearancePreference>('automatic');
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (isCurrent && isPreference(saved)) setPreferenceState(saved);
      })
      .catch((error) => console.warn('Could not read the appearance setting:', error))
      .finally(() => {
        if (isCurrent) setIsReady(true);
      });
    return () => {
      isCurrent = false;
    };
  }, []);

  const system = useSystemScheme(preference);
  const isEvening = useIsEvening(preference === 'evenings');
  const scheme: ColorScheme =
    preference === 'automatic'
      ? system
      : preference === 'evenings'
        ? isEvening
          ? 'dark'
          : 'light'
        : preference;

  // The phone's own surfaces follow: alerts, the keyboard, pickers, and the root view that
  // shows for a frame behind transitions.
  useEffect(() => {
    if (Platform.OS !== 'web') {
      try {
        Appearance.setColorScheme(preference === 'automatic' ? 'unspecified' : scheme);
      } catch (error) {
        console.warn('Could not set the appearance:', error);
      }
    }
    SystemUI.setBackgroundColorAsync(Palettes[scheme].systemBackground).catch(() => undefined);
  }, [preference, scheme]);

  const state = useMemo<ThemeState>(
    () => ({
      scheme,
      preference,
      isReady,
      setPreference: (next) => {
        setPreferenceState(next);
        AsyncStorage.setItem(STORAGE_KEY, next).catch((error) =>
          console.warn('Could not save the appearance setting:', error)
        );
      },
    }),
    [scheme, preference, isReady]
  );

  return (
    <ThemeStateContext.Provider value={state}>
      <SchemeContext.Provider value={scheme}>{children}</SchemeContext.Provider>
    </ThemeStateContext.Provider>
  );
}

/** The scheme in force. */
export function useColorSchemeName(): ColorScheme {
  return useContext(SchemeContext);
}

/** The appearance setting, for Settings and the splash. */
export function useAppearance(): ThemeState {
  return useContext(ThemeStateContext);
}

/** Every colour token, in the scheme in force. */
export function usePalette(): Palette {
  return Palettes[useContext(SchemeContext)];
}

/** The tiles of Today and Moves: the neutral ones follow the scheme. */
export function useTiles(): Readonly<Record<TileColor, TileTheme>> {
  return TilePalettes[useContext(SchemeContext)];
}

/**
 * A hook that returns `factory`'s styles for the scheme in force, built once per scheme.
 * Use it at module scope: `const useStyles = makeStyles((Colors) => StyleSheet.create({}))`.
 */
export function makeStyles<T>(factory: (palette: Palette) => T): () => T {
  const built: Partial<Record<ColorScheme, T>> = {};
  return function useStyles() {
    const scheme = useContext(SchemeContext);
    let styles = built[scheme];
    if (styles === undefined) {
      styles = factory(Palettes[scheme]);
      built[scheme] = styles;
    }
    return styles;
  };
}
