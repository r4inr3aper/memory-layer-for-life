/**
 * RootLayout Component
 *
 * App-wide navigation shell:
 * - AppearanceProvider: light or dark for the whole app at once (Settings, Appearance), and
 *   the navigation theme, status bar, and root view that go with it
 * - App state providers: toasts, the agent profile, and the open chat session
 * - Gestures: the gesture-handler root every drag in the app needs (the chat list, sheets)
 * - Stack Navigator: headerless screens pushed with the platform's own transition (on iOS
 *   with the back swipe from anywhere on the screen); a cross-fade with Reduce Motion on
 * - Notifications: foreground banners, and tapping a result opens its chat
 * - Sharing: anything shared to the app from another app opens in the chat
 * - StatusBar: dark icons in light, light icons in dark
 * - Launch: the native splash stays up until the saved sign-in is restored, so the first
 *   screen drawn is the right one; a crash anywhere shows a recovery screen instead
 */

import { AppearanceProvider, makeStyles, useAppearance, usePalette } from '@/context/ThemeContext';
import { AgentProfileProvider } from "@/context/AgentProfileContext";
import { ChatSessionProvider } from "@/context/ChatSessionContext";
import { ToastProvider } from "@/context/ToastContext";
import { openChatThread } from "@/lib/navigation";
import {
    configureForegroundNotifications,
    setNotificationActionHandler,
    useNotificationThreadTaps,
    usePushRegistration,
} from "@/lib/pushNotifications";
import { useShareIntake } from "@/hooks/useShareIntake";
import { trackError, useAnalytics } from "@/hooks/useAnalytics";
import {
    CACHE_BUSTER,
    CACHE_MAX_AGE,
    queryClient,
    queryPersister,
    wireQueryManagers,
} from "@/lib/query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { wireOutbox } from "@/lib/outbox";
import { NotificationBanner } from "@/components/common/NotificationBanner";
import { handleNotificationAction } from "@/lib/localNotifications";
import { wireSync } from "@/lib/sync";
import { supabase } from "@/lib/supabase";
import {
    DarkTheme,
    DefaultTheme,
    type ErrorBoundaryProps,
    Stack,
    ThemeProvider,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useReducedMotion } from "react-native-reanimated";
import type { NativeStackNavigationOptions } from "expo-router/native-stack";
import { AppText } from "@/components/ui/AppText";
import { useFonts } from "expo-font";
import { BricolageGrotesque_700Bold } from "@expo-google-fonts/bricolage-grotesque/700Bold";
import { BricolageGrotesque_800ExtraBold } from "@expo-google-fonts/bricolage-grotesque/800ExtraBold";

configureForegroundNotifications();

// Kept up until the saved session is known; see RootLayout.
SplashScreen.preventAutoHideAsync().catch(() => undefined);
try {
  SplashScreen.setOptions({ duration: 250, fade: true });
} catch {
  // Expo Go's native binary may not include setOptions; the splash still works without it.
}

// The splash never stays longer than this, even if restoring the session hangs.
const MAX_SPLASH_MS = 3000;

/** A crash in any screen lands here instead of a blank app. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const styles = useStyles();
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => undefined);
    trackError(error, 'screen');
  }, [error]);
  return (
    <View style={styles.errorScreen}>
      <AppText variant="title2" align="center">
        Something went wrong
      </AppText>
      <AppText variant="subheadline" color="secondary" align="center">
        {__DEV__
          ? error.message
          : "Zoop ran into a problem. Try again, and if it keeps happening, close and reopen the app."}
      </AppText>
      {/* A plain Pressable: the recovery screen must not depend on the animation layer
          whose failure may be what brought us here. */}
      <Pressable
        accessibilityRole="button"
        onPress={retry}
        style={({ pressed }) => [styles.errorButton, pressed && styles.errorButtonPressed]}>
        <AppText variant="headline" color="inverse">
          Try again
        </AppText>
      </Pressable>
    </View>
  );
}

// Deeper into the app: the platform's push. Android's default is a fade, so it slides like iOS.
const PUSH: NativeStackNavigationOptions = {
  headerShown: false,
  animation: Platform.OS === "android" ? "slide_from_right" : "default",
  gestureEnabled: true,
  fullScreenGestureEnabled: true,
};

wireQueryManagers();
wireOutbox();
wireSync();
setNotificationActionHandler(handleNotificationAction);

export default function RootLayout() {
  // The saved cache is read before the splash hides, so the first screen opens with data.
  const [cacheReady, setCacheReady] = useState(false);
  return (
    <AppearanceProvider>
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{
          persister: queryPersister,
          maxAge: CACHE_MAX_AGE,
          buster: CACHE_BUSTER,
          dehydrateOptions: {
            shouldDehydrateQuery: (query) =>
              query.state.status === 'success' && query.meta?.persist !== false,
          },
        }}
        onSuccess={() => setCacheReady(true)}
        onError={() => setCacheReady(true)}>
        <RootNavigator cacheReady={cacheReady} />
      </PersistQueryClientProvider>
    </AppearanceProvider>
  );
}

function RootNavigator({ cacheReady }: { cacheReady: boolean }) {
  useAnalytics();
  const styles = useStyles();
  const Colors = usePalette();
  const { scheme, isReady: appearanceReady } = useAppearance();
  const navigationTheme = useMemo(() => {
    const base = scheme === "dark" ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: Colors.tint,
        background: Colors.systemBackground,
        card: Colors.systemBackground,
        text: Colors.label,
        border: Colors.separator,
      },
    };
  }, [scheme, Colors]);
  const reducedMotion = useReducedMotion();
  const push: NativeStackNavigationOptions = reducedMotion
    ? { ...PUSH, animation: "fade" }
    : PUSH;
  const [isReady, setIsReady] = useState(false);

  // Restoring the session reads local storage; once it is known, the first screen can
  // decide where to go without flashing the sign-in screen.
  useEffect(() => {
    const ready = () => setIsReady(true);
    supabase.auth.getSession().then(ready, ready);
    const timer = setTimeout(ready, MAX_SPLASH_MS);
    return () => clearTimeout(timer);
  }, []);

  // The display font is drawn on the first screen, so the splash waits for it too. A font
  // that fails to load falls back to the system font rather than holding the app.
  const [fontsLoaded, fontError] = useFonts({
    BricolageGrotesque_700Bold,
    BricolageGrotesque_800ExtraBold,
  });
  const fontsSettled = fontsLoaded || fontError !== null;

  useEffect(() => {
    if (isReady && fontsSettled && appearanceReady && cacheReady) {
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [isReady, fontsSettled, appearanceReady, cacheReady]);

  // A scheduled-task notification opens the chat its result was posted to. Waiting for the
  // session also lets the sign-in screen finish its own redirect on a cold start first.
  const openThreadFromNotification = useCallback((threadId: string) => {
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (data.session) {
          openChatThread(threadId);
        }
      })
      .catch((error) =>
        console.warn("[notifications] Could not open the chat:", error),
      );
  }, []);
  useNotificationThreadTaps(openThreadFromNotification);
  useShareIntake(isReady);
  // Registers this device for whoever signs in, so results reach the right person.
  usePushRegistration();

  return (
    <GestureHandlerRootView style={styles.root}>
    <ThemeProvider value={navigationTheme}>
      <ToastProvider>
        <AgentProfileProvider>
          <ChatSessionProvider>
            <NotificationBanner />
            <Stack screenOptions={{ headerShown: false, animation: "fade" }}>
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="home" options={{ headerShown: false }} />
              <Stack.Screen
                name="tools"
                options={push}
              />
              <Stack.Screen
                name="notifications"
                options={push}
              />
              <Stack.Screen
                name="skills"
                options={push}
              />
              <Stack.Screen
                name="help"
                options={push}
              />
              <Stack.Screen
                name="settings"
                options={push}
              />
              <Stack.Screen
                name="owner"
                options={push}
              />
              <Stack.Screen
                name="story"
                options={push}
              />
              <Stack.Screen
                name="thought/[id]"
                options={push}
              />
              <Stack.Screen
                name="your-zoop"
                options={push}
              />
              <Stack.Screen
                name="owner-analytics"
                options={push}
              />
              <Stack.Screen
                name="import-whatsapp"
                options={push}
              />
              <Stack.Screen
                name="review-memories"
                options={push}
              />
              <Stack.Screen
                name="usual-week"
                options={push}
              />
              <Stack.Screen
                name="workout/log"
                options={push}
              />
              <Stack.Screen
                name="workout/pick"
                options={push}
              />
              <Stack.Screen
                name="workout/session"
                options={push}
              />
              <Stack.Screen
                name="workout/[exercise]"
                options={push}
              />
              <Stack.Screen
                name="memories/index"
                options={push}
              />
              <Stack.Screen
                name="memories/[id]"
                options={push}
              />
              <Stack.Screen
                name="people/[id]"
                options={push}
              />
              <Stack.Screen
                name="files/index"
                options={push}
              />
              <Stack.Screen
                name="files/[id]"
                options={push}
              />
              <Stack.Screen
                name="conversation"
                options={push}
              />
              <Stack.Screen
                name="welcome"
                options={{ headerShown: false, animation: "fade", gestureEnabled: false }}
              />
              <Stack.Screen
                name="mind-map"
                options={{ headerShown: false, animation: "fade" }}
              />
              <Stack.Screen
                name="mind"
                options={push}
              />
              <Stack.Screen
                name="pause"
                options={push}
              />
              <Stack.Screen
                name="rehearse"
                options={push}
              />
              <Stack.Screen
                name="schedules/[id]"
                options={push}
              />
              <Stack.Screen
                name="auth/callback"
                options={{ headerShown: false }}
              />
            </Stack>
            <StatusBar style={scheme === "dark" ? "light" : "dark"} />
          </ChatSessionProvider>
        </AgentProfileProvider>
      </ToastProvider>
    </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  root: {
    flex: 1,
  },
  errorScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    backgroundColor: Colors.systemBackground,
    gap: 10,
  },
  errorButton: {
    marginTop: 10,
    minHeight: 50,
    paddingHorizontal: 32,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.tint,
  },
  errorButtonPressed: {
    opacity: 0.7,
  },
}));
