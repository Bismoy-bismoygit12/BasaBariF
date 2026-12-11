import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { api } from '@/lib/api';
import { formatDateTime, humanize } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import { Banner, Button, Card, Chips, Divider, EmptyState, Feedback, Field, Grid, ListItem, Loading, PageHeader, Row, Screen, Section, StatusBadge, Stepper, T, Tabs, Toggle, useConfirm, useToast } from '@/components/ui';

type SectionType = 'PAGE' | 'HERO' | 'FEATURE' | 'FAQ' | 'ANNOUNCEMENT' | 'NAVIGATION' | 'FOOTER' | 'CONTACT';
type Lang = 'EN' | 'BN';
type Channel = 'SMS' | 'WHATSAPP' | 'EMAIL';

interface CmsRow {
  id: string;
  slug: string;
  sectionType: SectionType;
  language: Lang;
  status: string;
  displayOrder: number;
  visible: boolean;
  publishedVersion: number | null;
  draftTitle: string;
  draftBody: Record<string, unknown>;
  draftImage: string | null;
  draftAlt: string | null;
  draftSeoTitle: string | null;
  draftSeoDesc: string | null;
  publishedTitle: string | null;
  publishedAt: string | null;
  updatedAt: string;
}

interface Revision {
  id: string;
  version: number;
  action: string;
  title: string;
  createdAt: string;
  editor: { fullName: string; email: string } | null;
}

interface Template {
  id: string;
  templateKey: string;
  channel: Channel;
  language: Lang;
  subject: string | null;
  body: string;
  updatedAt: string;
}

const ALLOWED_TOKENS = [
  'tenantName',
  'homeownerName',
  'homeId',
  'propertyName',
  'unitCode',
  'billingPeriod',
  'invoiceNumber',
  'totalAmountBdt',
  'remainingAmountBdt',
  'dueDate',
  'actionUrl',
  'receiptNumber',
];

const SECTION_TYPES: SectionType[] = ['HERO', 'FAQ', 'ANNOUNCEMENT', 'CONTACT', 'PAGE', 'FEATURE', 'NAVIGATION', 'FOOTER'];

const emptyForm = {
  slug: 'new-guide-page',
  sectionType: 'PAGE' as SectionType,
  language: 'EN' as Lang,
  title: 'New guide page',
  bodyJsonText: '{\n  "intro": "Write clear guidance here."\n}',
  imageUrl: '',
  imageAlt: '',
  seoTitle: '',
  seoDescription: '',
  displayOrder: '10',
  visible: true,
};

export default function AdminCms() {
  const [tab, setTab] = useState<'content' | 'templates'>('content');
  const [langFilter, setLangFilter] = useState<'ALL' | Lang>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [tpl, setTpl] = useState({
    templateKey: 'RENT_REMINDER',
    channel: 'SMS' as Channel,
    language: 'EN' as Lang,
    subject: '',
    body: 'Bashabari: Rent BDT {{remainingAmountBdt}} due {{dueDate}} for {{homeId}}. Pay or propose a date: {{actionUrl}}',
  });
  const [editingTpl, setEditingTpl] = useState(false);
  const action = useAction();
  const confirm = useConfirm();
  const toast = useToast();

  const data = useApi(
    () =>
      Promise.all([
        api.get<{ items: CmsRow[] }>(`/admin/cms${langFilter === 'ALL' ? '' : `?lang=${langFilter}`}`),
        api.get<{ templates: Template[] }>('/admin/templates'),
      ]),
    [langFilter],
  );

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  async function openEntry(row: CmsRow) {
    setSelectedId(row.id);
    setEditing(true);
    setForm({
      slug: row.slug,
      sectionType: row.sectionType,
      language: row.language,
      title: row.draftTitle,
      bodyJsonText: JSON.stringify(row.draftBody || {}, null, 2),
      imageUrl: row.draftImage || '',
      imageAlt: row.draftAlt || '',
      seoTitle: row.draftSeoTitle || '',
      seoDescription: row.draftSeoDesc || '',
      displayOrder: String(row.displayOrder),
      visible: row.visible,
    });
    try {
      const res = await api.get<{ revisions: Revision[] }>(`/admin/cms/${row.id}/revisions`);
      setRevisions(res.revisions);
    } catch {
      setRevisions([]);
    }
  }

  function newEntry() {
    setSelectedId(null);
    setRevisions([]);
    setForm(emptyForm);
    setEditing(true);
  }

  const saveDraft = () =>
    action.run(async () => {
      let body: Record<string, unknown>;
      try {
        const parsed = JSON.parse(form.bodyJsonText);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
        body = parsed as Record<string, unknown>;
      } catch {
        throw new Error('Body must be a JSON object, for example {"intro": "…"}.');
      }
      const res = await api.post<{ content: CmsRow }>('/admin/cms', {
        slug: form.slug.trim(),
        sectionType: form.sectionType,
        language: form.language,
        title: form.title.trim(),
        bodyJson: body,
        imageUrl: form.imageUrl.trim(),
        imageAlt: form.imageAlt.trim(),
        seoTitle: form.seoTitle.trim(),
        seoDescription: form.seoDescription.trim(),
        displayOrder: Number(form.displayOrder) || 0,
        visible: form.visible,
      });
      data.reload();
      await openEntry(res.content);
      return 'Draft saved. The live version is unchanged until you publish.';
    });

  const publish = async (kind: 'publish' | 'unpublish') => {
    const ok = await confirm(
      kind === 'publish'
        ? { title: 'Publish this draft?', message: 'Everyone sees the new version in the app straight away. The previous version stays in the history.', confirmLabel: 'Publish' }
        : { title: 'Unpublish this entry?', message: 'It is hidden from the public site and app until you publish again.', confirmLabel: 'Unpublish', tone: 'danger' },
    );
    if (!ok) return;
    return action.run(async () => {
      if (!selectedId) throw new Error('Save the draft first.');
      const res = await api.post<{ content: CmsRow }>(`/admin/cms/${selectedId}/${kind}`, {});
      data.reload();
      await openEntry(res.content);
      const msg = kind === 'publish' ? 'Published. People see it in the app now.' : 'Unpublished. It is hidden from the app.';
      toast(msg);
      return msg;
    });
  };

  const saveTemplate = () =>
    action.run(async () => {
      await api.put('/admin/templates', {
        templateKey: tpl.templateKey.trim(),
        channel: tpl.channel,
        language: tpl.language,
        subject: tpl.subject.trim() || undefined,
        body: tpl.body,
      });
      setEditingTpl(false);
      data.reload();
      return 'Message template saved.';
    });

  if (data.loading && !data.data) return <Loading variant="table" />;
  const [cmsRes, tplRes] = data.data || [null, null];
  const items = cmsRes?.items || [];
  const templates = tplRes?.templates || [];
  const selected = items.find((i) => i.id === selectedId) || null;

  return (
    <Screen refreshing={data.refreshing} onRefresh={data.refresh}>
      <PageHeader title="Content & templates" subtitle="Public site and app wording. Changes are saved as drafts, previewed, then published. Every version is kept." />
      <Tabs
        tabs={[
          { value: 'content', label: 'App content', icon: 'edit', count: items.length },
          { value: 'templates', label: 'Message templates', icon: 'messages', count: templates.length },
        ]}
        value={tab}
        onChange={(v) => {
          setTab(v);
          setEditing(false);
          setEditingTpl(false);
        }}
      />
      <Feedback notice={action.notice} error={action.error || data.error} />

      {tab === 'content' && !editing && (
        <>
          <Row style={{ justifyContent: 'space-between' }}>
            <Chips
              options={[
                { value: 'ALL', label: 'All languages' },
                { value: 'EN', label: 'English' },
                { value: 'BN', label: 'বাংলা' },
              ]}
              value={langFilter}
              onChange={setLangFilter}
            />
            <Button icon="add" label="New entry" onPress={newEntry} />
          </Row>
          {items.length === 0 ? (
            <Card>
              <EmptyState icon="create-outline" title="No content yet" />
            </Card>
          ) : (
            <Card style={{ padding: 0, overflow: 'hidden' }}>
              {items.map((row) => (
                <ListItem
                  key={row.id}
                  title={row.draftTitle}
                  subtitle={`${humanize(row.sectionType)} · ${row.language} · ${row.slug}${row.visible ? '' : ' · hidden'}`}
                  right={<StatusBadge status={row.status} />}
                  onPress={() => openEntry(row)}
                />
              ))}
            </Card>
          )}
        </>
      )}

      {tab === 'content' && editing && (
        <>
          <Button small variant="ghost" icon="chevron-back" label="All content" style={{ alignSelf: 'flex-start' }} onPress={() => setEditing(false)} />
          <Stepper
            steps={['Draft', 'Preview', 'Publish']}
            current={!selected ? 0 : selected.status === 'PUBLISHED' && selected.publishedVersion ? 2 : 1}
          />
          <Grid columns={2} tabletColumns={1}>
          <Card
            title={selected ? 'Edit draft' : 'New entry'}
            subtitle={
              selected
                ? `${humanize(selected.status)}${selected.publishedVersion ? ` · live version ${selected.publishedVersion}` : ''} · saved ${formatDateTime(selected.updatedAt)}`
                : 'Saved as a draft first. Nothing is public until you publish.'
            }
            right={selected ? <StatusBadge status={selected.status} /> : null}
          >
            <Field label="Slug" value={form.slug} onChangeText={(v) => set('slug', v)} autoCapitalize="none" hint="Lowercase letters, numbers and dashes." />
            <Chips label="Section type" options={SECTION_TYPES.map((s) => ({ value: s, label: humanize(s) }))} value={form.sectionType} onChange={(v) => set('sectionType', v)} />
            <Chips
              label="Language"
              options={[
                { value: 'EN', label: 'English' },
                { value: 'BN', label: 'বাংলা' },
              ]}
              value={form.language}
              onChange={(v) => set('language', v)}
            />
            <Field label="Title" value={form.title} onChangeText={(v) => set('title', v)} />
            <Field
              label="Body (JSON)"
              value={form.bodyJsonText}
              onChangeText={(v) => set('bodyJsonText', v)}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              hint='Hero: {"subtitle": "…"} · FAQ: {"answer": "…"} · Contact: {"phone","email","address","hours"} · Page: {"intro": "…"}'
            />
            <Field label="Image path or URL" value={form.imageUrl} onChangeText={(v) => set('imageUrl', v)} autoCapitalize="none" placeholder="/assets/images/dhaka-residential-facade.jpg" />
            <Field label="Image description" value={form.imageAlt} onChangeText={(v) => set('imageAlt', v)} />
            <Field label="SEO title" value={form.seoTitle} onChangeText={(v) => set('seoTitle', v)} />
            <Field label="SEO description" value={form.seoDescription} onChangeText={(v) => set('seoDescription', v)} />
            <Field label="Display order" value={form.displayOrder} onChangeText={(v) => set('displayOrder', v)} keyboardType="number-pad" />
            <Toggle label="Visible in the app" value={form.visible} onChange={(v) => set('visible', v)} />
            <Button label="Save draft" loading={action.busy} disabled={!form.slug.trim() || !form.title.trim()} onPress={saveDraft} />
            {selected ? (
              <Row>
                <Button small icon="cloud-upload-outline" label="Publish" loading={action.busy} onPress={() => publish('publish')} />
                {selected.status === 'PUBLISHED' ? (
                  <Button small variant="danger" label="Unpublish" loading={action.busy} onPress={() => publish('unpublish')} />
                ) : null}
                {selected.sectionType === 'PAGE' ? (
                  <Button
                    small
                    variant="secondary"
                    icon="eye-outline"
                    label="Preview"
                    onPress={() => router.push(`/p/${encodeURIComponent(selected.slug)}?lang=${selected.language}&preview=1`)}
                  />
                ) : null}
              </Row>
            ) : null}
          </Card>
          <Card title="Preview" subtitle="How the draft reads. Pages can also be opened full screen." icon="eye">
            <T variant="overline">{humanize(form.sectionType)} · {form.language}</T>
            <T variant="title">{form.title || 'Untitled'}</T>
            {(() => {
              try {
                const b = JSON.parse(form.bodyJsonText || '{}') as Record<string, unknown>;
                const entries = Object.entries(b).filter(([, v]) => typeof v === 'string' && v);
                return entries.length ? (
                  entries.map(([k, v]) => <KeyValueLike key={k} label={humanize(k)} value={String(v)} />)
                ) : (
                  <T variant="muted">No body text yet.</T>
                );
              } catch {
                return <Banner tone="error" text="Body is not valid JSON yet." />;
              }
            })()}
            {!form.visible ? <Banner tone="warning" text="Hidden: this entry will not show in the app even when published." /> : null}
          </Card>
          </Grid>
          {revisions.length > 0 ? (
            <Section title="History">
              <Card>
                {revisions.map((r) => (
                  <View key={r.id} style={{ paddingVertical: 4 }}>
                    <T variant="strong">
                      v{r.version} · {humanize(r.action)}
                    </T>
                    <T variant="small">
                      {r.title} · {r.editor?.fullName || 'System'} · {formatDateTime(r.createdAt)}
                    </T>
                  </View>
                ))}
              </Card>
            </Section>
          ) : null}
        </>
      )}

      {tab === 'templates' && (
        <>
          {editingTpl ? (
            <Card title="Edit message template">
              <Field label="Template key" value={tpl.templateKey} onChangeText={(v) => setTpl((t) => ({ ...t, templateKey: v }))} autoCapitalize="characters" />
              <Chips
                label="Channel"
                options={[
                  { value: 'SMS', label: 'SMS' },
                  { value: 'WHATSAPP', label: 'WhatsApp' },
                  { value: 'EMAIL', label: 'Email' },
                ]}
                value={tpl.channel}
                onChange={(v) => setTpl((t) => ({ ...t, channel: v }))}
              />
              <Chips
                label="Language"
                options={[
                  { value: 'EN', label: 'English' },
                  { value: 'BN', label: 'বাংলা' },
                ]}
                value={tpl.language}
                onChange={(v) => setTpl((t) => ({ ...t, language: v }))}
              />
              {tpl.channel === 'EMAIL' ? (
                <Field label="Email subject" value={tpl.subject} onChangeText={(v) => setTpl((t) => ({ ...t, subject: v }))} />
              ) : null}
              <Field label="Message" value={tpl.body} onChangeText={(v) => setTpl((t) => ({ ...t, body: v }))} multiline />
              <T variant="small">You can use: {ALLOWED_TOKENS.map((x) => `{{${x}}}`).join(', ')}</T>
              <Row>
                <Button label="Save template" loading={action.busy} disabled={tpl.body.trim().length < 5} onPress={saveTemplate} />
                <Button variant="secondary" label="Cancel" onPress={() => setEditingTpl(false)} />
              </Row>
            </Card>
          ) : (
            <Button icon="add" label="New template" variant="secondary" onPress={() => setEditingTpl(true)} />
          )}
          {templates.length === 0 ? (
            <Banner tone="info" text="No custom templates yet. Built-in wording is used." />
          ) : (
            <Grid columns={2} tabletColumns={1}>
            {templates.map((t) => (
              <Card key={t.id} title={humanize(t.templateKey)} subtitle={`${humanize(t.channel)} · ${t.language} · updated ${formatDateTime(t.updatedAt)}`}>
                {t.subject ? <T variant="strong">{t.subject}</T> : null}
                <T selectable>{t.body}</T>
                <Divider />
                <Button
                  small
                  variant="ghost"
                  icon="create-outline"
                  label="Edit"
                  style={{ alignSelf: 'flex-start' }}
                  onPress={() => {
                    setTpl({ templateKey: t.templateKey, channel: t.channel, language: t.language, subject: t.subject || '', body: t.body });
                    setEditingTpl(true);
                  }}
                />
              </Card>
            ))}
            </Grid>
          )}
        </>
      )}
    </Screen>
  );
}

function KeyValueLike({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 2 }}>
      <T variant="small">{label}</T>
      <T>{value}</T>
    </View>
  );
}
