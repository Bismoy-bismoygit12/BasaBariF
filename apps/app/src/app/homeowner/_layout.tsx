import React from 'react';
import { Slot } from 'expo-router';
import { RoleGate } from '@/components/Guard';

export default function HomeownerLayout() {
  return (
    <RoleGate role="HOMEOWNER">
      <Slot />
    </RoleGate>
  );
}
