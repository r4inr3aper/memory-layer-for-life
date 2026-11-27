/// <reference types="node" />

/**
 * App Config
 *
 * The fixed settings live in app.json; this adds what depends on the build:
 *
 * - The identity (APP_ID). The stores never let an app change it, so it is decided here
 *   and nowhere else, and it names no brand: the name people see can change, this cannot.
 * - The variant (APP_VARIANT, set per profile in eas.json): development, staging, or
 *   production. Each is a separate app with its own name, package, and URL scheme, so all
 *   three can be installed side by side and a sign-in always returns to the app that
 *   started it. Supabase must allow each scheme (memory-dev://**, memory-staging://**,
 *   memory://**). Unset (Expo Go, `npx expo start`): production's identity.
 * - Cleartext traffic: a build whose backend is plain http (the `local` profile, which
 *   talks to a backend on the home network) must allow it on Android; a build pointed at
 *   an https backend never does.
 * - A production or store build must point at an https backend.
 * - Push on Android: Firebase's google-services.json for these apps, stored in EAS as the
 *   secret file variable GOOGLE_SERVICES_JSON (its path on the build machine). Without it
 *   the app works and simply cannot receive push. See docs/DEPLOYMENT.md. That file names
 *   the packages it covers, so a build for any other package is stopped here, at once,
 *   rather than by Gradle ten minutes into a cloud build.
 */

import { existsSync, readFileSync } from "node:fs";

import type { ConfigContext, ExpoConfig } from "expo/config";

/** The App Store and Google Play identity. Permanent from the first upload to a store. */
export const APP_ID = "com.memorylayer.app";

type Variant = "development" | "staging" | "production";

const VARIANTS: Record<Variant, { name: string; id: string; scheme: string }> =
  {
    development: {
      name: "Zoop Dev",
      id: `${APP_ID}.dev`,
      scheme: "memory-dev",
    },
    staging: {
      name: "Zoop Staging",
      id: `${APP_ID}.staging`,
      scheme: "memory-staging",
    },
    production: { name: "Zoop", id: APP_ID, scheme: "memory" },
  };

function variantFromEnv(): Variant {
  const value = process.env.APP_VARIANT ?? "production";
  if (!(value in VARIANTS)) {
    throw new Error(
      `APP_VARIANT must be one of ${Object.keys(VARIANTS).join(", ")}.`,
    );
  }
  return value as Variant;
}

/**
 * Stops a build whose Firebase file does not cover its package. A path that is not on this
 * machine is skipped: EAS only has the file on the build server.
 */
function assertFirebaseCovers(googleServicesFile: string, id: string): void {
  if (!existsSync(googleServicesFile)) return;
  const { client = [] } = JSON.parse(readFileSync(googleServicesFile, "utf8")) as {
    client?: { client_info?: { android_client_info?: { package_name?: string } } }[];
  };
  const covered = client.map(
    (item) => item.client_info?.android_client_info?.package_name,
  );
  if (!covered.includes(id)) {
    throw new Error(
      `google-services.json does not cover ${id}; it covers ${covered.join(", ") || "nothing"}. ` +
        "Add this package to the Firebase project and store the new file in EAS " +
        "(docs/DEPLOYMENT.md section 6.4).",
    );
  }
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const variant = VARIANTS[variantFromEnv()];
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  if (googleServicesFile) assertFirebaseCovers(googleServicesFile, variant.id);
  const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? "";
  const profile = process.env.EAS_BUILD_PROFILE;
  // A store build must reach the hosted backend over https; without this it would build
  // fine and then fail on every request.
  if (
    (profile === "production" || profile === "store") &&
    !apiUrl.startsWith("https://")
  ) {
    throw new Error(
      "Production builds need EXPO_PUBLIC_API_URL set to the https address of the hosted " +
        "backend (in eas.json under the profile env, or as an EAS environment variable).",
    );
  }
  return {
    ...config,
    name: variant.name,
    slug: config.slug ?? "zoop",
    scheme: variant.scheme,
    // Android push needs Firebase (google-services.json). Without it expo-notifications
    // throws a native "FirebaseApp is not initialized" error that kills the app, so the
    // app reads this flag and leaves push off instead.
    extra: {
      ...config.extra,
      androidPushConfigured: Boolean(googleServicesFile),
    },
    ios: { ...config.ios, bundleIdentifier: variant.id },
    android: {
      ...config.android,
      package: variant.id,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
    plugins: [
      ...(config.plugins ?? []),
      [
        "expo-build-properties",
        { android: { usesCleartextTraffic: apiUrl.startsWith("http://") } },
      ],
    ],
  };
};
