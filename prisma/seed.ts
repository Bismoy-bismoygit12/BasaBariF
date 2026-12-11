import 'dotenv/config';
import {
  AccountStatus,
  AutoPayStatus,
  CmsSectionType,
  CmsStatus,
  InvoiceLineType,
  InvoiceStatus,
  InvitationStatus,
  LanguageCode,
  MaintenanceCategory,
  MaintenanceStatus,
  PaymentMethod,
  PrismaClient,
  PtpInstallmentStatus,
  PtpStatus,
  ReminderChannel,
  TenancyStatus,
  UserRole,
} from '@prisma/client';
import { getDhakaBillingPeriod, getDhakaDueDate } from '@bashabari/shared';
import { hashPassword, sha256Hex } from '../apps/api/src/lib/crypto.ts';

const prisma = new PrismaClient();

async function main() {
  console.log('[Seed] Seeding Bashabari development database...');
  const billingPeriod = getDhakaBillingPeriod();
  const prevDate = new Date();
  prevDate.setUTCMonth(prevDate.getUTCMonth() - 1);
  const prevPeriod = getDhakaBillingPeriod(prevDate);

  const homeownerHash = await hashPassword('Homeowner123!');
  const tenantHash = await hashPassword('Tenant123!');
  const adminHash = await hashPassword(process.env.ADMIN_BOOTSTRAP_PASSCODE || 'AdminDemo2026!');

  // 1. Admin
  const admin = await prisma.user.upsert({
    where: { email: 'admin@bashabari.bd' },
    update: { passwordHash: adminHash, status: AccountStatus.ACTIVE },
    create: {
      fullName: 'Bashabari Platform Admin',
      email: 'admin@bashabari.bd',
      phoneNormalized: '+8801700000001',
      passwordHash: adminHash,
      role: UserRole.ADMIN,
      status: AccountStatus.ACTIVE,
      language: LanguageCode.EN,
      contactVerified: true,
    },
  });

  // 2. Homeowner
  const homeowner = await prisma.user.upsert({
    where: { email: 'tariq@bashabari.bd' },
    update: { passwordHash: homeownerHash, status: AccountStatus.ACTIVE },
    create: {
      fullName: 'Tariq Rahman',
      email: 'tariq@bashabari.bd',
      phoneNormalized: '+8801711000111',
      passwordHash: homeownerHash,
      role: UserRole.HOMEOWNER,
      status: AccountStatus.ACTIVE,
      language: LanguageCode.EN,
      contactVerified: true,
    },
  });

  // 3. Tenants (including former tenant on same HomeID for turnover isolation)
  const formerTenant = await prisma.user.upsert({
    where: { email: 'nusrat.old@example.bd' },
    update: { passwordHash: tenantHash, status: AccountStatus.ACTIVE },
    create: {
      fullName: 'Nusrat Jahan (Former)',
      email: 'nusrat.old@example.bd',
      phoneNormalized: '+8801811000201',
      passwordHash: tenantHash,
      role: UserRole.TENANT,
      status: AccountStatus.ACTIVE,
      language: LanguageCode.EN,
      contactVerified: true,
    },
  });

  const arafat = await prisma.user.upsert({
    where: { email: 'arafat@example.bd' },
    update: { passwordHash: tenantHash, status: AccountStatus.ACTIVE },
    create: {
      fullName: 'Arafat Karim',
      email: 'arafat@example.bd',
      phoneNormalized: '+8801711000222',
      passwordHash: tenantHash,
      role: UserRole.TENANT,
      status: AccountStatus.ACTIVE,
      language: LanguageCode.EN,
      contactVerified: true,
    },
  });

  const samira = await prisma.user.upsert({
    where: { email: 'samira@example.bd' },
    update: { passwordHash: tenantHash, status: AccountStatus.ACTIVE },
    create: {
      fullName: 'Samira Chowdhury',
      email: 'samira@example.bd',
      phoneNormalized: '+8801911000333',
      passwordHash: tenantHash,
      role: UserRole.TENANT,
      status: AccountStatus.ACTIVE,
      language: LanguageCode.BN,
      contactVerified: true,
    },
  });

  const rafiq = await prisma.user.upsert({
    where: { email: 'rafiq@example.bd' },
    update: { passwordHash: tenantHash, status: AccountStatus.ACTIVE },
    create: {
      fullName: 'Rafiqul Islam',
      email: 'rafiq@example.bd',
      phoneNormalized: '+8801611000444',
      passwordHash: tenantHash,
      role: UserRole.TENANT,
      status: AccountStatus.ACTIVE,
      language: LanguageCode.BN,
      contactVerified: true,
    },
  });

  // 4. Properties & Units with permanent HomeIDs
  const gulshanProp = await prisma.property.upsert({
    where: { id: 'seed-prop-gulshan' },
    update: {},
    create: {
      id: 'seed-prop-gulshan',
      homeownerId: homeowner.id,
      name: 'Gulshan Lakeview Residency',
      addressLine: 'House 24, Road 71, Gulshan 2',
      area: 'Gulshan',
      city: 'Dhaka',
    },
  });

  const dhanmondiProp = await prisma.property.upsert({
    where: { id: 'seed-prop-dhanmondi' },
    update: {},
    create: {
      id: 'seed-prop-dhanmondi',
      homeownerId: homeowner.id,
      name: 'Dhanmondi Terrace',
      addressLine: 'House 12, Road 9/A, Dhanmondi',
      area: 'Dhanmondi',
      city: 'Dhaka',
    },
  });

  const unit101 = await prisma.unit.upsert({
    where: { homeId: 'BD-DHK-GUL-101' },
    update: {},
    create: {
      id: 'seed-unit-101',
      propertyId: gulshanProp.id,
      homeId: 'BD-DHK-GUL-101',
      unitCode: '4A',
      floorLabel: '4th Floor',
      defaultRentPaisa: 1_200_000n, // BDT 12,000
      defaultServicePaisa: 300_000n, // BDT 3,000
    },
  });

  const unit102 = await prisma.unit.upsert({
    where: { homeId: 'BD-DHK-GUL-102' },
    update: {},
    create: {
      id: 'seed-unit-102',
      propertyId: gulshanProp.id,
      homeId: 'BD-DHK-GUL-102',
      unitCode: '4B',
      floorLabel: '4th Floor',
      defaultRentPaisa: 1_500_000n, // BDT 15,000
      defaultServicePaisa: 350_000n, // BDT 3,500
    },
  });

  const unit201 = await prisma.unit.upsert({
    where: { homeId: 'BD-DHK-GUL-201' },
    update: {},
    create: {
      id: 'seed-unit-201',
      propertyId: gulshanProp.id,
      homeId: 'BD-DHK-GUL-201',
      unitCode: '5A',
      floorLabel: '5th Floor',
      defaultRentPaisa: 1_800_000n, // BDT 18,000
      defaultServicePaisa: 400_000n, // BDT 4,000
    },
  });

  const unit301 = await prisma.unit.upsert({
    where: { homeId: 'BD-DHK-DHN-301' },
    update: {},
    create: {
      id: 'seed-unit-301',
      propertyId: dhanmondiProp.id,
      homeId: 'BD-DHK-DHN-301',
      unitCode: '2C',
      floorLabel: '2nd Floor',
      defaultRentPaisa: 1_400_000n,
      defaultServicePaisa: 300_000n,
    },
  });

  // 5. Tenancies on BD-DHK-GUL-101 (Former + Current for turnover isolation)
  const formerTenancy = await prisma.tenancy.upsert({
    where: { id: 'seed-tenancy-former-101' },
    update: {},
    create: {
      id: 'seed-tenancy-former-101',
      unitId: unit101.id,
      homeownerId: homeowner.id,
      tenantId: formerTenant.id,
      status: TenancyStatus.MOVED_OUT,
      monthlyRentPaisa: 1_100_000n,
      fixedServiceChargePaisa: 250_000n,
      securityDepositPaisa: 2_200_000n,
      moveInDate: new Date('2025-01-01T00:00:00+06:00'),
      moveOutDate: new Date('2026-06-30T23:59:59+06:00'),
    },
  });

  const activeTenancy101 = await prisma.tenancy.upsert({
    where: { id: 'seed-tenancy-arafat-101' },
    update: {},
    create: {
      id: 'seed-tenancy-arafat-101',
      unitId: unit101.id,
      homeownerId: homeowner.id,
      tenantId: arafat.id,
      status: TenancyStatus.ACTIVE,
      monthlyRentPaisa: 1_200_000n, // BDT 12,000
      fixedServiceChargePaisa: 300_000n, // BDT 3,000
      securityDepositPaisa: 2_400_000n, // BDT 24,000
      advanceRentPaisa: 1_200_000n,
      openingArrearsPaisa: 0n,
      dueDay: 10,
      moveInDate: new Date('2026-07-01T00:00:00+06:00'),
      preferredLanguage: LanguageCode.EN,
    },
  });

  const activeTenancy102 = await prisma.tenancy.upsert({
    where: { id: 'seed-tenancy-samira-102' },
    update: {},
    create: {
      id: 'seed-tenancy-samira-102',
      unitId: unit102.id,
      homeownerId: homeowner.id,
      tenantId: samira.id,
      status: TenancyStatus.ACTIVE,
      monthlyRentPaisa: 1_500_000n,
      fixedServiceChargePaisa: 350_000n,
      securityDepositPaisa: 3_000_000n,
      dueDay: 10,
      moveInDate: new Date('2026-03-01T00:00:00+06:00'),
      preferredLanguage: LanguageCode.BN,
    },
  });

  const activeTenancy201 = await prisma.tenancy.upsert({
    where: { id: 'seed-tenancy-rafiq-201' },
    update: {},
    create: {
      id: 'seed-tenancy-rafiq-201',
      unitId: unit201.id,
      homeownerId: homeowner.id,
      tenantId: rafiq.id,
      status: TenancyStatus.ACTIVE,
      monthlyRentPaisa: 1_800_000n,
      fixedServiceChargePaisa: 400_000n,
      securityDepositPaisa: 3_600_000n,
      dueDay: 10,
      moveInDate: new Date('2026-04-01T00:00:00+06:00'),
      preferredLanguage: LanguageCode.BN,
    },
  });

  // 6. Seed Invoices
  // 6a. Former tenant historical invoice (for isolation check)
  await prisma.invoice.upsert({
    where: { tenancyId_billingPeriod: { tenancyId: formerTenancy.id, billingPeriod: '2026-06' } },
    update: {},
    create: {
      id: 'seed-inv-former-202606',
      invoiceNumber: 'INV-202606-GUL101-OLD',
      tenancyId: formerTenancy.id,
      homeownerId: homeowner.id,
      billingPeriod: '2026-06',
      status: InvoiceStatus.PAID,
      totalAmountPaisa: 1_350_000n,
      paidAmountPaisa: 1_350_000n,
      remainingAmountPaisa: 0n,
      issuedAt: new Date('2026-06-01T00:00:00+06:00'),
      dueAt: new Date('2026-06-10T23:59:59+06:00'),
      paidAt: new Date('2026-06-08T15:00:00+06:00'),
      lines: {
        create: [
          { lineType: InvoiceLineType.RENT, description: 'Monthly Rent (2026-06)', amountPaisa: 1_100_000n, paidPaisa: 1_100_000n, sortOrder: 1 },
          { lineType: InvoiceLineType.SERVICE_CHARGE, description: 'Fixed Service Charge', amountPaisa: 250_000n, paidPaisa: 250_000n, sortOrder: 2 },
        ],
      },
    },
  });

  // 6b. Concrete BDT 15,000 invoice with BDT 5,000 confirmed installment & BDT 10,000 remaining + Active PTP
  const inv101 = await prisma.invoice.upsert({
    where: { tenancyId_billingPeriod: { tenancyId: activeTenancy101.id, billingPeriod } },
    update: {},
    create: {
      id: 'seed-inv-arafat-cur',
      invoiceNumber: `INV-${billingPeriod.replace('-', '')}-BD-DHK-GUL-101`,
      tenancyId: activeTenancy101.id,
      homeownerId: homeowner.id,
      billingPeriod,
      status: InvoiceStatus.PARTIALLY_PAID,
      totalAmountPaisa: 1_500_000n, // BDT 15,000
      paidAmountPaisa: 500_000n, // BDT 5,000 confirmed
      remainingAmountPaisa: 1_000_000n, // BDT 10,000 remaining
      dueAt: getDhakaDueDate(billingPeriod, 10),
      activePtpSummary: 'APPROVED · 2 inst. · BDT 10,000',
      lines: {
        create: [
          { id: 'seed-line-101-rent', lineType: InvoiceLineType.RENT, description: `Monthly Rent (${billingPeriod})`, amountPaisa: 1_200_000n, paidPaisa: 200_000n, sortOrder: 1 },
          { id: 'seed-line-101-svc', lineType: InvoiceLineType.SERVICE_CHARGE, description: 'Fixed Service Charge (Gas, Water, Electricity, Wi-Fi)', amountPaisa: 300_000n, paidPaisa: 300_000n, sortOrder: 2 },
        ],
      },
    },
  });

  const ledger101 = await prisma.paymentLedger.upsert({
    where: { referenceKey: 'BKASH:SIM-BKASH-SEED5000' },
    update: {},
    create: {
      id: 'seed-pay-arafat-5000',
      invoiceId: inv101.id,
      tenancyId: activeTenancy101.id,
      homeownerId: homeowner.id,
      method: PaymentMethod.BKASH,
      provider: 'bkash',
      providerTxnId: 'SIM-BKASH-SEED5000',
      referenceKey: 'BKASH:SIM-BKASH-SEED5000',
      amountPaisa: 500_000n,
      paidDate: new Date(),
      confirmedAt: new Date(),
      notes: 'Seeded BDT 5,000 confirmed partial installment',
    },
  });

  await prisma.receipt.upsert({
    where: { paymentId: ledger101.id },
    update: {},
    create: {
      receiptNumber: `RCP-${billingPeriod.replace('-', '')}-SEED01`,
      paymentId: ledger101.id,
      invoiceId: inv101.id,
      tenancyId: activeTenancy101.id,
    },
  });

  await prisma.promiseToPayPlan.upsert({
    where: { id: 'seed-ptp-arafat' },
    update: {},
    create: {
      id: 'seed-ptp-arafat',
      invoiceId: inv101.id,
      tenancyId: activeTenancy101.id,
      proposedById: arafat.id,
      decidedById: homeowner.id,
      decidedAt: new Date(),
      status: PtpStatus.APPROVED,
      coveredAmountPaisa: 1_000_000n,
      notes: 'Paying remaining BDT 10,000 in two installments.',
      homeownerNote: 'Approved for two installments.',
      installments: {
        create: [
          { installmentNo: 1, dueDate: new Date(Date.now() + 3 * 86400_000), amountPaisa: 500_000n, status: PtpInstallmentStatus.PENDING },
          { installmentNo: 2, dueDate: new Date(Date.now() + 8 * 86400_000), amountPaisa: 500_000n, status: PtpInstallmentStatus.PENDING },
        ],
      },
    },
  });

  // 6c. Paid invoice + Active Auto-Pay for Samira
  const inv102 = await prisma.invoice.upsert({
    where: { tenancyId_billingPeriod: { tenancyId: activeTenancy102.id, billingPeriod } },
    update: {},
    create: {
      id: 'seed-inv-samira-cur',
      invoiceNumber: `INV-${billingPeriod.replace('-', '')}-BD-DHK-GUL-102`,
      tenancyId: activeTenancy102.id,
      homeownerId: homeowner.id,
      billingPeriod,
      status: InvoiceStatus.PAID,
      totalAmountPaisa: 1_850_000n,
      paidAmountPaisa: 1_850_000n,
      remainingAmountPaisa: 0n,
      dueAt: getDhakaDueDate(billingPeriod, 10),
      paidAt: new Date(),
      lines: {
        create: [
          { lineType: InvoiceLineType.RENT, description: `Monthly Rent (${billingPeriod})`, amountPaisa: 1_500_000n, paidPaisa: 1_500_000n, sortOrder: 1 },
          { lineType: InvoiceLineType.SERVICE_CHARGE, description: 'Fixed Service Charge (Gas, Water, Electricity, Wi-Fi)', amountPaisa: 350_000n, paidPaisa: 350_000n, sortOrder: 2 },
        ],
      },
    },
  });

  const ledger102 = await prisma.paymentLedger.upsert({
    where: { referenceKey: 'BKASH:SIM-BKASH-SAMIRA18500' },
    update: {},
    create: {
      id: 'seed-pay-samira-full',
      invoiceId: inv102.id,
      tenancyId: activeTenancy102.id,
      homeownerId: homeowner.id,
      method: PaymentMethod.BKASH,
      provider: 'bkash',
      providerTxnId: 'SIM-BKASH-SAMIRA18500',
      referenceKey: 'BKASH:SIM-BKASH-SAMIRA18500',
      amountPaisa: 1_850_000n,
      paidDate: new Date(),
      confirmedAt: new Date(),
    },
  });

  await prisma.receipt.upsert({
    where: { paymentId: ledger102.id },
    update: {},
    create: {
      receiptNumber: `RCP-${billingPeriod.replace('-', '')}-SEED02`,
      paymentId: ledger102.id,
      invoiceId: inv102.id,
      tenancyId: activeTenancy102.id,
    },
  });

  await prisma.autoPayMandate.upsert({
    where: { tenancyId_provider: { tenancyId: activeTenancy102.id, provider: 'bkash' } },
    update: {},
    create: {
      tenancyId: activeTenancy102.id,
      provider: 'bkash',
      status: AutoPayStatus.ACTIVE,
      authorizedMaxPaisa: 2_000_000n,
      scheduleDay: 10,
      consentReference: 'CONSENT-BKASH-SAMIRA',
    },
  });

  // 6d. Overdue invoice + EXHAUSTED Auto-Pay for Rafiq (to demonstrate Failed Auto-Pay recovery!)
  const inv201 = await prisma.invoice.upsert({
    where: { tenancyId_billingPeriod: { tenancyId: activeTenancy201.id, billingPeriod: prevPeriod } },
    update: {},
    create: {
      id: 'seed-inv-rafiq-overdue',
      invoiceNumber: `INV-${prevPeriod.replace('-', '')}-BD-DHK-GUL-201`,
      tenancyId: activeTenancy201.id,
      homeownerId: homeowner.id,
      billingPeriod: prevPeriod,
      status: InvoiceStatus.UNPAID,
      totalAmountPaisa: 2_200_000n,
      paidAmountPaisa: 0n,
      remainingAmountPaisa: 2_200_000n,
      issuedAt: new Date(Date.now() - 32 * 86400_000),
      dueAt: getDhakaDueDate(prevPeriod, 10),
      lastReminderAt: new Date(Date.now() - 2 * 86400_000),
      lines: {
        create: [
          { lineType: InvoiceLineType.RENT, description: `Monthly Rent (${prevPeriod})`, amountPaisa: 1_800_000n, sortOrder: 1 },
          { lineType: InvoiceLineType.SERVICE_CHARGE, description: 'Fixed Service Charge (Gas, Water, Electricity, Wi-Fi)', amountPaisa: 400_000n, sortOrder: 2 },
        ],
      },
    },
  });

  await prisma.autoPayMandate.upsert({
    where: { tenancyId_provider: { tenancyId: activeTenancy201.id, provider: 'bkash' } },
    update: {},
    create: {
      tenancyId: activeTenancy201.id,
      provider: 'bkash',
      status: AutoPayStatus.EXHAUSTED,
      authorizedMaxPaisa: 2_500_000n,
      scheduleDay: 10,
      retryCount: 3,
      maxRetries: 3,
      lastFailureReason: 'Insufficient wallet balance after 3 provider retry attempts.',
      consentReference: 'CONSENT-BKASH-RAFIQ',
    },
  });

  // Seed a sample reminder link token ("demo-reminder-rafiq") for quick testing
  await prisma.reminderLink.upsert({
    where: { tokenDigest: sha256Hex('demo-reminder-rafiq') },
    update: { expiresAt: new Date(Date.now() + 72 * 3600_000) },
    create: {
      invoiceId: inv201.id,
      tenancyId: activeTenancy201.id,
      tokenDigest: sha256Hex('demo-reminder-rafiq'),
      expiresAt: new Date(Date.now() + 72 * 3600_000),
    },
  });

  // Seed pending invitation for BD-DHK-DHN-301 ("demo-invite-dhn301", OTP "123456")
  await prisma.tenantInvitation.upsert({
    where: { tokenDigest: sha256Hex('demo-invite-dhn301') },
    update: { status: InvitationStatus.PENDING, expiresAt: new Date(Date.now() + 72 * 3600_000) },
    create: {
      unitId: unit301.id,
      homeownerId: homeowner.id,
      tokenDigest: sha256Hex('demo-invite-dhn301'),
      otpDigest: sha256Hex('123456'),
      inviteeName: 'Farhana Yasmin',
      inviteePhone: '+8801711000555',
      inviteeEmail: 'farhana@example.bd',
      monthlyRentPaisa: 1_400_000n,
      fixedServicePaisa: 300_000n,
      securityDepositPaisa: 2_800_000n,
      advanceRentPaisa: 1_400_000n,
      openingArrearsPaisa: 0n,
      moveInDate: new Date(),
      status: InvitationStatus.PENDING,
      expiresAt: new Date(Date.now() + 72 * 3600_000),
    },
  });

  // 7. Agreements & Maintenance seed
  await prisma.agreement.upsert({
    where: { tenancyId_version: { tenancyId: activeTenancy101.id, version: 1 } },
    update: {},
    create: {
      tenancyId: activeTenancy101.id,
      version: 1,
      title: 'Standard Gulshan Residential Tenancy Agreement (2026)',
      termsSummary:
        'Monthly rent BDT 12,000 plus fixed all-inclusive service charge BDT 3,000 covering gas, water, electricity, and Wi-Fi. Security deposit BDT 24,000 refundable upon move-out settlement after 30 days notice.',
      monthlyRentPaisa: 1_200_000n,
      fixedServicePaisa: 300_000n,
      securityDepositPaisa: 2_400_000n,
      effectiveFrom: new Date('2026-07-01T00:00:00+06:00'),
      expiresAt: new Date('2027-06-30T23:59:59+06:00'),
      scheduledIncreasePaisa: 100_000n,
      scheduledIncreaseDate: new Date('2027-07-01T00:00:00+06:00'),
      noticePeriodDays: 30,
    },
  });

  await prisma.maintenanceRequest.upsert({
    where: { id: 'seed-maint-101' },
    update: {},
    create: {
      id: 'seed-maint-101',
      tenancyId: activeTenancy101.id,
      homeownerId: homeowner.id,
      category: MaintenanceCategory.PLUMBING_WATER,
      title: 'Kitchen sink mixer tap low pressure',
      description: 'Hot and cold water pressure dropped in Apt 4A kitchen mixer since yesterday evening.',
      status: MaintenanceStatus.IN_PROGRESS,
      responseNote: 'Plumber scheduled for tomorrow 11:00 AM.',
      responderId: homeowner.id,
    },
  });

  // 8. CMS Seed Content (EN + BN + private DRAFT)
  const cmsEntries = [
    {
      slug: 'home-hero',
      sectionType: CmsSectionType.HERO,
      language: LanguageCode.EN,
      status: CmsStatus.PUBLISHED,
      title: 'Clear rent collection and transparent tenant records for Bangladesh homes',
      body: {
        subtitle:
          'Manage permanent HomeIDs, fixed all-inclusive service charges, BDT invoices, bKash & Nagad checkouts, and Promise-to-Pay plans in one platform.',
        primaryCtaLabel: 'Sign in to Portal',
        primaryCtaHref: '/login',
      },
      image: '/assets/images/dhaka-residential-facade.jpg',
      alt: 'Modern brick and concrete apartment building in Gulshan, Dhaka',
      order: 1,
    },
    {
      slug: 'home-hero',
      sectionType: CmsSectionType.HERO,
      language: LanguageCode.BN,
      status: CmsStatus.PUBLISHED,
      title: 'বাংলাদেশের বাসাবাড়ির জন্য স্বচ্ছ ভাড়া ও সার্ভিস চার্জ ব্যবস্থাপনা',
      body: {
        subtitle:
          'স্থায়ী HomeID, নির্ধারিত মাসিক সার্ভিস চার্জ, বিডিটি ইনভয়েস, বিকাশ ও নগদ পেমেন্ট এবং প্রতিশ্রুত কিস্তি (Promise-to-Pay) সহজে পরিচালনা করুন।',
        primaryCtaLabel: 'পোর্টালে প্রবেশ করুন',
        primaryCtaHref: '/login',
      },
      image: '/assets/images/dhaka-residential-facade.jpg',
      alt: 'ঢাকার গুলশানে আধুনিক আবাসিক ভবন',
      order: 1,
    },
    {
      slug: 'faq-service-charge',
      sectionType: CmsSectionType.FAQ,
      language: LanguageCode.EN,
      status: CmsStatus.PUBLISHED,
      title: 'How does the fixed all-inclusive service charge work?',
      body: {
        answer:
          'Each tenancy includes one fixed monthly service charge line covering gas, water, electricity, and Wi-Fi alongside base rent, ensuring predictable monthly invoices and transparent move-out settlements.',
      },
      order: 2,
    },
    {
      slug: 'faq-service-charge',
      sectionType: CmsSectionType.FAQ,
      language: LanguageCode.BN,
      status: CmsStatus.PUBLISHED,
      title: 'নির্ধারিত মাসিক সার্ভিস চার্জ কীভাবে কাজ করে?',
      body: {
        answer:
          'প্রতিটি ভাড়াটিয়ার জন্য গ্যাস, পানি, বিদ্যুৎ ও ওয়াই-ফাই অন্তর্ভুক্ত একটি নির্দিষ্ট মাসিক সার্ভিস চার্জ আলাদা লাইনে দেখানো হয়, যাতে কোনো বাড়তি হিসাবের জটিলতা না থাকে।',
      },
      order: 2,
    },
    {
      slug: 'contact-info',
      sectionType: CmsSectionType.CONTACT,
      language: LanguageCode.EN,
      status: CmsStatus.PUBLISHED,
      title: 'Dhaka Support Desk',
      body: {
        email: 'support@bashabari.bd',
        phone: '+880 1700-000001',
        address: 'Road 71, Gulshan 2, Dhaka 1212, Bangladesh',
        hours: 'Sunday – Thursday, 9:00 AM – 6:00 PM BST (Asia/Dhaka)',
      },
      order: 10,
    },
    {
      slug: 'draft-eid-notice',
      sectionType: CmsSectionType.ANNOUNCEMENT,
      language: LanguageCode.EN,
      status: CmsStatus.DRAFT,
      title: 'Internal Draft: Eid-ul-Fitr Banking Holiday Settlement Schedule',
      body: {
        summary: 'Draft announcement not yet published to public site.',
      },
      order: 20,
    },
  ];

  for (const item of cmsEntries) {
    await prisma.cmsContent.upsert({
      where: { slug_language: { slug: item.slug, language: item.language } },
      update: {},
      create: {
        slug: item.slug,
        sectionType: item.sectionType,
        language: item.language,
        status: item.status,
        displayOrder: item.order,
        visible: true,
        publishedVersion: item.status === CmsStatus.PUBLISHED ? 1 : null,
        publishedTitle: item.status === CmsStatus.PUBLISHED ? item.title : null,
        publishedBody: item.status === CmsStatus.PUBLISHED ? item.body : undefined,
        publishedImage: item.status === CmsStatus.PUBLISHED ? item.image || null : null,
        publishedAlt: item.status === CmsStatus.PUBLISHED ? item.alt || null : null,
        draftTitle: item.title,
        draftBody: item.body,
        draftImage: item.image || null,
        draftAlt: item.alt || null,
        publishedAt: item.status === CmsStatus.PUBLISHED ? new Date() : null,
        revisions: {
          create: {
            version: 1,
            action: item.status === CmsStatus.PUBLISHED ? 'SEED_PUBLISH' : 'SEED_DRAFT',
            title: item.title,
            bodyJson: item.body,
            editorId: admin.id,
          },
        },
      },
    });
  }

  // 9. Notification Templates (EN + BN)
  const templates = [
    {
      templateKey: 'DUE_DATE_REMINDER',
      channel: ReminderChannel.WHATSAPP,
      language: LanguageCode.EN,
      body: 'Hello {{tenantName}}, your rent invoice {{invoiceNumber}} ({{homeId}}) has remaining balance {{remainingAmountBdt}} due on {{dueDate}}. Pay or propose a payment date: {{actionUrl}}',
    },
    {
      templateKey: 'DUE_DATE_REMINDER',
      channel: ReminderChannel.WHATSAPP,
      language: LanguageCode.BN,
      body: 'প্রিয় {{tenantName}}, {{homeId}} বাসার ইনভয়েস {{invoiceNumber}}-এর বকেয়া {{remainingAmountBdt}} পরিশোধের শেষ তারিখ {{dueDate}}। পরিশোধ বা তারিখ জানাতে ক্লিক করুন: {{actionUrl}}',
    },
    {
      templateKey: 'OVERDUE_REMINDER',
      channel: ReminderChannel.SMS,
      language: LanguageCode.EN,
      body: 'Reminder: Invoice {{invoiceNumber}} ({{homeId}}) is overdue with balance {{remainingAmountBdt}}. Open secure link: {{actionUrl}}',
    },
    {
      templateKey: 'OVERDUE_REMINDER',
      channel: ReminderChannel.SMS,
      language: LanguageCode.BN,
      body: 'বকেয়া বার্তা: {{homeId}} ইউনিটের {{invoiceNumber}} ইনভয়েসে {{remainingAmountBdt}} বকেয়া রয়েছে। নিরাপদ লিংক: {{actionUrl}}',
    },
  ];

  for (const t of templates) {
    await prisma.notificationTemplate.upsert({
      where: {
        templateKey_channel_language: {
          templateKey: t.templateKey,
          channel: t.channel,
          language: t.language,
        },
      },
      update: {},
      create: {
        ...t,
        updatedById: admin.id,
      },
    });
  }

  console.log('[Seed] Completed successfully.');
}

main()
  .catch((e) => {
    console.error('[Seed] Failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
