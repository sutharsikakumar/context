/**
 * Supabase client for the Expo app.
 *
 * Uses ONLY the two public env vars permitted in the client bundle (brief §12):
 *   EXPO_PUBLIC_SUPABASE_URL
 *   EXPO_PUBLIC_SUPABASE_ANON_KEY
 * The service-role key and any AI-provider key MUST NEVER appear here.
 *
 * ⚠️ React Native runtime notes (do not affect typecheck/tests):
 *  - `@supabase/supabase-js` needs a URL polyfill in React Native. Once
 *    `react-native-url-polyfill` is added to package.json, import
 *    `import 'react-native-url-polyfill/auto';` at the top of the app entry.
 *  - For session persistence across restarts, install
 *    `@react-native-async-storage/async-storage` and pass it as `auth.storage`.
 *    Left unset here so the module has no uninstalled imports; sessions are
 *    in-memory until that package is wired. See integration flags in the PR
 *    summary.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  // Fail loud in development; the app cannot talk to the backend without these.
  // eslint-disable-next-line no-console
  console.warn(
    '[supabase] Missing EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY. ' +
      'Copy .env.example to .env.local and fill in the local Supabase keys.',
  );
}

export const supabase: SupabaseClient = createClient(
  supabaseUrl ?? 'http://127.0.0.1:54321',
  supabaseAnonKey ?? 'anon-key-missing',
  {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      // No URL-based session detection on native.
      detectSessionInUrl: false,
    },
  },
);

/** Base URL for Edge Functions: `${supabaseUrl}/functions/v1`. */
export const functionsBaseUrl = `${supabaseUrl ?? 'http://127.0.0.1:54321'}/functions/v1`;

/** Returns the current user id, or throws if unauthenticated. */
export async function requireUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new Error('UNAUTHENTICATED: no active Supabase session');
  }
  return data.user.id;
}

/** Returns the current access token for Authorization headers, or throws. */
export async function requireAccessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (error || !token) {
    throw new Error('UNAUTHENTICATED: no active Supabase session');
  }
  return token;
}
