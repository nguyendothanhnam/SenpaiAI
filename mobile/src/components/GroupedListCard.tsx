import { Children, Fragment, type ComponentProps, type PropsWithChildren, type ReactNode } from 'react'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Pressable, StyleSheet, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'
import { readableText } from '../theme/nativeStyle'
import { AppText } from './ui'

export function GroupedListCard({ children }: PropsWithChildren) {
  const { colors } = useTheme()
  return <View style={[list.group, { borderColor: colors.border, backgroundColor: colors.card }]}>
    {Children.toArray(children).map((child, index) => <Fragment key={index}>
      {index > 0 && <View style={[list.divider, { backgroundColor: colors.border }]} />}
      {child}
    </Fragment>)}
  </View>
}

export function ListRow({ title, subtitle, icon, trailing, onPress, disabled, titleLines, detail, tone }: {
  title: string
  subtitle?: string
  icon?: ComponentProps<typeof Ionicons>['name']
  trailing?: ReactNode
  onPress?: () => void
  disabled?: boolean
  titleLines?: number
  detail?: string
  tone?: 'danger'
}) {
  const { colors } = useTheme()
  const titleColor = tone === 'danger' ? readableText(colors.card, '#b42318', ['#fca5a5']) : colors.text
  const content = <>
    {icon && <View style={[list.icon, { backgroundColor: colors.accent }]}>
      <Ionicons name={icon} size={18} color={colors.text} accessible={false} />
    </View>}
    <View style={list.copy}>
      <View style={list.titleRow}>
        <AppText numberOfLines={titleLines} style={[list.label, { color: titleColor }]}>{title}</AppText>
        {!!detail && <AppText numberOfLines={1} style={[list.subtitle, list.detail, { color: colors.textMuted }]}>{detail}</AppText>}
      </View>
      {!!subtitle && <AppText style={[list.subtitle, { color: colors.textMuted }]}>{subtitle}</AppText>}
    </View>
    {trailing ?? (onPress ? <Ionicons name="chevron-forward-outline" size={16} color={colors.textMuted} accessible={false} /> : null)}
  </>
  return onPress
    ? <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
        style={({ pressed }) => [list.row, { opacity: disabled ? 0.56 : pressed ? 0.72 : 1 }]}>{content}</Pressable>
    : <View style={list.row}>{content}</View>
}

const list = StyleSheet.create({
  group: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  divider: { marginHorizontal: 14, height: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, minHeight: 52, gap: 12 },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { flexShrink: 1, fontSize: 15, lineHeight: 22, fontWeight: '600' },
  subtitle: { fontSize: 13, lineHeight: 19 },
  detail: { maxWidth: '55%' },
})
