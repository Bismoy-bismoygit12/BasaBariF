import React from 'react';
import { View } from 'react-native';
import { api } from '@/lib/api';
import { formatDateTime, humanize } from '@/lib/format';
import { useApi } from '@/lib/useApi';
import { Card, EmptyState, ErrorState, IconTile, Loading, PageHeader, Row, Screen, StatusBadge, T, palette } from '@/components/ui';

interface NotificationRow {
  id: string;
  channel: string;
  language: string;
  templateKey: string;
  renderedBody: string;
  status: string;
  createdAt: string;
}

export default function TenantNotifications() {
  const list = useApi(() => api.get<{ items: NotificationRow[] }>('/tenant/notifications'), []);
  if (list.loading && !list.data) return <Loading variant="cards" />;
  if (list.error && !list.data) {
    return (
      <Screen>
        <ErrorState text={list.error} onRetry={list.reload} />
      </Screen>
    );
  }
  const items = list.data?.items || [];
  return (
    <Screen refreshing={list.refreshing} onRefresh={list.refresh} maxWidth={860}>
      <PageHeader title="Messages" subtitle="Reminders, receipts and updates sent to you by SMS, WhatsApp or email." />
      {items.length === 0 ? (
        <Card>
          <EmptyState icon="messages" title="No messages yet" />
        </Card>
      ) : (
        <Card padded={false}>
          {items.map((n, i) => (
            <Row key={n.id} wrap={false} style={{ gap: 12, padding: 16, borderTopWidth: i ? 1 : 0, borderTopColor: palette.border, alignItems: 'flex-start' }}>
              <IconTile icon={n.channel === 'WHATSAPP' ? 'logo-whatsapp' : n.channel === 'EMAIL' ? 'mail' : 'messages'} size={36} tone="info" />
              <View style={{ flex: 1, gap: 6 }}>
                <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <T variant="small">
                    {humanize(n.channel)} · {formatDateTime(n.createdAt)}
                  </T>
                  <StatusBadge status={n.status} />
                </Row>
                <T selectable>{n.renderedBody}</T>
              </View>
            </Row>
          ))}
        </Card>
      )}
    </Screen>
  );
}
