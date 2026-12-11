import React from 'react';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Brand } from '@/components/Brand';
import { api } from '@/lib/api';
import { useApi } from '@/lib/useApi';
import { Banner, Button, Card, Loading, Screen, T } from '@/components/ui';
import { humanize } from '@/lib/format';

interface CmsPage {
  slug: string;
  status: string;
  isPreview: boolean;
  title: string;
  body: Record<string, unknown>;
}

export default function CmsPageScreen() {
  const { slug, lang, preview } = useLocalSearchParams<{ slug: string; lang?: string; preview?: string }>();
  const language = lang === 'BN' ? 'BN' : 'EN';
  const page = useApi(
    () =>
      api.get<{ page: CmsPage }>(
        `/public/cms/${encodeURIComponent(slug)}?lang=${language}${preview === '1' ? '&preview=1' : ''}`,
      ),
    [slug, language, preview],
  );

  if (page.loading && !page.data) return <Loading variant="cards" />;
  const p = page.data?.page;
  return (
    <Screen refreshing={page.refreshing} onRefresh={page.refresh} maxWidth={820}>
      <Stack.Screen options={{ title: p?.title || 'BashaBari' }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
        <Pressable accessibilityRole="link" accessibilityLabel="BashaBari home" onPress={() => router.replace('/')}>
          <Brand />
        </Pressable>
        <Button small variant="ghost" icon="chevron-back" label="Home" onPress={() => router.replace('/')} />
      </View>
      <Banner tone="error" text={page.error} />
      {p?.isPreview ? <Banner tone="warning" text={`Preview of an unpublished draft (${p.status}).`} /> : null}
      {p ? (
        <Card title={p.title}>
          {Object.entries(p.body || {}).map(([key, value]) =>
            typeof value === 'string' || typeof value === 'number' ? (
              <React.Fragment key={key}>
                {!['intro', 'body', 'text', 'answer', 'subtitle', 'details'].includes(key) ? (
                  <T variant="strong">{humanize(key.replace(/([a-z])([A-Z])/g, '$1_$2'))}</T>
                ) : null}
                <T selectable>{String(value)}</T>
              </React.Fragment>
            ) : null,
          )}
        </Card>
      ) : null}
    </Screen>
  );
}
