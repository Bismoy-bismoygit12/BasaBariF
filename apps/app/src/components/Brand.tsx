import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { font, palette } from './theme';

let uid = 0;

/**
 * BashaBari mark ("Ghor + janala"): a white house with a dark roof line, yellow windows and an orange
 * door carrying ৳, on an orange gradient tile with a glossy top highlight.
 */
export function BrandMark({ size = 34 }: { size?: number; inverted?: boolean }) {
  const id = React.useMemo(() => `bb${uid++}`, []);
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityLabel="BashaBari logo">
      <Defs>
        <LinearGradient id={`${id}t`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FB923C" />
          <Stop offset="1" stopColor="#C2410C" />
        </LinearGradient>
        <LinearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.45} />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="64" height="64" rx="18" fill={`url(#${id}t)`} />
      <Rect x="0" y="0" width="64" height="32" rx="18" fill={`url(#${id}g)`} />
      <Path d="M12 31v21a4 4 0 0 0 4 4h32a4 4 0 0 0 4-4V31L32 15z" fill="#FFFFFF" />
      <Path d="M5 33 32 10l27 23" stroke="#1C1917" strokeWidth={6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Rect x="17" y="34" width="9" height="9" rx="2" fill="#FDE047" />
      <Rect x="38" y="34" width="9" height="9" rx="2" fill="#FDE047" />
      <Rect x="26" y="40" width="12" height="16" rx="2" fill="#EA580C" />
      <SvgText x="32" y="53" textAnchor="middle" fontSize="11" fontWeight="800" fill="#FFFFFF">
        ৳
      </SvgText>
    </Svg>
  );
}

/** "Basha" in ink + "Bari" in orange, Plus Jakarta Sans 800. */
export function Wordmark({ size = 19, inverted }: { size?: number; inverted?: boolean }) {
  return (
    <Text style={{ fontSize: size, letterSpacing: -0.4, ...font('800') }} accessibilityLabel="BashaBari">
      <Text style={{ color: inverted ? '#FFFFFF' : palette.ink }}>Basha</Text>
      <Text style={{ color: inverted ? '#FED7AA' : palette.primaryBright }}>Bari</Text>
    </Text>
  );
}

export function Brand({ size = 34, inverted, subtitle, compact }: { size?: number; inverted?: boolean; subtitle?: string; compact?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <BrandMark size={size} />
      {compact ? null : (
        <View>
          <Wordmark size={size * 0.56} inverted={inverted} />
          {subtitle ? (
            <Text style={{ fontSize: 11.5, color: inverted ? 'rgba(255,255,255,0.8)' : palette.muted, ...font('500'), marginTop: -1 }}>{subtitle}</Text>
          ) : null}
        </View>
      )}
    </View>
  );
}
