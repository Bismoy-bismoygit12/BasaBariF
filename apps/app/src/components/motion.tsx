import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

const useNative = Platform.OS !== 'web';

/* In-app "Reduce motion" preference. Stored on this device only (localStorage on web). */
const MOTION_KEY = 'bb.reduceMotion';
let appReduced = Platform.OS === 'web' && typeof localStorage !== 'undefined' ? localStorage.getItem(MOTION_KEY) === '1' : false;
if (appReduced && typeof document !== 'undefined') document.documentElement.setAttribute('data-reduce-motion', '');
const motionListeners = new Set<(v: boolean) => void>();

export function getAppReducedMotion(): boolean {
  return appReduced;
}

/** Lets the web CSS (hover tilt, shine, transitions) follow the in-app reduce-motion switch too. */
function markDocument(value: boolean) {
  if (Platform.OS === 'web' && typeof document !== 'undefined') document.documentElement.toggleAttribute('data-reduce-motion', value);
}

export function setAppReducedMotion(value: boolean) {
  appReduced = value;
  markDocument(value);
  if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(MOTION_KEY, value ? '1' : '0');
    } catch {
      /* storage may be blocked; the setting then lasts for this visit */
    }
  }
  motionListeners.forEach((l) => l(value));
}

/** Tracks the in-app preference so settings screens re-render when it changes. */
export function useAppReducedMotion(): boolean {
  const [v, setV] = useState(appReduced);
  useEffect(() => {
    motionListeners.add(setV);
    return () => {
      motionListeners.delete(setV);
    };
  }, []);
  return v;
}

/**
 * True when the person asked the OS/browser to reduce motion, or turned on Reduce motion in Settings.
 * Animations then render in their end state.
 */
export function useReducedMotion(): boolean {
  const app = useAppReducedMotion();
  const os = useOsReducedMotion();
  return app || os;
}

function useOsReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => alive && setReduced(Boolean(v)))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v) => setReduced(Boolean(v)));
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return reduced;
}

/** Fades and lifts its children into place on mount. `delay` staggers lists. */
export function FadeIn({
  children,
  delay = 0,
  distance = 14,
  duration = 420,
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  distance?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) {
      progress.setValue(1);
      return;
    }
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay: Math.min(delay, 600),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: useNative,
    });
    anim.start();
    return () => anim.stop();
  }, [reduced, delay, duration, progress]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** A Pressable that gently shrinks while pressed, for tactile feedback. */
export function ScalePressable({
  children,
  style,
  scaleTo = 0.97,
  disabled,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & {
  children: React.ReactNode;
  style?: PressableProps['style'];
  scaleTo?: number;
}) {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) =>
    Animated.spring(scale, { toValue: v, useNativeDriver: useNative, speed: 40, bounciness: v === 1 ? 6 : 0 }).start();
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        {...rest}
        disabled={disabled}
        onPressIn={(e) => {
          if (!reduced && !disabled) to(scaleTo);
          rest.onPressIn?.(e);
        }}
        onPressOut={(e) => {
          if (!reduced) to(1);
          rest.onPressOut?.(e);
        }}
        style={style}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

/** Animates a 0..1 value from 0 to `to` on mount and whenever it changes (for bars and progress). */
export function useGrow(to: number, delay = 0) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(reduced ? to : 0)).current;
  useEffect(() => {
    if (reduced) {
      v.setValue(to);
      return;
    }
    const anim = Animated.timing(v, {
      toValue: to,
      duration: 900,
      delay,
      easing: Easing.out(Easing.exp),
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [to, reduced, delay, v]);
  return v;
}

/** Counts a number up from 0 for KPI tiles. Returns the current integer. */
export function useCountUp(target: number, duration = 900): number {
  const reduced = useReducedMotion();
  const [value, setValue] = useState(reduced ? target : 0);
  useEffect(() => {
    if (reduced || !Number.isFinite(target)) {
      setValue(target);
      return;
    }
    const v = new Animated.Value(0);
    const id = v.addListener(({ value: x }) => setValue(Math.round(x)));
    const anim = Animated.timing(v, { toValue: target, duration, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    anim.start(() => setValue(target));
    return () => {
      anim.stop();
      v.removeListener(id);
    };
  }, [target, duration, reduced]);
  return value;
}
