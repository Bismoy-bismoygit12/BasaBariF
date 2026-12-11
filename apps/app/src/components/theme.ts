import { Platform, useWindowDimensions, type TextStyle, type ViewStyle } from 'react-native';

/**
 * BashaBari design tokens. One palette for every role and every screen.
 * Sunset orange bento: burnt-orange actions, cream tints, warm stone text, pastel accents.
 */
export const palette = {
  // Sunset orange: deep burnt orange for actions, warm cream background, stone text.
  primary: '#C2410C',
  primaryHover: '#9A3412',
  primaryDeep: '#7C2D12',
  primaryBright: '#EA580C',
  primaryGlow: '#FB923C',
  mint: '#FFEDD5',
  mintSoft: '#FFF7ED',
  mintBorder: '#FED7AA',
  bg: '#FBFAF8',
  surface: '#FFFFFF',
  surfaceAlt: '#FAF8F5',
  ink: '#1C1917',
  body: '#44403C',
  muted: '#78716C',
  faint: '#A8A29E',
  border: '#EFEAE5',
  borderStrong: '#E2DBD3',
  night: '#1C1917',

  success: '#15803D',
  successSoft: '#DCFCE7',
  successBorder: '#BBF7D0',
  warning: '#B45309',
  warningSoft: '#FEF3C7',
  warningBorder: '#FDE68A',
  danger: '#DC2626',
  dangerSoft: '#FEE2E2',
  dangerBorder: '#FECACA',
  info: '#4F46E5',
  infoSoft: '#EEF2FF',
  infoBorder: '#C7D2FE',
  neutral: '#57534E',
  neutralSoft: '#F5F5F4',
  neutralBorder: '#E7E5E4',
} as const;

/** Pastel accent pairs [light, deep] for icon tiles and avatars, used in rotation so screens feel colourful. */
export const accents = [
  ['#FB923C', '#C2410C'],
  ['#818CF8', '#4338CA'],
  ['#F472B6', '#BE185D'],
  ['#22D3EE', '#0E7490'],
  ['#FACC15', '#CA8A04'],
  ['#4ADE80', '#15803D'],
  ['#C084FC', '#7E22CE'],
  ['#F87171', '#B91C1C'],
] as const;

/** Stable accent for any label (a name, an icon), so the same thing always gets the same colour. */
export function accentFor(key: string | number): readonly [string, string] {
  const n = typeof key === 'number' ? key : [...key].reduce((a, c) => a + c.charCodeAt(0), 0);
  return accents[Math.abs(n) % accents.length];
}

/**
 * Legacy names kept so every existing screen picks up the new palette without edits.
 */
export const colors = {
  brand: palette.primary,
  brandDark: palette.primary,
  brandDeep: palette.primaryDeep,
  brandSoft: palette.mintSoft,
  brandTint: palette.mint,
  brandBorder: palette.mintBorder,
  ink: palette.ink,
  body: palette.body,
  muted: palette.muted,
  faint: palette.faint,
  line: palette.border,
  lineStrong: palette.borderStrong,
  bg: palette.bg,
  card: palette.surface,
  danger: palette.danger,
  dangerSoft: palette.dangerSoft,
  dangerBorder: palette.dangerBorder,
  warn: palette.warning,
  warnSoft: palette.warningSoft,
  warnBorder: palette.warningBorder,
  info: palette.info,
  infoSoft: palette.infoSoft,
  infoBorder: palette.infoBorder,
};

/** Restrained brand gradient: hero panels and the central action button only. */
export const gradient = {
  brand: ['#EA580C', '#C2410C', '#7C2D12'] as const,
  header: ['#C2410C', '#7C2D12'] as const,
  pill: ['#FB923C', '#EA580C'] as const,
  soft: ['#FFF7ED', '#FFEDD5'] as const,
};

export const radius = { sm: 12, md: 14, lg: 18, xl: 22, pill: 999 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Native needs a family per weight; on web one CSS family covers every weight (see FontLoader). */
const NATIVE_FAMILY: Record<string, string> = {
  '400': 'PlusJakartaSans_400Regular',
  '500': 'PlusJakartaSans_500Medium',
  '600': 'PlusJakartaSans_600SemiBold',
  '700': 'PlusJakartaSans_700Bold',
  '800': 'PlusJakartaSans_800ExtraBold',
};

export function font(weight: '400' | '500' | '600' | '700' | '800' = '400'): TextStyle {
  if (Platform.OS === 'web') return { fontWeight: weight };
  return { fontFamily: NATIVE_FAMILY[weight] };
}

/** Type scale from the brief: 28–32 main, 20–24 section, 16–18 card, 14–16 body, 12–13 support. */
export const type = {
  display: { fontSize: 32, lineHeight: 38, letterSpacing: -1, color: palette.ink, ...font('800') } as TextStyle,
  h1: { fontSize: 28, lineHeight: 36, letterSpacing: -0.6, color: palette.ink, ...font('700') } as TextStyle,
  h2: { fontSize: 20, lineHeight: 28, letterSpacing: -0.3, color: palette.ink, ...font('700') } as TextStyle,
  h3: { fontSize: 16, lineHeight: 22, letterSpacing: -0.1, color: palette.ink, ...font('600') } as TextStyle,
  body: { fontSize: 14, lineHeight: 21, color: palette.body, ...font('400') } as TextStyle,
  bodyStrong: { fontSize: 14, lineHeight: 21, color: palette.ink, ...font('600') } as TextStyle,
  small: { fontSize: 12.5, lineHeight: 18, color: palette.muted, ...font('400') } as TextStyle,
  label: { fontSize: 13, lineHeight: 18, color: palette.body, ...font('600') } as TextStyle,
  overline: { fontSize: 11.5, lineHeight: 16, letterSpacing: 0.6, textTransform: 'uppercase', color: palette.muted, ...font('600') } as TextStyle,
  money: { fontSize: 26, lineHeight: 32, letterSpacing: -0.8, color: palette.ink, ...font('800') } as TextStyle,
};

export const shadow = {
  card: Platform.select<ViewStyle>({
    web: { boxShadow: '0 4px 14px -6px rgba(28, 25, 23, 0.12)' } as ViewStyle,
    default: { shadowColor: '#1C1917', shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  }) as ViewStyle,
  raised: Platform.select<ViewStyle>({
    web: { boxShadow: '0 12px 30px -10px rgba(28, 25, 23, 0.18)' } as ViewStyle,
    default: { shadowColor: '#1C1917', shadowOpacity: 0.16, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  }) as ViewStyle,
  primary: Platform.select<ViewStyle>({
    web: { boxShadow: '0 6px 16px rgba(234, 88, 12, 0.45)' } as ViewStyle,
    default: { shadowColor: '#EA580C', shadowOpacity: 0.45, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  }) as ViewStyle,
  hero: Platform.select<ViewStyle>({
    web: { boxShadow: '0 30px 60px -24px rgba(124, 45, 18, 0.45)' } as ViewStyle,
    default: { shadowColor: '#7C2D12', shadowOpacity: 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 14 }, elevation: 10 },
  }) as ViewStyle,
};

export const breakpoints = { tablet: 768, desktop: 1100, wide: 1440 } as const;

/** Which layout to render: phone (bottom nav), tablet (collapsed rail) or desktop (full sidebar). */
export function useBreakpoint() {
  const { width } = useWindowDimensions();
  return {
    width,
    isPhone: width < breakpoints.tablet,
    isTablet: width >= breakpoints.tablet && width < breakpoints.desktop,
    isDesktop: width >= breakpoints.desktop,
    atLeastTablet: width >= breakpoints.tablet,
  };
}
