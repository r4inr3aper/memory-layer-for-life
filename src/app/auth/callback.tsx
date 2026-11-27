/**
 * OAuth Callback Screen ('/auth/callback')
 *
 * Google sign-in returns to the app through this deep link. The sign-in screen that started
 * the flow reads the tokens from the link and opens the chat; this route exists so the
 * link lands on a loading screen instead of Expo Router's "Unmatched Route" page.
 *
 * If the sign-in screen is no longer there to finish the flow (for example, the app was
 * restarted while the browser was open), this screen moves on by itself.
 */

import { makeStyles, usePalette } from '@/context/ThemeContext';
import { showToast } from '@/context/ToastContext';
import { getErrorMessage } from '@/lib/api/client';
import { signInFromUrl } from '@/lib/authRedirect';
import { supabase } from '@/lib/supabase';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

// Long enough for the sign-in screen to store the session and navigate first.
const FALLBACK_MS = 4000;

export default function AuthCallbackScreen() {
  const styles = useStyles();
  const Colors = usePalette();
  const router = useRouter();

  // The link that opened this screen carries the session. The sign-in screen reads it from
  // the browser's result, but on some devices that result never arrives, so finish here too.
  const url = Linking.useURL();
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    signInFromUrl(url)
      .then((signedIn) => {
        if (signedIn && !cancelled) router.replace('/(tabs)/chat');
      })
      .catch((error) => {
        if (cancelled) return;
        showToast(getErrorMessage(error, 'Could not sign in with Google'));
        router.replace('/');
      });
    return () => {
      cancelled = true;
    };
  }, [url, router]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      const { data } = await supabase.auth.getSession();
      router.replace(data.session ? '/(tabs)/chat' : '/');
    }, FALLBACK_MS);

    return () => clearTimeout(timer);
  }, [router]);

  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={Colors.systemGray} />
    </View>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.systemBackground,
  },
}));
