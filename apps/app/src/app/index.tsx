import React, { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { absoluteUrl, api } from '@/lib/api';
import { homePathForRole, useSession } from '@/lib/session';
import { useApi } from '@/lib/useApi';
import { Accordion, Banner, Button, IconTile, Loading, StatusBadge } from '@/components/ui';
import { Brand, BrandMark } from '@/components/Brand';
import { Icon, type IconName } from '@/components/Icon';
import { FadeIn } from '@/components/motion';
import { font, gradient, palette, radius, shadow, useBreakpoint } from '@/components/theme';

interface CmsSection {
  id: string;
  slug: string;
  sectionType: 'PAGE' | 'HERO' | 'FEATURE' | 'FAQ' | 'ANNOUNCEMENT' | 'NAVIGATION' | 'FOOTER' | 'CONTACT';
  title: string;
  body: Record<string, unknown> | null;
  imageUrl: string | null;
  imageAlt: string | null;
}

type Lang = 'EN' | 'BN';
type SectionKey = 'home' | 'features' | 'about' | 'faq' | 'contact';

const COPY = {
  EN: {
    nav: { home: 'Home', features: 'Features', about: 'About', faq: 'FAQ', contact: 'Contact' },
    login: 'Log in',
    getStarted: 'Get started',
    explore: 'Explore features',
    heading: 'Your Home, Managed Better.',
    lead: 'Clear rent collection and transparent tenant records for Bangladesh homes.',
    sub: 'Permanent HomeIDs, BDT invoices, bKash and Nagad payments and Promise-to-Pay plans in one simple app.',
    trust: ['Free to start', 'Bangla & English', 'Works on web, Android & iPhone'],
    featuresTitle: 'Everything rent needs, nothing it does not',
    featuresSub: 'Built around how homeowners and tenants in Bangladesh actually pay and get paid.',
    howTitle: 'How it works',
    howSub: 'From first property to first receipt in three steps.',
    steps: [
      { title: 'Add your homes', text: 'Create properties and units. Every unit gets a permanent HomeID, or import them from Excel.' },
      { title: 'Invite tenants by email', text: 'Each tenant gets a one-time link, sets their own password and joins the right flat.' },
      { title: 'Collect rent & receipts', text: 'Monthly invoices go out, tenants pay by bKash, Nagad or card, and receipts are issued instantly.' },
    ],
    forOwners: 'For homeowners',
    forTenants: 'For tenants',
    owners: [
      'See expected, collected and outstanding rent at a glance',
      'Confirm bKash, bank and cash payments in one place',
      'Approve or decline instalment requests',
      'Agreements, renewals and move-out settlements with PDFs',
      'Monthly reports with CSV export',
    ],
    tenants: [
      'One clear balance and due date',
      'Pay part or all of an invoice by bKash, Nagad, Rocket or card',
      'Download every receipt as a PDF',
      'Ask for more time with a Promise-to-Pay plan',
      'Report repairs and track their progress',
    ],
    aboutTitle: 'About BashaBari',
    aboutText:
      'BashaBari is a property and rent management platform made for Bangladesh. Amounts are in BDT, dates follow Asia/Dhaka, and every screen works in Bangla and English. Homeowners keep a permanent record of each flat, and tenants always know what they owe and what they have paid.',
    faqTitle: 'Questions, answered',
    guides: 'Guides',
    contactTitle: 'Talk to us',
    previewLabel: 'Product preview',
    footer: 'Property & rent management for Bangladesh',
    rights: 'All rights reserved.',
    cmsDown: 'Live content is unavailable right now.',
    madeFor: 'Made for Bangladesh',
    tenantQ: 'Tenant?',
    tenantLogin: 'Sign in as a tenant',
    tenantCta: 'Tenant sign in',
    noFaq: 'No questions have been published yet.',
    help: 'We are happy to help.',
  },
  BN: {
    nav: { home: 'হোম', features: 'ফিচার', about: 'আমাদের কথা', faq: 'প্রশ্ন', contact: 'যোগাযোগ' },
    login: 'লগইন',
    getStarted: 'শুরু করুন',
    explore: 'ফিচার দেখুন',
    heading: 'আপনার বাসা, আরও সহজে পরিচালনা।',
    lead: 'বাংলাদেশের বাসাবাড়ির জন্য স্বচ্ছ ভাড়া আদায় ও ভাড়াটিয়ার হিসাব।',
    sub: 'স্থায়ী HomeID, টাকায় ইনভয়েস, বিকাশ ও নগদ পেমেন্ট এবং কিস্তি পরিকল্পনা, সব এক অ্যাপে।',
    trust: ['বিনামূল্যে শুরু', 'বাংলা ও ইংরেজি', 'ওয়েব, অ্যান্ড্রয়েড ও আইফোন'],
    featuresTitle: 'ভাড়ার জন্য যা দরকার, সব এক জায়গায়',
    featuresSub: 'বাংলাদেশের বাড়িওয়ালা ও ভাড়াটিয়ারা যেভাবে লেনদেন করেন, সেভাবেই তৈরি।',
    howTitle: 'কীভাবে কাজ করে',
    howSub: 'প্রথম বাসা থেকে প্রথম রসিদ, মাত্র তিন ধাপে।',
    steps: [
      { title: 'বাসা যোগ করুন', text: 'প্রপার্টি ও ইউনিট তৈরি করুন। প্রতিটি ইউনিট পায় স্থায়ী HomeID, বা Excel থেকে আমদানি করুন।' },
      { title: 'ইমেইলে ভাড়াটিয়া আমন্ত্রণ', text: 'প্রত্যেক ভাড়াটিয়া একবারের লিংক পান, নিজের পাসওয়ার্ড সেট করে সঠিক ফ্ল্যাটে যুক্ত হন।' },
      { title: 'ভাড়া ও রসিদ', text: 'মাসিক ইনভয়েস যায়, ভাড়াটিয়া বিকাশ, নগদ বা কার্ডে দেন, রসিদ তৈরি হয় সঙ্গে সঙ্গে।' },
    ],
    forOwners: 'বাড়িওয়ালার জন্য',
    forTenants: 'ভাড়াটিয়ার জন্য',
    owners: [
      'প্রত্যাশিত, আদায় ও বকেয়া ভাড়া এক নজরে',
      'বিকাশ, ব্যাংক ও নগদ টাকার পেমেন্ট এক জায়গায় নিশ্চিত করুন',
      'কিস্তির অনুরোধ অনুমোদন বা বাতিল',
      'চুক্তি, নবায়ন ও বাসা ছাড়ার হিসাব, PDF সহ',
      'মাসিক রিপোর্ট ও CSV এক্সপোর্ট',
    ],
    tenants: [
      'একটি পরিষ্কার বকেয়া ও শেষ তারিখ',
      'বিকাশ, নগদ, রকেট বা কার্ডে আংশিক বা পুরো পরিশোধ',
      'প্রতিটি রসিদ PDF হিসেবে ডাউনলোড',
      'সময় লাগলে কিস্তির অনুরোধ',
      'মেরামতের অনুরোধ ও অগ্রগতি দেখা',
    ],
    aboutTitle: 'বাসাবাড়ি সম্পর্কে',
    aboutText:
      'বাসাবাড়ি বাংলাদেশের জন্য তৈরি একটি প্রপার্টি ও ভাড়া ব্যবস্থাপনা প্ল্যাটফর্ম। টাকার হিসাব বিডিটিতে, সময় ঢাকার, আর প্রতিটি স্ক্রিন বাংলা ও ইংরেজিতে। বাড়িওয়ালা প্রতিটি ফ্ল্যাটের স্থায়ী রেকর্ড রাখেন, ভাড়াটিয়া সবসময় জানেন কত বাকি আর কত দিয়েছেন।',
    faqTitle: 'প্রশ্ন ও উত্তর',
    guides: 'নির্দেশিকা',
    contactTitle: 'যোগাযোগ করুন',
    previewLabel: 'অ্যাপের ঝলক',
    footer: 'বাংলাদেশের জন্য প্রপার্টি ও ভাড়া ব্যবস্থাপনা',
    rights: 'সর্বস্বত্ব সংরক্ষিত।',
    cmsDown: 'এই মুহূর্তে লাইভ কনটেন্ট পাওয়া যাচ্ছে না।',
    madeFor: 'বাংলাদেশের জন্য তৈরি',
    tenantQ: 'ভাড়াটিয়া?',
    tenantLogin: 'ভাড়াটিয়া হিসেবে লগইন',
    tenantCta: 'ভাড়াটিয়া লগইন',
    noFaq: 'এখনও কোনো প্রশ্ন প্রকাশ হয়নি।',
    help: 'আমরা সাহায্য করতে প্রস্তুত।',
  },
};

const FEATURES: Array<{ icon: IconName; en: [string, string]; bn: [string, string] }> = [
  { icon: 'home', en: ['Permanent HomeID', 'Every unit keeps one ID across tenant turnover, so history never gets lost.'], bn: ['স্থায়ী HomeID', 'ভাড়াটিয়া বদলালেও প্রতিটি ইউনিটের আইডি একই থাকে।'] },
  { icon: 'receipt', en: ['Monthly BDT invoices', 'Rent, a fixed service charge, arrears and late fees on separate lines.'], bn: ['মাসিক ইনভয়েস', 'ভাড়া, সার্ভিস চার্জ, বকেয়া ও লেট ফি আলাদা লাইনে।'] },
  { icon: 'phone-portrait-outline', en: ['bKash, Nagad, Rocket, card', 'Online checkout or payment proof, with a receipt for every taka.'], bn: ['বিকাশ, নগদ, রকেট, কার্ড', 'অনলাইনে বা প্রমাণ দিয়ে পরিশোধ, প্রতিটি টাকার রসিদ।'] },
  { icon: 'calendar-clock', en: ['Promise-to-Pay plans', 'Tenants propose dates, homeowners approve, reminders pause.'], bn: ['কিস্তি পরিকল্পনা', 'ভাড়াটিয়া তারিখ প্রস্তাব করেন, বাড়িওয়ালা অনুমোদন দেন।'] },
  { icon: 'users', en: ['Roommates & invites', 'Several tenants per flat, each with their own sign-in.'], bn: ['রুমমেট ও আমন্ত্রণ', 'এক ফ্ল্যাটে একাধিক ভাড়াটিয়া, প্রত্যেকের নিজস্ব লগইন।'] },
  { icon: 'messages', en: ['Reminders in Bangla or English', 'SMS, WhatsApp and email reminders with a one-tap pay link.'], bn: ['বাংলা বা ইংরেজিতে রিমাইন্ডার', 'এসএমএস, হোয়াটসঅ্যাপ ও ইমেইলে পরিশোধের লিংক সহ।'] },
];

function bodyText(body: Record<string, unknown> | null | undefined, key: string): string | null {
  const v = body?.[key];
  return typeof v === 'string' && v.trim() ? v : null;
}

export default function PublicHome() {
  const { user, booting } = useSession();
  const { isPhone, isDesktop, atLeastTablet } = useBreakpoint();
  const [lang, setLang] = useState<Lang>('EN');
  const [menuOpen, setMenuOpen] = useState(false);
  const [heroImage, setHeroImage] = useState<string | null>(null);
  const scrollRef = useRef<{ scrollTo: (o: { y: number; animated?: boolean }) => void } | null>(null);
  const offsets = useRef<Partial<Record<SectionKey, number>>>({});
  const cms = useApi(() => api.get<{ sections: CmsSection[] }>(`/public/cms?lang=${lang}`), [lang]);
  const t = COPY[lang];

  const sections = cms.data?.sections || [];
  const hero = sections.find((x) => x.sectionType === 'HERO');
  const faqs = sections.filter((x) => x.sectionType === 'FAQ');
  const contacts = sections.filter((x) => x.sectionType === 'CONTACT');
  const announcements = sections.filter((x) => x.sectionType === 'ANNOUNCEMENT');
  const pages = sections.filter((x) => x.sectionType === 'PAGE');
  const cmsFeatures = sections.filter((x) => x.sectionType === 'FEATURE');

  useEffect(() => {
    let alive = true;
    if (hero?.imageUrl) absoluteUrl(hero.imageUrl).then((u) => alive && setHeroImage(u));
    else setHeroImage(null);
    return () => {
      alive = false;
    };
  }, [hero?.imageUrl]);

  if (booting) return <Loading />;
  if (user) return <Redirect href={homePathForRole(user.role)} />;
  if (typeof document !== 'undefined') document.title = 'BashaBari · Your home, managed better';

  const goTo = (key: SectionKey) => {
    setMenuOpen(false);
    scrollRef.current?.scrollTo({ y: Math.max(0, (offsets.current[key] ?? 0) - 12), animated: true });
  };
  const mark = (key: SectionKey) => (e: { nativeEvent: { layout: { y: number } } }) => {
    offsets.current[key] = e.nativeEvent.layout.y;
  };
  const pad = isPhone ? 20 : 40;
  const wrap = { width: '100%' as const, maxWidth: 1180, alignSelf: 'center' as const, paddingHorizontal: pad };

  const featureCards: Array<{ icon: IconName; title: string; text: string }> = cmsFeatures.length
    ? cmsFeatures.map((f, i) => ({ icon: FEATURES[i % FEATURES.length].icon, title: f.title, text: bodyText(f.body, 'text') || bodyText(f.body, 'summary') || '' }))
    : FEATURES.map((f) => ({ icon: f.icon, title: (lang === 'BN' ? f.bn : f.en)[0], text: (lang === 'BN' ? f.bn : f.en)[1] }));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.bg }} edges={['top']}>
      <View style={s.navBar}>
        <View style={[wrap, s.navInner]}>
          <Pressable accessibilityRole="link" accessibilityLabel="BashaBari home" onPress={() => goTo('home')}>
            <Brand size={isPhone ? 30 : 34} />
          </Pressable>
          {isDesktop ? (
            <View style={[s.row, { gap: 4 }]} accessibilityRole="menubar">
              {(Object.keys(t.nav) as SectionKey[]).map((k) => (
                <NavLink key={k} label={t.nav[k]} onPress={() => goTo(k)} />
              ))}
            </View>
          ) : null}
          <View style={[s.row, { gap: 8 }]}>
            <LangSwitch lang={lang} onChange={setLang} />
            {atLeastTablet ? (
              <>
                <Button small variant="ghost" label={t.login} onPress={() => router.push('/login')} />
                <Button small label={t.getStarted} onPress={() => router.push('/login?mode=register')} />
              </>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel="Menu" onPress={() => setMenuOpen((v) => !v)} style={s.menuBtn}>
                <Icon name={menuOpen ? 'close' : 'menu'} size={20} color={palette.ink} />
              </Pressable>
            )}
          </View>
        </View>
        {menuOpen && !isDesktop ? (
          <FadeIn distance={6} duration={180}>
            <View style={[wrap, { paddingBottom: 14, gap: 2 }]}>
              {(Object.keys(t.nav) as SectionKey[]).map((k) => (
                <Pressable key={k} accessibilityRole="link" onPress={() => goTo(k)} style={s.mobileLink}>
                  <Text style={s.mobileLinkText}>{t.nav[k]}</Text>
                </Pressable>
              ))}
              <View style={[s.row, { gap: 8, marginTop: 8 }]}>
                <Button label={t.login} variant="outline" style={{ flex: 1 }} onPress={() => router.push('/login')} />
                <Button label={t.getStarted} style={{ flex: 1 }} onPress={() => router.push('/login?mode=register')} />
              </View>
            </View>
          </FadeIn>
        ) : null}
      </View>

      <ScrollView ref={scrollRef as never} style={{ flex: 1 }}>
        <View onLayout={mark('home')} style={{ overflow: 'hidden' }}>
          <LinearGradient colors={[palette.surface, palette.mintSoft]} style={StyleSheet.absoluteFill} />
          <View style={[wrap, isDesktop ? { flexDirection: 'row', alignItems: 'center', gap: 56, paddingVertical: 72 } : { gap: 36, paddingVertical: 40 }]}>
            <FadeIn style={{ flex: isDesktop ? 1.05 : undefined, gap: 20 }}>
              <View style={s.pill}>
                <Icon name="sparkles" size={14} color={palette.primary} />
                <Text style={s.pillText}>{t.madeFor}</Text>
              </View>
              <Text style={[s.h1, isPhone && { fontSize: 36, lineHeight: 42 }]} accessibilityRole="header">
                {t.heading}
              </Text>
              <Text style={s.lead}>{hero?.title || t.lead}</Text>
              <Text style={s.sub}>{bodyText(hero?.body, 'subtitle') || t.sub}</Text>
              <View style={[s.row, { gap: 12, flexWrap: 'wrap', marginTop: 4 }]}>
                <Button label={t.getStarted} iconRight="arrow-right" onPress={() => router.push('/login?mode=register')} style={isPhone ? { flex: 1 } : undefined} />
                <Button label={t.explore} variant="outline" onPress={() => goTo('features')} style={isPhone ? { flex: 1 } : undefined} />
              </View>
              <View style={[s.row, { gap: 16, flexWrap: 'wrap' }]}>
                {t.trust.map((x) => (
                  <View key={x} style={[s.row, { gap: 6 }]}>
                    <Icon name="check-circle" size={15} color={palette.primary} />
                    <Text style={s.trust}>{x}</Text>
                  </View>
                ))}
              </View>
              <View style={[s.row, { gap: 8, flexWrap: 'wrap' }]}>
                <Text style={s.trust}>{t.tenantQ}</Text>
                <Pressable accessibilityRole="link" onPress={() => router.push('/login?role=TENANT')}>
                  <Text style={[s.trust, { color: palette.primary, ...font('600') }]}>{t.tenantLogin} →</Text>
                </Pressable>
              </View>
            </FadeIn>
            <FadeIn delay={120} style={{ flex: isDesktop ? 1 : undefined }}>
              <DashboardPreview label={t.previewLabel} lang={lang} compact={isPhone} />
            </FadeIn>
          </View>
        </View>

        {cms.error ? (
          <View style={[wrap, { paddingTop: 20 }]}>
            <Banner tone="warning" text={`${t.cmsDown} ${cms.error}`} />
          </View>
        ) : null}

        {announcements.length ? (
          <View style={[wrap, { paddingTop: 28, gap: 10 }]}>
            {announcements.map((a) => (
              <View key={a.id} style={s.announce}>
                <IconTile icon="bell" size={34} tone="info" />
                <View style={{ flex: 1 }}>
                  <Text style={s.announceTitle}>{a.title}</Text>
                  {bodyText(a.body, 'summary') || bodyText(a.body, 'text') ? <Text style={s.muted}>{bodyText(a.body, 'summary') || bodyText(a.body, 'text')}</Text> : null}
                </View>
              </View>
            ))}
          </View>
        ) : null}

        <View onLayout={mark('features')} style={[wrap, s.section]}>
          <SectionHead title={t.featuresTitle} sub={t.featuresSub} />
          <View style={s.grid}>
            {featureCards.map((f, i) => (
              <View key={`${f.title}-${i}`} style={{ width: isDesktop ? '33.333%' : atLeastTablet ? '50%' : '100%', padding: 8 }}>
                <FadeIn delay={i * 50}>
                  <HoverCard>
                    <IconTile icon={f.icon} size={44} />
                    <Text style={s.cardTitle}>{f.title}</Text>
                    <Text style={s.muted}>{f.text}</Text>
                  </HoverCard>
                </FadeIn>
              </View>
            ))}
          </View>
        </View>

        <View style={{ backgroundColor: palette.surface, borderTopWidth: 1, borderBottomWidth: 1, borderColor: palette.border }}>
          <View style={[wrap, s.section]}>
            <SectionHead title={t.howTitle} sub={t.howSub} />
            <View style={[s.grid, { marginTop: 8 }]}>
              {t.steps.map((st, i) => (
                <View key={st.title} style={{ width: atLeastTablet ? '33.333%' : '100%', padding: 8 }}>
                  <View style={{ gap: 12 }}>
                    <View style={[s.row, { gap: 12 }]}>
                      <View style={s.stepNum}>
                        <Text style={s.stepNumText}>{i + 1}</Text>
                      </View>
                      {atLeastTablet && i < 2 ? <View style={{ flex: 1, height: 1, backgroundColor: palette.borderStrong }} /> : null}
                    </View>
                    <Text style={s.cardTitle}>{st.title}</Text>
                    <Text style={s.muted}>{st.text}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        </View>

        <View style={[wrap, s.section]}>
          <View style={s.grid}>
            {[
              { title: t.forOwners, icon: 'building' as IconName, items: t.owners, cta: t.getStarted, go: '/login?mode=register' },
              { title: t.forTenants, icon: 'user' as IconName, items: t.tenants, cta: t.tenantCta, go: '/login?role=TENANT' },
            ].map((b, i) => (
              <View key={b.title} style={{ width: atLeastTablet ? '50%' : '100%', padding: 8 }}>
                <View style={[s.benefit, i === 0 && { backgroundColor: palette.primaryDeep, borderColor: palette.primaryDeep }]}>
                  <View style={[s.row, { gap: 12 }]}>
                    <View style={[s.benefitIcon, i === 0 && { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
                      <Icon name={b.icon} size={20} color={i === 0 ? '#fff' : palette.primary} />
                    </View>
                    <Text style={[s.h3, i === 0 && { color: '#fff' }]}>{b.title}</Text>
                  </View>
                  <View style={{ gap: 12 }}>
                    {b.items.map((it) => (
                      <View key={it} style={[s.row, { gap: 10, alignItems: 'flex-start' }]}>
                        <Icon name="check" size={16} color={i === 0 ? '#8FE3C6' : palette.primary} strokeWidth={2.4} style={{ marginTop: 3 }} />
                        <Text style={[s.body, { flex: 1 }, i === 0 && { color: 'rgba(255,255,255,0.88)' }]}>{it}</Text>
                      </View>
                    ))}
                  </View>
                  <Button label={b.cta} variant={i === 0 ? 'light' : 'outline'} iconRight="arrow-right" onPress={() => router.push(b.go as never)} style={{ alignSelf: 'flex-start', marginTop: 4 }} />
                </View>
              </View>
            ))}
          </View>
        </View>

        <View onLayout={mark('about')} style={[wrap, { paddingBottom: 24 }]}>
          <View style={[s.about, isPhone && { padding: 22 }, isDesktop && heroImage ? { flexDirection: 'row', alignItems: 'center', gap: 36 } : null]}>
            {heroImage ? (
              <Image
                source={{ uri: heroImage }}
                style={[{ borderRadius: 16, backgroundColor: palette.mint }, isDesktop ? { width: 420, height: 280 } : { width: '100%', height: 200 }]}
                resizeMode="cover"
                accessibilityLabel={hero?.imageAlt || undefined}
              />
            ) : null}
            <View style={{ gap: 16, flex: isDesktop && heroImage ? 1 : undefined }}>
            <View style={{ gap: 10 }}>
              <Text style={s.h2}>{t.aboutTitle}</Text>
              <Text style={[s.body, { color: palette.muted, fontSize: 15, lineHeight: 24 }]}>{t.aboutText}</Text>
            </View>
            <View style={[s.row, { gap: 10, flexWrap: 'wrap' }]}>
              {['BDT', 'Asia/Dhaka', 'বাংলা · English', 'Web · Android · iOS'].map((x) => (
                <View key={x} style={s.tag}>
                  <Text style={s.tagText}>{x}</Text>
                </View>
              ))}
            </View>
            </View>
          </View>
        </View>

        <View onLayout={mark('faq')} style={[wrap, s.section]}>
          <SectionHead title={t.faqTitle} />
          <View style={{ width: '100%', maxWidth: 820, alignSelf: 'center', gap: 16 }}>
            {faqs.length ? (
              <Accordion items={faqs.map((f) => ({ id: f.id, title: f.title, body: bodyText(f.body, 'answer') || '' }))} />
            ) : (
              <Text style={[s.muted, { textAlign: 'center' }]}>{cms.loading ? '…' : t.noFaq}</Text>
            )}
            {pages.length ? (
              <View style={{ gap: 8 }}>
                <Text style={s.overline}>{t.guides}</Text>
                {pages.map((p) => (
                  <Pressable key={p.id} accessibilityRole="link" onPress={() => router.push(`/p/${encodeURIComponent(p.slug)}?lang=${lang}`)} style={s.guide}>
                    <Icon name="file" size={16} color={palette.primary} />
                    <Text style={[s.body, { flex: 1, color: palette.ink }]}>{p.title}</Text>
                    <Icon name="chevron-forward" size={16} color={palette.faint} />
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        </View>

        <View onLayout={mark('contact')} style={[wrap, { paddingBottom: 56 }]}>
          <LinearGradient colors={gradient.brand as unknown as [string, string, ...string[]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.contact, isPhone && { padding: 24 }]}>
            <View style={{ flex: 1, gap: 8, minWidth: 240 }}>
              <Text style={[s.h2, { color: '#fff' }]}>{t.contactTitle}</Text>
              <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 15, lineHeight: 22, ...font('400') }}>{contacts[0]?.title || t.help}</Text>
            </View>
            <View style={{ gap: 10, minWidth: 240, flexShrink: 1 }}>
              {contacts.flatMap((c) =>
                (['phone', 'email', 'address', 'hours'] as const)
                  .filter((k) => bodyText(c.body, k))
                  .map((k) => (
                    <View key={`${c.id}-${k}`} style={[s.row, { gap: 10 }]}>
                      <Icon name={k === 'phone' ? 'phone' : k === 'email' ? 'mail' : k === 'address' ? 'map-pin' : 'clock'} size={16} color="#fff" />
                      <Text selectable style={{ color: '#fff', fontSize: 14.5, ...font('500'), flexShrink: 1 }}>
                        {bodyText(c.body, k)}
                      </Text>
                    </View>
                  )),
              )}
              <Button label={t.getStarted} variant="light" iconRight="arrow-right" onPress={() => router.push('/login?mode=register')} style={{ alignSelf: 'flex-start', marginTop: 6 }} />
            </View>
          </LinearGradient>
        </View>

        <View style={s.footer}>
          <View style={[wrap, { gap: 24 }]}>
            <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }]}>
              <View style={{ gap: 8, maxWidth: 320 }}>
                <Brand size={30} />
                <Text style={s.muted}>{t.footer}</Text>
              </View>
              <View style={[s.row, { gap: 40, alignItems: 'flex-start', flexWrap: 'wrap' }]}>
                <View style={{ gap: 8 }}>
                  {(Object.keys(t.nav) as SectionKey[]).map((k) => (
                    <Pressable key={k} accessibilityRole="link" onPress={() => goTo(k)}>
                      <Text style={s.footLink}>{t.nav[k]}</Text>
                    </Pressable>
                  ))}
                </View>
                <View style={{ gap: 8 }}>
                  <Pressable accessibilityRole="link" onPress={() => router.push('/login')}>
                    <Text style={s.footLink}>{t.login}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="link" onPress={() => router.push('/login?mode=register')}>
                    <Text style={s.footLink}>{t.getStarted}</Text>
                  </Pressable>
                </View>
              </View>
            </View>
            <View style={{ height: 1, backgroundColor: palette.border }} />
            <Text style={s.small}>
              © {new Date().getFullYear()} BashaBari. {t.rights}
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function SectionHead({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={{ alignItems: 'center', gap: 8, marginBottom: 20, paddingHorizontal: 8 }}>
      <Text style={[s.h2, { textAlign: 'center' }]} accessibilityRole="header">
        {title}
      </Text>
      {sub ? <Text style={[s.muted, { textAlign: 'center', maxWidth: 560, fontSize: 15, lineHeight: 22 }]}>{sub}</Text> : null}
    </View>
  );
}

function NavLink({ label, onPress }: { label: string; onPress: () => void }) {
  const [hover, setHover] = useState(false);
  return (
    <Pressable accessibilityRole="link" onPress={onPress} onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)} style={[s.navLink, hover && { backgroundColor: palette.mintSoft }]}>
      <Text style={[s.navLinkText, hover && { color: palette.primary }]}>{label}</Text>
    </Pressable>
  );
}

function LangSwitch({ lang, onChange }: { lang: Lang; onChange: (l: Lang) => void }) {
  return (
    <View style={s.lang} accessibilityRole="radiogroup" accessibilityLabel="Language">
      {(['EN', 'BN'] as Lang[]).map((l) => (
        <Pressable
          key={l}
          accessibilityRole="radio"
          accessibilityState={{ checked: lang === l }}
          accessibilityLabel={l === 'EN' ? 'English' : 'বাংলা'}
          onPress={() => onChange(l)}
          style={[s.langOpt, lang === l && s.langOptOn]}
        >
          <Text style={[s.langText, lang === l && { color: palette.primaryDeep }]}>{l === 'EN' ? 'EN' : 'বাং'}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function HoverCard({ children }: { children: React.ReactNode }) {
  const [hover, setHover] = useState(false);
  return (
    <Pressable
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      style={[s.featureCard, hover && { borderColor: palette.mintBorder, ...shadow.raised, transform: [{ translateY: -2 }] }]}
    >
      {children}
    </Pressable>
  );
}

/** Illustrative dashboard built from BashaBari components, clearly labelled as a preview. */
function DashboardPreview({ label, lang, compact }: { label: string; lang: Lang; compact: boolean }) {
  const bars = [62, 74, 70, 86, 81, 94];
  const months = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return (
    <View style={s.previewFrame} accessibilityLabel={label}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <View style={[s.row, { gap: 8 }]}>
          <BrandMark size={24} />
          <Text style={[s.small, { color: palette.ink, ...font('600') }]}>{lang === 'BN' ? 'ওভারভিউ' : 'Overview'}</Text>
        </View>
        <View style={s.previewTag}>
          <Text style={s.previewTagText}>{label}</Text>
        </View>
      </View>
      <View style={[s.row, { gap: 10 }]}>
        {[
          { l: lang === 'BN' ? 'আদায়' : 'Collected', v: '৳ 2,84,500', c: palette.primary },
          { l: lang === 'BN' ? 'বকেয়া' : 'Outstanding', v: '৳ 36,000', c: palette.danger },
          ...(compact ? [] : [{ l: lang === 'BN' ? 'ইউনিট' : 'Units', v: '18', c: palette.ink }]),
        ].map((k) => (
          <View key={k.l} style={s.previewKpi}>
            <Text style={s.small}>{k.l}</Text>
            <Text style={{ fontSize: 17, color: k.c, ...font('700') }}>{k.v}</Text>
          </View>
        ))}
      </View>
      <View style={s.previewChart}>
        <Text style={[s.small, { color: palette.ink, ...font('600') }]}>{lang === 'BN' ? 'মাসিক আদায়' : 'Monthly collection'}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, height: 96 }}>
          {bars.map((b, i) => (
            <View key={i} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
              <View style={{ width: '100%', height: b, borderTopLeftRadius: 5, borderTopRightRadius: 5, backgroundColor: i === bars.length - 1 ? palette.primary : palette.mintBorder }} />
              <Text style={[s.small, { fontSize: 10.5 }]}>{months[i]}</Text>
            </View>
          ))}
        </View>
      </View>
      {[
        { n: 'Flat 3B · Arafat H.', st: 'PAID', a: '৳ 18,500' },
        { n: 'Flat 2A · Nusrat J.', st: 'PARTIALLY_PAID', a: '৳ 9,000' },
      ].map((r) => (
        <View key={r.n} style={[s.row, s.previewRow]}>
          <View style={s.previewAvatar}>
            <Icon name="user" size={14} color={palette.primary} />
          </View>
          <Text style={[s.small, { flex: 1, color: palette.ink, ...font('500') }]} numberOfLines={1}>
            {r.n}
          </Text>
          <StatusBadge status={r.st} />
          {compact ? null : <Text style={[s.small, { color: palette.ink, ...font('600'), width: 70, textAlign: 'right' }]}>{r.a}</Text>}
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  navBar: { backgroundColor: 'rgba(255,255,255,0.97)', borderBottomWidth: 1, borderBottomColor: palette.border, zIndex: 10 },
  navInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 66, gap: 12 },
  navLink: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  navLinkText: { fontSize: 14.5, color: palette.body, ...font('500') },
  menuBtn: { width: 40, height: 40, borderRadius: 10, borderWidth: 1, borderColor: palette.border, alignItems: 'center', justifyContent: 'center' },
  mobileLink: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: palette.border },
  mobileLinkText: { fontSize: 16, color: palette.ink, ...font('500') },
  lang: { flexDirection: 'row', padding: 3, borderRadius: 10, backgroundColor: palette.neutralSoft, gap: 2 },
  langOpt: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  langOptOn: { backgroundColor: '#fff', ...shadow.card },
  langText: { fontSize: 12.5, color: palette.muted, ...font('600') },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: palette.mint, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  pillText: { fontSize: 12.5, color: palette.primaryDeep, ...font('600') },
  h1: { fontSize: 54, lineHeight: 60, letterSpacing: -1.8, color: palette.ink, ...font('800') },
  lead: { fontSize: 19, lineHeight: 28, color: palette.ink, ...font('500'), maxWidth: 560 },
  sub: { fontSize: 15.5, lineHeight: 24, color: palette.muted, ...font('400'), maxWidth: 560 },
  trust: { fontSize: 13.5, color: palette.muted, ...font('500') },
  previewFrame: { backgroundColor: palette.surface, borderRadius: 20, borderWidth: 1, borderColor: palette.border, padding: 18, gap: 14, ...shadow.raised },
  previewTag: { backgroundColor: palette.neutralSoft, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  previewTagText: { fontSize: 11, color: palette.muted, ...font('600') },
  previewKpi: { flex: 1, borderWidth: 1, borderColor: palette.border, borderRadius: 12, padding: 12, gap: 2 },
  previewChart: { borderWidth: 1, borderColor: palette.border, borderRadius: 12, padding: 12, gap: 10 },
  previewRow: { gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: palette.border },
  previewAvatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: palette.mint, alignItems: 'center', justifyContent: 'center' },
  announce: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.infoBorder, borderRadius: 14, padding: 14 },
  announceTitle: { fontSize: 15, color: palette.ink, ...font('600') },
  section: { paddingVertical: 64 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -8 },
  featureCard: { backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.lg, padding: 22, gap: 10, minHeight: 180, ...shadow.card },
  cardTitle: { fontSize: 17, lineHeight: 24, color: palette.ink, ...font('600') },
  h2: { fontSize: 30, lineHeight: 38, letterSpacing: -0.8, color: palette.ink, ...font('700') },
  h3: { fontSize: 20, lineHeight: 26, letterSpacing: -0.3, color: palette.ink, ...font('700') },
  body: { fontSize: 14.5, lineHeight: 22, color: palette.body, ...font('400') },
  muted: { fontSize: 14, lineHeight: 21, color: palette.muted, ...font('400') },
  small: { fontSize: 12.5, lineHeight: 18, color: palette.muted, ...font('400') },
  overline: { fontSize: 11.5, letterSpacing: 0.6, textTransform: 'uppercase', color: palette.muted, ...font('600') },
  stepNum: { width: 40, height: 40, borderRadius: 12, backgroundColor: palette.mint, alignItems: 'center', justifyContent: 'center' },
  stepNumText: { fontSize: 16, color: palette.primaryDeep, ...font('700') },
  benefit: { backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 20, padding: 26, gap: 20, minHeight: 360, ...shadow.card },
  benefitIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: palette.mint, alignItems: 'center', justifyContent: 'center' },
  about: { backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 20, padding: 36, gap: 20, ...shadow.card },
  tag: { borderWidth: 1, borderColor: palette.mintBorder, backgroundColor: palette.mintSoft, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  tagText: { fontSize: 13, color: palette.primaryDeep, ...font('600') },
  guide: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 12, padding: 14 },
  contact: { borderRadius: 22, padding: 40, flexDirection: 'row', flexWrap: 'wrap', gap: 28, justifyContent: 'space-between' },
  footer: { backgroundColor: palette.surface, borderTopWidth: 1, borderTopColor: palette.border, paddingVertical: 36 },
  footLink: { fontSize: 14, color: palette.body, ...font('500') },
});
