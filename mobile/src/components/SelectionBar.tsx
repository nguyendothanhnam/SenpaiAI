import Ionicons from '@expo/vector-icons/Ionicons'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'
import { AppText } from './ui'

export type SelectionOption<T extends string> = { value: T; label: string; accessibilityLabel?: string; disabled?: boolean }
type SelectionProps<T extends string> = {
  options: readonly SelectionOption<T>[]
  value: T
  onSelect: (value: T) => void
  label: string
}

function SelectionBar<T extends string>({ options, value, onSelect, label, segmented }: SelectionProps<T> & { segmented: boolean }) {
  const { colors } = useTheme()
  return <View accessibilityRole={segmented ? 'tablist' : undefined} accessibilityLabel={label}
    style={segmented ? [bar.track, { backgroundColor: colors.bgElevated, borderColor: colors.border }] : undefined}>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={bar.scroll}
      contentContainerStyle={[bar.options, segmented && bar.segmentOptions]}>
      {options.map(option => {
        const selected = value === option.value
        return <Pressable key={option.value} accessibilityRole={segmented ? 'tab' : 'button'}
          accessibilityLabel={option.accessibilityLabel || option.label} accessibilityState={{ selected, disabled: !!option.disabled }}
          disabled={option.disabled} onPress={() => onSelect(option.value)}
          style={({ pressed }) => [bar.option, segmented ? bar.segment : bar.chip, {
            backgroundColor: selected ? colors.accent : segmented ? 'transparent' : colors.card,
            borderColor: selected ? colors.primary : segmented ? 'transparent' : colors.border,
            opacity: option.disabled ? 0.58 : pressed ? 0.72 : 1,
          }]}>
          {option.disabled && <Ionicons name="lock-closed-outline" size={13} color={colors.textMuted} accessible={false} />}
          <AppText numberOfLines={1} style={[bar.label, { fontWeight: selected ? '700' : '500' }]}>{option.label}</AppText>
        </Pressable>
      })}
    </ScrollView>
  </View>
}

export function SegmentedTabs<T extends string>(props: SelectionProps<T>) {
  return <SelectionBar {...props} segmented />
}

export function HorizontalFilterChips<T extends string>(props: SelectionProps<T>) {
  return <SelectionBar {...props} segmented={false} />
}

const bar = StyleSheet.create({
  track: { borderWidth: 1, borderRadius: 14, padding: 3, overflow: 'hidden' },
  scroll: { flexGrow: 0 },
  options: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  segmentOptions: { flexGrow: 1, gap: 4 },
  option: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 12, borderWidth: 1 },
  segment: { flexGrow: 1, borderRadius: 10 },
  chip: { borderRadius: 24 },
  label: { fontSize: 13, lineHeight: 19 },
})
