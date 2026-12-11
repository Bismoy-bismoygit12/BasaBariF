import React from 'react';
import { RoleGate } from '@/components/Guard';
import { PortalTabs } from '@/components/PortalTabs';

export default function AdminLayout() {
  return (
    <RoleGate role="ADMIN">
      <PortalTabs
        portal="Admin"
        basePath="/admin"
        tabs={[
          { name: 'index', title: 'Console', icon: 'dashboard' },
          { name: 'users', title: 'Users', icon: 'users' },
          { name: 'cms', title: 'Content', icon: 'create-outline' },
          { name: 'email', title: 'Email', icon: 'mail' },
          { name: 'audit', title: 'Audit & jobs', icon: 'activity' },
        ]}
      />
    </RoleGate>
  );
}
