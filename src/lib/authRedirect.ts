/**
 * The address Google sign-in returns to.
 *
 * An installed build (development, staging, production) owns its URL scheme, so
 * `Linking.createURL` is right there. Expo Go owns only `exp://`: with a custom `scheme` in
 * the app config, `createURL` still answers `memory://…`, which Expo Go cannot receive, so
 * the browser finishes sign-in and never returns to the app. In Expo Go the return address
 * is the dev server's own address, `exp://<hostUri>/--/<path>`, the same host the QR code
 * opened (`Constants.linkingUri` is empty in this SDK, and `createURL` is the one that answers
 * `memory://`).
 *
 * Supabase must allow whichever address this returns (Authentication > URL Configuration >
 * Redirect URLs): `exp://**` for Expo Go, and each build's scheme (`memory://**`, …).
 */

import { getExpoGoProjectConfig, isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { supabase } from '@/lib/supabase';

export function getAuthRedirectUrl(path = 'auth/callback'): string {
  if (isRunningInExpoGo()) {
    const hostUri = Constants.expoConfig?.hostUri ?? getExpoGoProjectConfig()?.debuggerHost;
    if (hostUri) {
      return `exp://${hostUri.replace(/\/+$/, '')}/--/${path.replace(/^\/+/, '')}`;
    }
  }
  return Linking.createURL(path);
}

/**
 * Signs in from the address Google/Supabase returned to. Supabase puts the session in the
 * URL fragment (`#access_token=…&refresh_token=…`), or a `code` to exchange when the
 * project uses PKCE, or an `error_description` when it refused. Returns whether a session
 * was stored; throws with Supabase's message when it reported an error. Safe to call twice
 * with the same URL (the sign-in screen and the callback screen both do).
 */
export async function signInFromUrl(url: string): Promise<boolean> {
  const params = new URLSearchParams();
  const [beforeHash, hash = ''] = url.split('#');
  const query = beforeHash.split('?')[1] ?? '';
  for (const part of [query, hash]) {
    new URLSearchParams(part).forEach((value, key) => params.set(key, value));
  }

  const failure = params.get('error_description') ?? params.get('error');
  if (failure) {
    throw new Error(failure.replace(/\+/g, ' '));
  }

  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (accessToken && refreshToken) {
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) throw error;
    return true;
  }

  const code = params.get('code');
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw error;
    return true;
  }

  return false;
}
