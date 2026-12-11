import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Brand } from './Brand';
import { Icon, type IconName } from './Icon';
import { FadeIn } from './motion';
import { font, gradient, palette, radius, shadow, useBreakpoint } from './theme';

const POINTS: Array<{ icon: IconName; title: string; text: string }> = [
  { icon: 'home', title: 'Permanent HomeID', text: 'Every flat keeps one ID across tenants.' },
  { icon: 'wallet', title: 'bKash, Nagad, Rocket & card', text: 'Instant receipts for every taka paid.' },
  { icon: 'shield', title: 'Private and secure', text: 'Hashed passwords, signed sessions, audit logs.' },
];

/**
 * Frame for sign-in, registration, verification, invitation and payment pages.
 * Desktop: brand panel on the left, form on the right. Phone: compact brand bar above the form.
 */
export function AuthLayout({
  title,
  subtitle,
  icon,
  children,
  wide,
  aside,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  children: React.ReactNode;
  wide?: boolean;
  /** Replaces the default selling points on the brand panel. */
  aside?: React.ReactNode;
}) {
  const { isDesktop, isPhone } = useBreakpoint();
  const form = (
    <View style={{ width: '100%', maxWidth: wide ? 640 : 460, alignSelf: 'center', gap: 18 }}>
      <FadeIn distance={10} duration={320}>
        <View style={{ gap: 6 }}>
          {icon ? (
            <View style={s.iconBubble}>
              <Icon name={icon} size={22} color={palette.primary} />
            </View>
          ) : null}
          <Text style={[s.title, isPhone && { fontSize: 25, lineHeight: 32 }]} accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
        </View>
      </FadeIn>
      <FadeIn delay={80} distance={10} duration={320}>
        <View style={{ gap: 14 }}>{children}</View>
      </FadeIn>
    </View>
  );

  if (isDesktop) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: palette.bg }}>
        <LinearGradient colors={gradient.brand as unknown as [string, string, ...string[]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.panel}>
          <View style={s.ring} pointerEvents="none" />
          <Pressable accessibilityRole="link" accessibilityLabel="BashaBari home" onPress={() => router.replace('/')}>
            <Brand inverted size={38} subtitle="Property & rent management" />
          </Pressable>
          <View style={{ gap: 26 }}>
            <Text style={s.panelTitle}>Your home,{'\n'}managed better.</Text>
            {aside || (
              <View style={{ gap: 18 }}>
                {POINTS.map((p) => (
                  <View key={p.title} style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
                    <View style={s.panelIcon}>
                      <Icon name={p.icon} size={18} color="#fff" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.panelPointTitle}>{p.title}</Text>
                      <Text style={s.panelPointText}>{p.text}</Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>
          <Text style={s.panelFoot}>Made for homeowners and tenants in Bangladesh · BDT · Asia/Dhaka</Text>
        </LinearGradient>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 48 }} keyboardShouldPersistTaps="handled">
          {form}
        </ScrollView>
      </View>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.bg }} edges={['top']}>
      <View style={s.phoneBar}>
        <Pressable accessibilityRole="link" accessibilityLabel="BashaBari home" onPress={() => router.replace('/')}>
          <Brand size={30} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 20, paddingTop: 12, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        <View style={isPhone ? undefined : [s.tabletCard]}>{form}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** White surface for a form inside AuthLayout. */
export function AuthCard({ children }: { children: React.ReactNode }) {
  return <View style={s.card}>{children}</View>;
}

const s = StyleSheet.create({
  panel: { width: '42%', maxWidth: 620, padding: 48, justifyContent: 'space-between', overflow: 'hidden' },
  ring: { position: 'absolute', width: 520, height: 520, borderRadius: 260, borderWidth: 70, borderColor: 'rgba(255,255,255,0.05)', bottom: -220, right: -200 },
  panelTitle: { fontSize: 40, lineHeight: 48, letterSpacing: -1.2, color: '#fff', ...font('800') },
  panelIcon: { width: 38, height: 38, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  panelPointTitle: { color: '#fff', fontSize: 15, ...font('600') },
  panelPointText: { color: 'rgba(255,255,255,0.8)', fontSize: 13.5, lineHeight: 20, ...font('400') },
  panelFoot: { color: 'rgba(255,255,255,0.7)', fontSize: 12.5, ...font('400') },
  title: { fontSize: 30, lineHeight: 38, letterSpacing: -0.7, color: palette.ink, ...font('700') },
  subtitle: { fontSize: 15, lineHeight: 22, color: palette.muted, ...font('400') },
  iconBubble: { width: 46, height: 46, borderRadius: 14, backgroundColor: palette.mint, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  phoneBar: { paddingHorizontal: 20, paddingVertical: 12 },
  tabletCard: { paddingTop: 24 },
  card: { backgroundColor: palette.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, padding: 22, gap: 14, ...shadow.card },
});
