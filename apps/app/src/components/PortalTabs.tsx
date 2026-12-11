import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Slot, router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '@/lib/session';
import { Icon, type IconName } from './Icon';
import { BrandMark, Wordmark } from './Brand';
import { font, gradient, palette, shadow, useBreakpoint } from './theme';
import { useReducedMotion } from './motion';
import { SlidingPill } from './fx';
import { IconButton, useConfirm } from './ui';

export interface PortalTab {
  name: string;
  title: string;
  icon: IconName;
  /** Raised round button in the middle of the phone bottom bar. */
  featured?: boolean;
  /** One line under the title on the More page and in tooltips. */
  description?: string;
}

const useNative = Platform.OS !== 'web';

/**
 * Shell for the homeowner, tenant and admin portals.
 * Desktop: fixed sidebar (collapsible) + top bar. Tablet: icon rail that expands. Phone: floating
 * bottom navigation with a raised centre action, and pages under "More" get a back button.
 */
export function PortalTabs({
  portal,
  basePath,
  tabs,
  more = [],
}: {
  portal: string;
  basePath: string;
  tabs: PortalTab[];
  more?: PortalTab[];
}) {
  const { isPhone, isTablet } = useBreakpoint();
  const [collapsed, setCollapsed] = useState<boolean | null>(null);
  const isCollapsed = collapsed ?? isTablet;
  const all = [...tabs, ...more];

  return (
    <Tabs
      tabBar={(props) => {
        const current = props.state.routes[props.state.index]?.name;
        const go = (name: string) => {
          const route = props.state.routes.find((r) => r.name === name);
          if (route) props.navigateToTab(route.key);
        };
        return isPhone ? (
          <BottomNav tabs={tabs} more={more} current={current} go={go} />
        ) : (
          <Sidebar
            portal={portal}
            tabs={tabs.filter((t) => t.name !== 'more')}
            more={more}
            current={current}
            go={go}
            collapsed={isCollapsed}
            onToggle={() => setCollapsed(!isCollapsed)}
          />
        );
      }}
      screenOptions={({ route }) => {
        const item = all.find((t) => t.name === route.name);
        const isMoreChild = more.some((m) => m.name === route.name);
        return {
          tabBarPosition: isPhone ? 'bottom' : 'left',
          animation: 'shift',
          sceneStyle: { backgroundColor: palette.bg },
          header: () => (
            <TopBar
              portal={portal}
              title={item?.title || ''}
              parent={isMoreChild ? 'More' : undefined}
              onBack={isMoreChild && isPhone ? () => router.navigate(`${basePath}/more` as never) : undefined}
            />
          ),
        };
      }}
    >
      {all.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{ title: t.title }} />
      ))}
    </Tabs>
  );
}

/** Kept for layouts: renders the tab group only (detail pages now live inside the tabs). */
export function PortalStack(_: { screens?: Array<{ name: string; title: string }> }) {
  return <Slot />;
}

/* ---------------- Top bar ---------------- */

function TopBar({ portal, title, parent, onBack }: { portal: string; title: string; parent?: string; onBack?: () => void }) {
  const { user, signOut } = useSession();
  const { isPhone } = useBreakpoint();
  const insets = useSafeAreaInsets();
  const confirm = useConfirm();
  useEffect(() => {
    if (typeof document !== 'undefined' && title) document.title = `${title} · ${portal} · BashaBari`;
  }, [title, portal]);
  const initials = (user?.fullName || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

  const doSignOut = async () => {
    const ok = await confirm({ title: 'Sign out?', message: 'You will need your email and password to sign in again.', confirmLabel: 'Sign out' });
    if (!ok) return;
    await signOut();
    router.replace('/');
  };

  return (
    <View style={[s.topbar, { paddingTop: insets.top + (isPhone ? 8 : 14) }, isPhone && { paddingHorizontal: 14 }]}>
      {onBack ? <IconButton icon="chevron-back" label="Back to More" onPress={onBack} size={36} /> : null}
      {isPhone && !onBack ? <BrandMark size={30} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        {!isPhone ? (
          <View style={[s.row, { gap: 4 }]}>
            <Text style={s.crumb}>{portal}</Text>
            {parent ? (
              <>
                <Icon name="chevron-forward" size={12} color={palette.faint} />
                <Text style={s.crumb}>{parent}</Text>
              </>
            ) : null}
            <Icon name="chevron-forward" size={12} color={palette.faint} />
            <Text style={[s.crumb, { color: palette.body }]}>{title}</Text>
          </View>
        ) : null}
        <Text style={[s.topTitle, isPhone && { fontSize: 19 }]} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
      </View>
      {isPhone ? (
        <IconButton icon="log-out-outline" label="Sign out" onPress={doSignOut} size={36} />
      ) : (
        <View style={[s.row, { gap: 10 }]}>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={s.userName} numberOfLines={1}>
              {user?.fullName}
            </Text>
            <Text style={s.userMeta} numberOfLines={1}>
              {user?.email || user?.phoneNormalized || portal}
            </Text>
          </View>
          <View style={s.avatar} accessibilityLabel={`Signed in as ${user?.fullName || ''}`}>
            <Text style={s.avatarText}>{initials}</Text>
          </View>
          <IconButton icon="log-out-outline" label="Sign out" onPress={doSignOut} size={38} />
        </View>
      )}
    </View>
  );
}

/* ---------------- Sidebar (tablet / desktop) ---------------- */

function Sidebar({
  portal,
  tabs,
  more,
  current,
  go,
  collapsed,
  onToggle,
}: {
  portal: string;
  tabs: PortalTab[];
  more: PortalTab[];
  current: string;
  go: (name: string) => void;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.sidebar, { width: collapsed ? 76 : 252, paddingTop: insets.top + 16 }]} accessibilityRole="menu">
      <View style={[s.row, { paddingHorizontal: collapsed ? 0 : 8, justifyContent: collapsed ? 'center' : 'flex-start', gap: 10, marginBottom: 6 }]}>
        <BrandMark size={34} />
        {collapsed ? null : (
          <View style={{ flex: 1 }}>
            <Wordmark size={18} />
            <Text style={s.portalText}>{portal} portal</Text>
          </View>
        )}
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 2, paddingVertical: 12 }} showsVerticalScrollIndicator={false}>
        {collapsed ? null : <Text style={s.navGroup}>Main</Text>}
        {tabs.map((t) => (
          <NavLink key={t.name} item={t} active={current === t.name} onPress={() => go(t.name)} collapsed={collapsed} />
        ))}
        {more.length ? (
          <>
            {collapsed ? <View style={s.navSep} /> : <Text style={[s.navGroup, { marginTop: 14 }]}>Manage</Text>}
            {more.map((t) => (
              <NavLink key={t.name} item={t} active={current === t.name} onPress={() => go(t.name)} collapsed={collapsed} />
            ))}
          </>
        ) : null}
      </ScrollView>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        onPress={onToggle}
        style={[s.collapse, collapsed && { justifyContent: 'center' }]}
      >
        <Icon name={collapsed ? 'panel-open' : 'panel-close'} size={18} color={palette.muted} />
        {collapsed ? null : <Text style={s.collapseText}>Collapse</Text>}
      </Pressable>
    </View>
  );
}

function NavLink({ item, active, onPress, collapsed }: { item: PortalTab; active: boolean; onPress: () => void; collapsed: boolean }) {
  const [hover, setHover] = useState(false);
  return (
    <View>
      <Pressable
        accessibilityRole="menuitem"
        accessibilityLabel={item.title}
        accessibilityState={{ selected: active }}
        onPress={onPress}
        onHoverIn={() => setHover(true)}
        onHoverOut={() => setHover(false)}
        style={[
          s.navItem,
          collapsed && { justifyContent: 'center', paddingHorizontal: 0 },
          hover && !active && { backgroundColor: palette.surfaceAlt },
          active && s.navItemActive,
        ]}
      >
        {active ? (
          <LinearGradient colors={['#FB923C', '#EA580C']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 14 }]} />
        ) : null}
        <View style={{ position: 'relative', zIndex: 1 }}>
          <Icon name={item.icon} size={19} color={active ? '#ffffff' : palette.muted} strokeWidth={active ? 2.3 : 1.9} />
        </View>
        {collapsed ? null : (
          <Text style={[s.navText, active && s.navTextActive, { position: 'relative', zIndex: 1 }]} numberOfLines={1}>
            {item.title}
          </Text>
        )}
      </Pressable>
      {collapsed && hover ? (
        <View style={s.railTip} pointerEvents="none">
          <Text style={s.railTipText}>{item.title}</Text>
        </View>
      ) : null}
    </View>
  );
}

/* ---------------- Bottom navigation (phone) ---------------- */

/** Dark floating bar; an orange gradient pill slides to the selected tab with a springy bounce. */
function BottomNav({ tabs, more, current, go }: { tabs: PortalTab[]; more: PortalTab[]; current: string; go: (name: string) => void }) {
  const insets = useSafeAreaInsets();
  const [w, setW] = useState(0);
  const activeName = more.some((m) => m.name === current) ? 'more' : current;
  const index = tabs.findIndex((t) => t.name === activeName);
  return (
    <View style={[s.bottomWrap, { paddingBottom: Math.max(insets.bottom, 10) }]} pointerEvents="box-none">
      <View style={s.bottomBar} accessibilityRole="tablist" onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        <SlidingPill index={index} count={tabs.length} width={w} inset={6} variant="orange" />
        {tabs.map((t) => (
          <BottomItem key={t.name} item={t} focused={activeName === t.name} onPress={() => go(t.name)} />
        ))}
      </View>
    </View>
  );
}

function BottomItem({ item, focused, onPress }: { item: PortalTab; focused: boolean; onPress: () => void }) {
  const reduced = useReducedMotion();
  const jiggle = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(focused ? 1 : 0)).current;
  const first = useRef(true);
  useEffect(() => {
    if (reduced) {
      lift.setValue(focused ? 1 : 0);
      return;
    }
    Animated.spring(lift, { toValue: focused ? 1 : 0, useNativeDriver: useNative, speed: 16, bounciness: 10 }).start();
    if (focused && !first.current) {
      jiggle.setValue(0);
      Animated.timing(jiggle, { toValue: 1, duration: 520, useNativeDriver: useNative }).start();
    }
    first.current = false;
  }, [focused, reduced, lift, jiggle]);
  const color = focused ? '#ffffff' : '#A8A29E';
  return (
    <Pressable accessibilityRole="tab" accessibilityLabel={item.title} accessibilityState={{ selected: focused }} onPress={onPress} style={s.bottomItem}>
      <Animated.View
        style={{
          transform: [
            { translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -1] }) },
            { scale: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) },
            { rotate: jiggle.interpolate({ inputRange: [0, 0.2, 0.4, 0.6, 0.8, 1], outputRange: ['0deg', '-14deg', '12deg', '-8deg', '4deg', '0deg'] }) },
          ],
        }}
      >
        <Icon name={item.icon} size={21} color={color} strokeWidth={focused ? 2.3 : 2} />
      </Animated.View>
      <Text style={[s.bottomLabel, { color }]} numberOfLines={1}>
        {item.title}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  topbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 28,
    paddingBottom: 12,
    backgroundColor: 'rgba(251,250,248,0.92)',
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  crumb: { fontSize: 12, color: palette.muted, ...font('500') },
  topTitle: { fontSize: 22, lineHeight: 28, letterSpacing: -0.4, color: palette.ink, ...font('700') },
  userName: { fontSize: 13.5, color: palette.ink, ...font('600'), maxWidth: 200 },
  userMeta: { fontSize: 12, color: palette.muted, ...font('400'), maxWidth: 200 },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: palette.mint, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: palette.mintBorder },
  avatarText: { color: palette.primaryDeep, fontSize: 14, ...font('700') },
  sidebar: { backgroundColor: palette.surface, borderRightWidth: 1, borderRightColor: palette.border, paddingHorizontal: 12, paddingBottom: 16, height: '100%' },
  brandText: { fontSize: 18, letterSpacing: -0.4, color: palette.ink, ...font('800') },
  portalText: { fontSize: 11.5, color: palette.muted, ...font('500') },
  navGroup: { fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', color: palette.faint, ...font('600'), paddingHorizontal: 12, marginBottom: 4 },
  navSep: { height: 1, backgroundColor: palette.border, marginVertical: 10, marginHorizontal: 12 },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 44, paddingHorizontal: 12, borderRadius: 14, overflow: 'hidden' },
  navItemActive: { ...shadow.primary },
  navAccent: { position: 'absolute', left: -12, top: 9, bottom: 9, width: 3, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: palette.primary },
  navText: { fontSize: 14, color: palette.body, ...font('500'), flex: 1 },
  navTextActive: { color: '#ffffff', ...font('700') },
  railTip: { position: 'absolute', left: 58, top: 8, backgroundColor: palette.ink, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 5, zIndex: 50 },
  railTipText: { color: '#fff', fontSize: 12, ...font('500') },
  collapse: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 40, paddingHorizontal: 12, borderRadius: 10, borderTopWidth: 0 },
  collapseText: { fontSize: 13, color: palette.muted, ...font('500') },
  bottomWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 12 },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 66,
    paddingHorizontal: 6,
    borderRadius: 24,
    backgroundColor: palette.night,
    ...shadow.raised,
  },
  bottomItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, height: '100%' },
  bottomLabel: { fontSize: 10.5, color: '#A8A29E', ...font('700') },
});
