import React from 'react';
import { Platform, Pressable, Text } from 'react-native';
import { router } from 'expo-router';
import { useSession } from '@/lib/session';
import { Icon } from './Icon';
import { font, palette } from './theme';

/** Sign-out link that returns to the public home screen. */
export function SignOutButton() {
  const { signOut } = useSession();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Sign out"
      onPress={async () => {
        await signOut();
        router.replace('/');
      }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: Platform.OS === 'web' ? 16 : 4 }}
    >
      <Icon name="log-out-outline" size={18} color={palette.primary} />
      <Text style={{ color: palette.primary, ...font('600') }}>Sign out</Text>
    </Pressable>
  );
}
