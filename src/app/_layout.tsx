/**
 * Root layout: anonymous-session bootstrap (preserved from the previous MVP),
 * LibraryProvider (saved-item store + realtime), vendor-neutral MapProvider,
 * and a Stack with modal presentation for the sheet routes.
 */

import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { MapProvider } from '@/components/map/MapProvider';
import { LibraryProvider } from '@/hooks/library/library-context';
import { supabase } from '@/services/supabase';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();

  useEffect(() => {
    async function ensureSession() {
      const { data } = await supabase.auth.getSession();

      if (!data.session) {
        const { error } = await supabase.auth.signInAnonymously();

        if (error) {
          console.error('[auth] Anonymous sign-in failed:', error.message);
        }
      }
    }

    void ensureSession();
  }, []);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <LibraryProvider>
        <MapProvider>
          <AnimatedSplashOverlay />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="index" />
            <Stack.Screen name="collections/[collectionId]" />
            <Stack.Screen name="items/[itemId]" />
            <Stack.Screen
              name="modals/add-item"
              options={{ presentation: 'modal' }}
            />
            <Stack.Screen
              name="modals/new-collection"
              options={{ presentation: 'modal' }}
            />
            <Stack.Screen
              name="modals/add-to-collection"
              options={{ presentation: 'modal' }}
            />
            <Stack.Screen
              name="modals/edit-item-metadata"
              options={{ presentation: 'modal' }}
            />
          </Stack>
        </MapProvider>
      </LibraryProvider>
    </ThemeProvider>
  );
}
