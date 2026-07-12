/**
 * Supabase client for the Expo app.
 *
 * Uses ONLY the two public env vars permitted in the client bundle (brief §12):
 *   EXPO_PUBLIC_SUPABASE_URL
 *   EXPO_PUBLIC_SUPABASE_ANON_KEY
 * The service-role key and any AI-provider key MUST NEVER appear here.
 *
 * React Native runtime wiring:
 *  - `react-native-url-polyfill/auto` installs a spec-compliant `URL` on the RN
 *    runtime (required by @supabase/supabase-js). It is a no-op on web/node
 *    where `URL` already exists, so importing it here (a module every service
 *    path pulls in) is safe on every platform.
 *  - Session persistence uses `@react-native-async-storage/async-storage` on
 *    native. On web we leave `auth.storage` unset so supabase-js uses its
 *    default `localStorage`, keeping the web build working.
 */

import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  // Fail loud in development; the app cannot talk to the backend without these.
   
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
      // Native persists sessions via AsyncStorage; web falls back to the
      // supabase-js default (localStorage) when `storage` is undefined.
      storage: Platform.OS === 'web' ? undefined : AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      // Only the web build can carry an auth callback in the URL.
      detectSessionInUrl: Platform.OS === 'web',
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
