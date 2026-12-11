import React from 'react';
import { PortalTabs } from '@/components/PortalTabs';

export default function TenantTabs() {
  return (
    <PortalTabs
      portal="Tenant"
      basePath="/tenant"
      tabs={[
        { name: 'index', title: 'Home', icon: 'home' },
        { name: 'payments', title: 'Receipts', icon: 'receipt' },
        { name: 'invoices', title: 'Pay rent', icon: 'card', featured: true },
        { name: 'maintenance', title: 'Repairs', icon: 'wrench' },
        { name: 'more', title: 'More', icon: 'menu' },
      ]}
      more={[
        { name: 'payment-plans', title: 'Payment plans', icon: 'calendar-clock', description: 'Ask for more time to pay' },
        { name: 'agreement', title: 'My agreement', icon: 'file', description: 'Lease, deposit, renewal and PDFs' },
        { name: 'notifications', title: 'Messages', icon: 'bell', description: 'Reminders and receipts sent to you' },
        { name: 'settings', title: 'Settings & Auto-Pay', icon: 'settings', description: 'Language, bKash Auto-Pay, motion' },
      ]}
    />
  );
}
