import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider } from '@/lib/session';
import { FontLoader } from '@/components/FontLoader';
import { OverlayProvider } from '@/components/ui';
import { font, palette } from '@/components/theme';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <FontLoader>
        <SessionProvider>
          <OverlayProvider>
            <StatusBar style="dark" />
            <Stack
              screenOptions={{
                headerShown: false,
                headerTintColor: palette.primary,
                headerTitleStyle: { color: palette.ink, ...font('700') },
                contentStyle: { backgroundColor: palette.bg },
              }}
            >
              <Stack.Screen name="index" options={{ title: 'BashaBari — Your home, managed better' }} />
              <Stack.Screen name="login" options={{ title: 'Sign in · BashaBari' }} />
              <Stack.Screen name="admin-login" options={{ title: 'Administrator sign in · BashaBari' }} />
              <Stack.Screen name="verify-email" options={{ title: 'Verify your email · BashaBari' }} />
              <Stack.Screen name="invite/[token]" options={{ title: 'Accept invitation · BashaBari' }} />
              <Stack.Screen name="join/[token]" options={{ title: 'Join your home · BashaBari' }} />
              <Stack.Screen name="reminder/[token]" options={{ title: 'Rent reminder · BashaBari' }} />
              <Stack.Screen name="p/[slug]" options={{ title: 'BashaBari' }} />
              <Stack.Screen name="payment-return" options={{ title: 'Payment · BashaBari' }} />
              <Stack.Screen name="homeowner" />
              <Stack.Screen name="tenant" />
              <Stack.Screen name="admin" />
            </Stack>
          </OverlayProvider>
        </SessionProvider>
      </FontLoader>
    </SafeAreaProvider>
  );
}
