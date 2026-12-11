import React from 'react';
import { router } from 'expo-router';
import { useSession } from '@/lib/session';
import { Card, Grid, ListItem, PageHeader, Screen, T } from '@/components/ui';
import type { IconName } from '@/components/Icon';

const LINKS: Array<{ icon: IconName; title: string; subtitle: string; href: string }> = [
  { icon: 'users', title: 'Tenants', subtitle: 'Current, previous, roommates and invitations', href: '/homeowner/tenants' },
  { icon: 'calendar-clock', title: 'Payment plans', subtitle: 'Approve or decline Promise-to-Pay requests', href: '/homeowner/payment-plans' },
  { icon: 'wrench', title: 'Maintenance', subtitle: 'Repair requests from tenants', href: '/homeowner/maintenance' },
  { icon: 'file', title: 'Agreements & move-out', subtitle: 'Lease versions, renewals, settlements', href: '/homeowner/agreements' },
  { icon: 'chart', title: 'Monthly reports', subtitle: 'Collections by month, CSV export', href: '/homeowner/reports' },
];

export default function HomeownerMore() {
  const { user } = useSession();
  return (
    <Screen>
      <PageHeader title="More" subtitle={[user?.fullName, user?.email].filter(Boolean).join(' · ')} />
      <Grid columns={2} tabletColumns={2}>
        {LINKS.map((l) => (
          <Card key={l.href} padded={false}>
            <ListItem icon={l.icon} title={l.title} subtitle={l.subtitle} onPress={() => router.push(l.href as never)} />
          </Card>
        ))}
      </Grid>
      <T variant="small" style={{ textAlign: 'center' }}>
        Signed in as {user?.email || user?.phoneNormalized}
      </T>
    </Screen>
  );
}
