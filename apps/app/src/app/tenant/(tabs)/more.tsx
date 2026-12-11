import React from 'react';
import { router } from 'expo-router';
import { useSession } from '@/lib/session';
import { Card, Grid, ListItem, PageHeader, Screen } from '@/components/ui';
import type { IconName } from '@/components/Icon';

const LINKS: Array<{ icon: IconName; title: string; subtitle: string; href: string }> = [
  { icon: 'calendar-clock', title: 'Payment plans', subtitle: 'Ask for more time to pay', href: '/tenant/payment-plans' },
  { icon: 'file', title: 'My agreement', subtitle: 'Lease, deposit, renewal and PDFs', href: '/tenant/agreement' },
  { icon: 'bell', title: 'Messages', subtitle: 'Reminders and receipts sent to you', href: '/tenant/notifications' },
  { icon: 'settings', title: 'Settings & Auto-Pay', subtitle: 'Language, bKash Auto-Pay, motion', href: '/tenant/settings' },
];

export default function TenantMore() {
  const { user } = useSession();
  return (
    <Screen>
      <PageHeader title="More" subtitle={[user?.fullName, user?.phoneNormalized || user?.email].filter(Boolean).join(' · ')} />
      <Grid columns={2} tabletColumns={2}>
        {LINKS.map((l) => (
          <Card key={l.href} padded={false}>
            <ListItem icon={l.icon} title={l.title} subtitle={l.subtitle} onPress={() => router.push(l.href as never)} />
          </Card>
        ))}
      </Grid>
    </Screen>
  );
}
