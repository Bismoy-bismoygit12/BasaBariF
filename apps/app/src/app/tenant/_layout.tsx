import React from 'react';
import { Slot } from 'expo-router';
import { RoleGate } from '@/components/Guard';

export default function TenantLayout() {
  return (
    <RoleGate role="TENANT">
      <Slot />
    </RoleGate>
  );
}
