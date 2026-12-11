import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { formatPeriod, shiftPeriod } from '@/lib/format';
import { Icon } from './Icon';
import { font, palette } from './theme';

/** Previous / next month switcher for "YYYY-MM" billing periods. */
export function MonthPicker({ value, onChange, compact }: { value: string; onChange: (period: string) => void; compact?: boolean }) {
  const btn = { width: 36, height: 36, borderRadius: 10, alignItems: 'center' as const, justifyContent: 'center' as const };
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        padding: 3,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: palette.borderStrong,
        backgroundColor: '#fff',
        alignSelf: compact ? 'flex-start' : 'stretch',
        minWidth: 220,
      }}
    >
      <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => onChange(shiftPeriod(value, -1))} style={btn}>
        <Icon name="chevron-back" size={18} color={palette.primary} />
      </Pressable>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <Icon name="calendar" size={15} color={palette.muted} />
        <Text style={{ fontSize: 14.5, color: palette.ink, ...font('600') }} accessibilityLiveRegion="polite">
          {formatPeriod(value)}
        </Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => onChange(shiftPeriod(value, 1))} style={btn}>
        <Icon name="chevron-forward" size={18} color={palette.primary} />
      </Pressable>
    </View>
  );
}
