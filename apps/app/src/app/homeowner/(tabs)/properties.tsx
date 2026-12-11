import React, { useState } from 'react';
import { View } from 'react-native';
import { api } from '@/lib/api';
import { pickSpreadsheetBase64 } from '@/lib/files';
import { formatDate, formatMoney, isIsoDate, parseBdt, todayIso } from '@/lib/format';
import { useAction, useApi } from '@/lib/useApi';
import {
  Banner,
  Button,
  Card,
  Chips,
  Divider,
  Drawer,
  EmptyState,
  ErrorState,
  Feedback,
  Field,
  Grid,
  IconTile,
  Loading,
  PageHeader,
  Row,
  Screen,
  SearchInput,
  SelectField,
  Stat,
  StatGrid,
  StatusBadge,
  Stepper,
  T,
  Tooltip,
  colors,
  palette,
  useBreakpoint,
  useConfirm,
} from '@/components/ui';

interface Unit {
  id: string;
  homeId: string;
  unitCode: string;
  floorLabel: string | null;
  defaultRentPaisa: number;
  defaultServicePaisa: number;
  activeTenancy: {
    id: string;
    status: string;
    tenant: { fullName: string; phoneNormalized: string | null } | null;
    members?: Array<{ userId: string; role: string; fullName: string; email: string | null }>;
  } | null;
  pendingInvite: { id: string; inviteeName: string; inviteePhone: string | null; expiresAt: string } | null;
  pendingInvites?: Array<{ id: string; method: 'PHONE_OTP' | 'EMAIL_LINK'; inviteeName: string; inviteeEmail: string | null; inviteePhone: string | null; expiresAt: string }>;
}

interface EmailInviteResult {
  invitationId: string;
  homeId: string;
  inviteeEmail: string;
  joinsExistingTenancy: boolean;
  emailSent: boolean;
  emailError?: string;
  devInviteUrl?: string;
}

function describeEmailInvite(res: EmailInviteResult, again = false): string {
  const what = again ? 'A new invite link' : res.joinsExistingTenancy ? 'A roommate invite' : 'An invite';
  if (res.emailSent) return `${what} was emailed to ${res.inviteeEmail}. The link works once and expires in 48 hours.`;
  const reason = (res.emailError || 'the email gateway is off').trim().replace(/[.\s]+$/, '');
  return `${what} was created, but the email was not sent: ${reason}. Ask your administrator to turn on Gmail sending, then press "Send again".`;
}

interface Property {
  id: string;
  name: string;
  addressLine: string;
  area: string;
  city: string;
  units: Unit[];
}

type Delivery = { channel: string; status: string; failureReason?: string };

interface ImportPreview {
  batchId: string;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  rows: Array<{ rowNumber: number; isValid: boolean; errorMessage: string | null; payloadJson: Record<string, unknown> }>;
}

function describeDelivery(delivery?: Delivery[]): string {
  if (!delivery || delivery.length === 0) return '';
  const failed = delivery.filter((d) => d.status === 'FAILED');
  if (failed.length === delivery.length) {
    return `Sending failed (${failed.map((d) => d.failureReason || d.channel).join('; ')}). Share the link and code with the tenant yourself.`;
  }
  return `Sent to the tenant by ${delivery
    .filter((d) => d.status !== 'FAILED')
    .map((d) => d.channel)
    .join(' and ')}.`;
}

type Panel = 'none' | 'property' | 'unit' | 'invite' | 'import';

export default function HomeownerProperties() {
  const list = useApi(() => api.get<{ properties: Property[] }>('/homeowner/properties'), []);
  const action = useAction();
  const [panel, setPanel] = useState<Panel>('none');

  // Property form
  const [propName, setPropName] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [area, setArea] = useState('');
  const [city, setCity] = useState('Dhaka');

  // Unit form
  const [unitPropertyId, setUnitPropertyId] = useState('');
  const [unitCode, setUnitCode] = useState('');
  const [floorLabel, setFloorLabel] = useState('');
  const [unitRent, setUnitRent] = useState('15000');
  const [unitService, setUnitService] = useState('3000');

  // Invite form
  const [inviteUnitId, setInviteUnitId] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [invitePhone, setInvitePhone] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRent, setInviteRent] = useState('15000');
  const [inviteService, setInviteService] = useState('3000');
  const [inviteDeposit, setInviteDeposit] = useState('30000');
  const [inviteAdvance, setInviteAdvance] = useState('0');
  const [inviteArrears, setInviteArrears] = useState('0');
  const [inviteMoveIn, setInviteMoveIn] = useState(todayIso());
  const [inviteDueDay, setInviteDueDay] = useState('10');
  const [inviteLang, setInviteLang] = useState<'EN' | 'BN'>('EN');
  const [devLink, setDevLink] = useState<string | null>(null);

  // Import
  const [importPropertyId, setImportPropertyId] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [importResult, setImportResult] = useState<string[] | null>(null);
  const [query, setQuery] = useState('');
  const confirm = useConfirm();
  const { isPhone } = useBreakpoint();

  const properties = list.data?.properties || [];
  const allUnits = properties.flatMap((p) => p.units.map((u) => ({ ...u, propertyName: p.name })));
  const vacantUnits = allUnits.filter((u) => !u.activeTenancy && !(u.pendingInvites || []).length);
  const inviteUnit = allUnits.find((u) => u.id === inviteUnitId);
  const inviteJoinsTenancy = Boolean(inviteUnit?.activeTenancy);

  function open(next: Panel, unit?: Unit & { propertyName?: string }) {
    action.setError(null);
    action.setNotice(null);
    setDevLink(null);
    setPanel(next);
    if (next === 'unit' && !unitPropertyId && properties[0]) setUnitPropertyId(properties[0].id);
    if (next === 'import' && !importPropertyId && properties[0]) setImportPropertyId(properties[0].id);
    if (next === 'invite' && !unit && !inviteUnitId && (vacantUnits[0] || allUnits[0])) {
      const first = vacantUnits[0] || allUnits[0];
      setInviteUnitId(first.id);
      setInviteRent(String(first.defaultRentPaisa / 100));
      setInviteService(String(first.defaultServicePaisa / 100));
    }
    if (next === 'invite' && unit) {
      setInviteUnitId(unit.id);
      setInviteRent(String(unit.defaultRentPaisa / 100));
      setInviteService(String(unit.defaultServicePaisa / 100));
    }
  }

  const createProperty = () =>
    action.run(async () => {
      await api.post('/homeowner/properties', {
        name: propName.trim(),
        addressLine: addressLine.trim(),
        area: area.trim(),
        city: city.trim() || 'Dhaka',
      });
      setPropName('');
      setAddressLine('');
      setArea('');
      setPanel('none');
      list.reload();
      return 'Property added. Now add its units.';
    });

  const createUnit = () =>
    action.run(async () => {
      const res = await api.post<{ unit: { homeId: string } }>('/homeowner/units', {
        propertyId: unitPropertyId,
        unitCode: unitCode.trim(),
        floorLabel: floorLabel.trim() || undefined,
        defaultRentBdt: parseBdt(unitRent),
        defaultServiceChargeBdt: parseBdt(unitService),
      });
      setUnitCode('');
      setFloorLabel('');
      setPanel('none');
      list.reload();
      return `Unit added with permanent HomeID ${res.unit.homeId}.`;
    });

  const sendInvite = () =>
    action.run(async () => {
      setDevLink(null);
      const res = await api.post<EmailInviteResult>('/homeowner/invitations/email', {
        unitId: inviteUnitId,
        tenantName: inviteName.trim(),
        tenantEmail: inviteEmail.trim(),
        tenantPhone: invitePhone.trim() || undefined,
        ...(inviteJoinsTenancy
          ? {}
          : {
              monthlyRentBdt: parseBdt(inviteRent),
              fixedServiceChargeBdt: parseBdt(inviteService),
              securityDepositBdt: parseBdt(inviteDeposit) || 0,
              advanceRentBdt: parseBdt(inviteAdvance) || 0,
              openingArrearsBdt: parseBdt(inviteArrears) || 0,
              moveInDate: inviteMoveIn,
              dueDay: Number(inviteDueDay) || 10,
            }),
        language: inviteLang,
      });
      setInviteName('');
      setInvitePhone('');
      setInviteEmail('');
      setPanel('none');
      setDevLink(res.devInviteUrl || null);
      list.reload();
      return describeEmailInvite(res);
    });

  const inviteAction = async (id: string, kind: 'revoke' | 'reissue') => {
    const ok = await confirm(
      kind === 'revoke'
        ? { title: 'Cancel this invitation?', message: 'The link stops working straight away.', confirmLabel: 'Cancel invitation', tone: 'danger' }
        : { title: 'Send the invitation again?', message: 'The old link stops working and a fresh one is sent.', confirmLabel: 'Send again' },
    );
    if (!ok) return;
    return action.run(async () => {
      setDevLink(null);
      const res = await api.post<
        Partial<EmailInviteResult> & { invitePath?: string; devOtpCode?: string; delivery?: Delivery[] }
      >(`/homeowner/invitations/${id}/${kind}`);
      list.reload();
      if (kind === 'revoke') return 'Invitation cancelled. The old link no longer works.';
      if (res.inviteeEmail !== undefined) {
        setDevLink(res.devInviteUrl || null);
        return describeEmailInvite(res as EmailInviteResult, true);
      }
      return `Invitation sent again. ${describeDelivery(res.delivery)}${
        res.devOtpCode ? ` Development mode: link ${res.invitePath}, code ${res.devOtpCode}.` : ''
      }`;
    });
  };

  const pickImport = () =>
    action.run(async () => {
      const file = await pickSpreadsheetBase64();
      if (!file) return;
      const res = await api.post<ImportPreview>('/homeowner/import/preview', {
        propertyId: importPropertyId,
        fileName: file.name,
        fileBase64: file.base64,
      });
      setPreview(res);
      return `Checked ${res.totalRows} rows: ${res.validRows} ready, ${res.invalidRows} with problems.`;
    });

  const commitImport = async () => {
    if (!preview) return;
    const ok = await confirm({
      title: `Import ${preview.validRows} row(s)?`,
      message: `${preview.invalidRows} row(s) with problems are skipped. New units get new permanent HomeIDs; existing HomeIDs are never changed.`,
      confirmLabel: 'Import now',
    });
    if (!ok) return;
    return action.run(async () => {
      if (!preview) return;
      const res = await api.post<{
        importedCount: number;
        invites?: Array<{ unitCode: string; homeId: string; tenantName: string; invitePath: string; devOtpCode?: string; deliveryStatus: string }>;
      }>(`/homeowner/import/${preview.batchId}/commit`);
      setPreview(null);
      setPanel('none');
      list.reload();
      const lines = (res.invites || []).map(
        (i) => `${i.unitCode} (${i.homeId}) · ${i.tenantName} · ${i.deliveryStatus}${i.devOtpCode ? ` · code ${i.devOtpCode}` : ''}`,
      );
      setImportResult([`Imported ${res.importedCount} units and invitations.`, ...lines]);
      return `Imported ${res.importedCount} units and invitations.`;
    });
  };

  if (list.loading && !list.data) return <Loading variant="cards" />;
  if (list.error && !list.data) {
    return (
      <Screen>
        <ErrorState text={list.error} onRetry={list.reload} />
      </Screen>
    );
  }

  const occupied = allUnits.filter((u) => u.activeTenancy).length;
  const invited = allUnits.filter((u) => !u.activeTenancy && (u.pendingInvites || []).length).length;
  const q = query.trim().toLowerCase();
  const shown = properties
    .map((p) => ({
      ...p,
      units: p.units.filter(
        (u) =>
          !q ||
          `${p.name} ${p.area} ${u.unitCode} ${u.homeId} ${u.activeTenancy?.tenant?.fullName || ''} ${(u.activeTenancy?.members || []).map((m) => m.fullName).join(' ')}`
            .toLowerCase()
            .includes(q),
      ),
    }))
    .filter((p) => !q || p.units.length || `${p.name} ${p.area}`.toLowerCase().includes(q));
  const importStep = importResult ? 3 : preview ? 1 : 0;

  return (
    <Screen refreshing={list.refreshing} onRefresh={list.refresh}>
      <PageHeader
        title="Homes"
        subtitle="Your properties and units. Every unit keeps one permanent HomeID, whoever lives there."
        right={
          <Row style={{ gap: 8 }}>
            <Button variant="outline" icon="upload" label="Excel import" disabled={properties.length === 0} onPress={() => open('import')} />
            <Button icon="add" label="Add property" onPress={() => open('property')} />
          </Row>
        }
      />
      <Feedback notice={panel === 'none' ? action.notice : null} error={panel === 'none' ? action.error : null} />
      {devLink ? (
        <Banner tone="warning" title="Development mode: invite link">
          <T variant="mono" selectable>
            {devLink}
          </T>
          <T variant="small">Shown only on this local test server. Open it in a private window to act as the tenant.</T>
        </Banner>
      ) : null}

      <StatGrid>
        <Stat label="Properties" value={properties.length} icon="building" />
        <Stat label="Units" value={allUnits.length} icon="home" hint="Permanent HomeIDs" />
        <Stat label="Occupied" value={occupied} tone="good" icon="users" />
        <Stat label="Vacant" value={vacantUnits.length} tone={vacantUnits.length ? 'warn' : 'default'} icon="key" hint={invited ? `${invited} with an invite pending` : undefined} />
      </StatGrid>

      {properties.length > 0 ? <SearchInput value={query} onChangeText={setQuery} placeholder="Search property, unit, HomeID or tenant" /> : null}

      {properties.length === 0 ? (
        <Card>
          <EmptyState
            icon="building"
            title="No properties yet"
            text="Add a property, then its units, then invite tenants."
            action={<Button icon="add" label="Add property" onPress={() => open('property')} />}
          />
        </Card>
      ) : shown.length === 0 ? (
        <Card>
          <EmptyState icon="search" title="Nothing matches your search" action={<Button small variant="outline" label="Clear search" onPress={() => setQuery('')} />} />
        </Card>
      ) : (
        shown.map((p) => {
          const pOcc = p.units.filter((u) => u.activeTenancy).length;
          return (
            <Card
              key={p.id}
              icon="building"
              title={p.name}
              subtitle={`${p.addressLine}, ${p.area}, ${p.city}`}
              right={
                <Row style={{ gap: 8, alignItems: 'center' }}>
                  {!isPhone ? <StatusBadge status={pOcc === p.units.length && p.units.length ? 'ACTIVE' : 'PENDING'} label={`${pOcc}/${p.units.length} occupied`} /> : null}
                  <Button
                    small
                    variant="secondary"
                    icon="add"
                    label="Unit"
                    onPress={() => {
                      setUnitPropertyId(p.id);
                      open('unit');
                    }}
                  />
                </Row>
              }
            >
              {p.units.length === 0 ? (
                <EmptyState icon="home" title="No units yet" text="Add the flats in this building. Each gets a permanent HomeID." />
              ) : (
                <Grid columns={3} tabletColumns={2} gap={12}>
                  {p.units.map((u) => {
                    const members =
                      u.activeTenancy?.members && u.activeTenancy.members.length
                        ? u.activeTenancy.members
                        : u.activeTenancy
                          ? [{ userId: 'primary', role: 'PRIMARY', fullName: u.activeTenancy.tenant?.fullName || 'Tenant', email: null }]
                          : [];
                    const pending = u.pendingInvites || [];
                    return (
                      <View key={u.id} style={{ borderWidth: 1, borderColor: palette.border, borderRadius: 14, padding: 14, gap: 10, backgroundColor: palette.surfaceAlt, minHeight: 170 }}>
                        <Row wrap={false} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <Row wrap={false} style={{ gap: 10, alignItems: 'center', flex: 1 }}>
                            <IconTile icon="home" size={34} tone={u.activeTenancy ? 'brand' : 'neutral'} />
                            <View style={{ flex: 1 }}>
                              <T variant="strong">
                                Unit {u.unitCode}
                                {u.floorLabel ? ` · ${u.floorLabel}` : ''}
                              </T>
                              <T variant="mono" selectable>
                                {u.homeId}
                              </T>
                            </View>
                          </Row>
                          {u.activeTenancy ? (
                            <StatusBadge status={u.activeTenancy.status} label={u.activeTenancy.status === 'ACTIVE' ? 'Occupied' : undefined} />
                          ) : pending.length ? (
                            <StatusBadge status="INVITED" label="Invite pending" />
                          ) : (
                            <StatusBadge status="DRAFT" label="Vacant" />
                          )}
                        </Row>
                        <T variant="small">
                          Rent {formatMoney(u.defaultRentPaisa)} + service {formatMoney(u.defaultServicePaisa)}
                        </T>
                        {members.map((m) => (
                          <Row key={m.userId} wrap={false} style={{ gap: 6, alignItems: 'center' }}>
                            <T variant="small" style={{ color: palette.primaryDeep }}>
                              {m.role === 'PRIMARY' ? 'Tenant' : 'Roommate'}
                            </T>
                            <T variant="small" numberOfLines={1} style={{ flex: 1, color: palette.ink }}>
                              {m.fullName}
                              {m.email ? ` · ${m.email}` : ''}
                            </T>
                          </Row>
                        ))}
                        {pending.map((inv) => (
                          <View key={inv.id} style={{ gap: 6, padding: 10, borderRadius: 10, backgroundColor: palette.infoSoft }}>
                            <T variant="small" style={{ color: palette.ink }}>
                              {inv.inviteeName} · {inv.inviteeEmail || inv.inviteePhone} · expires {formatDate(inv.expiresAt)}
                            </T>
                            <Row style={{ gap: 6 }}>
                              <Button small variant="outline" icon="refresh-outline" label="Send again" onPress={() => inviteAction(inv.id, 'reissue')} />
                              <Button small variant="ghost" label="Cancel" onPress={() => inviteAction(inv.id, 'revoke')} />
                            </Row>
                          </View>
                        ))}
                        <Row style={{ gap: 6, marginTop: 'auto' }}>
                          <Button
                            small
                            variant="secondary"
                            icon="person-add-outline"
                            label={u.activeTenancy ? 'Add roommate' : 'Invite tenant'}
                            onPress={() => open('invite', { ...u, propertyName: p.name })}
                          />
                          <Button small variant="ghost" icon="edit" label="Edit" disabled accessibilityLabel="Editing a unit is not available yet" />
                          <Tooltip text="Editing a unit's rent or code is not available yet: the API has no unit update endpoint. Set rent per tenancy when you invite." />
                        </Row>
                      </View>
                    );
                  })}
                </Grid>
              )}
            </Card>
          );
        })
      )}
      {vacantUnits.length === 0 && properties.length > 0 && allUnits.length > 0 ? (
        <Banner tone="info" text="Every unit has a tenant or a pending invitation. You can still add roommates." />
      ) : null}

      <Drawer
        visible={panel === 'property'}
        onClose={() => setPanel('none')}
        title="New property"
        subtitle="A building or house you rent out."
        footer={
          <Button
            label="Save property"
            loading={action.busy}
            disabled={propName.trim().length < 2 || addressLine.trim().length < 3 || area.trim().length < 2}
            onPress={createProperty}
          />
        }
      >
        <Feedback error={action.error} />
        <Field label="Property name" required value={propName} onChangeText={setPropName} placeholder="Rahman Villa" />
        <Field label="Address" required value={addressLine} onChangeText={setAddressLine} placeholder="House 12, Road 71" />
        <Field label="Area" required value={area} onChangeText={setArea} placeholder="Gulshan 2" />
        <Field label="City" value={city} onChangeText={setCity} />
      </Drawer>

      <Drawer
        visible={panel === 'unit'}
        onClose={() => setPanel('none')}
        title="New unit"
        subtitle="Each unit gets a permanent HomeID that stays the same when tenants change."
        footer={
          <Button
            label="Save unit"
            loading={action.busy}
            disabled={!unitPropertyId || !unitCode.trim() || !(parseBdt(unitRent) >= 0) || !(parseBdt(unitService) >= 0)}
            onPress={createUnit}
          />
        }
      >
        <Feedback error={action.error} />
        <SelectField
          label="Property"
          value={unitPropertyId}
          options={properties.map((p) => ({ value: p.id, label: p.name, description: `${p.area}, ${p.city}` }))}
          onChange={setUnitPropertyId}
        />
        <Field label="Unit code" required value={unitCode} onChangeText={setUnitCode} placeholder="3A" autoCapitalize="characters" />
        <Field label="Floor (optional)" value={floorLabel} onChangeText={setFloorLabel} placeholder="3rd floor" />
        <Field label="Default monthly rent (BDT)" required value={unitRent} onChangeText={setUnitRent} keyboardType="decimal-pad" />
        <Field
          label="Fixed service charge (BDT)"
          value={unitService}
          onChangeText={setUnitService}
          keyboardType="decimal-pad"
          hint="Gas, water, electricity and Wi-Fi in one monthly line."
        />
      </Drawer>

      <Drawer
        visible={panel === 'invite'}
        onClose={() => setPanel('none')}
        title={inviteJoinsTenancy ? 'Add a roommate' : 'Invite a tenant'}
        subtitle={
          inviteJoinsTenancy
            ? 'This unit already has a tenant. The person you invite joins the same home and sees the same rent and invoices.'
            : 'The tenant gets an email with a one-time link. Opening it confirms their email, and they set their own password.'
        }
        footer={
          <Button
            label="Send invite email"
            icon="mail-outline"
            loading={action.busy}
            disabled={
              !inviteUnitId ||
              inviteName.trim().length < 2 ||
              !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail.trim()) ||
              (!inviteJoinsTenancy && (!(parseBdt(inviteRent) > 0) || !isIsoDate(inviteMoveIn)))
            }
            onPress={sendInvite}
          />
        }
      >
        <Feedback error={action.error} />
        <SelectField
          label="Unit"
          value={inviteUnitId}
          options={allUnits.map((u) => ({
            value: u.id,
            label: `${u.propertyName} · ${u.unitCode}`,
            description: u.activeTenancy ? `${u.homeId} · has a tenant, invite joins as roommate` : `${u.homeId} · vacant`,
          }))}
          onChange={(id) => {
            setInviteUnitId(id);
            const u = allUnits.find((x) => x.id === id);
            if (u) {
              setInviteRent(String(u.defaultRentPaisa / 100));
              setInviteService(String(u.defaultServicePaisa / 100));
            }
          }}
        />
        <Field label="Tenant name" required value={inviteName} onChangeText={setInviteName} />
        <Field
          label="Tenant email"
          required
          value={inviteEmail}
          onChangeText={setInviteEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          placeholder="tenant@gmail.com"
          hint="The invite link is sent here. Each person needs their own email."
          error={inviteEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail.trim()) ? 'Enter a valid email address' : undefined}
        />
        <Field label="Mobile number (optional)" value={invitePhone} onChangeText={setInvitePhone} keyboardType="phone-pad" placeholder="01712345678" />
        {inviteJoinsTenancy ? (
          <Banner tone="info" text="Rent, due day and invoices stay the same as the current tenancy." />
        ) : (
          <>
            <Row wrap={false} style={{ gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field label="Monthly rent (BDT)" required value={inviteRent} onChangeText={setInviteRent} keyboardType="decimal-pad" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Service charge (BDT)" value={inviteService} onChangeText={setInviteService} keyboardType="decimal-pad" />
              </View>
            </Row>
            <Row wrap={false} style={{ gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field label="Security deposit (BDT)" value={inviteDeposit} onChangeText={setInviteDeposit} keyboardType="decimal-pad" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Advance rent (BDT)" value={inviteAdvance} onChangeText={setInviteAdvance} keyboardType="decimal-pad" />
              </View>
            </Row>
            <Field label="Opening arrears (BDT)" value={inviteArrears} onChangeText={setInviteArrears} keyboardType="decimal-pad" hint="Money the tenant already owes from before." />
            <Row wrap={false} style={{ gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field label="Move-in date" required value={inviteMoveIn} onChangeText={setInviteMoveIn} hint="YYYY-MM-DD" error={inviteMoveIn && !isIsoDate(inviteMoveIn) ? 'Use YYYY-MM-DD' : undefined} />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Rent due day" value={inviteDueDay} onChangeText={setInviteDueDay} keyboardType="number-pad" hint="1 to 28" />
              </View>
            </Row>
          </>
        )}
        <Chips
          label="Tenant's language"
          options={[
            { value: 'EN', label: 'English' },
            { value: 'BN', label: 'বাংলা' },
          ]}
          value={inviteLang}
          onChange={setInviteLang}
        />
      </Drawer>

      <Drawer
        visible={panel === 'import'}
        onClose={() => {
          setPanel('none');
          setImportResult(null);
        }}
        title="Import from Excel"
        subtitle="One row per unit. Every row is checked before anything is saved, and existing HomeIDs are never changed."
        footer={
          importResult ? (
            <Button
              label="Done"
              onPress={() => {
                setImportResult(null);
                setPanel('none');
              }}
            />
          ) : preview ? (
            <Row wrap={false} style={{ gap: 8 }}>
              <Button variant="outline" label="Choose another file" style={{ flex: 1 }} onPress={() => setPreview(null)} />
              <Button label={`Import ${preview.validRows} rows`} style={{ flex: 1 }} loading={action.busy} disabled={preview.validRows === 0} onPress={commitImport} />
            </Row>
          ) : (
            <Button label="Choose Excel file" icon="document-outline" loading={action.busy} disabled={!importPropertyId} onPress={pickImport} />
          )
        }
      >
        <Stepper steps={['Upload', 'Preview', 'Confirm', 'Results']} current={importStep} />
        <Feedback error={action.error} />
        {importResult ? (
          <Card title="Import results" icon="check-circle">
            {importResult.map((line, i) => (
              <T key={i} variant={i === 0 ? 'strong' : 'small'}>
                {line}
              </T>
            ))}
          </Card>
        ) : (
          <>
            <SelectField label="Import into property" value={importPropertyId} options={properties.map((p) => ({ value: p.id, label: p.name }))} onChange={setImportPropertyId} />
            {preview ? (
              <>
                <Row wrap={false} style={{ gap: 10 }}>
                  <View style={{ flex: 1, padding: 12, borderRadius: 12, backgroundColor: palette.surfaceAlt, borderWidth: 1, borderColor: palette.border }}>
                    <T variant="small">Rows</T>
                    <T variant="strong">{preview.totalRows}</T>
                  </View>
                  <View style={{ flex: 1, padding: 12, borderRadius: 12, backgroundColor: palette.successSoft }}>
                    <T variant="small">Ready</T>
                    <T variant="strong">{preview.validRows}</T>
                  </View>
                  <View style={{ flex: 1, padding: 12, borderRadius: 12, backgroundColor: preview.invalidRows ? palette.dangerSoft : palette.surfaceAlt }}>
                    <T variant="small">With problems</T>
                    <T variant="strong">{preview.invalidRows}</T>
                  </View>
                </Row>
                {preview.invalidRows ? (
                  <Card title="Rows that will be skipped" subtitle="Duplicates and invalid values are listed here. Fix them in the file and upload again if needed.">
                    {preview.rows
                      .filter((r) => !r.isValid)
                      .slice(0, 50)
                      .map((r) => (
                        <Row key={r.rowNumber} wrap={false} style={{ gap: 8, alignItems: 'flex-start' }}>
                          <StatusBadge status="FAILED" label={`Row ${r.rowNumber}`} />
                          <T variant="small" style={{ flex: 1, color: colors.danger }}>
                            {r.errorMessage}
                          </T>
                        </Row>
                      ))}
                  </Card>
                ) : (
                  <Banner tone="success" text="Every row passed the checks." />
                )}
              </>
            ) : (
              <Banner
                tone="info"
                text="Use one row per unit with unit code, rent and service charge, plus the tenant's name and email if you want them invited. .xlsx, .xls and .csv files work."
              />
            )}
          </>
        )}
        <Divider />
        <T variant="small">Import never changes an existing HomeID. Units that already exist keep their ID and history.</T>
      </Drawer>
    </Screen>
  );
}
