import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Platform, Pressable, StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Icon, type IconName } from './Icon';
import { useReducedMotion } from './motion';
import { accentFor, font, palette } from './theme';

/**
 * Sunset bento effects: glossy gradient icon tiles with jelly bounce, ripple and icon-specific motion,
 * pulsing badges, a sliding pill, swipe-to-act rows, a success check with confetti and a ringing bell.
 * Everything falls back to a still state when reduce motion is on (OS setting or the in-app toggle).
 */

const useNative = Platform.OS !== 'web';
const isWeb = Platform.OS === 'web';

/** web-only data-* attributes (react-native-web maps `dataSet`); used by the hover tilt and shine CSS. */
const data = (v: Record<string, string>) => (isWeb ? ({ dataSet: v } as object) : {});

type Motion = 'ring' | 'hop' | 'spin' | 'none';
function motionFor(icon: string): Motion {
  if (/bell|notif|megaphone|announce|mega/.test(icon)) return 'ring';
  if (/wallet|card|cash|chat|messages|whatsapp|receipt/.test(icon)) return 'hop';
  if (/wrench|construct|settings|refresh|tool/.test(icon)) return 'spin';
  return 'none';
}

export function PulseBadge({ count, style }: { count: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const s = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduced || !count) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(1400),
        Animated.timing(s, { toValue: 1.3, duration: 160, useNativeDriver: useNative }),
        Animated.spring(s, { toValue: 1, useNativeDriver: useNative, speed: 14, bounciness: 12 }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, count, s]);
  if (!count) return null;
  return (
    <Animated.View style={[fx.badge, { transform: [{ scale: s }] }, style]} accessibilityLabel={`${count} new`}>
      <Text style={fx.badgeText}>{count > 99 ? '99+' : count}</Text>
    </Animated.View>
  );
}

/**
 * Colourful gradient tile with a white line icon and a glossy highlight. Tap: jelly bounce, ripple and
 * the icon's own motion (bell rings, wallet hops, wrench spins). Web: 3D tilt and shine sweep on hover.
 */
export function GlossyIcon({
  icon,
  size = 52,
  accent,
  badge,
  onPress,
  accessibilityLabel,
  pop,
}: {
  icon: IconName;
  size?: number;
  accent?: string | number;
  badge?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
  /** Plays the tap animation once when this value changes (used to animate on the parent's press). */
  pop?: number;
}) {
  const reduced = useReducedMotion();
  const [c, d] = accentFor(accent ?? icon);
  const sx = useRef(new Animated.Value(1)).current;
  const sy = useRef(new Animated.Value(1)).current;
  const m = useRef(new Animated.Value(0)).current;
  const rip = useRef(new Animated.Value(0)).current;
  const [ripAt, setRipAt] = useState({ x: size / 2, y: size / 2 });
  const kind = motionFor(icon);
  const r = Math.round(size * 0.35);

  const play = (e?: GestureResponderEvent) => {
    if (reduced) return;
    if (e?.nativeEvent && typeof e.nativeEvent.locationX === 'number') setRipAt({ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY });
    sx.setValue(1);
    sy.setValue(1);
    m.setValue(0);
    rip.setValue(0);
    const t = (v: Animated.Value, to: number, ms: number) => Animated.timing(v, { toValue: to, duration: ms, easing: Easing.out(Easing.quad), useNativeDriver: useNative });
    Animated.parallel([
      Animated.sequence([t(sx, 0.82, 110), t(sx, 1.12, 130), t(sx, 0.96, 120), t(sx, 1, 120)]),
      Animated.sequence([t(sy, 0.9, 110), t(sy, 0.94, 130), t(sy, 1.05, 120), t(sy, 1, 120)]),
      Animated.timing(m, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: useNative }),
      Animated.timing(rip, { toValue: 1, duration: 600, easing: Easing.out(Easing.quad), useNativeDriver: useNative }),
    ]).start();
  };

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (pop !== undefined) play();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pop]);

  const iconMotion =
    kind === 'ring'
      ? [{ rotate: m.interpolate({ inputRange: [0, 0.2, 0.4, 0.6, 0.8, 1], outputRange: ['0deg', '18deg', '-16deg', '10deg', '-6deg', '0deg'] }) }]
      : kind === 'hop'
        ? [{ translateY: m.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, -6, 0] }) }, { scale: m.interpolate({ inputRange: [0, 0.4, 1], outputRange: [1, 1.1, 1] }) }]
        : kind === 'spin'
          ? [{ rotate: m.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }]
          : [{ scale: m.interpolate({ inputRange: [0, 0.4, 1], outputRange: [1, 0.85, 1] }) }];

  const tile = (
    <Animated.View style={{ width: size, height: size, transform: [{ scaleX: sx }, { scaleY: sy }] }}>
      <View {...data({ fx: 'tile' })} style={[fx.tileShadow, { borderRadius: r, width: size, height: size }, isWeb && ({ boxShadow: `0 10px 18px -8px ${d}` } as ViewStyle)]}>
        <LinearGradient colors={[c, d]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: r }]} />
        <LinearGradient
          colors={['rgba(255,255,255,0.5)', 'rgba(255,255,255,0)']}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.6, y: 0.55 }}
          style={[StyleSheet.absoluteFill, { borderRadius: r }]}
          pointerEvents="none"
        />
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: ripAt.x - 15,
            top: ripAt.y - 15,
            width: 30,
            height: 30,
            borderRadius: 15,
            backgroundColor: 'rgba(255,255,255,0.6)',
            opacity: rip.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 1, 0] }),
            transform: [{ scale: rip.interpolate({ inputRange: [0, 1], outputRange: [0, 4] }) }],
          }}
        />
        <Animated.View style={{ transform: iconMotion }}>
          <Icon name={icon} size={Math.round(size * 0.46)} color="#ffffff" strokeWidth={2} />
        </Animated.View>
      </View>
      {badge ? <PulseBadge count={badge} /> : null}
    </Animated.View>
  );

  if (!onPress) return tile;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={(e) => {
        play(e);
        onPress();
      }}
    >
      {tile}
    </Pressable>
  );
}

/**
 * Segmented control background: a white (or orange) pill that slides with a springy bounce to `index`.
 * Render it absolutely inside a row of equal-width items.
 */
export function SlidingPill({
  index,
  count,
  width,
  inset = 4,
  variant = 'light',
  style,
}: {
  index: number;
  count: number;
  width: number;
  inset?: number;
  variant?: 'light' | 'orange';
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const x = useRef(new Animated.Value(0)).current;
  const slot = count > 0 && width > 0 ? (width - inset * 2) / count : 0;
  const ready = useRef(false);
  useEffect(() => {
    if (!slot) return;
    const to = index * slot;
    if (reduced || !ready.current) {
      x.setValue(to);
      ready.current = true;
      return;
    }
    Animated.spring(x, { toValue: to, useNativeDriver: useNative, speed: 12, bounciness: 9 }).start();
  }, [index, slot, reduced, x]);
  if (!slot || index < 0) return null;
  const body =
    variant === 'orange' ? (
      <LinearGradient colors={['#FB923C', '#EA580C']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 17 }]} />
    ) : null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        variant === 'orange' ? fx.pillOrange : fx.pillLight,
        { position: 'absolute', top: inset, bottom: inset, left: inset, width: slot, transform: [{ translateX: x }] },
        style,
      ]}
    >
      {body}
    </Animated.View>
  );
}

/**
 * Row that can be swiped right to reveal an action ("Mark collected"). Past the threshold it calls
 * `onAction` and springs back; the action itself still asks for confirmation where the screen does.
 * A tap still works as a normal press, and the action is also offered as a button for mouse and keyboard users.
 */
export function SwipeRow({
  children,
  actionLabel,
  actionIcon = 'check',
  onAction,
  disabled,
}: {
  children: React.ReactNode;
  actionLabel: string;
  actionIcon?: IconName;
  onAction: () => void;
  disabled?: boolean;
}) {
  const x = useRef(new Animated.Value(0)).current;
  const width = useRef(320);
  const reduced = useReducedMotion();
  const responder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => !disabled && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderMove: (_e, g) => x.setValue(Math.max(0, Math.min(g.dx, width.current * 0.8))),
      onPanResponderRelease: (_e, g) => {
        const fire = g.dx > width.current * 0.35;
        Animated.spring(x, { toValue: 0, useNativeDriver: useNative, speed: 16, bounciness: reduced ? 0 : 8 }).start();
        if (fire) onAction();
      },
      onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: useNative }).start(),
    }),
  ).current;
  if (disabled) return <>{children}</>;
  return (
    <View style={fx.swipeWrap} onLayout={(e) => (width.current = e.nativeEvent.layout.width)}>
      <View style={fx.swipeBg}>
        <Icon name={actionIcon} size={18} color="#fff" strokeWidth={2.4} />
        <Text style={fx.swipeText}>{actionLabel}</Text>
      </View>
      <Animated.View style={{ transform: [{ translateX: x }], backgroundColor: palette.surface }} {...responder.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}

const CONFETTI = ['#F97316', '#FBBF24', '#EF4444', '#22C55E', '#3B82F6', '#EC4899'];

/** Green tick that pops in and draws, with a burst of confetti around it. Use on payment success. */
export function SuccessBurst({ title, subtitle, tone = 'good' }: { title: string; subtitle?: string; tone?: 'good' | 'info' }) {
  const reduced = useReducedMotion();
  const pop = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const burst = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) return;
    Animated.sequence([
      Animated.spring(pop, { toValue: 1, useNativeDriver: useNative, speed: 10, bounciness: 14 }),
      Animated.timing(burst, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: useNative }),
    ]).start();
  }, [reduced, pop, burst]);
  const bg = tone === 'good' ? palette.success : palette.info;
  return (
    <View style={{ alignItems: 'center', paddingVertical: 18, gap: 10 }} accessibilityRole="summary" accessibilityLabel={title}>
      <View style={{ width: 120, height: 120, alignItems: 'center', justifyContent: 'center' }}>
        {!reduced
          ? Array.from({ length: 18 }, (_, i) => {
              const a = (i / 18) * Math.PI * 2;
              const dist = 60 + (i % 3) * 18;
              return (
                <Animated.View
                  key={i}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    width: 8,
                    height: 12,
                    borderRadius: 2,
                    backgroundColor: CONFETTI[i % CONFETTI.length],
                    opacity: burst.interpolate({ inputRange: [0, 0.05, 0.7, 1], outputRange: [0, 1, 1, 0] }),
                    transform: [
                      { translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(a) * dist] }) },
                      { translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(a) * dist + 20] }) },
                      { rotate: burst.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${360 + i * 20}deg`] }) },
                    ],
                  }}
                />
              );
            })
          : null}
        <Animated.View
          style={[
            { width: 88, height: 88, borderRadius: 44, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' },
            isWeb && ({ boxShadow: `0 14px 30px -10px ${bg}` } as ViewStyle),
            { transform: [{ scale: pop }] },
          ]}
        >
          <Icon name="check" size={46} color="#fff" strokeWidth={3} />
        </Animated.View>
      </View>
      <Text style={fx.burstTitle}>{title}</Text>
      {subtitle ? <Text style={fx.burstSub}>{subtitle}</Text> : null}
    </View>
  );
}

/** Bell icon that shakes whenever `ring` changes (and once on mount when `count` > 0). */
export function RingingBell({ count = 0, ring, color = '#fff', size = 20 }: { count?: number; ring?: unknown; color?: string; size?: number }) {
  const reduced = useReducedMotion();
  const r = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced || (!count && ring === undefined)) return;
    r.setValue(0);
    Animated.timing(r, { toValue: 1, duration: 800, delay: 400, easing: Easing.linear, useNativeDriver: useNative }).start();
  }, [ring, count, reduced, r]);
  return (
    <View>
      <Animated.View
        style={{
          transform: [{ rotate: r.interpolate({ inputRange: [0, 0.15, 0.3, 0.45, 0.6, 0.75, 1], outputRange: ['0deg', '22deg', '-20deg', '14deg', '-10deg', '4deg', '0deg'] }) }],
        }}
      >
        <Icon name="bell" size={size} color={color} />
      </Animated.View>
      {count ? <View style={fx.bellDot} /> : null}
    </View>
  );
}

const fx = StyleSheet.create({
  tileShadow: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  badge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#EF4444',
    borderWidth: 2,
    borderColor: '#FBFAF8',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  badgeText: { color: '#fff', fontSize: 10, ...font('800') },
  pillLight: {
    backgroundColor: '#ffffff',
    borderRadius: 11,
    ...(isWeb ? ({ boxShadow: '0 2px 8px rgba(0,0,0,0.10)' } as ViewStyle) : { shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 6, elevation: 2 }),
  },
  pillOrange: {
    borderRadius: 17,
    overflow: 'hidden',
    ...(isWeb ? ({ boxShadow: '0 6px 16px rgba(234,88,12,0.5)' } as ViewStyle) : { shadowColor: '#EA580C', shadowOpacity: 0.5, shadowRadius: 10, elevation: 6 }),
  },
  swipeWrap: { position: 'relative', overflow: 'hidden' },
  swipeBg: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: '#16A34A',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 18,
  },
  swipeText: { color: '#fff', fontSize: 13, ...font('700') },
  burstTitle: { fontSize: 20, color: palette.ink, textAlign: 'center', ...font('800') },
  burstSub: { fontSize: 13.5, color: palette.muted, textAlign: 'center', ...font('500'), maxWidth: 360 },
  bellDot: { position: 'absolute', top: 0, right: 1, width: 8, height: 8, borderRadius: 4, backgroundColor: '#FDE047', borderWidth: 1.5, borderColor: '#9A3412' },
});
