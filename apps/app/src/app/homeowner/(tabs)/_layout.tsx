import React from 'react';
import { PortalTabs } from '@/components/PortalTabs';

export default function HomeownerTabs() {
  return (
    <PortalTabs
      portal="Homeowner"
      basePath="/homeowner"
      tabs={[
        { name: 'index', title: 'Overview', icon: 'dashboard' },
        { name: 'properties', title: 'Homes', icon: 'building' },
        { name: 'invoices', title: 'Invoices', icon: 'receipt', featured: true },
        { name: 'payments', title: 'Payments', icon: 'wallet' },
        { name: 'more', title: 'More', icon: 'menu' },
      ]}
      more={[
        { name: 'tenants', title: 'Tenants', icon: 'users', description: 'Current, previous, roommates and invitations' },
        { name: 'payment-plans', title: 'Payment plans', icon: 'calendar-clock', description: 'Approve or decline Promise-to-Pay requests' },
        { name: 'maintenance', title: 'Maintenance', icon: 'wrench', description: 'Repair requests from tenants' },
        { name: 'agreements', title: 'Agreements & move-out', icon: 'file', description: 'Lease versions, renewals and settlements' },
        { name: 'reports', title: 'Monthly reports', icon: 'chart', description: 'Collections by month, CSV export' },
      ]}
    />
  );
}
