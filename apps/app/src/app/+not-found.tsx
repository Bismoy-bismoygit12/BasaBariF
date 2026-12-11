import React from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { Button } from '@/components/ui';
import { AuthLayout } from '@/components/AuthLayout';
import { font, palette } from '@/components/theme';

export default function NotFound() {
  return (
    <AuthLayout icon="compass-outline" title="This page does not exist" subtitle="The link may be old or mistyped. Nothing was changed.">
      <View style={{ paddingVertical: 8 }}>
        <Text style={{ fontSize: 64, lineHeight: 70, color: palette.mint, ...font('800') }}>404</Text>
      </View>
      <Button label="Go to the home page" icon="home" onPress={() => router.replace('/')} />
      <Button label="Sign in" variant="outline" onPress={() => router.replace('/login')} />
    </AuthLayout>
  );
}
