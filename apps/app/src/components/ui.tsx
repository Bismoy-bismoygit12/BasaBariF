import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Modal as RNModal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { humanize } from '@/lib/format';
import { FadeIn, ScalePressable, useCountUp, useGrow, useReducedMotion } from './motion';
import { Icon, type IconName } from './Icon';
import { GlossyIcon, RingingBell, SlidingPill, SwipeRow } from './fx';
import { colors, font, gradient, palette, radius, shadow, type, useBreakpoint } from './theme';

export { colors, gradient, palette, type, useBreakpoint } from './theme';
export { Icon } from './Icon';
export { GlossyIcon, PulseBadge, RingingBell, SlidingPill, SuccessBurst, SwipeRow } from './fx';

const useNative = Platform.OS !== 'web';

/* =====================================================================
 * Layout
 * ===================================================================== */

/** Scrollable page body. Children enter with a short, staggered fade (off when reduced motion is on). */
export function Screen({
  children,
  refreshing,
  onRefresh,
  contentStyle,
  maxWidth = 1200,
}: {
  children: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
  maxWidth?: number;
}) {
  const { isPhone } = useBreakpoint();
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.screenContent, !isPhone && { paddingHorizontal: 28, paddingTop: 24, paddingBottom: 48 }]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} tintColor={palette.primary} /> : undefined
      }
    >
      <View style={[styles.screenInner, { maxWidth }, contentStyle]}>
        {flatten(children).map((child, i) => (
          <FadeIn key={(React.isValidElement(child) && child.key) || i} delay={i * 40} distance={8} duration={320}>
            {child}
          </FadeIn>
        ))}
      </View>
    </ScrollView>
  );
}

function flatten(children: React.ReactNode): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  React.Children.forEach(children, (c) => {
    if (c === null || c === undefined || c === false || c === true) return;
    if (React.isValidElement(c) && c.type === React.Fragment) {
      out.push(...flatten((c.props as { children?: React.ReactNode }).children));
    } else {
      out.push(c);
    }
  });
  return out;
}

/** Responsive grid: `columns` on desktop, fewer on tablet, one on phones. */
export function Grid({
  children,
  columns = 3,
  tabletColumns,
  phoneColumns = 1,
  gap = 16,
  style,
}: {
  children: React.ReactNode;
  columns?: number;
  tabletColumns?: number;
  phoneColumns?: number;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { isPhone, isTablet } = useBreakpoint();
  const cols = isPhone ? phoneColumns : isTablet ? (tabletColumns ?? Math.min(columns, 2)) : columns;
  const items = flatten(children);
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -gap / 2 }, style]}>
      {items.map((child, i) => (
        <View key={(React.isValidElement(child) && child.key) || i} style={{ width: `${100 / cols}%`, paddingHorizontal: gap / 2, marginBottom: gap }}>
          {child}
        </View>
      ))}
    </View>
  );
}

/** Brand hero panel for balances and welcome headers. Gradient is restrained: one emerald family. */
export function HeroCard({
  eyebrow,
  title,
  subtitle,
  icon,
  right,
  chip,
  overlap,
  children,
  style,
}: {
  eyebrow?: string;
  title?: React.ReactNode;
  subtitle?: string;
  icon?: IconName;
  /** Replaces the icon slot, e.g. a ringing bell. */
  right?: React.ReactNode;
  /** Small translucent pill under the title, e.g. "42% of expected". */
  chip?: string;
  /** Leaves room at the bottom for a FloatingSummary card that overlaps the header. */
  overlap?: boolean;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <LinearGradient
      colors={gradient.header as unknown as [string, string, ...string[]]}
      start={{ x: 0.1, y: 0 }}
      end={{ x: 0.9, y: 1 }}
      style={[styles.hero, style]}
    >
      <View style={styles.heroGlow} pointerEvents="none" />
      <View style={styles.heroRing} pointerEvents="none" />
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <View style={{ flex: 1, gap: 4 }}>
          {eyebrow ? <Text style={styles.heroEyebrow}>{eyebrow}</Text> : null}
          {title !== undefined ? (typeof title === 'string' ? <Text style={styles.heroTitle}>{title}</Text> : title) : null}
          {subtitle ? <Text style={styles.heroSubtitle}>{subtitle}</Text> : null}
          {chip ? (
            <View style={styles.heroChip}>
              <Text style={styles.heroChipText}>{chip}</Text>
            </View>
          ) : null}
        </View>
        {right ? <View style={styles.heroIcon}>{right}</View> : icon ? (
          <View style={styles.heroIcon}>
            <Icon name={icon} size={22} color="#fff" />
          </View>
        ) : null}
      </View>
      {children}
      {overlap ? <View style={{ height: 34 }} /> : null}
    </LinearGradient>
  );
}

/** Money that counts up from 0 (in paisa), for hero balances. */
export function CountUpMoney({ paisa, style }: { paisa: number; style?: StyleProp<TextStyle> }) {
  const v = useCountUp(Math.round(paisa / 100), 1300);
  return <Text style={[styles.heroTitle, style]}>{`৳${v.toLocaleString('en-IN')}`}</Text>;
}

/** White bento card that floats over the bottom of a HeroCard with `overlap`. */
export function FloatingSummary({
  items,
  ratio,
}: {
  items: Array<{ label: string; value: string; tone?: 'bad' | 'good' | 'warn' }>;
  ratio?: number;
}) {
  return (
    <View style={styles.floating}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {items.map((i) => (
          <View key={i.label} style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.floatLabel} numberOfLines={1}>
              {i.label}
            </Text>
            <Text
              style={[styles.floatValue, i.tone === 'bad' && { color: palette.danger }, i.tone === 'good' && { color: palette.success }, i.tone === 'warn' && { color: palette.warning }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {i.value}
            </Text>
          </View>
        ))}
      </View>
      {ratio !== undefined ? <ProgressBar ratio={ratio} /> : null}
    </View>
  );
}

export type Tone = 'brand' | 'warn' | 'bad' | 'info' | 'neutral' | 'good';

function toneColors(tone: Tone) {
  switch (tone) {
    case 'warn':
      return { bg: palette.warningSoft, fg: palette.warning, border: palette.warningBorder };
    case 'bad':
      return { bg: palette.dangerSoft, fg: palette.danger, border: palette.dangerBorder };
    case 'info':
      return { bg: palette.infoSoft, fg: palette.info, border: palette.infoBorder };
    case 'neutral':
      return { bg: palette.neutralSoft, fg: palette.neutral, border: palette.neutralBorder };
    case 'good':
      return { bg: palette.successSoft, fg: palette.success, border: palette.successBorder };
    default:
      return { bg: palette.mint, fg: palette.primary, border: palette.mintBorder };
  }
}

/** Rounded square holding an icon, tinted by tone. */
const TONE_ACCENT: Record<Tone, number | undefined> = { brand: undefined, info: 1, bad: 7, warn: 4, good: 5, neutral: 6 };

/** Glossy gradient tile with a white icon. Brand tone picks a colourful accent from the icon name. */
export function IconTile({ icon, size = 40, tone = 'brand', badge, pop }: { icon: IconName; size?: number; tone?: Tone; badge?: number; pop?: number }) {
  return <GlossyIcon icon={icon} size={size} accent={TONE_ACCENT[tone] ?? icon} badge={badge} pop={pop} />;
}

/** Tappable icon tile with a label, for quick actions. */
export function QuickAction({ icon, label, onPress, hint, badge }: { icon: IconName; label: string; onPress: () => void; hint?: string; badge?: number }) {
  const { isPhone } = useBreakpoint();
  const [pop, setPop] = useState(0);
  const press = () => {
    setPop((n) => n + 1);
    setTimeout(onPress, 160);
  };
  if (!isPhone) {
    return (
      <ScalePressable accessibilityRole="button" accessibilityLabel={label} onPress={press} style={styles.quickWide} scaleTo={0.98}>
        <IconTile icon={icon} size={42} badge={badge} pop={pop} />
        <View style={{ flex: 1 }}>
          <Text style={styles.strong} numberOfLines={1}>
            {label}
          </Text>
          {hint ? (
            <Text style={styles.small} numberOfLines={1}>
              {hint}
            </Text>
          ) : null}
        </View>
        <Icon name="chevron-forward" size={16} color={palette.faint} />
      </ScalePressable>
    );
  }
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <ScalePressable accessibilityRole="button" accessibilityLabel={label} onPress={press} style={styles.quick} scaleTo={0.94}>
        <IconTile icon={icon} size={52} badge={badge} pop={pop} />
        <Text style={styles.quickLabel} numberOfLines={1}>
          {label}
        </Text>
      </ScalePressable>
    </View>
  );
}

export function QuickActions({ children, columns = 5 }: { children: React.ReactNode; columns?: number }) {
  const { isPhone } = useBreakpoint();
  if (isPhone) return <Row wrap={false} style={{ justifyContent: 'space-between', gap: 4 }}>{children}</Row>;
  return (
    <Grid columns={columns} tabletColumns={Math.min(columns, 3)} gap={12} style={{ marginBottom: -12 }}>
      {children}
    </Grid>
  );
}

/** Page title block with optional breadcrumb and actions on the right. */
export function PageHeader({
  title,
  subtitle,
  right,
  breadcrumb,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  breadcrumb?: Array<{ label: string; onPress?: () => void }>;
}) {
  const { isPhone } = useBreakpoint();
  return (
    <View style={{ gap: 6 }}>
      {breadcrumb?.length ? <Breadcrumb items={breadcrumb} /> : null}
      <View style={[styles.pageHeader, isPhone && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.h1, isPhone && { fontSize: 24, lineHeight: 30 }]} accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
        {right ? <View style={[styles.row, { flexWrap: 'wrap' }]}>{right}</View> : null}
      </View>
    </View>
  );
}

export function Breadcrumb({ items }: { items: Array<{ label: string; onPress?: () => void }> }) {
  return (
    <View style={[styles.row, { gap: 4, flexWrap: 'wrap' }]} accessibilityRole="none">
      {items.map((it, i) => (
        <React.Fragment key={`${it.label}-${i}`}>
          {i > 0 ? <Icon name="chevron-forward" size={13} color={palette.faint} /> : null}
          {it.onPress ? (
            <Pressable accessibilityRole="link" onPress={it.onPress}>
              <Text style={[styles.small, { color: palette.primary, ...font('600') }]}>{it.label}</Text>
            </Pressable>
          ) : (
            <Text style={[styles.small, { color: palette.body }]}>{it.label}</Text>
          )}
        </React.Fragment>
      ))}
    </View>
  );
}

/** Base surface. `DashboardCard` is the same component. */
export function Card({
  children,
  style,
  title,
  subtitle,
  right,
  icon,
  padded = true,
}: {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  icon?: IconName;
  padded?: boolean;
}) {
  return (
    <View style={[styles.card, !padded && { padding: 0, gap: 0 }, style]}>
      {title || right ? (
        <View style={[styles.cardHeader, !padded && { padding: 18, paddingBottom: 12 }]}>
          {icon ? <IconTile icon={icon} size={34} /> : null}
          <View style={{ flex: 1, gap: 2 }}>
            {title ? <Text style={styles.cardTitle}>{title}</Text> : null}
            {subtitle ? <Text style={styles.muted}>{subtitle}</Text> : null}
          </View>
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}
export const DashboardCard = Card;

export function Section({ title, children, right, subtitle }: { title: string; children: React.ReactNode; right?: React.ReactNode; subtitle?: string }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? <Text style={styles.muted}>{subtitle}</Text> : null}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

export function Row({ children, style, wrap = true }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; wrap?: boolean }) {
  return <View style={[styles.row, wrap && { flexWrap: 'wrap' }, style]}>{children}</View>;
}

export function Divider() {
  return <View style={styles.divider} />;
}

/* =====================================================================
 * Text
 * ===================================================================== */

export function T({
  children,
  variant = 'body',
  style,
  numberOfLines,
  selectable,
}: {
  children: React.ReactNode;
  variant?: 'body' | 'muted' | 'small' | 'strong' | 'title' | 'money' | 'mono' | 'overline' | 'h2';
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  selectable?: boolean;
}) {
  const variantStyle = {
    body: styles.body,
    muted: styles.muted,
    small: styles.small,
    strong: styles.strong,
    title: styles.cardTitle,
    money: styles.money,
    mono: styles.mono,
    overline: type.overline,
    h2: type.h2,
  }[variant];
  return (
    <Text style={[variantStyle, style]} numberOfLines={numberOfLines} selectable={selectable}>
      {children}
    </Text>
  );
}

export function KeyValue({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <View style={styles.kv}>
      <Text style={styles.kvLabel}>{label}</Text>
      {typeof value === 'string' || typeof value === 'number' ? (
        <Text style={[styles.kvValue, strong && { ...font('700'), color: palette.ink }]} selectable>
          {value}
        </Text>
      ) : (
        value
      )}
    </View>
  );
}

/* =====================================================================
 * Feedback
 * ===================================================================== */

export function Banner({
  tone = 'info',
  text,
  title,
  children,
}: {
  tone?: 'info' | 'success' | 'error' | 'warning';
  text?: string | null;
  title?: string;
  children?: React.ReactNode;
}) {
  if (!text && !title && React.Children.toArray(children).length === 0) return null;
  const p =
    tone === 'error'
      ? { ...toneColors('bad'), icon: 'alert-circle' }
      : tone === 'success'
        ? { ...toneColors('good'), icon: 'checkmark-circle' }
        : tone === 'warning'
          ? { ...toneColors('warn'), icon: 'warning' }
          : { ...toneColors('info'), icon: 'information-circle' };
  return (
    <View style={[styles.banner, { backgroundColor: p.bg, borderColor: p.border }]} accessibilityRole="alert">
      <Icon name={p.icon} size={18} color={p.fg} style={{ marginTop: 1 }} />
      <View style={{ flex: 1 }}>
        {title ? <Text style={[styles.bannerTitle, { color: p.fg }]}>{title}</Text> : null}
        {text ? (
          <Text style={[styles.bannerText, { color: p.fg }]} selectable>
            {text}
          </Text>
        ) : null}
        {children}
      </View>
    </View>
  );
}

export function Feedback({ notice, error }: { notice?: string | null; error?: string | null }) {
  return (
    <>
      <Banner tone="error" text={error} />
      <Banner tone="success" text={notice} />
    </>
  );
}

/** Pulsing placeholder block. */
export function Skeleton({ width = '100%', height = 14, radius: r = 8, style }: { width?: number | `${number}%`; height?: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: useNative }),
        Animated.timing(v, { toValue: 0.55, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: useNative }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, v]);
  return <Animated.View style={[{ width, height, borderRadius: r, backgroundColor: '#EFEAE5', opacity: v }, style]} />;
}

/** Loading placeholder shaped like the page: KPI tiles, then cards or table rows. */
export function LoadingSkeleton({ variant = 'cards', rows = 4 }: { variant?: 'cards' | 'table' | 'dashboard'; rows?: number }) {
  return (
    <View style={{ gap: 16 }} accessibilityLabel="Loading" accessibilityRole="progressbar">
      {variant === 'dashboard' ? (
        <Grid columns={4} tabletColumns={2} gap={12} style={{ marginBottom: -12 }}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={[styles.card, { gap: 12 }]}>
              <Skeleton width={34} height={34} radius={10} />
              <Skeleton width="50%" height={12} />
              <Skeleton width="70%" height={22} />
            </View>
          ))}
        </Grid>
      ) : null}
      {variant === 'table' ? (
        <View style={[styles.card, { gap: 14 }]}>
          {Array.from({ length: rows }).map((_, i) => (
            <View key={i} style={[styles.row, { gap: 16 }]}>
              <Skeleton width="28%" />
              <Skeleton width="18%" />
              <Skeleton width="22%" />
              <Skeleton width="14%" />
            </View>
          ))}
        </View>
      ) : (
        Array.from({ length: variant === 'dashboard' ? 2 : rows }).map((_, i) => (
          <View key={i} style={[styles.card, { gap: 10 }]}>
            <Skeleton width="40%" height={16} />
            <Skeleton width="80%" />
            <Skeleton width="60%" />
          </View>
        ))
      )}
    </View>
  );
}

export function Loading({ label, variant }: { label?: string; variant?: 'cards' | 'table' | 'dashboard' }) {
  if (variant) {
    return (
      <View style={{ padding: 20, width: '100%', maxWidth: 1200, alignSelf: 'center' }}>
        <LoadingSkeleton variant={variant} />
      </View>
    );
  }
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={palette.primary} />
      {label ? <Text style={styles.muted}>{label}</Text> : null}
    </View>
  );
}

export function EmptyState({
  icon = 'inbox',
  title,
  text,
  action,
}: {
  icon?: IconName;
  title: string;
  text?: string;
  action?: React.ReactNode;
}) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon name={icon} size={22} color={palette.primary} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {text ? <Text style={[styles.muted, { textAlign: 'center', maxWidth: 420 }]}>{text}</Text> : null}
      {action ? <View style={{ marginTop: 6 }}>{action}</View> : null}
    </View>
  );
}

export function ErrorState({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <View style={[styles.card, styles.empty, { borderColor: palette.dangerBorder }]}>
      <View style={[styles.emptyIcon, { backgroundColor: palette.dangerSoft }]}>
        <Icon name="alert-circle" size={22} color={palette.danger} />
      </View>
      <Text style={styles.emptyTitle}>Could not load this page</Text>
      <Text style={[styles.muted, { textAlign: 'center', maxWidth: 420 }]}>{text}</Text>
      {onRetry ? <Button small variant="secondary" icon="refresh" label="Try again" onPress={onRetry} /> : null}
    </View>
  );
}

const STATUS_TONES: Record<string, Tone> = {
  PAID: 'good',
  ACTIVE: 'good',
  CONFIRMED: 'good',
  APPROVED: 'good',
  COMPLETED: 'good',
  RESOLVED: 'good',
  PUBLISHED: 'good',
  DELIVERED: 'good',
  SENT: 'good',
  SUCCEEDED: 'good',
  ACCEPTED: 'good',
  WORKED: 'good',
  PARTIALLY_PAID: 'warn',
  PENDING_CONFIRMATION: 'warn',
  PROPOSED: 'warn',
  REVISION_REQUESTED: 'warn',
  RETRYING: 'warn',
  PENDING: 'warn',
  DUE: 'warn',
  UNPAID: 'warn',
  QUEUED: 'warn',
  INVITED: 'info',
  OPEN: 'info',
  REQUESTED: 'info',
  IN_PROGRESS: 'info',
  RUNNING: 'info',
  DRAFT: 'neutral',
  CANCELLED: 'neutral',
  VOID: 'neutral',
  ENDED: 'neutral',
  INACTIVE: 'neutral',
  REVOKED: 'neutral',
  EXPIRED: 'neutral',
  UNPUBLISHED: 'neutral',
  OVERDUE: 'bad',
  FAILED: 'bad',
  REJECTED: 'bad',
  DECLINED: 'bad',
  MISSED: 'bad',
  EXHAUSTED: 'bad',
  SUSPENDED: 'bad',
  DEAD: 'bad',
  REQUIRES_REAUTHORIZATION: 'bad',
};

const STATUS_LABEL: Record<string, string> = {
  PARTIALLY_PAID: 'Partially paid',
  PENDING_CONFIRMATION: 'Waiting for review',
  REQUIRES_REAUTHORIZATION: 'Needs re-approval',
};

/** Coloured pill that always carries a text label, never colour alone. */
export function StatusBadge({ status, label }: { status: string | null | undefined; label?: string }) {
  if (!status) return null;
  const p = toneColors(STATUS_TONES[status] || 'neutral');
  return (
    <View style={[styles.badge, { backgroundColor: p.bg }]}>
      <View style={[styles.badgeDot, { backgroundColor: p.fg }]} />
      <Text style={[styles.badgeText, { color: p.fg }]}>{label || STATUS_LABEL[status] || humanize(status)}</Text>
    </View>
  );
}

/** KPI tile. `StatCard` is the same component. Numbers count up once on mount. */
export function Stat({
  label,
  value,
  hint,
  tone = 'default',
  icon,
  onPress,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: 'default' | 'good' | 'bad' | 'warn' | 'info';
  icon?: IconName;
  onPress?: () => void;
}) {
  const color =
    tone === 'good' ? palette.success : tone === 'bad' ? palette.danger : tone === 'warn' ? palette.warning : tone === 'info' ? palette.info : palette.ink;
  const counted = useCountUp(typeof value === 'number' ? value : 0);
  const shown = typeof value === 'number' ? counted.toLocaleString('en-US') : value;
  const tileTone: Tone = tone === 'bad' ? 'bad' : tone === 'warn' ? 'warn' : tone === 'info' ? 'info' : tone === 'good' ? 'good' : 'brand';
  const body = (
    <>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={styles.statLabel} numberOfLines={1}>
          {label}
        </Text>
        <IconTile icon={icon || 'chart'} size={36} tone={tileTone} />
      </View>
      <Text style={[styles.statValue, { color }]} numberOfLines={1} adjustsFontSizeToFit>
        {shown}
      </Text>
      {hint ? (
        <Text style={styles.small} numberOfLines={2}>
          {hint}
        </Text>
      ) : null}
    </>
  );
  if (onPress) {
    return (
      <ScalePressable accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} onPress={onPress} scaleTo={0.985} style={styles.stat}>
        {body}
      </ScalePressable>
    );
  }
  return <View style={styles.stat}>{body}</View>;
}
export const StatCard = Stat;

export function StatGrid({ children, columns = 4 }: { children: React.ReactNode; columns?: number }) {
  const { isPhone } = useBreakpoint();
  return (
    <Grid columns={columns} tabletColumns={2} phoneColumns={2} gap={isPhone ? 10 : 14} style={{ marginBottom: isPhone ? -10 : -14 }}>
      {children}
    </Grid>
  );
}

export function ProgressBar({ ratio, onDark }: { ratio: number; onDark?: boolean }) {
  const grow = useGrow(Math.max(0, Math.min(1, ratio)), 150);
  return (
    <View
      style={[styles.progressTrack, onDark && { backgroundColor: 'rgba(255,255,255,0.25)' }]}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(ratio * 100) }}
    >
      <Animated.View
        style={[styles.progressFill, { backgroundColor: onDark ? '#fff' : palette.primaryBright, width: grow.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]}
      />
    </View>
  );
}

/* =====================================================================
 * Charts
 * ===================================================================== */

/** Card wrapper for a chart: title, legend and an optional filter slot. */
export function ChartContainer({
  title,
  subtitle,
  legend,
  right,
  children,
}: {
  title: string;
  subtitle?: string;
  legend?: Array<{ label: string; color: string }>;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card title={title} subtitle={subtitle} right={right}>
      {legend?.length ? (
        <Row style={{ gap: 14 }}>
          {legend.map((l) => (
            <View key={l.label} style={[styles.row, { gap: 6 }]}>
              <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: l.color }} />
              <Text style={styles.small}>{l.label}</Text>
            </View>
          ))}
        </Row>
      ) : null}
      {children}
    </Card>
  );
}

/**
 * Bar chart. Single series: `data[].value`. Grouped: `data[].values` with `series` colours.
 * Bars grow once on mount; pressing or hovering a group shows its exact numbers.
 */
export function BarChart({
  data,
  height = 160,
  format,
  series,
}: {
  data: Array<{ label: string; value?: number; values?: number[]; tone?: 'brand' | 'soft' | 'bad' }>;
  height?: number;
  format?: (v: number) => string;
  series?: Array<{ label: string; color: string }>;
}) {
  const [active, setActive] = useState<number | null>(null);
  const grouped = data.some((d) => d.values);
  const all = data.flatMap((d) => (d.values ? d.values : [d.value || 0]));
  const max = Math.max(1, ...all);
  const fmt = format || ((v: number) => String(v));
  const activeItem = active !== null ? data[active] : null;
  return (
    <View style={{ gap: 8 }}>
      <View style={{ minHeight: 20 }}>
        {activeItem ? (
          <Text style={[styles.small, { color: palette.ink }]}>
            <Text style={{ ...font('700') }}>{activeItem.label}: </Text>
            {grouped
              ? (activeItem.values || []).map((v, i) => `${series?.[i]?.label || ''} ${fmt(v)}`).join(' · ')
              : fmt(activeItem.value || 0)}
          </Text>
        ) : (
          <Text style={styles.small}>{Platform.OS === 'web' ? 'Hover or tap a bar for exact figures' : 'Tap a bar for exact figures'}</Text>
        )}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: grouped ? 10 : 12, height: height + 26 }}>
        {data.map((d, i) => (
          <Pressable
            key={`${d.label}-${i}`}
            accessibilityRole="button"
            accessibilityLabel={`${d.label}: ${grouped ? (d.values || []).map(fmt).join(', ') : fmt(d.value || 0)}`}
            onPress={() => setActive(active === i ? null : i)}
            onHoverIn={() => setActive(i)}
            onHoverOut={() => setActive((cur) => (cur === i ? null : cur))}
            style={{ flex: 1, alignItems: 'center', gap: 6 }}
          >
            <View style={{ height, width: '100%', flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 3 }}>
              {(d.values || [d.value || 0]).map((v, j) => (
                <Bar
                  key={j}
                  index={i}
                  ratio={v / max}
                  height={height}
                  color={
                    grouped
                      ? series?.[j]?.color || palette.primary
                      : d.tone === 'soft'
                        ? palette.mintBorder
                        : d.tone === 'bad'
                          ? '#F2A3A3'
                          : palette.primary
                  }
                  dim={active !== null && active !== i}
                />
              ))}
            </View>
            <Text style={[styles.small, active === i && { color: palette.ink, ...font('600') }]} numberOfLines={1}>
              {d.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Bar({ ratio, height, color, index, dim }: { ratio: number; height: number; color: string; index: number; dim: boolean }) {
  const grow = useGrow(Math.max(0.02, ratio), 100 + index * 60);
  return (
    <View style={{ height, flex: 1, maxWidth: 40, justifyContent: 'flex-end' }}>
      <Animated.View
        style={{
          height: grow.interpolate({ inputRange: [0, 1], outputRange: [0, height] }),
          backgroundColor: color,
          borderTopLeftRadius: 6,
          borderTopRightRadius: 6,
          opacity: dim ? 0.45 : 1,
        }}
      />
    </View>
  );
}

/** Horizontal share bars, e.g. payment-method breakdown or rent vs service charge. */
export function ShareBars({ items, format }: { items: Array<{ label: string; value: number; color?: string }>; format: (v: number) => string }) {
  const total = items.reduce((s, i) => s + i.value, 0) || 1;
  return (
    <View style={{ gap: 12 }}>
      {items.map((it) => (
        <View key={it.label} style={{ gap: 6 }}>
          <View style={[styles.row, { justifyContent: 'space-between' }]}>
            <Text style={styles.body}>{it.label}</Text>
            <Text style={styles.strong}>
              {format(it.value)} <Text style={styles.small}>({Math.round((it.value / total) * 100)}%)</Text>
            </Text>
          </View>
          <ShareTrack ratio={it.value / total} color={it.color || palette.primary} />
        </View>
      ))}
    </View>
  );
}

function ShareTrack({ ratio, color }: { ratio: number; color: string }) {
  const grow = useGrow(Math.max(0, Math.min(1, ratio)), 120);
  return (
    <View style={styles.progressTrack}>
      <Animated.View style={[styles.progressFill, { backgroundColor: color, width: grow.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
    </View>
  );
}

/* =====================================================================
 * Controls
 * ===================================================================== */

export function Button({
  label,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  small,
  icon,
  iconRight,
  style,
  accessibilityLabel,
}: {
  label: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'light' | 'glass' | 'outline';
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  icon?: IconName;
  iconRight?: IconName;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const [hover, setHover] = useState(false);
  const isDisabled = disabled || loading;
  const v = {
    primary: { bg: hover ? palette.primaryHover : palette.primary, fg: '#fff', border: hover ? palette.primaryHover : palette.primary },
    secondary: { bg: hover ? palette.mint : palette.mintSoft, fg: palette.primaryHover, border: palette.mintBorder },
    outline: { bg: hover ? palette.surfaceAlt : '#fff', fg: palette.ink, border: palette.borderStrong },
    danger: { bg: hover ? palette.dangerSoft : '#fff', fg: palette.danger, border: palette.dangerBorder },
    ghost: { bg: hover ? palette.mintSoft : 'transparent', fg: palette.primaryBright, border: 'transparent' },
    light: { bg: '#ffffff', fg: palette.primaryDeep, border: '#ffffff' },
    glass: { bg: hover ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.14)', fg: '#ffffff', border: 'rgba(255,255,255,0.55)' },
  }[variant];
  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      accessibilityState={{ disabled: Boolean(isDisabled), busy: Boolean(loading) }}
      onPress={onPress}
      disabled={isDisabled}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      style={[
        styles.button,
        small && styles.buttonSmall,
        variant === 'primary' && !isDisabled && shadow.primary,
        { backgroundColor: v.bg, borderColor: v.border, opacity: isDisabled ? 0.5 : 1 },
        variant === 'primary' && { overflow: 'hidden', borderWidth: 0 },
        style,
      ]}
    >
      {variant === 'primary' ? (
        <LinearGradient
          colors={hover ? ['#F97316', '#C2410C'] : ['#FB923C', '#EA580C']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      ) : null}
      {loading ? (
        <ActivityIndicator size="small" color={v.fg} />
      ) : (
        <View style={[styles.row, { gap: small ? 6 : 8, position: 'relative', zIndex: 1 }]}>
          {icon ? <Icon name={icon} size={small ? 15 : 17} color={v.fg} /> : null}
          <Text style={[styles.buttonText, small && { fontSize: 13 }, { color: v.fg }]} numberOfLines={1}>
            {label}
          </Text>
          {iconRight ? <Icon name={iconRight} size={small ? 15 : 17} color={v.fg} /> : null}
        </View>
      )}
    </ScalePressable>
  );
}

export function PrimaryButton(props: Omit<React.ComponentProps<typeof Button>, 'variant'>) {
  return <Button {...props} variant="primary" />;
}
export function SecondaryButton(props: Omit<React.ComponentProps<typeof Button>, 'variant'>) {
  return <Button {...props} variant="outline" />;
}

/** Square icon-only button with an accessible label and a hover tooltip on web. */
export function IconButton({
  icon,
  label,
  onPress,
  tone = 'default',
  size = 38,
}: {
  icon: IconName;
  label: string;
  onPress?: () => void;
  tone?: 'default' | 'brand' | 'danger';
  size?: number;
}) {
  const [hover, setHover] = useState(false);
  const fg = tone === 'brand' ? palette.primary : tone === 'danger' ? palette.danger : palette.body;
  return (
    <View>
      <ScalePressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        onHoverIn={() => setHover(true)}
        onHoverOut={() => setHover(false)}
        scaleTo={0.92}
        style={[
          styles.iconButton,
          { width: size, height: size, borderRadius: Math.round(size * 0.3) },
          hover && { backgroundColor: palette.mintSoft, borderColor: palette.mintBorder },
        ]}
      >
        <Icon name={icon} size={Math.round(size * 0.47)} color={fg} />
      </ScalePressable>
      {hover && Platform.OS === 'web' ? (
        <View style={styles.tooltip} pointerEvents="none">
          <Text style={styles.tooltipText} numberOfLines={1}>
            {label}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** Small info icon that shows a tip on hover (web) or press (touch). */
export function Tooltip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={text}
        onPress={() => setOpen((v) => !v)}
        onHoverIn={() => setOpen(true)}
        onHoverOut={() => setOpen(false)}
        hitSlop={8}
      >
        <Icon name="info" size={14} color={palette.faint} />
      </Pressable>
      {open ? (
        <View style={[styles.tooltip, { width: 220, left: -100 }]} pointerEvents="none">
          <Text style={[styles.tooltipText, { whiteSpace: 'normal' } as TextStyle]}>{text}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function Field({
  label,
  hint,
  error,
  style,
  multiline,
  required,
  ...input
}: TextInputProps & { label: string; hint?: string; error?: string | null; required?: boolean }) {
  return (
    <View style={[styles.field, style as StyleProp<ViewStyle>]}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={{ color: palette.danger }}> *</Text> : null}
      </Text>
      <TextInput
        placeholderTextColor={palette.faint}
        style={[styles.input, multiline && styles.inputMultiline, error ? { borderColor: palette.danger } : null]}
        multiline={multiline}
        accessibilityLabel={label}
        aria-invalid={error ? true : undefined}
        {...input}
      />
      {error ? (
        <View style={[styles.row, { gap: 4 }]}>
          <Icon name="alert-circle" size={13} color={palette.danger} />
          <Text style={[styles.small, { color: palette.danger, flex: 1 }]}>{error}</Text>
        </View>
      ) : hint ? (
        <Text style={styles.small}>{hint}</Text>
      ) : null}
    </View>
  );
}
export const FormField = Field;

/** Text input with a search icon and a clear button. */
export function SearchInput({
  value,
  onChangeText,
  placeholder = 'Search',
  style,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.search, style]}>
      <Icon name="search" size={16} color={palette.muted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={palette.faint}
        accessibilityLabel={placeholder}
        style={styles.searchInput}
        returnKeyType="search"
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onChangeText('')} hitSlop={8}>
          <Icon name="close" size={15} color={palette.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function Chips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<{ value: T; label: string; count?: number }>;
  value: T;
  onChange: (value: T) => void;
  label?: string;
}) {
  return (
    <View style={styles.field}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={[styles.row, { flexWrap: 'wrap' }]} accessibilityRole="radiogroup">
        {options.map((o) => {
          const active = o.value === value;
          return (
            <ScalePressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityState={{ selected: active, checked: active }}
              onPress={() => onChange(o.value)}
              style={[styles.chip, active && styles.chipActive]}
              scaleTo={0.95}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {o.label}
                {o.count !== undefined ? <Text style={{ opacity: 0.75 }}> {o.count}</Text> : null}
              </Text>
            </ScalePressable>
          );
        })}
      </View>
    </View>
  );
}

/** Underlined tab bar for switching views inside a page. */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<{ value: T; label: string; count?: number; icon?: IconName }>;
  value: T;
  onChange: (v: T) => void;
}) {
  const reduced = useReducedMotion();
  const [boxes, setBoxes] = useState<Record<string, { x: number; w: number }>>({});
  const x = useRef(new Animated.Value(0)).current;
  const w = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);
  const box = boxes[value];
  useEffect(() => {
    if (!box) return;
    if (reduced || !placed.current) {
      x.setValue(box.x);
      w.setValue(box.w);
      placed.current = true;
      return;
    }
    Animated.parallel([
      Animated.spring(x, { toValue: box.x, useNativeDriver: false, speed: 14, bounciness: 9 }),
      Animated.spring(w, { toValue: box.w, useNativeDriver: false, speed: 14, bounciness: 6 }),
    ]).start();
  }, [box?.x, box?.w, reduced, x, w, box]);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 0 }} style={{ flexGrow: 0 }}>
      <View style={styles.tabs} accessibilityRole="tablist">
        {box ? <Animated.View pointerEvents="none" style={[styles.tabPill, { left: x, width: w }]} /> : null}
        {tabs.map((t) => {
          const active = t.value === value;
          return (
            <Pressable
              key={t.value}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => onChange(t.value)}
              onLayout={(e) => {
                const { x: lx, width } = e.nativeEvent.layout;
                setBoxes((prev) => (prev[t.value]?.x === lx && prev[t.value]?.w === width ? prev : { ...prev, [t.value]: { x: lx, w: width } }));
              }}
              style={styles.tab}
            >
              {t.icon ? <Icon name={t.icon} size={15} color={active ? palette.primaryBright : palette.muted} strokeWidth={active ? 2.2 : 1.9} /> : null}
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
              {t.count !== undefined ? (
                <View style={[styles.tabCount, active && { backgroundColor: palette.primaryBright }]}>
                  <Text style={[styles.tabCountText, active && { color: '#fff' }]}>{t.count}</Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

export function Toggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
      onPress={() => onChange(!value)}
      style={[styles.row, { paddingVertical: 6, gap: 12, alignItems: 'flex-start' }]}
    >
      <View style={[styles.switchTrack, value && { backgroundColor: palette.primary }]}>
        <View style={[styles.switchThumb, value && { transform: [{ translateX: 16 }] }]} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.body}>{label}</Text>
        {hint ? <Text style={styles.small}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

/** A field that opens a searchable list. `FilterDropdown` is the same control. */
export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  placeholder = 'Select…',
  hint,
  compact,
}: {
  label: string;
  value: T | '';
  options: Array<{ value: T; label: string; description?: string }>;
  onChange: (value: T) => void;
  placeholder?: string;
  hint?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = options.find((o) => o.value === value);
  const filtered = query ? options.filter((o) => `${o.label} ${o.description || ''}`.toLowerCase().includes(query.toLowerCase())) : options;
  return (
    <View style={styles.field}>
      {compact ? null : <Text style={styles.label}>{label}</Text>}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label || placeholder}`}
        onPress={() => setOpen(true)}
        style={[styles.input, styles.selectBox, compact && { minHeight: 40 }]}
      >
        {compact ? <Icon name="filter" size={14} color={palette.muted} /> : null}
        <Text style={[styles.body, !selected && { color: palette.faint }, { flex: 1 }]} numberOfLines={1}>
          {selected?.label || placeholder}
        </Text>
        <Icon name="chevron-down" size={16} color={palette.muted} />
      </Pressable>
      {hint ? <Text style={styles.small}>{hint}</Text> : null}
      <Modal visible={open} onClose={() => setOpen(false)} title={label}>
        {options.length > 8 ? <SearchInput value={query} onChangeText={setQuery} /> : null}
        <FlatList
          data={filtered}
          keyExtractor={(o) => o.value || '__all'}
          style={{ maxHeight: 420 }}
          ListEmptyComponent={<Text style={[styles.muted, { padding: 12 }]}>No matches.</Text>}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: item.value === value }}
              onPress={() => {
                onChange(item.value);
                setOpen(false);
                setQuery('');
              }}
              style={({ pressed }) => [styles.option, (pressed || item.value === value) && { backgroundColor: palette.mintSoft }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.strong}>{item.label}</Text>
                {item.description ? <Text style={styles.small}>{item.description}</Text> : null}
              </View>
              {item.value === value ? <Icon name="check" size={16} color={palette.primary} /> : null}
            </Pressable>
          )}
        />
      </Modal>
    </View>
  );
}
export const FilterDropdown = SelectField;

/** From/to date inputs (YYYY-MM-DD) with quick presets. Validation stays with the caller. */
export function DateRangePicker({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (range: { from: string; to: string }) => void;
}) {
  const preset = (days: number) => {
    const end = new Date(Date.now() + 6 * 3600_000);
    const start = new Date(end.getTime() - days * 86400_000);
    onChange({ from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) });
  };
  return (
    <View style={{ gap: 8 }}>
      <Row style={{ gap: 10 }}>
        <Field label="From" value={from} onChangeText={(v) => onChange({ from: v, to })} placeholder="YYYY-MM-DD" style={{ flex: 1, minWidth: 130 }} />
        <Field label="To" value={to} onChangeText={(v) => onChange({ from, to: v })} placeholder="YYYY-MM-DD" style={{ flex: 1, minWidth: 130 }} />
      </Row>
      <Row style={{ gap: 6 }}>
        <Button small variant="ghost" label="Last 30 days" onPress={() => preset(30)} />
        <Button small variant="ghost" label="Last 90 days" onPress={() => preset(90)} />
        <Button small variant="ghost" label="Clear" onPress={() => onChange({ from: '', to: '' })} />
      </Row>
    </View>
  );
}

export function ListItem({
  title,
  subtitle,
  right,
  onPress,
  icon,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  icon?: IconName;
}) {
  const [hover, setHover] = useState(false);
  return (
    <ScalePressable
      accessibilityRole={onPress ? 'button' : undefined}
      onPress={onPress}
      disabled={!onPress}
      scaleTo={0.99}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      style={({ pressed }) => [styles.listItem, (pressed || hover) && onPress ? { backgroundColor: palette.surfaceAlt } : null]}
    >
      {icon ? <IconTile icon={icon} size={38} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={styles.strong}>{title}</Text>
        {subtitle ? <Text style={styles.small}>{subtitle}</Text> : null}
      </View>
      {right}
      {onPress ? <Icon name="chevron-forward" size={16} color={palette.faint} /> : null}
    </ScalePressable>
  );
}

/** Expandable question/answer row. */
export function Accordion({ items }: { items: Array<{ id: string; title: string; body: string }> }) {
  const [open, setOpen] = useState<string | null>(items[0]?.id ?? null);
  return (
    <View style={[styles.card, { padding: 0, gap: 0, overflow: 'hidden' }]}>
      {items.map((it, i) => {
        const isOpen = open === it.id;
        return (
          <View key={it.id} style={i > 0 ? { borderTopWidth: 1, borderTopColor: palette.border } : null}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              onPress={() => setOpen(isOpen ? null : it.id)}
              style={[styles.row, { padding: 18, gap: 12 }]}
            >
              <Text style={[styles.cardTitle, { flex: 1, fontSize: 15.5 }]}>{it.title}</Text>
              <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={palette.muted} />
            </Pressable>
            {isOpen ? (
              <FadeIn distance={4} duration={220}>
                <Text style={[styles.body, { paddingHorizontal: 18, paddingBottom: 18, color: palette.muted }]}>{it.body}</Text>
              </FadeIn>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/* =====================================================================
 * Tables & pagination
 * ===================================================================== */

export interface Column<R> {
  key: string;
  title: string;
  flex?: number;
  align?: 'left' | 'right';
  render: (row: R) => React.ReactNode;
  /** Makes the header sortable. */
  sortValue?: (row: R) => string | number;
  /** Hide this column in the phone card layout. */
  hideOnPhone?: boolean;
}

/**
 * Full table on tablet/desktop; on phones every row becomes a compact card so nothing scrolls sideways.
 * Sorting is client-side on the rows already loaded.
 */
export function DataTable<R>({
  columns,
  rows,
  keyExtractor,
  onRowPress,
  empty,
  phoneTitle,
  swipe,
}: {
  /** Swipe a row right to run a shortcut (phone cards). Rows where `when` is false don't swipe. */
  swipe?: { label: string; icon?: IconName; when?: (row: R) => boolean; onAction: (row: R) => void };
  columns: Array<Column<R>>;
  rows: R[];
  keyExtractor: (row: R) => string;
  onRowPress?: (row: R) => void;
  empty?: React.ReactNode;
  /** On phones: the card heading for a row. Defaults to the first column. */
  phoneTitle?: (row: R) => React.ReactNode;
}) {
  const { isPhone } = useBreakpoint();
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.sortValue) return rows;
    return [...rows].sort((a, b) => {
      const va = col.sortValue!(a);
      const vb = col.sortValue!(b);
      return (va > vb ? 1 : va < vb ? -1 : 0) * sort.dir;
    });
  }, [rows, sort, columns]);

  if (rows.length === 0) return <Card>{empty || <EmptyState title="Nothing to show" />}</Card>;

  if (isPhone) {
    return (
      <View style={{ gap: 10 }}>
        {swipe && sorted.some((r) => !swipe.when || swipe.when(r)) ? (
          <View style={styles.swipeHint}>
            <Icon name="arrow-right" size={13} color={palette.muted} />
            <Text style={styles.small}>Swipe a row right: {swipe.label.toLowerCase()}</Text>
          </View>
        ) : null}
        {sorted.map((r) => {
          const card = (
            <ScalePressable
              accessibilityRole={onRowPress ? 'button' : undefined}
              disabled={!onRowPress}
              onPress={() => onRowPress?.(r)}
              scaleTo={0.99}
              style={[styles.card, { gap: 8, padding: 14 }]}
            >
              <View>{phoneTitle ? phoneTitle(r) : columns[0].render(r)}</View>
              {columns.slice(phoneTitle ? 0 : 1).filter((c) => !c.hideOnPhone).map((c) => (
                <View key={c.key} style={styles.kv}>
                  <Text style={styles.kvLabel}>{c.title}</Text>
                  <View style={{ flexShrink: 1, alignItems: 'flex-end' }}>{c.render(r)}</View>
                </View>
              ))}
            </ScalePressable>
          );
          const canSwipe = swipe && (!swipe.when || swipe.when(r));
          return canSwipe ? (
            <View key={keyExtractor(r)} style={{ borderRadius: radius.xl, overflow: 'hidden' }}>
              <SwipeRow actionLabel={swipe!.label} actionIcon={swipe!.icon} onAction={() => swipe!.onAction(r)}>
                {card}
              </SwipeRow>
            </View>
          ) : (
            <React.Fragment key={keyExtractor(r)}>{card}</React.Fragment>
          );
        })}
      </View>
    );
  }

  return (
    <View style={[styles.card, { padding: 0, gap: 0, overflow: 'hidden' }]} accessibilityRole="none">
      <View style={styles.thead}>
        {columns.map((c) => {
          const active = sort?.key === c.key;
          const content = (
            <>
              <Text style={[styles.th, active && { color: palette.ink }]} numberOfLines={1}>
                {c.title}
              </Text>
              {c.sortValue ? <Icon name={active ? (sort!.dir === 1 ? 'chevron-up' : 'chevron-down') : 'chevron-down'} size={12} color={active ? palette.ink : palette.faint} /> : null}
            </>
          );
          return c.sortValue ? (
            <Pressable
              key={c.key}
              accessibilityRole="button"
              accessibilityLabel={`Sort by ${c.title}`}
              onPress={() => setSort(active ? (sort!.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 })}
              style={[styles.thCell, { flex: c.flex ?? 1, justifyContent: c.align === 'right' ? 'flex-end' : 'flex-start' }]}
            >
              {content}
            </Pressable>
          ) : (
            <View key={c.key} style={[styles.thCell, { flex: c.flex ?? 1, justifyContent: c.align === 'right' ? 'flex-end' : 'flex-start' }]}>
              {content}
            </View>
          );
        })}
      </View>
      {sorted.map((r, i) => (
        <TableRow key={keyExtractor(r)} striped={i % 2 === 1} onPress={onRowPress ? () => onRowPress(r) : undefined}>
          {columns.map((c) => (
            <View key={c.key} style={[styles.td, { flex: c.flex ?? 1, alignItems: c.align === 'right' ? 'flex-end' : 'flex-start' }]}>
              {c.render(r)}
            </View>
          ))}
        </TableRow>
      ))}
    </View>
  );
}

function TableRow({ children, onPress, striped }: { children: React.ReactNode; onPress?: () => void; striped: boolean }) {
  const [hover, setHover] = useState(false);
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      style={[styles.tr, striped && { backgroundColor: palette.surfaceAlt }, hover && onPress ? { backgroundColor: palette.mintSoft } : null]}
    >
      {children}
    </Pressable>
  );
}

/** Text cell helpers for tables. */
export function Cell({ title, sub, strong }: { title: React.ReactNode; sub?: React.ReactNode; strong?: boolean }) {
  return (
    <View style={{ gap: 1, flexShrink: 1, minWidth: 0, maxWidth: '100%' }}>
      <Text style={strong ? styles.strong : styles.body} numberOfLines={1}>
        {title}
      </Text>
      {sub ? (
        <Text style={styles.small} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

/** Previous/next page control for client-side pages, or a load-more button for server cursors. */
export function Pagination({
  page,
  pageCount,
  onChange,
  onLoadMore,
  loading,
  summary,
}: {
  page?: number;
  pageCount?: number;
  onChange?: (page: number) => void;
  onLoadMore?: () => void;
  loading?: boolean;
  summary?: string;
}) {
  if (onLoadMore) {
    return (
      <View style={{ alignItems: 'center', gap: 6 }}>
        {summary ? <Text style={styles.small}>{summary}</Text> : null}
        <Button small variant="outline" icon="chevron-down" label="Load more" loading={loading} onPress={onLoadMore} />
      </View>
    );
  }
  if (!pageCount || pageCount <= 1 || page === undefined || !onChange) return summary ? <Text style={[styles.small, { textAlign: 'center' }]}>{summary}</Text> : null;
  return (
    <View style={[styles.row, { justifyContent: 'space-between' }]}>
      <Text style={styles.small}>{summary || `Page ${page} of ${pageCount}`}</Text>
      <Row style={{ gap: 6 }} wrap={false}>
        <IconButton icon="chevron-back" label="Previous page" onPress={() => onChange(Math.max(1, page - 1))} size={34} />
        <View style={styles.pageNum}>
          <Text style={styles.strong}>
            {page} / {pageCount}
          </Text>
        </View>
        <IconButton icon="chevron-forward" label="Next page" onPress={() => onChange(Math.min(pageCount, page + 1))} size={34} />
      </Row>
    </View>
  );
}

/** Client-side paging helper. */
export function usePaged<R>(rows: R[], pageSize = 10) {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pageCount);
  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);
  return { page: current, pageCount, setPage, rows: rows.slice((current - 1) * pageSize, current * pageSize) };
}

/* =====================================================================
 * Overlays: Modal, Drawer, ConfirmationDialog, Toast
 * ===================================================================== */

/** Centred dialog with a fade + lift. */
export function Modal({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 520,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
}) {
  return (
    <RNModal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose} accessibilityLabel="Close dialog">
        <FadeIn distance={10} duration={200} style={{ width: '100%', maxWidth: width, alignSelf: 'center' }}>
          <Pressable style={styles.modalSheet} onPress={() => undefined} accessibilityViewIsModal accessibilityRole="none">
            {title ? (
              <View style={styles.cardHeader}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.cardTitle, { fontSize: 18 }]} accessibilityRole="header">
                    {title}
                  </Text>
                  {subtitle ? <Text style={styles.muted}>{subtitle}</Text> : null}
                </View>
                <IconButton icon="close" label="Close" onPress={onClose} size={34} />
              </View>
            ) : null}
            {children}
            {footer ? <View style={[styles.row, { justifyContent: 'flex-end', marginTop: 8, flexWrap: 'wrap' }]}>{footer}</View> : null}
          </Pressable>
        </FadeIn>
      </Pressable>
    </RNModal>
  );
}

/** Side panel on tablet/desktop, bottom sheet on phones. Used for detail views. */
export function Drawer({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const { isPhone } = useBreakpoint();
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!visible) {
      v.setValue(0);
      return;
    }
    if (reduced) {
      v.setValue(1);
      return;
    }
    if (isPhone) Animated.spring(v, { toValue: 1, useNativeDriver: useNative, speed: 11, bounciness: 7 }).start();
    else Animated.timing(v, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: useNative }).start();
  }, [visible, reduced, v, isPhone]);
  const offset = v.interpolate({ inputRange: [0, 1], outputRange: [isPhone ? 420 : 80, 0] });
  return (
    <RNModal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.drawerBackdrop, isPhone && { justifyContent: 'flex-end' }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close panel" />
        <Animated.View
          accessibilityViewIsModal
          style={[
            isPhone ? styles.sheet : styles.drawer,
            { opacity: isPhone ? 1 : v, transform: isPhone ? [{ translateY: offset }] : [{ translateX: offset }] },
          ]}
        >
          {isPhone ? <View style={styles.sheetHandle} /> : null}
          <View style={[styles.cardHeader, { padding: 20, borderBottomWidth: 1, borderBottomColor: palette.border }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.cardTitle, { fontSize: 18 }]} accessibilityRole="header">
                {title}
              </Text>
              {subtitle ? <Text style={styles.muted}>{subtitle}</Text> : null}
            </View>
            <IconButton icon="close" label="Close" onPress={onClose} size={34} />
          </View>
          <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>{children}</ScrollView>
          {footer ? <View style={[styles.row, { padding: 16, borderTopWidth: 1, borderTopColor: palette.border, flexWrap: 'wrap' }]}>{footer}</View> : null}
        </Animated.View>
      </View>
    </RNModal>
  );
}

interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  tone?: 'primary' | 'danger';
}
interface Toast {
  id: number;
  tone: 'success' | 'error' | 'info';
  text: string;
}
const OverlayContext = createContext<{
  confirm: (o: ConfirmOptions) => Promise<boolean>;
  toast: (text: string, tone?: Toast['tone']) => void;
} | null>(null);

/** Provides `useConfirm()` and `useToast()` to every screen. Mounted once in the root layout. */
export function OverlayProvider({ children }: { children: React.ReactNode }) {
  const [dialog, setDialog] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const confirm = useCallback((o: ConfirmOptions) => new Promise<boolean>((resolve) => setDialog({ ...o, resolve })), []);
  const toast = useCallback((text: string, tone: Toast['tone'] = 'success') => {
    const id = nextId.current++;
    setToasts((t) => [...t.slice(-2), { id, tone, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  const value = useMemo(() => ({ confirm, toast }), [confirm, toast]);

  const close = (v: boolean) => {
    dialog?.resolve(v);
    setDialog(null);
  };

  return (
    <OverlayContext.Provider value={value}>
      {children}
      <ConfirmationDialog
        visible={Boolean(dialog)}
        title={dialog?.title || ''}
        message={dialog?.message}
        confirmLabel={dialog?.confirmLabel}
        tone={dialog?.tone}
        onCancel={() => close(false)}
        onConfirm={() => close(true)}
      />
      <View pointerEvents="box-none" style={styles.toastHost}>
        {toasts.map((t) => (
          <NotificationToast key={t.id} tone={t.tone} text={t.text} onClose={() => setToasts((all) => all.filter((x) => x.id !== t.id))} />
        ))}
      </View>
    </OverlayContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(OverlayContext);
  return ctx?.confirm ?? (async () => true);
}
export function useToast() {
  const ctx = useContext(OverlayContext);
  return ctx?.toast ?? (() => undefined);
}

export function ConfirmationDialog({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  tone = 'primary',
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal visible={visible} onClose={onCancel} width={440}>
      <View style={{ gap: 14 }}>
        <IconTile icon={tone === 'danger' ? 'warning' : 'info'} tone={tone === 'danger' ? 'bad' : 'brand'} size={44} />
        <View style={{ gap: 6 }}>
          <Text style={[styles.cardTitle, { fontSize: 18 }]} accessibilityRole="header">
            {title}
          </Text>
          {message ? <Text style={[styles.body, { color: palette.muted }]}>{message}</Text> : null}
        </View>
        <View style={[styles.row, { justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }]}>
          <Button variant="outline" label="Cancel" onPress={onCancel} />
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} label={confirmLabel} onPress={onConfirm} />
        </View>
      </View>
    </Modal>
  );
}

export function NotificationToast({ tone, text, onClose }: { tone: Toast['tone']; text: string; onClose: () => void }) {
  const p = tone === 'error' ? toneColors('bad') : tone === 'info' ? toneColors('info') : toneColors('good');
  return (
    <FadeIn distance={12} duration={220}>
      <View style={[styles.toast, { borderLeftColor: p.fg }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
        {tone === 'info' ? (
          <RingingBell ring={text} color={p.fg} size={18} />
        ) : (
          <Icon name={tone === 'error' ? 'alert-circle' : 'check-circle'} size={18} color={p.fg} />
        )}
        <Text style={[styles.body, { flex: 1, color: palette.ink }]}>{text}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onClose} hitSlop={8}>
          <Icon name="close" size={15} color={palette.muted} />
        </Pressable>
      </View>
    </FadeIn>
  );
}

/** Small "Simulator / Sandbox / Live" label for payment screens. */
export function ModeBadge({ mode }: { mode: string | null | undefined }) {
  if (!mode) return null;
  const m = mode.toUpperCase();
  const tone: Tone = m === 'LIVE' ? 'good' : m === 'SANDBOX' ? 'info' : 'warn';
  const p = toneColors(tone);
  const label = m === 'LIVE' ? 'Live payments' : m === 'SANDBOX' ? 'Sandbox (test money)' : 'Simulator (no real money)';
  return (
    <View style={[styles.badge, { backgroundColor: p.bg, borderWidth: 1, borderColor: p.border }]}>
      <Icon name={m === 'LIVE' ? 'shield' : 'zap'} size={12} color={p.fg} />
      <Text style={[styles.badgeText, { color: p.fg }]}>{label}</Text>
    </View>
  );
}

/** Numbered step indicator for multi-step flows (payments). */
export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  const { isPhone } = useBreakpoint();
  return (
    <View style={[styles.row, { gap: 6 }]} accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: steps.length, now: current + 1 }}>
      {steps.map((s, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <React.Fragment key={s}>
            {i > 0 ? <View style={{ flex: 1, height: 2, backgroundColor: done || active ? palette.primary : palette.border, minWidth: 8 }} /> : null}
            <View style={[styles.row, { gap: 6 }]}>
              <View
                style={[
                  styles.stepDot,
                  (done || active) && { backgroundColor: palette.primary, borderColor: palette.primary },
                ]}
              >
                {done ? <Icon name="check" size={13} color="#fff" /> : <Text style={[styles.stepNum, active && { color: '#fff' }]}>{i + 1}</Text>}
              </View>
              {!isPhone || active ? (
                <Text style={[styles.small, (active || done) && { color: palette.ink, ...font('600') }]} numberOfLines={1}>
                  {s}
                </Text>
              ) : null}
            </View>
          </React.Fragment>
        );
      })}
    </View>
  );
}

/* =====================================================================
 * Styles
 * ===================================================================== */

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg },
  screenContent: { flexGrow: 1, padding: 16, paddingBottom: 128 },
  screenInner: { width: '100%', alignSelf: 'center', gap: 18 },
  pageHeader: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  h1: { ...type.h1 },
  subtitle: { ...type.body, color: palette.muted, marginTop: 2 },
  card: {
    backgroundColor: palette.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(28,25,23,0.04)',
    padding: 18,
    gap: 12,
    ...shadow.card,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTitle: { ...type.h3 },
  section: { gap: 12 },
  sectionHeader: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8, marginTop: 4 },
  sectionTitle: { ...type.h2, fontSize: 18, lineHeight: 26 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  divider: { height: 1, backgroundColor: palette.border, marginVertical: 2 },
  body: { ...type.body },
  muted: { ...type.body, fontSize: 13, lineHeight: 19, color: palette.muted },
  small: { ...type.small },
  strong: { ...type.bodyStrong },
  money: { ...type.money },
  mono: { fontSize: 12.5, color: palette.body, fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }) },
  kv: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 3 },
  kvLabel: { ...type.body, fontSize: 13, color: palette.muted, flexShrink: 1 },
  kvValue: { ...type.body, fontSize: 13.5, color: palette.body, textAlign: 'right', flexShrink: 0, maxWidth: '62%' },
  banner: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: radius.md, padding: 14 },
  bannerTitle: { fontSize: 14, ...font('700'), marginBottom: 2 },
  bannerText: { fontSize: 13, lineHeight: 19, ...font('400') },
  loading: { paddingVertical: 40, alignItems: 'center', gap: 8 },
  empty: { alignItems: 'center', paddingVertical: 32, paddingHorizontal: 16, gap: 8 },
  emptyIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: palette.mint, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  emptyTitle: { ...type.h3, fontSize: 15 },
  badge: { borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 4, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5 },
  badgeDot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontSize: 11.5, ...font('600') },
  stat: {
    flexGrow: 1,
    flexBasis: 150,
    backgroundColor: palette.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(28,25,23,0.04)',
    padding: 16,
    gap: 8,
    ...shadow.card,
  },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  statLabel: { ...type.label, color: palette.muted, flex: 1 },
  statValue: { fontSize: 24, lineHeight: 30, letterSpacing: -0.7, ...font('800') },
  trendPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 },
  progressTrack: { height: 8, borderRadius: 999, backgroundColor: palette.neutralSoft, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 999 },
  button: {
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonSmall: { minHeight: 38, paddingHorizontal: 13, borderRadius: 10, gap: 6 },
  buttonText: { fontSize: 14.5, ...font('700') },
  iconButton: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface },
  tooltip: {
    position: 'absolute',
    top: '100%',
    marginTop: 6,
    alignSelf: 'center',
    backgroundColor: palette.ink,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    zIndex: 50,
  },
  tooltipText: { color: '#fff', fontSize: 12, ...font('500'), whiteSpace: 'nowrap' } as TextStyle,
  field: { gap: 6 },
  label: { ...type.label },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: palette.ink,
    backgroundColor: '#fff',
  },
  inputMultiline: { minHeight: 100, textAlignVertical: 'top' },
  selectBox: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 42,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    backgroundColor: '#fff',
  },
  searchInput: { flex: 1, fontSize: 14.5, color: palette.ink, paddingVertical: 8, outlineStyle: 'none' } as unknown as TextStyle,
  chip: {
    minHeight: 36,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: palette.borderStrong,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    backgroundColor: '#fff',
  },
  chipActive: { borderColor: palette.primary, backgroundColor: palette.primary },
  chipText: { fontSize: 13, ...font('600'), color: palette.body },
  chipTextActive: { color: '#fff' },
  tabs: { flexDirection: 'row', gap: 2, padding: 4, borderRadius: 14, backgroundColor: palette.neutralSoft, alignSelf: 'flex-start', position: 'relative' },
  tabPill: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    borderRadius: 11,
    backgroundColor: '#ffffff',
    ...(Platform.OS === 'web' ? ({ boxShadow: '0 2px 8px rgba(0,0,0,0.10)' } as ViewStyle) : { shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 6, elevation: 2 }),
  },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 11 },
  tabActive: {},
  tabText: { fontSize: 13.5, ...font('700'), color: palette.muted },
  tabTextActive: { color: palette.ink },
  tabCount: { minWidth: 20, paddingHorizontal: 6, height: 20, borderRadius: 10, backgroundColor: palette.neutralBorder, alignItems: 'center', justifyContent: 'center' },
  tabCountText: { fontSize: 11, ...font('700'), color: palette.neutral },
  switchTrack: { width: 38, height: 22, borderRadius: 11, backgroundColor: palette.borderStrong, padding: 3, marginTop: 1 },
  switchThumb: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(28,25,23,0.45)', justifyContent: 'center', padding: 20 },
  modalSheet: {
    backgroundColor: '#fff',
    borderRadius: radius.xl,
    padding: 20,
    width: '100%',
    gap: 12,
    ...shadow.raised,
  },
  drawerBackdrop: { flex: 1, backgroundColor: 'rgba(28,25,23,0.45)', flexDirection: 'row', justifyContent: 'flex-end' },
  drawer: { width: 480, maxWidth: '100%', height: '100%', backgroundColor: '#fff', borderTopLeftRadius: 24, borderBottomLeftRadius: 24, overflow: 'hidden', ...shadow.raised },
  sheet: { width: '100%', maxHeight: '90%', backgroundColor: '#fff', borderTopLeftRadius: 26, borderTopRightRadius: 26, ...shadow.raised },
  sheetHandle: { width: 40, height: 5, borderRadius: 5, backgroundColor: palette.borderStrong, alignSelf: 'center', marginTop: 10 },
  option: { paddingVertical: 11, paddingHorizontal: 10, borderRadius: 10, gap: 8, flexDirection: 'row', alignItems: 'center' },
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  thead: { flexDirection: 'row', backgroundColor: palette.surfaceAlt, borderBottomWidth: 1, borderBottomColor: palette.border, paddingHorizontal: 8 },
  thCell: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 11 },
  th: { ...type.overline, fontSize: 11 },
  tr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: palette.border, minHeight: 56 },
  td: { paddingHorizontal: 10, paddingVertical: 10, justifyContent: 'center' },
  pageNum: { paddingHorizontal: 12, height: 34, justifyContent: 'center', borderRadius: 10, backgroundColor: palette.neutralSoft },
  hero: { borderRadius: 26, padding: 22, gap: 14, overflow: 'hidden', ...shadow.hero },
  swipeHint: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  heroChip: { alignSelf: 'flex-start', marginTop: 6, backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  heroChipText: { color: '#fff', fontSize: 11.5, ...font('700') },
  floating: {
    marginTop: -62,
    marginHorizontal: 14,
    backgroundColor: '#fff',
    borderRadius: 22,
    padding: 16,
    gap: 12,
    zIndex: 2,
    ...shadow.raised,
  },
  floatLabel: { fontSize: 11.5, color: palette.muted, ...font('600') },
  floatValue: { fontSize: 18, color: palette.ink, letterSpacing: -0.4, ...font('800'), marginTop: 2 },
  heroGlow: { position: 'absolute', width: 340, height: 340, borderRadius: 170, backgroundColor: '#FB923C', opacity: 0.55, top: -190, right: -120, ...(Platform.OS === 'web' ? ({ filter: 'blur(50px)' } as ViewStyle) : {}) },
  heroRing: { position: 'absolute', width: 220, height: 220, borderRadius: 110, borderWidth: 34, borderColor: 'rgba(255,255,255,0.07)', top: -60, right: -60 },
  heroEyebrow: { fontSize: 13, ...font('600'), color: 'rgba(255,255,255,0.85)', letterSpacing: 0.2 },
  heroTitle: { fontSize: 32, ...font('800'), color: '#fff', letterSpacing: -1, lineHeight: 38 },
  heroSubtitle: { fontSize: 14, color: 'rgba(255,255,255,0.9)', lineHeight: 20, ...font('400') },
  heroIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  quick: { alignItems: 'center', gap: 6, paddingVertical: 4 },
  quickWide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(28,25,23,0.04)',
    backgroundColor: palette.surface,
    ...shadow.card,
  },
  quickLabel: { fontSize: 11.5, ...font('700'), color: palette.body },
  barValue: { fontSize: 11, ...font('700'), color: palette.body },
  toastHost: { position: 'absolute', top: 16, right: 16, left: 16, alignItems: 'flex-end', gap: 8, zIndex: 1000 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    borderLeftWidth: 4,
    paddingVertical: 12,
    paddingHorizontal: 14,
    ...shadow.raised,
  },
  stepDot: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: palette.borderStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  stepNum: { fontSize: 12, ...font('700'), color: palette.muted },
  listIcon: { width: 34, height: 34, borderRadius: 8, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
});
